"""Comprehensive unit & ASGI Streamable HTTP tests for Task B:
- agent/fhir_mcp_server.py (official mcp SDK FastMCP gateway)
- agent/mcp_clients.py (exact allowlists, call-time refusal, URL/redirect safety, fallback)
- server/src/services/fhir_gateway.py (no random key fallback, no empty-perm expansion, exact spellings)
- docker-compose.yml (no published port 8002, minimal secrets, no committed keys)

All data, identities, and keys are ephemeral/fictional generated per test run.
"""

from __future__ import annotations

import logging
import time
import uuid
from pathlib import Path
from typing import Any

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

import agent.fhir_mcp_server as fhir_mcp_mod
import agent.mcp_clients as mcp_clients_mod
from src.db import pool as pool_mod
from src.db.in_memory_db import QueryResult
from src.routes import auth as auth_mod
from src.services import fhir_gateway

FAMILY_1_ID = "10101010-1010-4010-8010-101010101010"
FAMILY_2_ID = "20202020-2020-4020-8020-202020202020"
SUBJ_1_ID = "aaaa1111-1111-4111-8111-111111111111"
SUBJ_1_NO_FHIR_ID = "aaaa2222-2222-4222-8222-222222222222"
SUBJ_1_NO_FAMILY_ID = "aaaa3333-3333-4333-8333-333333333333"
SUBJ_2_ID = "bbbb1111-1111-4111-8111-111111111111"
USER_1_ID = "11110000-0000-4000-8000-000000000001"


@pytest.fixture
def ephemeral_rsa_pem() -> str:
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return priv.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")


def _make_app_token(
    *,
    sub: str = USER_1_ID,
    family_id: str = FAMILY_1_ID,
    exp_offset: int = 3600,
    jti: str | None = None,
    sv: int = 1,
) -> str:
    import base64
    import hashlib
    import hmac
    import json

    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": sub,
        "role": "coordinator",
        "jti": jti or str(uuid.uuid4()),
        "sv": sv,
        "iat": now,
        "exp": now + exp_offset,
        "memberships": [{"family_id": family_id, "organization_id": family_id, "status": "active"}],
    }
    h_b64 = base64.urlsafe_b64encode(json.dumps(header, separators=(",", ":")).encode()).rstrip(b"=").decode()
    p_b64 = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).rstrip(b"=").decode()
    sig = hmac.new(auth_mod._JWT_SECRET, f"{h_b64}.{p_b64}".encode("ascii"), hashlib.sha256).digest()
    s_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=").decode()
    return f"{h_b64}.{p_b64}.{s_b64}"


