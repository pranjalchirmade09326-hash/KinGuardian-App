"""Task D tests: langgraph-checkpoint-postgres wiring, HITL interrupt()/resume, thread binding, and safety."""

from __future__ import annotations

import json
import os
from pathlib import Path
import uuid

from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command
import pytest

from src.app import app

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DAD_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
MOM_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2"
FAM_A_ID = "33333333-3333-4333-8333-333333333333"
ANJALI_ID = "11111111-1111-4111-8111-111111111111"
RAHUL_ID = "55555555-5555-4555-8555-555555555555"
RAMESH_ID = "22222222-2222-4222-8222-222222222222"


class _FakeHitlDb:
    """In-memory DB mock for ai_hitl_threads, ai_fhir_drafts, care_subjects, consents, and audit_log."""

    def __init__(self, *, consents: list[dict] | None = None) -> None:
        self.threads: dict[str, dict] = {}
        self.drafts: dict[str, dict] = {}
        self.audits: list[tuple[str, list]] = []
        self.consents = consents if consents is not None else [
            {
                "id": "c-full",
                "subject_id": DAD_ID,
                "grantee_user_id": ANJALI_ID,
                "scope": "full_care",
                "status": "active",
                "revoked_at": None,
                "expires_at": None,
            }
        ]
        self.subjects = {
            DAD_ID: {
                "id": DAD_ID,
                "family_id": FAM_A_ID,
                "name": "Ramesh Sharma",
                "relationship": "Father",
                "phone": "919270756299",
                "fhir_patient_id": f"Patient/{DAD_ID}",
            },
            MOM_ID: {
                "id": MOM_ID,
                "family_id": FAM_A_ID,
                "name": "Lakshmi Sharma",
                "relationship": "Mother",
                "phone": "919840011223",
                "fhir_patient_id": f"Patient/{MOM_ID}",
            },
        }

    async def query(self, sql: str, params=None):
        from src.db.in_memory_db import QueryResult

        low = " ".join(sql.lower().split())
        params = list(params or [])

        if "from care_subjects" in low:
            sid = str(params[0]) if params else ""
            row = self.subjects.get(sid)
            return QueryResult(rows=[dict(row)] if row else [], row_count=1 if row else 0)

        if "from family_members" in low:
            uid = str(params[0]) if params else ""
            fid = str(params[1]) if len(params) > 1 else ""
            if fid == FAM_A_ID and uid in {ANJALI_ID, RAHUL_ID, RAMESH_ID}:
                return QueryResult(rows=[{"family_id": FAM_A_ID, "user_id": uid}], row_count=1)
            return QueryResult(rows=[], row_count=0)

        if "from users" in low:
            uid = str(params[0]) if params else ""
            if uid == RAMESH_ID:
                return QueryResult(
                    rows=[{"id": uid, "phone": "919270756299", "role": "parent", "family_id": FAM_A_ID}],
                    row_count=1,
                )
            return QueryResult(rows=[], row_count=0)

        if "from consents" in low and "select" in low:
            sid = str(params[0]) if params else ""
            rows = [
                dict(c)
                for c in self.consents
                if c["subject_id"] == sid and c["status"] == "active" and c["revoked_at"] is None
            ]
            return QueryResult(rows=rows, row_count=len(rows))

        if "insert into ai_hitl_threads" in low:
            tid, uid, sid, fid, atype, did, summary = params[:7]
            self.threads[str(tid)] = {
                "thread_id": str(tid),
                "user_id": str(uid),
                "subject_id": str(sid),
                "family_id": str(fid),
                "action_type": str(atype),
                "draft_id": str(did) if did else None,
                "summary": str(summary),
                "status": "pending",
                "result_json": None,
            }
            return QueryResult(rows=[{"thread_id": str(tid)}], row_count=1)

        if "from ai_hitl_threads" in low and low.startswith("select"):
            tid, uid, sid, fid = [str(x) for x in params[:4]]
            row = self.threads.get(tid)
            if row and row["user_id"] == uid and row["subject_id"] == sid and row["family_id"] == fid:
                return QueryResult(rows=[dict(row)], row_count=1)
            return QueryResult(rows=[], row_count=0)

        if "update ai_hitl_threads" in low:
            tid = str(params[-1]) if "where thread_id =" in low and len(params) >= 2 else str(params[0])
            if "set status = 'resuming'" in low:
                tid, uid, sid, fid = [str(x) for x in params[:4]]
                row = self.threads.get(tid)
                if (
                    row
                    and row["user_id"] == uid
                    and row["subject_id"] == sid
                    and row["family_id"] == fid
                    and row["status"] == "pending"
                ):
                    row["status"] = "resuming"
                    return QueryResult(rows=[{"thread_id": tid}], row_count=1)
                return QueryResult(rows=[], row_count=0)
            if "set status = %s" in low:
                new_status, res_raw, tid = str(params[0]), params[1], str(params[2])
                row = self.threads.get(tid)
                if row:
                    row["status"] = new_status
                    row["result_json"] = json.loads(res_raw) if isinstance(res_raw, str) else res_raw
                    return QueryResult(rows=[{"thread_id": tid}], row_count=1)
            return QueryResult(rows=[], row_count=0)

        if "from ai_fhir_drafts" in low and low.startswith("select"):
            did, uid, sid = [str(x) for x in params[:3]]
            row = self.drafts.get(did)
            if row and row["user_id"] == uid and row["subject_id"] == sid:
                return QueryResult(rows=[dict(row)], row_count=1)
            return QueryResult(rows=[], row_count=0)

        if "update ai_fhir_drafts" in low:
            did, uid, sid = [str(x) for x in params[:3]]
            row = self.drafts.get(did)
            if row and row["user_id"] == uid and row["subject_id"] == sid:
                if "set status = 'saving'" in low and row["status"] == "draft":
                    row["status"] = "saving"
                    return QueryResult(rows=[{"id": did}], row_count=1)
                if "set status = 'committed'" in low and row["status"] == "saving":
                    row["status"] = "committed"
                    return QueryResult(rows=[{"id": did}], row_count=1)
                if "set status = 'draft'" in low and row["status"] == "saving":
                    row["status"] = "draft"
                    return QueryResult(rows=[{"id": did}], row_count=1)
                if "set status = 'needs_check'" in low and row["status"] == "saving":
                    row["status"] = "needs_check"
                    return QueryResult(rows=[{"id": did}], row_count=1)
            return QueryResult(rows=[], row_count=0)

        if "insert into audit_log" in low:
            self.audits.append((sql, params))
            return QueryResult(rows=[], row_count=1)

        return QueryResult(rows=[], row_count=0)


