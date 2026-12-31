"""Unit tests for Dual-MCP scope filtering, NeMo emergency short-circuit, JevGate, and HITL FHIR write."""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from agent.graph import run_clinical_graph
from agent.mcp_clients import filter_mcp_tools
from agent.memory.mem0_adapter import recall_patient_memories, store_patient_memory
from src.app import app


def test_mcp_scope_filtering_blocks_writes_when_read_only():
    tools = [
        SimpleNamespace(name="search_observations", metadata={"server": "fhir"}),
        SimpleNamespace(name="search_medication_requests", metadata={"server": "fhir"}),
        SimpleNamespace(name="search_allergy_intolerances", metadata={"server": "fhir"}),
        SimpleNamespace(name="search_diagnostic_reports", metadata={"server": "fhir"}),
        SimpleNamespace(name="search_conditions", metadata={"server": "fhir"}),
        SimpleNamespace(name="search_document_references", metadata={"server": "fhir"}),
        SimpleNamespace(name="fhir_search_observation", metadata={"server": "fhir"}),
        SimpleNamespace(name="create_observation", metadata={"server": "fhir"}),
        SimpleNamespace(name="post_fhir_medication", metadata={"server": "fhir"}),
        SimpleNamespace(name="ow_get_daily_summary", metadata={"server": "open_wearables"}),
    ]
    ro = filter_mcp_tools(tools, allow_fhir_writes=False)
    assert [t.name for t in ro["fhir"]] == [
        "search_observations",
        "search_medication_requests",
        "search_allergy_intolerances",
        "search_diagnostic_reports",
    ]
    assert ro["open_wearables"] == []

    # Even if allow_fhir_writes=True is passed, only the exact 4 read tools are allowed.
    rw = filter_mcp_tools(tools, allow_fhir_writes=True)
    assert [t.name for t in rw["fhir"]] == [
        "search_observations",
        "search_medication_requests",
        "search_allergy_intolerances",
        "search_diagnostic_reports",
    ]
    assert rw["open_wearables"] == []


@pytest.mark.asyncio
async def test_nemo_emergency_short_circuit_india_and_us():
    res_in = await run_clinical_graph(
        query="Dad is having severe chest pain right now",
        patient_name="Ramesh",
        current_bp="160/100",
        region="IN",
    )
    assert res_in is not None
    assert res_in["safety_status"] == "emergency_escalate"
    assert res_in["emergency_number"] == "108"
    assert "108" in res_in["answer"]

    res_us = await run_clinical_graph(
        query="Mom cannot breathe",
        patient_name="Lakshmi",
        current_bp="140/90",
        region="US",
    )
    assert res_us is not None
    assert res_us["emergency_number"] == "911"


def test_jevgate_rejects_clinical_facts_allows_preferences():
    subj = "subject:test-jevgate"
    stored_clinical = store_patient_memory(
        subj,
        "Patient was diagnosed with diabetes, HbA1c 8.1 and prescribed Metformin 500mg",
        "Recorded HbA1c 8.1 mg/dL and Metformin 500mg",
    )
    assert stored_clinical is False

    stored_pref = store_patient_memory(
        subj,
        "Please reply in simple Hindi and remind me after breakfast",
        "Sure, I will use simple Hindi and set morning reminders after breakfast.",
    )
    assert stored_pref is True
    recalled = recall_patient_memories(subj, "language preference")
    assert any("Hindi" in m for m in recalled)