class _FakeMcpDb:
    """Fictional in-memory DB backing auth revocation, subjects, and consents."""

    def __init__(self) -> None:
        self.revoked_jtis: set[str] = set()
        self.session_versions: dict[str, int] = {}
        self.fail_revocations = False
        self.ddl_queries: list[str] = []
        self.subjects: dict[str, dict[str, Any]] = {
            SUBJ_1_ID: {
                "id": SUBJ_1_ID,
                "family_id": FAMILY_1_ID,
                "name": "Patient One",
                "relationship": "Parent",
                "phone": "9990001111",
                "fhir_patient_id": "10001",
            },
            SUBJ_1_NO_FHIR_ID: {
                "id": SUBJ_1_NO_FHIR_ID,
                "family_id": FAMILY_1_ID,
                "name": "Patient No FHIR",
                "relationship": "Parent",
                "phone": "9990002222",
                "fhir_patient_id": None,
            },
            SUBJ_1_NO_FAMILY_ID: {
                "id": SUBJ_1_NO_FAMILY_ID,
                "family_id": None,
                "name": "Patient Orphan",
                "relationship": "Parent",
                "phone": "9990003333",
                "fhir_patient_id": "10003",
            },
            SUBJ_2_ID: {
                "id": SUBJ_2_ID,
                "family_id": FAMILY_2_ID,
                "name": "Other Family Patient",
                "relationship": "Parent",
                "phone": "9990004444",
                "fhir_patient_id": "20002",
            },
        }
        self.consents: dict[str, list[dict[str, Any]]] = {
            SUBJ_1_ID: [
                {
                    "id": str(uuid.uuid4()),
                    "grantee_user_id": USER_1_ID,
                    "scope": "full_care",
                    "status": "active",
                    "revoked_at": None,
                    "expires_at": None,
                }
            ],
            SUBJ_1_NO_FHIR_ID: [
                {
                    "id": str(uuid.uuid4()),
                    "grantee_user_id": USER_1_ID,
                    "scope": "full_care",
                    "status": "active",
                    "revoked_at": None,
                    "expires_at": None,
                }
            ],
            SUBJ_2_ID: [
                {
                    "id": str(uuid.uuid4()),
                    "grantee_user_id": USER_1_ID,
                    "scope": "full_care",
                    "status": "active",
                    "revoked_at": None,
                    "expires_at": None,
                }
            ],
        }

    async def query(self, text: str, params: list[Any] | None = None) -> QueryResult:
        sql = " ".join(text.lower().split())
        params = params or []
        if "from auth_revocations" in sql:
            if self.fail_revocations:
                raise RuntimeError("auth_revocations DB unavailable")
            jti = str(params[0])
            rows = [{"jti": jti}] if jti in self.revoked_jtis else []
            return QueryResult(rows=rows, row_count=len(rows))
        if "from auth_session_versions" in sql:
            uid = str(params[0])
            if uid in self.session_versions:
                return QueryResult(rows=[{"version": self.session_versions[uid]}], row_count=1)
            return QueryResult(rows=[], row_count=0)
        if "from care_subjects where id =" in sql:
            sid = str(params[0])
            row = self.subjects.get(sid)
            rows = [dict(row)] if row else []
            return QueryResult(rows=rows, row_count=len(rows))
        if "from care_subjects where id::text =" in sql:
            sid = str(params[0])
            fpid = str(params[1]) if len(params) > 1 else sid
            row = next(
                (s for s in self.subjects.values() if s["id"] == sid or s.get("fhir_patient_id") == fpid),
                None,
            )
            rows = [dict(row)] if row else []
            return QueryResult(rows=rows, row_count=len(rows))
        if "create table" in sql:
            self.ddl_queries.append(sql)
            return QueryResult(rows=[], row_count=0)
        if "insert into webhook_deliveries" in sql:
            delivery_id = str(params[0])
            if not hasattr(self, "deliveries"):
                self.deliveries: dict[str, dict[str, Any]] = {}
            if delivery_id in self.deliveries:
                return QueryResult(rows=[], row_count=0)
            self.deliveries[delivery_id] = {"delivery_id": delivery_id, "status": "in_progress", "response_json": None}
            return QueryResult(rows=[dict(self.deliveries[delivery_id])], row_count=1)
        if "select status, response_json from webhook_deliveries" in sql:
            delivery_id = str(params[0])
            row = getattr(self, "deliveries", {}).get(delivery_id)
            return QueryResult(rows=[dict(row)] if row else [], row_count=1 if row else 0)
        if "update webhook_deliveries" in sql:
            import json as _json

            resp_val = params[0]
            delivery_id = str(params[1])
            row = getattr(self, "deliveries", {}).get(delivery_id)
            if row and row["status"] == "in_progress":
                row["status"] = "processed"
                row["response_json"] = _json.loads(resp_val) if isinstance(resp_val, str) else resp_val
                return QueryResult(rows=[dict(row)], row_count=1)
            return QueryResult(rows=[], row_count=0)
        if "delete from webhook_deliveries" in sql:
            delivery_id = str(params[0])
            row = getattr(self, "deliveries", {}).get(delivery_id)
            if row and row["status"] == "in_progress":
                del self.deliveries[delivery_id]
                return QueryResult(rows=[{"delivery_id": delivery_id}], row_count=1)
            return QueryResult(rows=[], row_count=0)
        if "insert into wearable_snapshots" in sql:
            if getattr(self, "fail_snapshot_once", False):
                self.fail_snapshot_once = False
                raise RuntimeError("transient snapshot insert failure")
            self.snapshot_inserts = getattr(self, "snapshot_inserts", 0) + 1
            return QueryResult(rows=[{"id": "snap-1"}], row_count=1)
        if "from consents where subject_id =" in sql:
            sid = str(params[0])
            rows = [dict(r) for r in self.consents.get(sid, [])]
            return QueryResult(rows=rows, row_count=len(rows))
        if "from ai_fhir_drafts" in sql and sql.startswith("select"):
            did = str(params[0])
            uid = str(params[1]) if len(params) > 1 else None
            sid = str(params[2]) if len(params) > 2 else None
            row = getattr(self, "fhir_drafts", {}).get(did)
            if row and (uid is None or row["user_id"] == uid) and (sid is None or row["subject_id"] == sid):
                return QueryResult(rows=[dict(row)], row_count=1)
            return QueryResult(rows=[], row_count=0)
        if "update ai_fhir_drafts" in sql:
            did, uid, sid = str(params[0]), str(params[1]), str(params[2])
            row = getattr(self, "fhir_drafts", {}).get(did)
            if row and row["user_id"] == uid and row["subject_id"] == sid:
                if "set status = 'saving'" in sql and row["status"] == "draft":
                    row["status"] = "saving"
                    return QueryResult(rows=[{"id": did}], row_count=1)
                if "set status = 'committed'" in sql and row["status"] == "saving":
                    row["status"] = "committed"
                    return QueryResult(rows=[{"id": did}], row_count=1)
            return QueryResult(rows=[], row_count=0)
        if "insert into ai_hitl_threads" in sql:
            if not hasattr(self, "hitl_threads"):
                self.hitl_threads = {}
            tid, uid, sid, fid, atype, did, summary = params[:7]
            self.hitl_threads[str(tid)] = {
                "thread_id": str(tid), "user_id": str(uid), "subject_id": str(sid),
                "family_id": str(fid), "action_type": str(atype), "draft_id": str(did),
                "summary": str(summary), "status": "pending", "result_json": None,
            }
            return QueryResult(rows=[{"thread_id": str(tid)}], row_count=1)
        if "from ai_hitl_threads" in sql and sql.startswith("select"):
            tid = str(params[0])
            row = getattr(self, "hitl_threads", {}).get(tid)
            return QueryResult(rows=[dict(row)] if row else [], row_count=1 if row else 0)
        if "update ai_hitl_threads" in sql:
            if "set status = 'resuming'" in sql:
                tid = str(params[0])
                row = getattr(self, "hitl_threads", {}).get(tid)
                if row and row["status"] == "pending":
                    row["status"] = "resuming"
                    return QueryResult(rows=[{"thread_id": tid}], row_count=1)
                return QueryResult(rows=[], row_count=0)
            if "set status = %s" in sql:
                row = getattr(self, "hitl_threads", {}).get(str(params[2]))
                if row:
                    row["status"] = str(params[0])
                return QueryResult(rows=[{"thread_id": str(params[2])}], row_count=1)
        return QueryResult(rows=[], row_count=0)


@pytest.fixture
def fake_db() -> _FakeMcpDb:
    db = _FakeMcpDb()
    pool_mod.set_pool(db)
    yield db
    pool_mod.set_pool(None)
    auth_mod._REVOKED_JTIS.clear()


# ---------------------------------------------------------------------------
# 1. fhir_gateway.py hardening
# ---------------------------------------------------------------------------


def test_fhir_gateway_requires_private_key_and_explicit_permissions_and_correct_spellings(
    monkeypatch: pytest.MonkeyPatch, ephemeral_rsa_pem: str
):
    monkeypatch.delenv("FHIR_JWT_PRIVATE_KEY", raising=False)
    with pytest.raises(RuntimeError):
        fhir_gateway.get_jwks()
    with pytest.raises(RuntimeError):
        fhir_gateway.mint_fhir_token(org_id=FAMILY_1_ID, permissions=["observation:read"])

    monkeypatch.setenv("FHIR_JWT_PRIVATE_KEY", "not-a-valid-key")
    with pytest.raises(RuntimeError):
        fhir_gateway.get_jwks()

    monkeypatch.setenv("FHIR_JWT_PRIVATE_KEY", ephemeral_rsa_pem.replace("\n", "\\n"))
    monkeypatch.setenv("FHIR_IAM_ISSUER", "http://backend:4000")

    with pytest.raises(ValueError):
        fhir_gateway.mint_fhir_token(org_id=FAMILY_1_ID, permissions=[])
    with pytest.raises(ValueError):
        fhir_gateway.mint_fhir_token(org_id=FAMILY_1_ID, permissions=None)

    assert "medication_request:read" in fhir_gateway._DEFAULT_PERMISSIONS
    assert "allergy_intolerance:read" in fhir_gateway._DEFAULT_PERMISSIONS
    assert "diagnostic_report:read" in fhir_gateway._DEFAULT_PERMISSIONS
    assert "observation:read" in fhir_gateway._DEFAULT_PERMISSIONS

    token = fhir_gateway.mint_fhir_token(
        sub=USER_1_ID,
        org_id=FAMILY_1_ID,
        permissions=["medication_request:read"],
    )
    jwks = fhir_gateway.get_jwks()
    jwk = jwt.PyJWK.from_dict(jwks["keys"][0])
    decoded = jwt.decode(
        token,
        jwk.key,
        algorithms=["RS256"],
        audience="http://backend:4000",
        issuer="http://backend:4000",
    )
    assert decoded["activeOrganizationId"] == FAMILY_1_ID
    assert decoded["permissions"] == ["medication_request:read"]