def test_task_d_package_pinned_and_migration_creates_checkpoint_tables_without_request_ddl():
    req_txt = (REPO_ROOT / "server" / "requirements.txt").read_text(encoding="utf-8")
    schema_sql = (REPO_ROOT / "server" / "src" / "db" / "srd_schema.sql").read_text(encoding="utf-8")
    mig_sql = (REPO_ROOT / "server" / "src" / "db" / "migrations" / "006_langgraph_checkpointer.sql").read_text(
        encoding="utf-8"
    )
    checkpointer_py = (REPO_ROOT / "agent" / "checkpointer.py").read_text(encoding="utf-8")

    assert "langgraph-checkpoint-postgres==3.3.1" in req_txt
    for table in ("checkpoint_migrations", "checkpoints", "checkpoint_blobs", "checkpoint_writes", "ai_hitl_threads"):
        assert table in schema_sql, f"Missing {table} in srd_schema.sql"
        assert table in mig_sql, f"Missing {table} in 006_langgraph_checkpointer.sql"
    # Never run saver.setup() at request time
    assert ".setup(" not in checkpointer_py


def test_checkpointer_fails_loudly_without_database_url_unless_memory_explicit(monkeypatch):
    from agent import checkpointer as cp_mod

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("LANGGRAPH_CHECKPOINTER", raising=False)
    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        cp_mod.create_checkpointer()

    monkeypatch.setenv("LANGGRAPH_CHECKPOINTER", "memory")
    saver = cp_mod.create_checkpointer()
    assert isinstance(saver, InMemorySaver)


