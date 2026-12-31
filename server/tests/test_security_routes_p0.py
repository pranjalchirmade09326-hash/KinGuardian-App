"""P0 Route Authentication Security Tests — explicit PUBLIC_ROUTES allowlist & failures grouped by BUG ID."""

from __future__ import annotations

from fastapi.routing import APIRoute
import pytest

from src.app import create_app

_DUMMY_UUID = "11111111-1111-4111-8111-111111111111"

# Explicit allowlist of intentionally public routes (excluded from 401 enforcement) with rationale.
PUBLIC_ROUTES: dict[tuple[str, str], str] = {
    # Health probes
    ("GET", "/health"): "Liveness probe for container/load-balancer health checks",
    ("GET", "/health/ready"): "Readiness probe checking database connectivity",
    ("GET", "/api/v1/whatsapp/health"): "WhatsApp adapter liveness/configuration probe",
    ("GET", "/whatsapp/health"): "WhatsApp adapter liveness probe (compat prefix)",
    # Public auth entrypoints
    ("POST", "/api/v1/auth/sign-in"): "Credential sign-in endpoint that issues session JWTs",
    ("POST", "/api/v1/auth/sign-up"): "Account registration endpoint that creates a user and issues JWT",
    ("POST", "/api/v1/auth/revoke"): "Idempotent logout/revocation endpoint accepting optional Bearer token",
    # WhatsApp webhook verification handshake (Meta Cloud API GET challenge)
    ("GET", "/api/v1/whatsapp/webhook"): "Meta WhatsApp Cloud API hub.challenge webhook verification",
    ("GET", "/whatsapp/webhook"): "Meta WhatsApp Cloud API webhook verification (compat prefix)",
    ("GET", "/webhook"): "Meta WhatsApp Cloud API webhook verification (root compat)",
    ("GET", "/api/webhook"): "Meta WhatsApp Cloud API webhook verification (api compat)",
    # FHIR capability discovery
    ("GET", "/api/v1/fhir/metadata"): "Public HL7 FHIR R4 CapabilityStatement discovery endpoint",
}

# Routes with Depends(require_authenticated_session) or early auth check — MUST return 401 JSON {detail, code}
_ENFORCED_401_ROUTES: set[tuple[str, str]] = {
    ("POST", "/api/v1/auth/revoke-all"),
    ("GET", "/api/v1/auth/home"),
    ("GET", "/api/v1/auth/coordinator-only"),
    ("GET", "/api/v1/auth/families/{family_id}/verify"),
    ("POST", "/api/v1/families/join-by-code"),
    ("GET", "/api/v1/families/{family_id}/dashboard"),
    ("GET", "/api/v1/families/{family_id}/home"),
    ("PUT", "/api/v1/subjects/{subject_id}/medications/definition"),
    ("POST", "/api/v1/subjects/{subject_id}/medications/definition"),
    ("GET", "/api/v1/fhir/Patient/{subject_id}"),
    ("POST", "/api/v1/ai/ask"),
    ("POST", "/api/v1/ai/a2ui/stream"),
    ("POST", "/api/v1/ai/appointment-prep"),
    ("POST", "/api/v1/ai/confirm-fhir-write"),
    ("POST", "/api/v1/ai/execute-action"),
    ("POST", "/api/v1/ai/extract-document"),
    ("POST", "/api/v1/ai/hitl/start"),
    ("GET", "/api/v1/ai/hitl/{thread_id}"),
    ("POST", "/api/v1/ai/hitl/{thread_id}/resume"),
    ("GET", "/api/v1/ai/conversations"),
    ("GET", "/api/v1/ai/conversations/{conversation_id}"),
    ("POST", "/api/v1/ai/stt"),
    ("POST", "/api/v1/iot/open-wearables/webhook"),
}

# Routes checking auth manually inside handler AFTER Pydantic/DB steps (missing Depends(require_authenticated_session))
_HANDLER_ORDER_AUTH_ROUTES: set[tuple[str, str]] = {
    ("GET", "/api/v1/documents/references/{doc_id}/open"),
    ("GET", "/api/v1/fhir/Observation"),
    ("POST", "/api/v1/fhir/Observation"),
    ("GET", "/api/v1/fhir/MedicationRequest"),
    ("POST", "/api/v1/fhir/MedicationRequest"),
    ("GET", "/api/v1/fhir/Appointment"),
    ("GET", "/api/v1/fhir/Condition"),
    ("GET", "/api/v1/fhir/DiagnosticReport"),
    ("GET", "/api/v1/fhir/AllergyIntolerance"),
}

# Routes using optional auth (`if authorization:`) that silently bypass auth when header is omitted (BUG-002)
_BUG_002_OPTIONAL_AUTH_ROUTES: set[tuple[str, str]] = {
    ("GET", "/api/v1/documents/references/{doc_id}"),
    ("GET", "/api/v1/families"),
    ("GET", "/api/v1/subjects"),
    ("GET", "/api/v1/subjects/{subject_id}/check-ins"),
    ("POST", "/api/v1/subjects/{subject_id}/medications/remind"),
    ("POST", "/api/v1/care/tasks"),
    ("GET", "/api/v1/care/tasks"),
    ("GET", "/api/v1/care/tasks/{task_id}"),
    ("PATCH", "/api/v1/care/tasks/{task_id}/complete"),
    ("POST", "/api/v1/care/tasks/evaluate-overdue"),
    ("GET", "/api/v1/conversations/{family_id}/messages"),
    ("POST", "/api/v1/conversations/{family_id}/messages"),
    ("GET", "/api/v1/timeline"),
    ("GET", "/api/v1/search"),
    ("GET", "/api/v1/subjects/{subject_id}/summary"),
}