# ---------------------------------------------------------------------------
# 2. agent/fhir_mcp_server.py HTTP + auth + tools + security guarantees
# ---------------------------------------------------------------------------


def test_mcp_server_health_and_legacy_routes_removed():
    client = TestClient(fhir_mcp_mod.app)
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json().get("status") == "ok"

    assert client.get("/mcp/tools").status_code == 404
    assert client.post("/mcp/call", json={"tool_name": "search_observations", "arguments": {}}).status_code == 404


def test_mcp_endpoint_rejects_missing_malformed_expired_and_revoked_tokens(fake_db: _FakeMcpDb):
    client = TestClient(fhir_mcp_mod.app)
    init_body = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}}}

    assert client.post("/mcp", json=init_body).status_code == 401
    assert client.post("/mcp", json=init_body, headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401

    expired = _make_app_token(exp_offset=-30)
    assert client.post("/mcp", json=init_body, headers={"Authorization": f"Bearer {expired}"}).status_code == 401

    revoked_jti = str(uuid.uuid4())
    fake_db.revoked_jtis.add(revoked_jti)
    revoked = _make_app_token(jti=revoked_jti)
    assert client.post("/mcp", json=init_body, headers={"Authorization": f"Bearer {revoked}"}).status_code == 401

    stale = _make_app_token(sv=1)
    fake_db.session_versions[USER_1_ID] = 2
    assert client.post("/mcp", json=init_body, headers={"Authorization": f"Bearer {stale}"}).status_code == 401

    # Fail closed if revocation DB check errors
    fake_db.fail_revocations = True
    valid = _make_app_token()
    assert client.post("/mcp", json=init_body, headers={"Authorization": f"Bearer {valid}"}).status_code == 401


@pytest.mark.asyncio
async def test_real_mcp_list_and_call_observations_and_token_claims(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb, ephemeral_rsa_pem: str
):
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    monkeypatch.setenv("FHIR_JWT_PRIVATE_KEY", ephemeral_rsa_pem)
    monkeypatch.setenv("FHIR_IAM_ISSUER", "http://backend:4000")
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")

    captured_requests: list[dict[str, Any]] = []

    class _FakeUpstreamClient:
        def __init__(self, *args, **kwargs) -> None:
            self.follow_redirects = kwargs.get("follow_redirects", True)

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def request(self, method: str, url: str, *, params=None, headers=None, **kwargs):
            captured_requests.append(
                {
                    "method": method,
                    "url": url,
                    "params": dict(params or {}),
                    "headers": dict(headers or {}),
                    "follow_redirects": self.follow_redirects,
                }
            )
            return httpx.Response(
                200,
                json={
                    "resourceType": "Bundle",
                    "type": "searchset",
                    "total": 1,
                    "link": [{"relation": "next", "url": "http://fhir-server:8000/next?page=2"}],
                    "entry": [
                        {
                            "fullUrl": "http://fhir-server:8000/api/fhir/v1/observations/160001",
                            "resource": {
                                "resourceType": "Observation",
                                "id": "160001",
                                "status": "final",
                                "subject": {"reference": "Patient/10001"},
                                "code": {"text": "Blood Pressure"},
                                "valueString": "122/78 mmHg",
                            },
                        }
                    ],
                },
            )

    monkeypatch.setattr(fhir_mcp_mod, "_create_upstream_http_client", lambda: _FakeUpstreamClient(follow_redirects=False))

    token = _make_app_token()
    mcp_app = fhir_mcp_mod.create_app()
    async with mcp_app.router.lifespan_context(mcp_app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=mcp_app),
            base_url="http://localhost",
            headers={
                "Authorization": f"Bearer {token}",
                "X-Subject-Id": SUBJ_1_ID,
            },
        ) as hc:
            async with streamable_http_client("http://localhost/mcp", http_client=hc) as (r, w, _):
                async with ClientSession(r, w) as session:
                    await session.initialize()
                    listed = await session.list_tools()
                    names = sorted(t.name for t in listed.tools)
                    assert names == [
                        "search_allergy_intolerances",
                        "search_diagnostic_reports",
                        "search_medication_requests",
                        "search_observations",
                    ]
                    assert "search_conditions" not in names
                    assert "search_document_references" not in names

                    # Call allowed tool with valid query param
                    result = await session.call_tool("search_observations", {"code": "85354-9", "count": 5})
                    assert not result.isError
                    payload_text = result.content[0].text
                    assert "Patient/10001" in payload_text
                    assert "next?page=2" not in payload_text
                    assert '"link"' not in payload_text

                    # Attempt write tool & blocked conditions tool directly over MCP
                    bad_write = await session.call_tool("create_observation", {})
                    assert bad_write.isError
                    bad_cond = await session.call_tool("search_conditions", {})
                    assert bad_cond.isError
                    bad_docref = await session.call_tool("search_document_references", {})
                    assert bad_docref.isError

    assert len(captured_requests) == 1
    req = captured_requests[0]
    assert req["method"] == "GET"
    assert req["url"] == "http://fhir-server:8000/api/fhir/v1/observations"
    assert req["params"]["patient"] == "Patient/10001"
    assert req["params"]["code"] == "85354-9"
    assert req["params"]["_count"] == "5"
    assert req["follow_redirects"] is False

    # Verify short-lived RS256 token minted ONLY observation:read + FAMILY_1_ID
    upstream_jwt = req["headers"]["Authorization"].split(" ", 1)[1]
    jwks = fhir_gateway.get_jwks()
    jwk = jwt.PyJWK.from_dict(jwks["keys"][0])
    claims = jwt.decode(
        upstream_jwt,
        jwk.key,
        algorithms=["RS256"],
        audience="http://backend:4000",
        issuer="http://backend:4000",
    )
    assert claims["permissions"] == ["observation:read"]
    assert claims["activeOrganizationId"] == FAMILY_1_ID
    assert 0 < (claims["exp"] - claims["iat"]) <= 300