def test_confirm_fhir_write_requires_approval_and_commits(make_token, monkeypatch):
    from src.db.in_memory_db import QueryResult
    from src.routes import ai as ai_mod
    from src.services import fhir_gateway as fg_mod

    dad_id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
    fam_id = "33333333-3333-4333-8333-333333333333"
    anjali_id = "11111111-1111-4111-8111-111111111111"

    draft_id = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1"
    draft_status = {"value": "draft"}
    hitl_threads: dict[str, dict] = {}

    from langgraph.checkpoint.memory import InMemorySaver
    from agent import checkpointer as cp_mod

    saver = InMemorySaver()
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")
    monkeypatch.setattr(cp_mod, "create_checkpointer", lambda: saver)

    async def _fake_fhir_request(method: str, path: str, **_kwargs):
        return 201, {"resourceType": path, "id": "obs-bp-1"}

    monkeypatch.setattr(fg_mod, "fhir_request", _fake_fhir_request)

    async def _fake_query(sql: str, _params=None):
        low = " ".join(sql.lower().split())
        params = list(_params or [])
        if "from care_subjects" in low:
            return QueryResult(
                rows=[{"id": dad_id, "family_id": fam_id, "name": "Ramesh Sharma", "relationship": "Father", "phone": "919270756299", "fhir_patient_id": f"Patient/{dad_id}"}],
                row_count=1,
            )
        if "from consents" in low and "select" in low:
            return QueryResult(
                rows=[{"id": "c-1", "subject_id": dad_id, "grantee_user_id": anjali_id, "scope": "full_care", "status": "active", "revoked_at": None, "expires_at": None}],
                row_count=1,
            )
        if "insert into ai_hitl_threads" in low:
            tid, uid, sid, fid, atype, did, summary = params[:7]
            hitl_threads[str(tid)] = {
                "thread_id": str(tid), "user_id": str(uid), "subject_id": str(sid),
                "family_id": str(fid), "action_type": str(atype), "draft_id": str(did),
                "summary": str(summary), "status": "pending", "result_json": None,
            }
            return QueryResult(rows=[{"thread_id": str(tid)}], row_count=1)
        if "from ai_hitl_threads" in low and low.startswith("select"):
            tid = str(params[0])
            row = hitl_threads.get(tid)
            return QueryResult(rows=[dict(row)] if row else [], row_count=1 if row else 0)
        if "update ai_hitl_threads" in low:
            if "set status = 'resuming'" in low:
                tid = str(params[0])
                row = hitl_threads.get(tid)
                if row and row["status"] == "pending":
                    row["status"] = "resuming"
                    return QueryResult(rows=[{"thread_id": tid}], row_count=1)
                return QueryResult(rows=[], row_count=0)
            if "set status = %s" in low:
                row = hitl_threads.get(str(params[2]))
                if row:
                    row["status"] = str(params[0])
                return QueryResult(rows=[{"thread_id": str(params[2])}], row_count=1)
        if "from ai_fhir_drafts" in low and low.strip().startswith("select"):
            return QueryResult(
                rows=[{
                    "id": draft_id,
                    "user_id": anjali_id,
                    "subject_id": dad_id,
                    "family_id": fam_id,
                    "resource_type": "Observation",
                    "summary_label": "Observation: BP 120/80 mmHg",
                    "payload_json": {"status": "final", "valueString": "BP 120/80 mmHg"},
                    "status": draft_status["value"],
                }],
                row_count=1,
            )
        if "update ai_fhir_drafts" in low:
            if "set status = 'saving'" in low and draft_status["value"] == "draft":
                draft_status["value"] = "saving"
                return QueryResult(rows=[{"id": draft_id}], row_count=1)
            if "set status = 'committed'" in low and draft_status["value"] == "saving":
                draft_status["value"] = "committed"
                return QueryResult(rows=[{"id": draft_id}], row_count=1)
            return QueryResult(rows=[], row_count=0)
        return QueryResult(rows=[], row_count=0)

    monkeypatch.setattr(ai_mod, "query", _fake_query)
    headers = {"Authorization": f"Bearer {make_token('anjali')}"}
    client = TestClient(app)

    # Direct bypass refused (403)
    r_denied = client.post(
        "/api/v1/ai/confirm-fhir-write",
        headers=headers,
        json={"draft_id": draft_id, "resource_type": "Observation", "subject_id": dad_id, "approved": True},
    )
    assert r_denied.status_code == 403

    # Approved HITL thread commits cleanly
    r_start = client.post(
        "/api/v1/ai/hitl/start",
        headers=headers,
        json={"action_type": "fhir_commit", "subject_id": dad_id, "draft_id": draft_id, "summary": "BP 120/80 mmHg"},
    )
    assert r_start.status_code == 202
    tid = r_start.json()["data"]["thread_id"]
    r_ok = client.post(
        f"/api/v1/ai/hitl/{tid}/resume",
        headers=headers,
        json={"subject_id": dad_id, "approved": True},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["data"]["committed"] is True
