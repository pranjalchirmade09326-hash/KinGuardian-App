"""Read-only HL7 FHIR R4 MCP Server using official mcp SDK (Streamable HTTP)."""

from __future__ import annotations

import logging
import os
import re
import sys
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
import uvicorn
from mcp.server.fastmcp import Context, FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

_ROOT_DIR = Path(__file__).resolve().parents[1]
_SERVER_DIR = _ROOT_DIR / "server"
for _p in (str(_ROOT_DIR), str(_SERVER_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from src.db.pool import query  # noqa: E402
from src.middleware.errors import AppError  # noqa: E402
from src.routes.ai import _authorize_requested_subject  # noqa: E402
from src.routes.auth import _verify_jwt  # noqa: E402
from src.services.fhir_gateway import mint_fhir_token  # noqa: E402

logger = logging.getLogger("kinguardian.fhir_mcp_server")

_MAX_RESPONSE_BYTES = 512_000
_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_UNSAFE_PARAM_RE = re.compile(r"[\x00-\x1f\x7f?&#]")

ALLOWED_FHIR_TOOLS: frozenset[str] = frozenset(
    {
        "search_observations",
        "search_medication_requests",
        "search_allergy_intolerances",
        "search_diagnostic_reports",
    }
)

_TOOL_SPECS: dict[str, dict[str, Any]] = {
    "search_observations": {
        "path": "/api/fhir/v1/observations",
        "resource_type": "Observation",
        "patient_ref_field": "subject",
        "consent_scope": "view_vitals",
        "fhir_permission": "observation:read",
        "allowed_params": frozenset({"category", "code", "date", "status", "_count"}),
    },
    "search_medication_requests": {
        "path": "/api/fhir/v1/medication-requests",
        "resource_type": "MedicationRequest",
        "patient_ref_field": "subject",
        "consent_scope": "view_medications",
        "fhir_permission": "medication_request:read",
        "allowed_params": frozenset(
            {"authoredon", "category", "code", "date", "intent", "status", "_count"}
        ),
    },
    "search_allergy_intolerances": {
        "path": "/api/fhir/v1/allergy-intolerances",
        "resource_type": "AllergyIntolerance",
        "patient_ref_field": "patient",
        "consent_scope": "view_medications",
        "fhir_permission": "allergy_intolerance:read",
        "allowed_params": frozenset(
            {
                "category",
                "clinical-status",
                "code",
                "criticality",
                "date",
                "verification-status",
                "_count",
            }
        ),
    },
    "search_diagnostic_reports": {
        "path": "/api/fhir/v1/diagnostic-reports",
        "resource_type": "DiagnosticReport",
        "patient_ref_field": "subject",
        "consent_scope": "view_documents",
        "fhir_permission": "diagnostic_report:read",
        "allowed_params": frozenset({"category", "code", "date", "issued", "status", "_count"}),
    },
}


class _SafeMcpError(ValueError):
    """Sanitized MCP tool error carrying zero PHI or secrets."""


def _get_upstream_base_url() -> str:
    raw = (os.getenv("FHIR_SERVER_URL") or "").strip().rstrip("/")
    if not raw:
        raise RuntimeError("FHIR_SERVER_URL must be configured.")
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme == "https" and host:
        return raw
    if parsed.scheme == "http" and host in {"localhost", "127.0.0.1", "::1", "fhir-server"}:
        return raw
    raise RuntimeError("FHIR_SERVER_URL must use HTTPS or an allowed internal/localhost host.")


def _create_upstream_http_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=8.0, follow_redirects=False)


async def _verify_app_bearer_token(authorization: Optional[str]) -> dict[str, Any]:
    """Verify HS256 JWT expiry and fail-closed DB revocation / session version."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ValueError("Missing bearer token")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise ValueError("Empty bearer token")

    try:
        payload = _verify_jwt(token)
    except AppError as exc:
        raise ValueError("Invalid or expired token") from exc

    jti = payload.get("jti")
    user_id = str(payload.get("sub") or "").strip()
    if not user_id:
        raise ValueError("Token missing subject")

    try:
        if jti:
            rev = await query("SELECT jti FROM auth_revocations WHERE jti = %s LIMIT 1;", [str(jti)])
            if rev.rows:
                raise ValueError("Token revoked")
        sv_res = await query(
            "SELECT version FROM auth_session_versions WHERE user_id = %s LIMIT 1;",
            [user_id],
        )
    except ValueError:
        raise
    except Exception as exc:
        logger.warning("FHIR MCP auth revocation check failed (%s)", type(exc).__name__)
        raise ValueError("Authentication verification unavailable") from exc

    if sv_res.rows and int(payload.get("sv", 1)) < int(sv_res.rows[0]["version"]):
        raise ValueError("Session version revoked")

    return payload


class _McpBearerAuthMiddleware(BaseHTTPMiddleware):
    """Fail-closed Bearer JWT check on /mcp while leaving /health public and removed routes 404."""

    async def dispatch(self, request: Request, call_next):  # type: ignore[override]
        if request.url.path.rstrip("/") != "/mcp":
            return await call_next(request)
        try:
            session = await _verify_app_bearer_token(request.headers.get("authorization"))
        except ValueError:
            return JSONResponse(
                status_code=401,
                content={"error": "UNAUTHORIZED", "message": "Valid Bearer token required."},
            )
        request.state.auth_session = session
        return await call_next(request)


def _sanitize_search_params(tool_name: str, raw_params: dict[str, Any]) -> dict[str, str]:
    spec = _TOOL_SPECS[tool_name]
    allowed = spec["allowed_params"]
    sanitized: dict[str, str] = {}
    for key, val in raw_params.items():
        if val is None or key not in allowed:
            continue
        if key == "_count":
            try:
                cnt = max(1, min(int(val), 50))
            except (TypeError, ValueError) as exc:
                raise ValueError("Invalid _count parameter") from exc
            sanitized["_count"] = str(cnt)
            continue
        text = str(val).strip()
        if not text:
            continue
        if len(text) > 128 or _UNSAFE_PARAM_RE.search(text):
            raise ValueError(f"Invalid query parameter: {key}")
        sanitized[key] = text
    return sanitized


def _extract_patient_id_from_reference(ref_obj: Any) -> Optional[str]:
    if not isinstance(ref_obj, dict):
        return None
    raw_ref = ref_obj.get("reference")
    if not isinstance(raw_ref, str):
        return None
    cleaned = raw_ref.strip()
    if cleaned.startswith("Patient/"):
        return cleaned[len("Patient/") :] or None
    if "/" in cleaned or ":" in cleaned:
        return None
    return cleaned or None


def _validate_and_strip_bundle(
    payload: Any,
    *,
    expected_resource_type: str,
    patient_ref_field: str,
    expected_patient_id: str,
) -> dict[str, Any]:
    """Validate Bundle entries strictly and discard the whole result on any mismatch."""
    if not isinstance(payload, dict) or payload.get("resourceType") != "Bundle":
        raise ValueError("Invalid FHIR Bundle")

    entries = payload.get("entry")
    if entries is None:
        entries = []
    if not isinstance(entries, list):
        raise ValueError("Invalid FHIR Bundle entries")

    clean_entries: list[dict[str, Any]] = []
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError("Invalid FHIR entry")
        res = entry.get("resource")
        if not isinstance(res, dict):
            raise ValueError("Missing FHIR resource")
        if res.get("resourceType") != expected_resource_type:
            raise ValueError("Unexpected resourceType in FHIR Bundle")

        entry_patient = _extract_patient_id_from_reference(res.get(patient_ref_field))
        if not entry_patient or entry_patient != expected_patient_id:
            raise ValueError("FHIR resource patient mismatch or unconfirmed")

        clean_entries.append({"resource": res})

    return {
        "resourceType": "Bundle",
        "type": str(payload.get("type") or "searchset"),
        "total": len(clean_entries),
        "entry": clean_entries,
    }


async def _authorize_subject_and_context(
    session: dict[str, Any],
    request: Request,
    *,
    consent_scope: str,
) -> tuple[str, str, str]:
    """Resolve user_id, org_id, and fhir_patient_id from trusted server context only."""
    subject_id = (request.headers.get("x-subject-id") or "").strip()
    if not subject_id:
        raise PermissionError("Trusted X-Subject-Id context is required.")

    try:
        access = await _authorize_requested_subject(
            session,
            subject_id,
            field_name="X-Subject-Id",
            allow_limited_on_missing_consent=False,
            required_scope="clinical",
        )
    except AppError as exc:
        raise PermissionError("Access denied.") from exc
    except Exception as exc:
        logger.warning("FHIR MCP subject authorization error (%s)", type(exc).__name__)
        raise PermissionError("Access denied.") from exc

    scopes = {str(s).strip().lower() for s in (access.get("authorized_scopes") or [])}
    if consent_scope not in scopes:
        raise PermissionError("Consent scope does not permit this resource.")

    try:
        subj_res = await query(
            "SELECT family_id, fhir_patient_id FROM care_subjects WHERE id = %s LIMIT 1;",
            [access["subject_id"]],
        )
    except Exception as exc:
        logger.warning("FHIR MCP subject lookup failed (%s)", type(exc).__name__)
        raise PermissionError("Subject lookup failed.") from exc

    if not subj_res.rows:
        raise PermissionError("Subject mapping missing.")

    row = subj_res.rows[0]
    org_id = str(row.get("family_id") or "").strip()
    raw_patient = str(row.get("fhir_patient_id") or "").strip()
    if not org_id or not raw_patient:
        raise PermissionError("Subject org_id or fhir_patient_id mapping is missing.")

    patient_id = (
        raw_patient[len("Patient/") :] if raw_patient.startswith("Patient/") else raw_patient
    )
    if not _SAFE_ID_RE.match(patient_id):
        raise PermissionError("Invalid mapped fhir_patient_id.")

    user_id = str(session.get("sub") or "").strip()
    if not user_id:
        raise PermissionError("Authenticated user id missing.")

    return user_id, org_id, patient_id


async def _execute_fhir_search(
    tool_name: str,
    ctx: Context,
    raw_params: dict[str, Any],
) -> dict[str, Any]:
    if tool_name not in ALLOWED_FHIR_TOOLS:
        raise ValueError(f"Tool '{tool_name}' is not permitted.")

    spec = _TOOL_SPECS[tool_name]
    request = ctx.request_context.request
    if request is None:
        raise PermissionError("HTTP request context unavailable.")

    try:
        session = await _verify_app_bearer_token(request.headers.get("authorization"))
        user_id, org_id, patient_id = await _authorize_subject_and_context(
            session,
            request,
            consent_scope=spec["consent_scope"],
        )
    except (ValueError, PermissionError) as exc:
        logger.warning("FHIR MCP authorization refused for %s (%s)", tool_name, type(exc).__name__)
        raise _SafeMcpError("Access denied for requested FHIR records.") from exc

    try:
        params = _sanitize_search_params(tool_name, raw_params)
    except ValueError as exc:
        logger.warning("FHIR MCP invalid search params on %s (%s)", tool_name, type(exc).__name__)
        raise _SafeMcpError("Invalid search parameters.") from exc

    params["patient"] = f"Patient/{patient_id}"

    try:
        base_url = _get_upstream_base_url()
        upstream_token = mint_fhir_token(
            sub=user_id,
            org_id=org_id,
            permissions=[spec["fhir_permission"]],
        )
    except Exception as exc:
        logger.warning("FHIR MCP token or upstream config error (%s)", type(exc).__name__)
        raise _SafeMcpError("FHIR records unavailable.") from exc

    url = f"{base_url}{spec['path']}"
    headers = {
        "Authorization": f"Bearer {upstream_token}",
        "Accept": "application/fhir+json",
    }

    try:
        async with _create_upstream_http_client() as client:
            resp = await client.request("GET", url, params=params, headers=headers)
        if resp.status_code >= 300:
            logger.warning(
                "FHIR upstream rejected %s with HTTP %s", tool_name, resp.status_code
            )
            raise _SafeMcpError("FHIR records unavailable.")
        if len(resp.content) > _MAX_RESPONSE_BYTES:
            logger.warning("FHIR upstream response too large for %s", tool_name)
            raise _SafeMcpError("FHIR records unavailable.")
        raw_json = resp.json()
        return _validate_and_strip_bundle(
            raw_json,
            expected_resource_type=spec["resource_type"],
            patient_ref_field=spec["patient_ref_field"],
            expected_patient_id=patient_id,
        )
    except _SafeMcpError:
        raise
    except Exception as exc:
        logger.warning("FHIR upstream failure on %s (%s)", tool_name, type(exc).__name__)
        raise _SafeMcpError("FHIR records unavailable.") from exc


def _build_fastmcp_server() -> FastMCP:
    server = FastMCP(
        "KinGuardian FHIR R4 Gateway",
        stateless_http=True,
        json_response=True,
        streamable_http_path="/mcp",
        transport_security=TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=[
                "127.0.0.1",
                "127.0.0.1:*",
                "localhost",
                "localhost:*",
                "[::1]",
                "[::1]:*",
                "fhir-mcp",
                "fhir-mcp:*",
                "testserver",
            ],
            allowed_origins=[
                "http://127.0.0.1",
                "http://127.0.0.1:*",
                "http://localhost",
                "http://localhost:*",
                "http://[::1]",
                "http://[::1]:*",
                "http://fhir-mcp",
                "http://fhir-mcp:*",
            ],
        ),
    )

    @server.custom_route("/health", methods=["GET"])
    async def health(_request: Request) -> JSONResponse:
        return JSONResponse({"status": "ok"})

    @server.tool(name="search_observations")
    async def search_observations(
        ctx: Context,
        category: Optional[str] = None,
        code: Optional[str] = None,
        date: Optional[str] = None,
        status: Optional[str] = None,
        count: int = 20,
    ) -> dict[str, Any]:
        """Search FHIR Observation resources (vital signs / labs) for the authorized patient."""
        return await _execute_fhir_search(
            "search_observations",
            ctx,
            {
                "category": category,
                "code": code,
                "date": date,
                "status": status,
                "_count": count,
            },
        )

    @server.tool(name="search_medication_requests")
    async def search_medication_requests(
        ctx: Context,
        authoredon: Optional[str] = None,
        category: Optional[str] = None,
        code: Optional[str] = None,
        date: Optional[str] = None,
        intent: Optional[str] = None,
        status: Optional[str] = None,
        count: int = 20,
    ) -> dict[str, Any]:
        """Search FHIR MedicationRequest resources for the authorized patient."""
        return await _execute_fhir_search(
            "search_medication_requests",
            ctx,
            {
                "authoredon": authoredon,
                "category": category,
                "code": code,
                "date": date,
                "intent": intent,
                "status": status,
                "_count": count,
            },
        )

    @server.tool(name="search_allergy_intolerances")
    async def search_allergy_intolerances(
        ctx: Context,
        category: Optional[str] = None,
        clinical_status: Optional[str] = None,
        code: Optional[str] = None,
        criticality: Optional[str] = None,
        date: Optional[str] = None,
        verification_status: Optional[str] = None,
        count: int = 20,
    ) -> dict[str, Any]:
        """Search FHIR AllergyIntolerance resources for the authorized patient."""
        return await _execute_fhir_search(
            "search_allergy_intolerances",
            ctx,
            {
                "category": category,
                "clinical-status": clinical_status,
                "code": code,
                "criticality": criticality,
                "date": date,
                "verification-status": verification_status,
                "_count": count,
            },
        )

    @server.tool(name="search_diagnostic_reports")
    async def search_diagnostic_reports(
        ctx: Context,
        category: Optional[str] = None,
        code: Optional[str] = None,
        date: Optional[str] = None,
        issued: Optional[str] = None,
        status: Optional[str] = None,
        count: int = 20,
    ) -> dict[str, Any]:
        """Search FHIR DiagnosticReport resources for the authorized patient."""
        return await _execute_fhir_search(
            "search_diagnostic_reports",
            ctx,
            {
                "category": category,
                "code": code,
                "date": date,
                "issued": issued,
                "status": status,
                "_count": count,
            },
        )

    return server


def create_app():
    server = _build_fastmcp_server()
    starlette_app = server.streamable_http_app()
    starlette_app.add_middleware(_McpBearerAuthMiddleware)
    return starlette_app


app = create_app()

if __name__ == "__main__":
    mcp_port = int(os.getenv("PORT", "8002"))
    uvicorn.run(app, host="0.0.0.0", port=mcp_port)