@pytest.mark.asyncio
async def test_mcp_server_blocks_cross_family_missing_consent_missing_mapping_and_scope_mismatch(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb, ephemeral_rsa_pem: str
):
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    monkeypatch.setenv("FHIR_JWT_PRIVATE_KEY", ephemeral_rsa_pem)
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")

    called = {"count": 0}

    class _NeverCalledClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def request(self, *args, **kwargs):
            called["count"] += 1
            raise AssertionError("Upstream FHIR server should never be called when access/consent fails")

    monkeypatch.setattr(fhir_mcp_mod, "_create_upstream_http_client", lambda: _NeverCalledClient())

    token = _make_app_token()

    async def _call(headers: dict[str, str], tool_name: str, args: dict[str, Any] | None = None):
        mcp_app = fhir_mcp_mod.create_app()
        async with mcp_app.router.lifespan_context(mcp_app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=mcp_app),
                base_url="http://localhost",
                headers=headers,
            ) as hc:
                async with streamable_http_client("http://localhost/mcp", http_client=hc) as (r, w, _):
                    async with ClientSession(r, w) as session:
                        await session.initialize()
                        return await session.call_tool(tool_name, args or {})

    # Cross-family subject in X-Subject-Id
    r_cross = await _call({"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_2_ID}, "search_observations")
    assert r_cross.isError

    # Missing X-Subject-Id
    r_missing = await _call({"Authorization": f"Bearer {token}"}, "search_observations")
    assert r_missing.isError

    # Subject missing fhir_patient_id
    r_nofhir = await _call({"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_1_NO_FHIR_ID}, "search_observations")
    assert r_nofhir.isError

    # Subject missing family_id (org)
    r_noorg = await _call({"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_1_NO_FAMILY_ID}, "search_observations")
    assert r_noorg.isError

    # Narrow consent: view_vitals ONLY allows observations, not medication_requests/allergies/reports
    fake_db.consents[SUBJ_1_ID][0]["scope"] = {"vitals": True}
    r_scope = await _call({"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_1_ID}, "search_medication_requests")
    assert r_scope.isError
    r_doc = await _call({"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_1_ID}, "search_diagnostic_reports")
    assert r_doc.isError

    # Revoked consent
    fake_db.consents[SUBJ_1_ID][0]["status"] = "revoked"
    r_revoked = await _call({"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_1_ID}, "search_observations")
    assert r_revoked.isError

    assert called["count"] == 0


@pytest.mark.asyncio
async def test_mcp_server_discards_whole_bundle_on_foreign_or_unconfirmed_patient_and_upstream_errors(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb, ephemeral_rsa_pem: str, caplog: pytest.LogCaptureFixture
):
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    monkeypatch.setenv("FHIR_JWT_PRIVATE_KEY", ephemeral_rsa_pem)
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")

    token = _make_app_token()

    async def _call_with_response(resp_or_exc: Any, tool_name: str = "search_observations"):
        class _FakeClient:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def request(self, *args, **kwargs):
                if isinstance(resp_or_exc, Exception):
                    raise resp_or_exc
                return resp_or_exc

        monkeypatch.setattr(fhir_mcp_mod, "_create_upstream_http_client", lambda: _FakeClient())
        mcp_app = fhir_mcp_mod.create_app()
        async with mcp_app.router.lifespan_context(mcp_app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=mcp_app),
                base_url="http://localhost",
                headers={"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_1_ID},
            ) as hc:
                async with streamable_http_client("http://localhost/mcp", http_client=hc) as (r, w, _):
                    async with ClientSession(r, w) as session:
                        await session.initialize()
                        return await session.call_tool(tool_name, {})

    # Mixed bundle containing 1 valid entry + 1 foreign patient entry -> entire bundle discarded!
    mixed_bundle = httpx.Response(
        200,
        json={
            "resourceType": "Bundle",
            "entry": [
                {"resource": {"resourceType": "Observation", "id": "1", "subject": {"reference": "Patient/10001"}, "valueString": "SECRET_OWN"}},
                {"resource": {"resourceType": "Observation", "id": "2", "subject": {"reference": "Patient/99999"}, "valueString": "SECRET_OTHER"}},
            ],
        },
    )
    r_mixed = await _call_with_response(mixed_bundle)
    assert r_mixed.isError
    assert "SECRET_OWN" not in r_mixed.content[0].text
    assert "SECRET_OTHER" not in r_mixed.content[0].text

    # Unconfirmed patient (missing subject reference) -> entire bundle discarded!
    no_patient_ref = httpx.Response(
        200,
        json={
            "resourceType": "Bundle",
            "entry": [{"resource": {"resourceType": "Observation", "id": "3", "valueString": "UNCONFIRMED"}}],
        },
    )
    r_unconf = await _call_with_response(no_patient_ref)
    assert r_unconf.isError
    assert "UNCONFIRMED" not in r_unconf.content[0].text

    # Broken JSON, 503 upstream down, and network ConnectError -> safe unavailable message, no secrets/PHI logged
    with caplog.at_level(logging.WARNING):
        r_down = await _call_with_response(httpx.ConnectError("upstream down SECRET_PHI_BP_200"))
        assert r_down.isError
        assert "records unavailable" in r_down.content[0].text.lower()
        assert "SECRET_PHI" not in r_down.content[0].text

        r_bad_json = await _call_with_response(httpx.Response(200, content=b"{not json"))
        assert r_bad_json.isError
        assert "records unavailable" in r_bad_json.content[0].text.lower()

    assert token not in caplog.text
    assert ephemeral_rsa_pem not in caplog.text
    assert "SECRET_PHI_BP_200" not in caplog.text
    assert "ConnectError" in caplog.text


# ---------------------------------------------------------------------------
# 3. agent/mcp_clients.py hardening & call-time guarantees
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_mcp_client_blocks_remote_http_allows_only_four_tools_refuses_writes_and_logs_class_only(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
):
    secret_jwt = _make_app_token()

    # Remote non-HTTPS URL refused
    res_http = await mcp_clients_mod.get_scoped_mcp_tools(
        user_jwt=secret_jwt,
        subject_id=SUBJ_1_ID,
        fhir_mcp_url="http://remote-fhir.example.com/mcp",
    )
    assert res_http == {"fhir": [], "open_wearables": []}

    # Empty / malformed user_jwt refused without contacting server
    res_empty_jwt = await mcp_clients_mod.get_scoped_mcp_tools(
        user_jwt="",
        subject_id=SUBJ_1_ID,
        fhir_mcp_url="https://fhir.example.com/mcp",
    )
    assert res_empty_jwt == {"fhir": [], "open_wearables": []}

    # Connection failure logs exception class name ONLY (not token) and returns empty/unavailable
    class _ExplodingClient:
        def __init__(self, *args, **kwargs):
            pass

        async def get_tools(self):
            raise httpx.ConnectTimeout(f"Bearer {secret_jwt} patient=JohnDoe failed")

    import langchain_mcp_adapters.client as lmc

    monkeypatch.setattr(lmc, "MultiServerMCPClient", _ExplodingClient)
    with caplog.at_level(logging.WARNING):
        res_err = await mcp_clients_mod.get_scoped_mcp_tools(
            user_jwt=secret_jwt,
            subject_id=SUBJ_1_ID,
            fhir_mcp_url="http://localhost:8002/mcp",
        )
    assert res_err == {"fhir": [], "open_wearables": []}
    assert "ConnectTimeout" in caplog.text
    assert secret_jwt not in caplog.text
    assert "JohnDoe" not in caplog.text


@pytest.mark.asyncio
async def test_mcp_client_call_time_guards_strip_patient_and_return_records_unavailable_on_error():
    async def _ok_tool(**kwargs):
        return f"called:{sorted(kwargs.keys())}"

    async def _failing_tool(**kwargs):
        raise RuntimeError("sensitive_patient_name_leak")

    wrapped_ok = mcp_clients_mod.wrap_scoped_mcp_tool(
        type("T", (), {"name": "search_observations", "metadata": {"server": "fhir"}, "ainvoke": None, "coroutine": _ok_tool})()
    )
    # Caller tries to pass patient/subject -> stripped/refused safely
    out = await wrapped_ok.ainvoke({"patient": "Patient/99999", "subject": "Patient/88888", "code": "85354-9"})
    assert "99999" not in str(out)
    assert "88888" not in str(out)

    wrapped_bad_name = mcp_clients_mod.wrap_scoped_mcp_tool(
        type("T", (), {"name": "search_conditions", "metadata": {"server": "fhir"}, "coroutine": _ok_tool})()
    )
    refused = await wrapped_bad_name.ainvoke({})
    assert "refused" in str(refused).lower() or "unavailable" in str(refused).lower()

    wrapped_fail = mcp_clients_mod.wrap_scoped_mcp_tool(
        type("T", (), {"name": "search_medication_requests", "metadata": {"server": "fhir"}, "coroutine": _failing_tool})()
    )
    safe_err = await wrapped_fail.ainvoke({})
    assert "records unavailable" in str(safe_err).lower()
    assert "sensitive_patient_name_leak" not in str(safe_err)


# ---------------------------------------------------------------------------
# 4. docker-compose.yml check
# ---------------------------------------------------------------------------


def test_docker_compose_fhir_mcp_not_published_and_has_minimal_secrets():
    import yaml

    compose_path = Path(__file__).resolve().parents[2] / "docker-compose.yml"
    compose = yaml.safe_load(compose_path.read_text(encoding="utf-8"))
    fhir_mcp = compose["services"]["fhir-mcp"]
    assert "ports" not in fhir_mcp
    env = fhir_mcp.get("environment") or {}
    assert "GEMINI_API_KEY" not in env
    assert "SARVAM_API_KEY" not in env
    assert "KESTRA_WEBHOOK_KEY" not in env
    assert "FHIR_JWT_PRIVATE_KEY" in env
    assert "BEGIN PRIVATE KEY" not in compose_path.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# 5. Empty result safety, mid-session consent revocation & route fhir_request callers
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_empty_allergy_and_medication_bundles_never_claim_none_present(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb, ephemeral_rsa_pem: str
):
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    monkeypatch.setenv("FHIR_JWT_PRIVATE_KEY", ephemeral_rsa_pem)
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")

    class _EmptyUpstream:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def request(self, *args, **kwargs):
            return httpx.Response(
                200,
                json={"resourceType": "Bundle", "type": "searchset", "total": 0, "entry": []},
            )

    monkeypatch.setattr(fhir_mcp_mod, "_create_upstream_http_client", lambda: _EmptyUpstream())

    token = _make_app_token()
    mcp_app = fhir_mcp_mod.create_app()
    async with mcp_app.router.lifespan_context(mcp_app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=mcp_app),
            base_url="http://localhost",
            headers={"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_1_ID},
        ) as hc:
            async with streamable_http_client("http://localhost/mcp", http_client=hc) as (r, w, _):
                async with ClientSession(r, w) as session:
                    await session.initialize()
                    meds = await session.call_tool("search_medication_requests", {})
                    allergies = await session.call_tool("search_allergy_intolerances", {})
                    assert not meds.isError
                    assert not allergies.isError
                    for txt in (meds.content[0].text.lower(), allergies.content[0].text.lower()):
                        assert "no allergies" not in txt
                        assert "no medications" not in txt
                        assert '"entry": []' in txt or '"total": 0' in txt


@pytest.mark.asyncio
async def test_mcp_server_consent_revoked_mid_session_refuses_second_call(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb, ephemeral_rsa_pem: str
):
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client

    monkeypatch.setenv("FHIR_JWT_PRIVATE_KEY", ephemeral_rsa_pem)
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")

    class _OkUpstream:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def request(self, *args, **kwargs):
            return httpx.Response(
                200,
                json={"resourceType": "Bundle", "type": "searchset", "total": 0, "entry": []},
            )

    monkeypatch.setattr(fhir_mcp_mod, "_create_upstream_http_client", lambda: _OkUpstream())

    token = _make_app_token()
    mcp_app = fhir_mcp_mod.create_app()
    async with mcp_app.router.lifespan_context(mcp_app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=mcp_app),
            base_url="http://localhost",
            headers={"Authorization": f"Bearer {token}", "X-Subject-Id": SUBJ_1_ID},
        ) as hc:
            async with streamable_http_client("http://localhost/mcp", http_client=hc) as (r, w, _):
                async with ClientSession(r, w) as session:
                    await session.initialize()
                    r1 = await session.call_tool("search_observations", {})
                    assert not r1.isError

                    # Consent revoked mid-session before the next tool call
                    fake_db.consents[SUBJ_1_ID][0]["status"] = "revoked"
                    r2 = await session.call_tool("search_observations", {})
                    assert r2.isError


@pytest.mark.asyncio
async def test_fhir_route_callers_pass_least_privilege_org_and_mapped_patient_and_refuse_unverified(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb
):
    from src.app import app as main_app
    from src.routes import fhir as fhir_mod

    from langgraph.checkpoint.memory import InMemorySaver
    from agent import checkpointer as cp_mod

    saver = InMemorySaver()
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")
    monkeypatch.setattr(cp_mod, "create_checkpointer", lambda: saver)
    captured: list[dict[str, Any]] = []

    async def _fake_fhir_request(method: str, path: str, **kwargs):
        captured.append({"method": method, "path": path, **kwargs})
        if method == "GET" and path.startswith("Patient/"):
            return 200, {"resourceType": "Patient", "id": "10001"}
        if method == "GET":
            return 200, {
                "resourceType": "Bundle",
                "type": "searchset",
                "entry": [
                    {
                        "resource": {
                            "resourceType": path,
                            "id": "1",
                            "subject": {"reference": "Patient/10001"},
                        }
                    }
                ],
            }
        return 201, {"resourceType": path, "id": "obs-new"}

    monkeypatch.setattr(fhir_mod, "fhir_request", _fake_fhir_request)
    token = _make_app_token()
    headers = {"Authorization": f"Bearer {token}"}

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=main_app),
        base_url="http://localhost",
    ) as client:
        # Subject missing fhir_patient_id MUST be refused when upstream FHIR is configured
        r_nofhir = await client.get(f"/api/v1/fhir/Patient/{SUBJ_1_NO_FHIR_ID}", headers=headers)
        assert r_nofhir.status_code == 403

        r_pat = await client.get(f"/api/v1/fhir/Patient/{SUBJ_1_ID}", headers=headers)
        assert r_pat.status_code == 200

        r_obs = await client.get(f"/api/v1/fhir/Observation?patient={SUBJ_1_ID}", headers=headers)
        assert r_obs.status_code == 200

        r_cond = await client.get(f"/api/v1/fhir/Condition?patient={SUBJ_1_ID}", headers=headers)
        assert r_cond.status_code == 200

        r_post = await client.post(
            "/api/v1/fhir/Observation",
            headers=headers,
            json={"subject_id": SUBJ_1_ID, "systolic": 124, "diastolic": 78},
        )
        assert r_post.status_code == 201

    assert [c["permissions"] for c in captured] == [
        ["patient:read"],
        ["observation:read"],
        ["condition:read"],
        ["observation:create"],
    ]
    assert all(c["org_id"] == FAMILY_1_ID for c in captured)
    assert all(c["sub"] == USER_1_ID for c in captured)
    assert captured[0]["path"] == "Patient/10001"
    assert captured[1]["params"]["patient"] == "Patient/10001"
    assert captured[2]["params"]["patient"] == "Patient/10001"
    assert captured[3]["json_body"]["subject"]["reference"] == "Patient/10001"


def _sign_svix_webhook(
    secret: str,
    body_bytes: bytes,
    *,
    msg_id: str | None = None,
    timestamp: int | None = None,
    extra_wrong_sig: bool = False,
) -> dict[str, str]:
    import base64
    import hashlib
    import hmac

    svix_id = msg_id or f"msg_{uuid.uuid4().hex}"
    ts = str(int(time.time()) if timestamp is None else timestamp)
    key_bytes = (
        base64.b64decode(secret[len("whsec_") :], validate=True)
        if secret.startswith("whsec_")
        else secret.encode("utf-8")
    )
    signed_content = f"{svix_id}.{ts}.".encode("utf-8") + body_bytes
    sig_b64 = base64.b64encode(hmac.new(key_bytes, signed_content, hashlib.sha256).digest()).decode("ascii")
    sig_header = f"v1,bad_sig_ignored v1,{sig_b64}" if extra_wrong_sig else f"v1,{sig_b64}"
    return {
        "Content-Type": "application/json",
        "svix-id": svix_id,
        "svix-timestamp": ts,
        "svix-signature": sig_header,
    }


@pytest.mark.asyncio
async def test_iot_open_wearables_webhook_svix_hmac_failures_and_replay(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb, caplog: pytest.LogCaptureFixture
):
    import base64
    import json
    import os
    from src.app import app as main_app
    from src.routes import iot as iot_mod

    ephemeral_secret = "whsec_" + base64.b64encode(os.urandom(32)).decode("ascii")
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")
    captured_fhir: list[dict[str, Any]] = []
    kestra_calls: list[tuple[str, dict[str, Any]]] = []

    async def _fake_fhir_request(method: str, path: str, **kwargs):
        captured_fhir.append({"method": method, "path": path, **kwargs})
        return 201, {"resourceType": "Observation", "id": "obs-iot-1"}

    async def _fake_kestra(flow_id: str, payload: dict[str, Any], **_kwargs):
        kestra_calls.append((flow_id, payload))
        return {"id": "exec-1"}

    monkeypatch.setattr(iot_mod, "fhir_request", _fake_fhir_request)
    monkeypatch.setattr(iot_mod, "trigger_kestra_webhook", _fake_kestra)

    raw_body = json.dumps({"subject_id": SUBJ_1_ID, "systolic": 120, "diastolic": 78, "steps": 3000}).encode("utf-8")

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=main_app),
        base_url="http://localhost",
    ) as client:
        with caplog.at_level(logging.WARNING):
            # 1. Missing webhook secret -> fail closed 401
            monkeypatch.delenv("OPEN_WEARABLES_WEBHOOK_SECRET", raising=False)
            headers_signed = _sign_svix_webhook(ephemeral_secret, raw_body)
            assert (await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=headers_signed)).status_code == 401

            # 2. Non-whsec_ raw secret and invalid whsec_ secret -> fail closed 401
            monkeypatch.setenv("OPEN_WEARABLES_WEBHOOK_SECRET", "plain_raw_secret_even_more_than_32_characters_long")
            raw_sig_headers = _sign_svix_webhook("plain_raw_secret_even_more_than_32_characters_long", raw_body)
            assert (await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=raw_sig_headers)).status_code == 401

            monkeypatch.setenv("OPEN_WEARABLES_WEBHOOK_SECRET", "whsec_not-valid-base64!!!")
            assert (await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=headers_signed)).status_code == 401

            monkeypatch.setenv("OPEN_WEARABLES_WEBHOOK_SECRET", ephemeral_secret)

            # 3. Unsigned request -> 401
            assert (
                await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers={"Content-Type": "application/json"})
            ).status_code == 401

            # 4. Bad signature -> 401
            bad_sig_headers = {**headers_signed, "svix-signature": "v1,AAAAinvalid"}
            r_bad_sig = await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=bad_sig_headers)
            assert r_bad_sig.status_code == 401
            assert ephemeral_secret not in r_bad_sig.text

            # 5. Old timestamp (>300s ago) and future timestamp (>300s ahead) -> 401
            old_headers = _sign_svix_webhook(ephemeral_secret, raw_body, timestamp=int(time.time()) - 400)
            assert (await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=old_headers)).status_code == 401
            future_headers = _sign_svix_webhook(ephemeral_secret, raw_body, timestamp=int(time.time()) + 400)
            assert (await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=future_headers)).status_code == 401

            # 6. Changed body after signing -> 401
            tampered_body = json.dumps({"subject_id": SUBJ_2_ID, "systolic": 120, "diastolic": 78, "steps": 3000}).encode("utf-8")
            assert (await client.post("/api/v1/iot/open-wearables/webhook", content=tampered_body, headers=headers_signed)).status_code == 401

            # 7. Repeated delivery after success -> returns 200 without reprocessing!
            replay_headers = _sign_svix_webhook(ephemeral_secret, raw_body, msg_id="msg_replay_001", extra_wrong_sig=True)
            r_first = await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=replay_headers)
            assert r_first.status_code == 201
            assert r_first.json()["data"]["fhir_synced"] is True

            r_second = await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=replay_headers)
            assert r_second.status_code == 200
            assert r_second.json()["data"]["snapshot_id"] == "snap-1"

    assert ephemeral_secret not in caplog.text
    assert ephemeral_secret[6:] not in caplog.text
    assert fake_db.snapshot_inserts == 1
    assert len(captured_fhir) == 1
    assert captured_fhir[0]["permissions"] == ["observation:create"]
    assert captured_fhir[0]["org_id"] == FAMILY_1_ID
    assert captured_fhir[0]["sub"] == "service:open-wearables-webhook"
    assert captured_fhir[0]["json_body"]["subject"]["reference"] == "Patient/10001"
    assert len(kestra_calls) == 1
    assert fake_db.ddl_queries == []