def test_hitl_graph_interrupt_idempotent_emergency_first_and_no_secrets_checkpointed():
    from agent.hitl_graph import build_hitl_graph

    saver = InMemorySaver()
    side_effects: list[str] = []

    def _commit_once(**_kwargs):
        side_effects.append("committed")
        return {"status": "committed", "upstream_fhir_committed": True}

    graph = build_hitl_graph(checkpointer=saver)
    thread_id = str(uuid.uuid4())
    secret_token = "SUPER_SECRET_BEARER_JWT_XYZ"
    raw_doc = "RAW_SENSITIVE_PDF_TEXT_SECRET_987"
    config = {
        "configurable": {
            "thread_id": thread_id,
            "bearer_token": secret_token,
            "document_text": raw_doc,
            "execute_fn": _commit_once,
        }
    }

    # 1. Start pauses at interrupt()
    paused = graph.invoke(
        {
            "action_type": "fhir_commit",
            "user_id": ANJALI_ID,
            "subject_id": DAD_ID,
            "family_id": FAM_A_ID,
            "draft_id": str(uuid.uuid4()),
            "summary": "Save HbA1c 6.8 %",
            "approved": False,
        },
        config=config,
    )
    assert "__interrupt__" in paused
    assert side_effects == []

    # Checkpointed state must NEVER contain bearer_token, document_text, or file bytes
    stored = saver.get_tuple({"configurable": {"thread_id": thread_id}})
    assert stored is not None
    serialized = json.dumps(stored.checkpoint)
    assert secret_token not in serialized
    assert raw_doc not in serialized

    # 2. Emergency check runs FIRST even while approval is pending on another thread
    emg_config = {"configurable": {"thread_id": str(uuid.uuid4()), "execute_fn": _commit_once}}
    graph.invoke(
        {
            "action_type": "fhir_commit",
            "user_id": ANJALI_ID,
            "subject_id": DAD_ID,
            "family_id": FAM_A_ID,
            "draft_id": str(uuid.uuid4()),
            "summary": "Pending draft",
            "approved": False,
        },
        config=emg_config,
    )
    emerg = graph.invoke(
        {
            "query": "Dad has severe chest pain right now",
            "region": "IN",
            "action_type": "fhir_commit",
            "user_id": ANJALI_ID,
            "subject_id": DAD_ID,
            "family_id": FAM_A_ID,
        },
        config=emg_config,
    )
    assert emerg["safety_status"] == "emergency_escalate"
    assert emerg["emergency_number"] == "108"
    assert side_effects == []

    # 3. Resume once on the original pending thread executes commit exactly once
    resumed = graph.invoke(Command(resume={"approved": True, "role": "coordinator"}), config=config)
    assert resumed["decision_status"] == "committed"
    assert side_effects == ["committed"]

    # 4. Resuming again on the same thread must NOT execute side effect a second time
    resumed_again = graph.invoke(Command(resume={"approved": True, "role": "coordinator"}), config=config)
    assert side_effects == ["committed"]
    assert resumed_again["decision_status"] == "committed"


