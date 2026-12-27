"""Pytest configuration, fixtures, DB isolation, persona tokens, clock control, and external mocks."""

from __future__ import annotations

import asyncio
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from datetime import datetime, timedelta, timezone  # noqa: E402
import hashlib  # noqa: E402
import hmac  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
from pathlib import Path  # noqa: E402
import time  # noqa: E402
from typing import Any, AsyncGenerator, Callable, Optional  # noqa: E402
import urllib.request  # noqa: E402
import uuid  # noqa: E402

import httpx
import psycopg
from psycopg.rows import dict_row
import pytest

# Ensure `server/` and repo root (`agent/`) are importable
_SERVER_DIR = Path(__file__).resolve().parent.parent
_REPO_ROOT = _SERVER_DIR.parent
for _p in (str(_SERVER_DIR), str(_REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from src.app import create_app  # noqa: E402
from src.db import pool as pool_mod  # noqa: E402
from src.db.in_memory_db import QueryResult  # noqa: E402
from src.routes import auth as auth_mod  # noqa: E402
from src.routes import care as care_mod  # noqa: E402
from src.routes import documents as documents_mod  # noqa: E402
from src.routes import fhir as fhir_mod  # noqa: E402

# ---------------------------------------------------------------------------
# Fake test personas (NO real data, NO secrets)
# ---------------------------------------------------------------------------
FAMILY_A_ID = "33333333-3333-4333-8333-333333333333"
FAMILY_B_ID = "99999999-9999-4999-8999-999999999999"

DAD_SUBJECT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
MOM_SUBJECT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2"
FAMILY_B_SUBJECT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"

PERSONAS: dict[str, dict[str, Any]] = {
    "anjali": {
        "id": "11111111-1111-4111-8111-111111111111",
        "name": "Anjali Sharma",
        "email": "anjali@kinguardian.com",
        "phone": "447123456789",
        "role": "coordinator",
        "city": "London",
        "country": "United Kingdom",
        "timezone": "Europe/London",
        "family_id": FAMILY_A_ID,
    },
    "ramesh": {
        "id": "22222222-2222-4222-8222-222222222222",
        "name": "Ramesh Sharma",
        "email": "ramesh@kinguardian.com",
        "phone": "919270756299",
        "role": "parent",
        "city": "Chennai",
        "country": "India",
        "timezone": "Asia/Kolkata",
        "family_id": FAMILY_A_ID,
    },
    "lakshmi": {
        "id": "44444444-4444-4444-8444-444444444444",
        "name": "Lakshmi Sharma",
        "email": "lakshmi@kinguardian.com",
        "phone": "919840011223",
        "role": "parent",
        "city": "Chennai",
        "country": "India",
        "timezone": "Asia/Kolkata",
        "family_id": FAMILY_A_ID,
    },
    "rahul": {
        "id": "55555555-5555-4555-8555-555555555555",
        "name": "Rahul Sharma",
        "email": "rahul@kinguardian.com",
        "phone": "971501234567",
        "role": "coordinator",
        "city": "Dubai",
        "country": "UAE",
        "timezone": "Asia/Dubai",
        "family_id": FAMILY_A_ID,
    },
    "priya": {
        "id": "66666666-6666-4666-8666-666666666666",
        "name": "Priya",
        "email": "priya.care@kinguardian.com",
        "phone": "919880055443",
        "role": "caregiver",
        "city": "Bengaluru",
        "country": "India",
        "timezone": "Asia/Kolkata",
        "family_id": FAMILY_A_ID,
    },
    "vikram_b": {
        "id": "77777777-7777-4777-8777-777777777777",
        "name": "Vikram Nair",
        "email": "vikram@familyb.test",
        "phone": "447900112233",
        "role": "coordinator",
        "city": "London",
        "country": "United Kingdom",
        "timezone": "Europe/London",
        "family_id": FAMILY_B_ID,
    },
}


# ---------------------------------------------------------------------------
# Guard Pool (prevents EVER touching dev DB when TEST_DATABASE_URL is unset)
# ---------------------------------------------------------------------------
class _DisabledTestPool:
    """Sentinel pool installed when TEST_DATABASE_URL is unset or unreachable."""

    def __init__(self, reason: str) -> None:
        self.reason = reason

    async def query(self, _text: str, _params: Optional[list[Any]] = None) -> QueryResult:
        raise RuntimeError(self.reason)


class _TestPostgresPool:
    """Isolated async pool bound strictly to TEST_DATABASE_URL."""

    def __init__(self, dsn: str) -> None:
        self._dsn = dsn

    async def query(self, text: str, params: Optional[list[Any]] = None) -> QueryResult:
        async with await psycopg.AsyncConnection.connect(
            self._dsn, row_factory=dict_row, autocommit=True
        ) as conn:
            async with conn.cursor() as cur:
                await cur.execute(text, params or [])
                rows = await cur.fetchall() if cur.description else []
                return QueryResult(rows=list(rows), row_count=cur.rowcount or len(rows))


def _get_test_db_url() -> str:
    return os.getenv("TEST_DATABASE_URL", "").strip()


async def _init_test_schema(dsn: str) -> None:
    """Apply migrations/*.sql + srd_schema.sql once per test session (no missing-table creation)."""
    migrations_dir = _SERVER_DIR / "src" / "db" / "migrations"
    srd_schema_path = _SERVER_DIR / "src" / "db" / "srd_schema.sql"

    async with await psycopg.AsyncConnection.connect(dsn, row_factory=dict_row) as conn:
        async with conn.transaction():
            await conn.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    id SERIAL PRIMARY KEY,
                    name VARCHAR(255) NOT NULL UNIQUE,
                    applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                """
            )
            cur = await conn.execute("SELECT name FROM schema_migrations;")
            applied = {r["name"] for r in await cur.fetchall()}

            for sql_file in sorted(migrations_dir.glob("*.sql")):
                if sql_file.name not in applied:
                    await conn.execute(sql_file.read_text(encoding="utf-8"))
                    await conn.execute(
                        "INSERT INTO schema_migrations (name) VALUES (%s) ON CONFLICT (name) DO NOTHING;",
                        [sql_file.name],
                    )

            if srd_schema_path.exists():
                await conn.execute(srd_schema_path.read_text(encoding="utf-8"))


async def _truncate_all_tables(dsn: str) -> None:
    """Truncate all user/domain tables between tests while preserving schema_migrations."""
    async with await psycopg.AsyncConnection.connect(dsn, row_factory=dict_row, autocommit=True) as conn:
        cur = await conn.execute(
            """
            SELECT tablename
            FROM pg_tables
            WHERE schemaname = 'public'
              AND tablename != 'schema_migrations';
            """
        )
        tables = [r["tablename"] for r in await cur.fetchall()]
        if tables:
            quoted = ", ".join(f'"{t}"' for t in tables)
            await conn.execute(f"TRUNCATE TABLE {quoted} RESTART IDENTITY CASCADE;")


@pytest.fixture(scope="session", autouse=True)
def _block_dev_db_by_default() -> None:
    """Ensure InMemoryDb and dev DATABASE_URL are never used silently."""
    pool_mod.disable_in_memory_fallback()
    pool_mod.set_pool(
        _DisabledTestPool("Direct DB access outside the `db` fixture is blocked.")
    )


@pytest.fixture(scope="session")
def test_db_status() -> dict[str, Any]:
    """Check TEST_DATABASE_URL once per session and initialize schema if reachable."""
    dsn = _get_test_db_url()
    if not dsn:
        return {
            "available": False,
            "dsn": "",
            "reason": "TEST_DATABASE_URL is not set; skipping PostgreSQL test (never touching dev DB).",
        }
    try:
        asyncio.run(_init_test_schema(dsn))
        return {"available": True, "dsn": dsn, "reason": ""}
    except Exception as exc:
        reason = f"TEST_DATABASE_URL unreachable ({exc}); skipping PostgreSQL test."
        pool_mod.set_pool(_DisabledTestPool(reason))
        return {"available": False, "dsn": dsn, "reason": reason}


@pytest.fixture
async def db(test_db_status: dict[str, Any]) -> AsyncGenerator[_TestPostgresPool, None]:
    """Provide a fresh, truncated TEST_DATABASE_URL Postgres pool per test."""
    if not test_db_status["available"]:
        pytest.skip(test_db_status["reason"])

    dsn = test_db_status["dsn"]
    pool_mod.disable_in_memory_fallback()
    auth_mod._REVOKED_JTIS.clear()
    auth_mod._USER_SESSION_VERSIONS.clear()
    auth_mod._AUTH_TABLES_READY = False
    care_mod._MEMBERSHIPS_READY = False

    await _truncate_all_tables(dsn)
    test_pool = _TestPostgresPool(dsn)
    pool_mod.set_pool(test_pool)
    try:
        yield test_pool
    finally:
        await _truncate_all_tables(dsn)
        pool_mod.disable_in_memory_fallback()
        pool_mod.set_pool(_DisabledTestPool("Test DB pool cleaned up outside test."))


@pytest.fixture
def app():
    """FastAPI application instance via create_app()."""
    return create_app()


@pytest.fixture
async def client(app) -> AsyncGenerator[httpx.AsyncClient, None]:
    """Async HTTPX client bound to FastAPI ASGI app."""
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


# ---------------------------------------------------------------------------
# Token factory & Clock control
# ---------------------------------------------------------------------------
def _encode_custom_jwt(payload: dict[str, Any]) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    h_b64 = auth_mod._b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = auth_mod._b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(auth_mod._JWT_SECRET, signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{auth_mod._b64url_encode(sig)}"


@pytest.fixture
def make_token() -> Callable[..., str]:
    """Mint test JWTs for any fake persona (valid, expired, or revoked)."""

    def _factory(
        persona: str = "anjali",
        *,
        expired: bool = False,
        revoked: bool = False,
        sv: int = 1,
        family_id: Optional[str] = None,
        memberships: Optional[list[dict[str, Any]]] = None,
        extra_claims: Optional[dict[str, Any]] = None,
    ) -> str:
        p = PERSONAS[persona]
        fam_id = family_id or p["family_id"]
        mems = (
            memberships
            if memberships is not None
            else [{"organization_id": fam_id, "family_id": fam_id, "role": p["role"], "status": "active"}]
        )
        now = int(time.time())
        jti = str(uuid.uuid4())
        payload: dict[str, Any] = {
            "sub": p["id"],
            "email": p["email"],
            "name": p["name"],
            "role": p["role"],
            "sv": sv,
            "memberships": mems,
            "jti": jti,
            "iat": now - 7200 if expired else now,
            "exp": now - 3600 if expired else now + 86400,
        }
        if extra_claims:
            payload.update(extra_claims)
        token = _encode_custom_jwt(payload)
        if revoked:
            auth_mod._REVOKED_JTIS.add(jti)
        return token

    return _factory


class _ClockController:
    """Freezegun-style deterministic clock control for route modules."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self._monkeypatch = monkeypatch
        self._frozen_dt: Optional[datetime] = None

    def freeze(self, iso_ts: str = "2026-12-10T10:00:00+00:00") -> datetime:
        dt = datetime.fromisoformat(iso_ts)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        self._frozen_dt = dt
        self._apply()
        return dt

    def advance(self, **timedelta_kwargs: Any) -> datetime:
        if self._frozen_dt is None:
            self.freeze()
        assert self._frozen_dt is not None
        self._frozen_dt = self._frozen_dt + timedelta(**timedelta_kwargs)
        self._apply()
        return self._frozen_dt

    def now(self) -> datetime:
        return self._frozen_dt or datetime.now(timezone.utc)

    def _apply(self) -> None:
        frozen = self._frozen_dt
        assert frozen is not None

        class _FrozenDatetime(datetime):
            @classmethod
            def now(cls, tz: Any = None) -> datetime:
                if tz is None:
                    return frozen.replace(tzinfo=None)
                return frozen.astimezone(tz)

        for mod in (auth_mod, care_mod, documents_mod, fhir_mod):
            if hasattr(mod, "datetime"):
                self._monkeypatch.setattr(mod, "datetime", _FrozenDatetime)
        self._monkeypatch.setattr(time, "time", lambda: frozen.timestamp())


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> _ClockController:
    """Deterministic clock controller fixture."""
    return _ClockController(monkeypatch)


# ---------------------------------------------------------------------------
# External service mocks (zero network enforced)
# ---------------------------------------------------------------------------
class _ExternalMocks:
    def __init__(self) -> None:
        self.ai_available: bool = True
        self.ai_calls: list[dict[str, Any]] = []
        self.bezs_iam_sessions: dict[str, dict[str, Any]] = {}
        self.wearable_available: bool = True
        self.notifications_sent: list[dict[str, Any]] = []
        self.filenest_calls: list[dict[str, Any]] = []


@pytest.fixture(autouse=True)
def mock_externals(monkeypatch: pytest.MonkeyPatch) -> _ExternalMocks:
    """Block all outbound network calls and mock Gemini, Sarvam, bezs-iam, FHIR, FileNest, Wearables."""
    state = _ExternalMocks()

    # Block raw urllib network calls
    def _blocked_urlopen(*_args: Any, **_kwargs: Any) -> Any:
        raise RuntimeError("External network access forbidden in offline test suite.")

    monkeypatch.setattr(urllib.request, "urlopen", _blocked_urlopen)

    # Block external httpx calls while allowing testserver ASGI calls
    orig_async_request = httpx.AsyncClient.request

    async def _guarded_httpx_request(self: httpx.AsyncClient, method: str, url: Any, *args: Any, **kwargs: Any) -> httpx.Response:
        url_str = str(url)
        if url_str.startswith("http://testserver") or url_str.startswith("/"):
            return await orig_async_request(self, method, url, *args, **kwargs)
        raise RuntimeError(f"Outbound HTTP call blocked in offline test: {method} {url_str}")

    monkeypatch.setattr(httpx.AsyncClient, "request", _guarded_httpx_request)

    # Mock AI providers + Orchestrator
    try:
        from agent.providers import gemini_provider, sarvam_provider
        from agent import orchestrator as orch_mod
        from src.routes import ai as ai_mod

        monkeypatch.setattr(
            gemini_provider,
            "call_gemini_sync",
            lambda q, p_name, bp, role="general", lang="en-IN", **_kw: (
                (f"Mocked Gemini answer for {p_name} (BP {bp}).", "gemini-mock")
                if state.ai_available
                else None
            ),
        )
        monkeypatch.setattr(
            sarvam_provider,
            "call_sarvam_sync",
            lambda q, p_name, bp, role="general", lang="en-IN", **_kw: (
                (f"Mocked Sarvam answer for {p_name} ({lang}).", "sarvam-mock")
                if state.ai_available
                else None
            ),
        )

        async def _mock_orchestrator_run(**kwargs: Any) -> Optional[dict[str, Any]]:
            state.ai_calls.append(kwargs)
            if not state.ai_available:
                return None
            p_name = kwargs.get("patient_name", "Parent")
            bp = kwargs.get("current_bp", "120/80")
            return {
                "answer": f"Mocked clinical summary for {p_name} (latest BP: {bp}).",
                "citations": [f"{p_name} Care Context", "Mocked Clinical Orchestrator"],
                "suggestedFollowUps": [f"Check {p_name}'s medications"],
            }

        monkeypatch.setattr(orch_mod.ClinicalAgentOrchestrator, "run", staticmethod(_mock_orchestrator_run))
        monkeypatch.setattr(ai_mod.ClinicalAgentOrchestrator, "run", staticmethod(_mock_orchestrator_run))
    except Exception:
        pass

    return state


# ---------------------------------------------------------------------------
# Seeded multi-family dataset fixture
# ---------------------------------------------------------------------------
@pytest.fixture
async def seeded_family(db: _TestPostgresPool) -> dict[str, Any]:
    """Seed fake Family A (Anjali, Ramesh, Lakshmi, Rahul, Priya) and Family B (Vikram, Meera)."""
    # Users
    for key, p in PERSONAS.items():
        await db.query(
            """
            INSERT INTO users (id, name, email, phone, role, city, country, timezone, medical_conditions, allergies)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id) DO NOTHING;
            """,
            [
                p["id"],
                p["name"],
                p["email"],
                p["phone"],
                p["role"],
                p["city"],
                p["country"],
                p["timezone"],
                json.dumps(["Hypertension", "Type 2 Diabetes"] if key == "ramesh" else []),
                json.dumps(["Penicillin"] if key == "ramesh" else []),
            ],
        )

    # Families
    await db.query(
        """
        INSERT INTO families (id, name, primary_coordinator_profile_id)
        VALUES (%s, 'Sharma Family Care Circle', %s),
               (%s, 'Nair Family B Circle', %s)
        ON CONFLICT (id) DO NOTHING;
        """,
        [FAMILY_A_ID, PERSONAS["anjali"]["id"], FAMILY_B_ID, PERSONAS["vikram_b"]["id"]],
    )

    # Care subjects: Dad (Ramesh), Mom (Lakshmi) in Family A; Meera in Family B
    await db.query(
        """
        INSERT INTO care_subjects (id, family_id, name, relationship, age, city, country, timezone, phone, fhir_patient_id)
        VALUES
            (%s, %s, 'Ramesh Sharma', 'Father', 72, 'Chennai', 'India', 'Asia/Kolkata', '919270756299', 'fhir-ramesh-001'),
            (%s, %s, 'Lakshmi Sharma', 'Mother', 68, 'Chennai', 'India', 'Asia/Kolkata', '919840011223', 'fhir-lakshmi-002'),
            (%s, %s, 'Meera Nair', 'Mother', 70, 'Kochi', 'India', 'Asia/Kolkata', '919800000001', 'fhir-meera-999')
        ON CONFLICT (id) DO NOTHING;
        """,
        [
            DAD_SUBJECT_ID, FAMILY_A_ID,
            MOM_SUBJECT_ID, FAMILY_A_ID,
            FAMILY_B_SUBJECT_ID, FAMILY_B_ID,
        ],
    )

    # Active consent for Dad -> Anjali (full_care); NO consent for Mom yet
    consent_res = await db.query(
        """
        INSERT INTO consents (subject_id, grantor_user_id, grantee_user_id, scope, status)
        VALUES (%s, %s, %s, 'full_care', 'active')
        RETURNING *;
        """,
        [DAD_SUBJECT_ID, PERSONAS["ramesh"]["id"], PERSONAS["anjali"]["id"]],
    )
    dad_consent = consent_res.rows[0]

    # Emergency contact for Ramesh
    await db.query(
        """
        INSERT INTO emergency_contacts (user_id, name, relationship, phone, email, is_primary, priority)
        VALUES (%s, 'Priya', 'Family Caregiver', '+91 98800 55443', 'priya.care@kinguardian.com', TRUE, 1);
        """,
        [PERSONAS["ramesh"]["id"]],
    )

    return {
        "family_a_id": FAMILY_A_ID,
        "family_b_id": FAMILY_B_ID,
        "dad_subject_id": DAD_SUBJECT_ID,
        "mom_subject_id": MOM_SUBJECT_ID,
        "family_b_subject_id": FAMILY_B_SUBJECT_ID,
        "dad_consent_id": str(dad_consent["id"]),
        "personas": PERSONAS,
    }