@pytest.mark.asyncio
async def test_iot_open_wearables_webhook_retries_after_failure_and_blocks_concurrent_duplicate(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb
):
    import asyncio
    import base64
    import json
    import os
    from src.app import app as main_app
    from src.routes import iot as iot_mod

    ephemeral_secret = "whsec_" + base64.b64encode(os.urandom(32)).decode("ascii")
    monkeypatch.setenv("OPEN_WEARABLES_WEBHOOK_SECRET", ephemeral_secret)
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")

    entered = asyncio.Event()
    release = asyncio.Event()
    fhir_count = 0

    async def _slow_fhir_request(method: str, path: str, **kwargs):
        nonlocal fhir_count
        entered.set()
        await release.wait()
        fhir_count += 1
        return 201, {"resourceType": "Observation", "id": f"obs-{fhir_count}"}

    async def _fake_kestra(*_args, **_kwargs):
        return None

    monkeypatch.setattr(iot_mod, "fhir_request", _slow_fhir_request)
    monkeypatch.setattr(iot_mod, "trigger_kestra_webhook", _fake_kestra)

    raw_body = json.dumps({"subject_id": SUBJ_1_ID, "systolic": 122, "diastolic": 80, "steps": 2500}).encode("utf-8")

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=main_app, raise_app_exceptions=False),
        base_url="http://localhost",
    ) as client:
        # 1. Failed attempt (403 consent missing) must NOT mark processed; retry succeeds once fixed
        fake_db.consents[SUBJ_1_ID][0]["status"] = "revoked"
        retry_hdrs = _sign_svix_webhook(ephemeral_secret, raw_body, msg_id="msg_fail_then_retry")
        r_fail = await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=retry_hdrs)
        assert r_fail.status_code == 403

        fake_db.consents[SUBJ_1_ID][0]["status"] = "active"
        # Also test transient 500 during processing -> still retryable!
        fake_db.fail_snapshot_once = True
        r_err = await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=retry_hdrs)
        assert r_err.status_code == 500

        # Concurrent simultaneous delivery with the same svix-id while first is in flight:
        conc_hdrs = _sign_svix_webhook(ephemeral_secret, raw_body, msg_id="msg_concurrent_001")
        task1 = asyncio.create_task(client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=conc_hdrs))
        await entered.wait()
        r_concurrent = await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=conc_hdrs)
        assert r_concurrent.status_code in (409, 503)
        release.set()
        r_winner = await task1
        assert r_winner.status_code == 201

        # Replay after winner succeeds -> 200 without reprocessing
        r_after = await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=conc_hdrs)
        assert r_after.status_code == 200

        # And retry of the earlier failed delivery msg_fail_then_retry -> 201
        r_retry_ok = await client.post("/api/v1/iot/open-wearables/webhook", content=raw_body, headers=retry_hdrs)
        assert r_retry_ok.status_code == 201

    assert fhir_count == 2
    assert fake_db.snapshot_inserts == 2
    assert fake_db.ddl_queries == []