def _discover_all_routes() -> list[tuple[str, str]]:
    app = create_app()
    discovered: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()

    def _walk(routes, prefix: str = "") -> None:
        for r in routes:
            if isinstance(r, APIRoute):
                full_path = prefix + r.path
                for method in sorted(r.methods):
                    if method in ("HEAD", "OPTIONS"):
                        continue
                    key = (method, full_path)
                    if key not in seen:
                        seen.add(key)
                        discovered.append(key)
            elif hasattr(r, "original_router"):
                _walk(r.original_router.routes, prefix + r.include_context.prefix)

    _walk(app.routes)
    return discovered


def _concrete_path(template: str) -> str:
    return (
        template.replace("{family_id}", _DUMMY_UUID)
        .replace("{subject_id}", _DUMMY_UUID)
        .replace("{user_id}", _DUMMY_UUID)
        .replace("{contact_id}", _DUMMY_UUID)
        .replace("{alert_id}", _DUMMY_UUID)
        .replace("{doc_id}", _DUMMY_UUID)
        .replace("{insight_id}", _DUMMY_UUID)
        .replace("{consent_id}", _DUMMY_UUID)
        .replace("{task_id}", _DUMMY_UUID)
        .replace("{notification_id}", _DUMMY_UUID)
        .replace("{invitation_id}", _DUMMY_UUID)
        .replace("{caregiver_id}", _DUMMY_UUID)
    )


def _bug_001_routes() -> list[tuple[str, str]]:
    known = (
        set(PUBLIC_ROUTES)
        | _ENFORCED_401_ROUTES
        | _HANDLER_ORDER_AUTH_ROUTES
        | _BUG_002_OPTIONAL_AUTH_ROUTES
    )
    return [r for r in _discover_all_routes() if r not in known]


async def _assert_routes_return_401(
    client, make_token, routes: list[tuple[str, str]], *, verify_json_shape: bool = False
) -> list[str]:
    failures: list[str] = []
    for method, path_template in routes:
        url = _concrete_path(path_template)
        json_body = {} if method in ("POST", "PUT", "PATCH") else None
        for mode in ("missing", "expired", "revoked"):
            headers: dict[str, str] = {}
            if mode == "expired":
                headers["Authorization"] = f"Bearer {make_token('anjali', expired=True)}"
            elif mode == "revoked":
                headers["Authorization"] = f"Bearer {make_token('anjali', revoked=True)}"
            resp = await client.request(method, url, headers=headers, json=json_body)
            if resp.status_code != 401:
                failures.append(f"{method} {path_template} [{mode}] -> {resp.status_code}")
                continue
            if verify_json_shape:
                body = resp.json()
                if "detail" not in body or "code" not in body:
                    failures.append(
                        f"{method} {path_template} [{mode}] -> 401 missing detail/code: {body}"
                    )
    return failures


@pytest.mark.p0
@pytest.mark.security
async def test_SEC_PUBLIC_ROUTES_allowlist_excluded_and_reachable(client):
    """Explicit PUBLIC_ROUTES allowlist matches actual app routes and is accessible without Bearer auth."""
    all_routes = set(_discover_all_routes())
    missing_from_app = set(PUBLIC_ROUTES) - all_routes
    assert not missing_from_app, f"PUBLIC_ROUTES contains non-existent routes: {sorted(missing_from_app)}"

    for method, path in sorted(PUBLIC_ROUTES):
        if method == "GET":
            resp = await client.get(path)
            assert resp.status_code in (200, 503), f"Public GET {path} failed with {resp.status_code}"


@pytest.mark.p0
@pytest.mark.security
async def test_SEC_ROUTE_401_enforced_routes_return_401_json(client, make_token):
    """Auth-enforced routes reject missing/expired/revoked tokens with 401 JSON {detail, code}."""
    routes = sorted(_ENFORCED_401_ROUTES)
    failures = await _assert_routes_return_401(
        client, make_token, routes, verify_json_shape=True
    )
    assert not failures, f"Enforced 401 checks failed: {failures}"


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-001: Routes with no authentication dependency fail to return 401 across users/contacts/alerts/iot/documents/care/ai/whatsapp",
)
async def test_SEC_ROUTE_401_BUG_001_routes_without_auth(client, make_token):
    """All routes without an auth dependency must reject missing/expired/revoked tokens with 401."""
    routes = _bug_001_routes()
    assert routes, "Expected BUG-001 routes list to be non-empty"
    failures = await _assert_routes_return_401(client, make_token, routes)
    assert not failures, f"BUG-001 ({len(failures)} checks failed 401): {failures[:10]}"


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-001: Routes checking auth manually inside handler run validation/DB before 401 instead of Depends(require_authenticated_session)",
)
async def test_SEC_ROUTE_401_BUG_001_handler_auth_after_validation(client, make_token):
    """Routes with manual in-handler auth checks must still reject invalid/missing tokens with 401 before validation/DB."""
    routes = sorted(_HANDLER_ORDER_AUTH_ROUTES)
    failures = await _assert_routes_return_401(client, make_token, routes)
    assert not failures, f"Handler-auth checks failed 401: {failures[:10]}"


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-002: Routes with optional auth (`if authorization:`) bypass 401 without token",
)
async def test_SEC_ROUTE_401_BUG_002_routes_with_optional_auth(client, make_token):
    """All routes using optional `if authorization:` must enforce 401 on missing/expired/revoked tokens."""
    routes = sorted(_BUG_002_OPTIONAL_AUTH_ROUTES)
    failures = await _assert_routes_return_401(client, make_token, routes)
    assert not failures, f"BUG-002 ({len(failures)} checks failed 401): {failures[:10]}"