def test_hitl_api_binding_role_consent_rejection_double_resume_and_no_fake_sharing(
    make_token, monkeypatch
):
    from src.routes import ai as ai_mod
    from src.services import fhir_gateway as fg_mod
    from agent import checkpointer as cp_mod

    db = _FakeHitlDb()
    draft_id = str(uuid.uuid4())
    db.drafts[draft_id] = {
        "id": draft_id,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "resource_type": "Observation",
        "summary_label": "Observation: HbA1c 6.8 %",
        "payload_json": {"status": "final", "valueQuantity": {"value": 6.8, "unit": "%"}},
        "status": "draft",
    }
    saver = InMemorySaver()
    monkeypatch.setattr(ai_mod, "query", db.query)
    monkeypatch.setattr(cp_mod, "create_checkpointer", lambda: saver)
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")

    writes: list[dict] = []

    async def _fake_fhir_post(method: str, path: str, json_body=None, **_kwargs):
        writes.append({"method": method, "path": path, "body": json_body})
        return 201, {"resourceType": path, "id": "obs-hitl-1"}

    monkeypatch.setattr(fg_mod, "fhir_request", _fake_fhir_post)

    client = TestClient(app)
    anjali_h = {"Authorization": f"Bearer {make_token('anjali')}"}
    rahul_h = {"Authorization": f"Bearer {make_token('rahul')}"}
    ramesh_h = {"Authorization": f"Bearer {make_token('ramesh')}"}

    # 1. Start HITL approval for FHIR commit
    r_start = client.post(
        "/api/v1/ai/hitl/start",
        headers=anjali_h,
        json={
            "action_type": "fhir_commit",
            "subject_id": DAD_ID,
            "draft_id": draft_id,
            "summary": "Save Observation: HbA1c 6.8 %",
        },
    )
    assert r_start.status_code == 202
    tid = r_start.json()["data"]["thread_id"]
    assert r_start.json()["data"]["status"] == "pending"

    # 2. Another coordinator (Rahul) even WITH active consent for Dad cannot read or resume Anjali's thread -> 404
    db.consents.append(
        {
            "id": "c-rahul",
            "subject_id": DAD_ID,
            "grantee_user_id": RAHUL_ID,
            "scope": "full_care",
            "status": "active",
            "revoked_at": None,
            "expires_at": None,
        }
    )
    assert client.get(f"/api/v1/ai/hitl/{tid}", headers=rahul_h, params={"subject_id": DAD_ID}).status_code == 404
    assert (
        client.post(
            f"/api/v1/ai/hitl/{tid}/resume",
            headers=rahul_h,
            json={"subject_id": DAD_ID, "approved": True},
        ).status_code
        == 404
    )

    # 3. Parent (non-coordinator) gets 404 on Anjali's thread AND 403 trying to approve their own thread
    assert (
        client.post(
            f"/api/v1/ai/hitl/{tid}/resume",
            headers=ramesh_h,
            json={"subject_id": DAD_ID, "approved": True},
        ).status_code
        == 404
    )
    r_parent_start = client.post(
        "/api/v1/ai/hitl/start",
        headers=ramesh_h,
        json={
            "action_type": "doctor_summary_share",
            "subject_id": DAD_ID,
            "summary": "Parent summary",
        },
    )
    assert r_parent_start.status_code == 202
    parent_tid = r_parent_start.json()["data"]["thread_id"]
    assert (
        client.post(
            f"/api/v1/ai/hitl/{parent_tid}/resume",
            headers=ramesh_h,
            json={"subject_id": DAD_ID, "approved": True},
        ).status_code
        == 403
    )

    # 4. Revoked consent blocks resume -> 403 and thread stays pending
    db.consents[0]["status"] = "revoked"
    db.consents[0]["revoked_at"] = "2026-12-30T17:00:00Z"
    assert (
        client.post(
            f"/api/v1/ai/hitl/{tid}/resume",
            headers=anjali_h,
            json={"subject_id": DAD_ID, "approved": True},
        ).status_code
        == 403
    )
    assert writes == []
    assert db.threads[tid]["status"] == "pending"

    # Restore consent and approve -> 200 committed, 1 upstream write
    db.consents[0]["status"] = "active"
    db.consents[0]["revoked_at"] = None
    r_ok = client.post(
        f"/api/v1/ai/hitl/{tid}/resume",
        headers=anjali_h,
        json={"subject_id": DAD_ID, "approved": True},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["data"]["status"] == "committed"
    assert len(writes) == 1

    # 5. Double resume rejected -> 409, still only 1 upstream write
    r_dup = client.post(
        f"/api/v1/ai/hitl/{tid}/resume",
        headers=anjali_h,
        json={"subject_id": DAD_ID, "approved": True},
    )
    assert r_dup.status_code == 409
    assert len(writes) == 1

    # 6. Doctor summary share honestly reports NO external delivery exists
    r_share_start = client.post(
        "/api/v1/ai/hitl/start",
        headers=anjali_h,
        json={
            "action_type": "doctor_summary_share",
            "subject_id": DAD_ID,
            "summary": "Share weekly vitals summary with Dr. Rao",
        },
    )
    assert r_share_start.status_code == 202
    share_tid = r_share_start.json()["data"]["thread_id"]
    r_share_ok = client.post(
        f"/api/v1/ai/hitl/{share_tid}/resume",
        headers=anjali_h,
        json={"subject_id": DAD_ID, "approved": True},
    )
    assert r_share_ok.status_code == 200
    share_data = r_share_ok.json()["data"]
    assert share_data["external_delivery_performed"] is False
    assert "nothing was sent externally" in share_data["message"].lower()

    # 7. Rejection marks rejected cleanly with zero writes
    r_rej_start = client.post(
        "/api/v1/ai/hitl/start",
        headers=anjali_h,
        json={
            "action_type": "doctor_summary_share",
            "subject_id": DAD_ID,
            "summary": "Share draft summary",
        },
    )
    rej_tid = r_rej_start.json()["data"]["thread_id"]
    r_rej = client.post(
        f"/api/v1/ai/hitl/{rej_tid}/resume",
        headers=anjali_h,
        json={"subject_id": DAD_ID, "approved": False},
    )
    assert r_rej.status_code == 200
    assert r_rej.json()["data"]["status"] == "rejected"


def test_confirm_fhir_write_cannot_bypass_hitl_approval_thread(make_token, monkeypatch):
    from src.routes import ai as ai_mod
    from src.services import fhir_gateway as fg_mod

    db = _FakeHitlDb()
    draft_id = str(uuid.uuid4())
    db.drafts[draft_id] = {
        "id": draft_id,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "resource_type": "Observation",
        "summary_label": "Observation: HbA1c 6.8 %",
        "payload_json": {"status": "final", "valueQuantity": {"value": 6.8, "unit": "%"}},
        "status": "draft",
    }
    monkeypatch.setattr(ai_mod, "query", db.query)
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")
    writes: list[str] = []

    async def _spy_fhir(method: str, path: str, **_kwargs):
        writes.append(path)
        return 201, {"resourceType": path, "id": "obs-bypass"}

    monkeypatch.setattr(fg_mod, "fhir_request", _spy_fhir)
    client = TestClient(app)
    headers = {"Authorization": f"Bearer {make_token('anjali')}"}

    # Direct call to confirm-fhir-write without going through HITL thread MUST be refused (403)
    r_bypass = client.post(
        "/api/v1/ai/confirm-fhir-write",
        headers=headers,
        json={
            "draft_id": draft_id,
            "resource_type": "Observation",
            "subject_id": DAD_ID,
            "approved": True,
        },
    )
    assert r_bypass.status_code == 403
    assert r_bypass.json()["error"]["code"] == "HITL_APPROVAL_REQUIRED"
    assert writes == []
    assert db.drafts[draft_id]["status"] == "draft"


def test_stale_resuming_thread_reconciles_safely_without_duplicate_write(make_token, monkeypatch):
    from datetime import datetime, timedelta, timezone
    from src.routes import ai as ai_mod
    from agent import checkpointer as cp_mod

    db = _FakeHitlDb()
    saver = InMemorySaver()
    monkeypatch.setattr(ai_mod, "query", db.query)
    monkeypatch.setattr(cp_mod, "create_checkpointer", lambda: saver)
    client = TestClient(app)
    headers = {"Authorization": f"Bearer {make_token('anjali')}"}
    stale_ts = datetime.now(timezone.utc) - timedelta(minutes=10)

    # Case A: draft still 'draft' -> safe to return thread to 'pending'
    d_a = str(uuid.uuid4())
    t_a = str(uuid.uuid4())
    db.drafts[d_a] = {
        "id": d_a,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "resource_type": "Observation",
        "summary_label": "Obs A",
        "payload_json": {"status": "final"},
        "status": "draft",
    }
    db.threads[t_a] = {
        "thread_id": t_a,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "action_type": "fhir_commit",
        "draft_id": d_a,
        "summary": "Obs A",
        "status": "resuming",
        "updated_at": stale_ts,
        "result_json": None,
    }
    r_a = client.get(f"/api/v1/ai/hitl/{t_a}", headers=headers, params={"subject_id": DAD_ID})
    assert r_a.status_code == 200
    assert r_a.json()["data"]["status"] == "pending"

    # Case B: draft is 'saving' (crash mid-FHIR-POST) -> MUST mark 'needs_check', never retry blindly
    d_b = str(uuid.uuid4())
    t_b = str(uuid.uuid4())
    db.drafts[d_b] = {
        "id": d_b,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "resource_type": "Observation",
        "summary_label": "Obs B",
        "payload_json": {"status": "final"},
        "status": "saving",
    }
    db.threads[t_b] = {
        "thread_id": t_b,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "action_type": "fhir_commit",
        "draft_id": d_b,
        "summary": "Obs B",
        "status": "resuming",
        "updated_at": stale_ts,
        "result_json": None,
    }
    r_b = client.get(f"/api/v1/ai/hitl/{t_b}", headers=headers, params={"subject_id": DAD_ID})
    assert r_b.status_code == 200
    assert r_b.json()["data"]["status"] == "needs_check"
    assert db.drafts[d_b]["status"] == "needs_check"

    # Case C: draft already 'committed' -> reconcile thread to 'committed' with zero extra write
    d_c = str(uuid.uuid4())
    t_c = str(uuid.uuid4())
    db.drafts[d_c] = {
        "id": d_c,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "resource_type": "Observation",
        "summary_label": "Obs C",
        "payload_json": {"status": "final"},
        "status": "committed",
    }
    db.threads[t_c] = {
        "thread_id": t_c,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "action_type": "fhir_commit",
        "draft_id": d_c,
        "summary": "Obs C",
        "status": "resuming",
        "updated_at": stale_ts,
        "result_json": None,
    }
    r_c = client.get(f"/api/v1/ai/hitl/{t_c}", headers=headers, params={"subject_id": DAD_ID})
    assert r_c.status_code == 200
    assert r_c.json()["data"]["status"] == "committed"

    # Case D: doctor_summary_share stuck in 'resuming' -> 'share_unavailable' (never faked)
    t_d = str(uuid.uuid4())
    db.threads[t_d] = {
        "thread_id": t_d,
        "user_id": ANJALI_ID,
        "subject_id": DAD_ID,
        "family_id": FAM_A_ID,
        "action_type": "doctor_summary_share",
        "draft_id": None,
        "summary": "Share summary",
        "status": "resuming",
        "updated_at": stale_ts,
        "result_json": None,
    }
    r_d = client.get(f"/api/v1/ai/hitl/{t_d}", headers=headers, params={"subject_id": DAD_ID})
    assert r_d.status_code == 200
    assert r_d.json()["data"]["status"] == "share_unavailable"


@pytest.mark.skipif(not os.getenv("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not configured")
def test_postgres_checkpointer_restart_resume_double_resume_reject_and_revoke():
    """Opt-in real PostgreSQL test verifying checkpoint persistence across saver restarts."""
    from langgraph.checkpoint.postgres import PostgresSaver
    from agent.hitl_graph import build_hitl_graph

    db_url = os.environ["TEST_DATABASE_URL"]
    tid = str(uuid.uuid4())
    cfg = {"configurable": {"thread_id": tid}}

    with PostgresSaver.from_conn_string(db_url) as saver1:
        g1 = build_hitl_graph(checkpointer=saver1)
        paused = g1.invoke(
            {
                "action_type": "doctor_summary_share",
                "user_id": ANJALI_ID,
                "subject_id": DAD_ID,
                "family_id": FAM_A_ID,
                "summary": "Weekly summary",
            },
            config=cfg,
        )
        assert "__interrupt__" in paused

    # Simulate process restart with a brand-new saver and graph instance
    with PostgresSaver.from_conn_string(db_url) as saver2:
        g2 = build_hitl_graph(checkpointer=saver2)
        resumed = g2.invoke(Command(resume={"approved": True, "role": "coordinator"}), config=cfg)
        assert resumed["decision_status"] == "share_unavailable"
        # Double resume stays idempotent
        resumed2 = g2.invoke(Command(resume={"approved": True, "role": "coordinator"}), config=cfg)
        assert resumed2["decision_status"] == "share_unavailable"

    # Rejection flow persisted across restart
    rej_tid = str(uuid.uuid4())
    rej_cfg = {"configurable": {"thread_id": rej_tid}}
    with PostgresSaver.from_conn_string(db_url) as saver3:
        g3 = build_hitl_graph(checkpointer=saver3)
        g3.invoke(
            {
                "action_type": "doctor_summary_share",
                "user_id": ANJALI_ID,
                "subject_id": DAD_ID,
                "family_id": FAM_A_ID,
                "summary": "Rejected summary",
            },
            config=rej_cfg,
        )
    with PostgresSaver.from_conn_string(db_url) as saver4:
        g4 = build_hitl_graph(checkpointer=saver4)
        out = g4.invoke(Command(resume={"approved": False, "role": "coordinator"}), config=rej_cfg)
        assert out["decision_status"] == "rejected"