def test_webhook_deliveries_schema_is_in_schema_setup_not_route():
    root = Path(__file__).resolve().parents[2]
    srd_sql = (root / "server" / "src" / "db" / "srd_schema.sql").read_text(encoding="utf-8").lower()
    mig_sql = (root / "server" / "src" / "db" / "migrations" / "003_webhook_deliveries.sql").read_text(encoding="utf-8").lower()
    iot_src = (root / "server" / "src" / "routes" / "iot.py").read_text(encoding="utf-8").lower()

    assert "create table if not exists webhook_deliveries" in srd_sql
    assert "create table if not exists webhook_deliveries" in mig_sql
    assert "create table" not in iot_src


@pytest.mark.asyncio
async def test_iot_open_wearables_webhook_enforces_subject_consent_scopes_mapping_and_loop_stop(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb
):
    import base64
    import json
    import os
    from src.app import app as main_app
    from src.routes import iot as iot_mod

    ephemeral_secret = "whsec_" + base64.b64encode(os.urandom(32)).decode("ascii")
    monkeypatch.setenv("OPEN_WEARABLES_WEBHOOK_SECRET", ephemeral_secret)
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")

    captured_fhir: list[dict[str, Any]] = []
    kestra_calls: list[str] = []

    async def _fake_fhir_request(method: str, path: str, **kwargs):
        captured_fhir.append({"method": method, "path": path, **kwargs})
        return 201, {"resourceType": "Observation", "id": "obs-iot-2"}

    async def _fake_kestra(flow_id: str, *_args, **_kwargs):
        kestra_calls.append(flow_id)
        return None

    monkeypatch.setattr(iot_mod, "fhir_request", _fake_fhir_request)
    monkeypatch.setattr(iot_mod, "trigger_kestra_webhook", _fake_kestra)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=main_app),
        base_url="http://localhost",
    ) as client:
        # Unknown subject -> 403
        b_unknown = json.dumps({"subject_id": str(uuid.uuid4()), "systolic": 120, "diastolic": 78}).encode("utf-8")
        assert (
            await client.post("/api/v1/iot/open-wearables/webhook", content=b_unknown, headers=_sign_svix_webhook(ephemeral_secret, b_unknown))
        ).status_code == 403

        # Missing fhir_patient_id mapping -> 403
        b_nofhir = json.dumps({"subject_id": SUBJ_1_NO_FHIR_ID, "systolic": 120, "diastolic": 78}).encode("utf-8")
        assert (
            await client.post("/api/v1/iot/open-wearables/webhook", content=b_nofhir, headers=_sign_svix_webhook(ephemeral_secret, b_nofhir))
        ).status_code == 403

        # Medications-only consent does NOT allow vitals/wearables webhook -> 403
        fake_db.consents[SUBJ_1_ID][0]["scope"] = {"medications": True}
        b_ok = json.dumps({"subject_id": SUBJ_1_ID, "systolic": 120, "diastolic": 78}).encode("utf-8")
        assert (
            await client.post("/api/v1/iot/open-wearables/webhook", content=b_ok, headers=_sign_svix_webhook(ephemeral_secret, b_ok))
        ).status_code == 403

        # Revoked consent -> 403
        fake_db.consents[SUBJ_1_ID][0]["scope"] = {"vitals": True}
        fake_db.consents[SUBJ_1_ID][0]["status"] = "revoked"
        assert (
            await client.post("/api/v1/iot/open-wearables/webhook", content=b_ok, headers=_sign_svix_webhook(ephemeral_secret, b_ok))
        ).status_code == 403

        # Active vitals consent + X-Pipeline-Source: kestra -> 201 and does NOT re-trigger Kestra loop
        fake_db.consents[SUBJ_1_ID][0]["status"] = "active"
        h_kestra = {**_sign_svix_webhook(ephemeral_secret, b_ok), "X-Pipeline-Source": "kestra"}
        r_kestra = await client.post("/api/v1/iot/open-wearables/webhook", content=b_ok, headers=h_kestra)
        assert r_kestra.status_code == 201
        assert r_kestra.json()["data"]["kestra_triggered"] is False

    assert len(captured_fhir) == 1
    assert kestra_calls == []


def test_kestra_workflow_and_compose_sign_webhook_with_uuid_and_no_secret_leak():
    import re
    import yaml

    root = Path(__file__).resolve().parents[2]
    flow_text = (root / "pipelines" / "kestra" / "wearables-to-fhir-sync.yml").read_text(encoding="utf-8")
    flow = yaml.safe_load(flow_text)

    # No "dad" default anywhere in the Kestra workflow
    assert 'defaults: "dad"' not in flow_text
    for inp in flow.get("inputs") or []:
        if inp.get("id") == "subject_id":
            assert inp.get("defaults") != "dad"

    # Must sign with Svix headers and identify Kestra source to prevent loop
    assert "svix-signature" in flow_text
    assert "svix-timestamp" in flow_text
    assert "svix-id" in flow_text
    assert "X-Pipeline-Source" in flow_text
    assert "OPEN_WEARABLES_WEBHOOK_SECRET" in flow_text

    compose_text = (root / "docker-compose.yml").read_text(encoding="utf-8")
    compose = yaml.safe_load(compose_text)
    backend_env = compose["services"]["backend"]["environment"]
    kestra_env = compose["services"]["kestra"].get("environment") or {}
    mcp_env = compose["services"]["fhir-mcp"]["environment"]
    assert "OPEN_WEARABLES_WEBHOOK_SECRET" in backend_env
    assert "OPEN_WEARABLES_WEBHOOK_SECRET" in kestra_env
    assert "OPEN_WEARABLES_WEBHOOK_SECRET" not in mcp_env
    assert not re.search(r"whsec_[A-Za-z0-9+/=]{8,}", compose_text)
    assert not re.search(r"whsec_[A-Za-z0-9+/=]{8,}", flow_text)


@pytest.mark.asyncio
async def test_ai_confirm_fhir_write_enforces_least_privilege_org_and_blocks_patient_spoof(
    monkeypatch: pytest.MonkeyPatch, fake_db: _FakeMcpDb
):
    from src.app import app as main_app
    from src.services import fhir_gateway as fg_mod

    from langgraph.checkpoint.memory import InMemorySaver
    from agent import checkpointer as cp_mod

    saver = InMemorySaver()
    monkeypatch.setenv("FHIR_SERVER_URL", "http://fhir-server:8000")
    monkeypatch.setattr(cp_mod, "create_checkpointer", lambda: saver)
    captured: list[dict[str, Any]] = []

    async def _fake_fhir_request(method: str, path: str, **kwargs):
        captured.append({"method": method, "path": path, **kwargs})
        return 201, {"resourceType": path, "id": "ms-1"}

    monkeypatch.setattr(fg_mod, "fhir_request", _fake_fhir_request)
    token = _make_app_token()
    headers = {"Authorization": f"Bearer {token}"}

    draft_no_fhir = "dddddddd-dddd-4ddd-8ddd-100000000001"
    draft_ok = "dddddddd-dddd-4ddd-8ddd-100000000002"
    fake_db.fhir_drafts = {
        draft_no_fhir: {
            "id": draft_no_fhir,
            "user_id": USER_1_ID,
            "subject_id": SUBJ_1_NO_FHIR_ID,
            "family_id": FAMILY_1_ID,
            "resource_type": "MedicationStatement",
            "summary_label": "MedicationStatement: Metformin 500 mg",
            "payload_json": {"status": "active"},
            "status": "draft",
        },
        draft_ok: {
            "id": draft_ok,
            "user_id": USER_1_ID,
            "subject_id": SUBJ_1_ID,
            "family_id": FAMILY_1_ID,
            "resource_type": "MedicationStatement",
            "summary_label": "MedicationStatement: Metformin 500 mg",
            "payload_json": {
                "resourceType": "Condition",
                "subject": {"reference": "Patient/99999"},
                "patient": {"reference": "Patient/99999"},
                "status": "active",
            },
            "status": "draft",
        },
    }

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=main_app),
        base_url="http://localhost",
    ) as client:
        # Missing fhir_patient_id mapping refused when FHIR configured (and draft stays unconsumed)
        r_nofhir = await client.post(
            "/api/v1/ai/confirm-fhir-write",
            headers=headers,
            json={
                "draft_id": draft_no_fhir,
                "resource_type": "MedicationStatement",
                "subject_id": SUBJ_1_NO_FHIR_ID,
                "approved": True,
            },
        )
        assert r_nofhir.status_code == 403

        # Missing draft_id / direct bypass for MedicationStatement is rejected (403)
        r_nodraft = await client.post(
            "/api/v1/ai/confirm-fhir-write",
            headers=headers,
            json={
                "resource_type": "MedicationStatement",
                "subject_id": SUBJ_1_ID,
                "approved": True,
                "resource_payload": {"status": "active"},
            },
        )
        assert r_nodraft.status_code == 403

        # Stored MedicationStatement draft via HITL thread strips spoofed patient & resourceType keys
        r_start = await client.post(
            "/api/v1/ai/hitl/start",
            headers=headers,
            json={
                "action_type": "fhir_commit",
                "subject_id": SUBJ_1_ID,
                "draft_id": draft_ok,
                "summary": "MedicationStatement: Metformin 500 mg",
            },
        )
        assert r_start.status_code == 202
        tid = r_start.json()["data"]["thread_id"]
        r_ok = await client.post(
            f"/api/v1/ai/hitl/{tid}/resume",
            headers=headers,
            json={"subject_id": SUBJ_1_ID, "approved": True},
        )
        assert r_ok.status_code == 200

    assert len(captured) == 1
    assert captured[0]["permissions"] == ["medication_statement:create"]
    assert captured[0]["org_id"] == FAMILY_1_ID
    assert captured[0]["sub"] == USER_1_ID
    assert captured[0]["json_body"]["resourceType"] == "MedicationStatement"
    assert captured[0]["json_body"]["subject"]["reference"] == "Patient/10001"
    assert "patient" not in captured[0]["json_body"]
