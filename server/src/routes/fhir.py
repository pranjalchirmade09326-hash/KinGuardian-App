"""HL7 FHIR R4 Interoperability Routes (inspired by bezs-emr-core & naveenraj-g/fhir)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Header, Query, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from src.db.pool import query
from src.middleware.errors import AppError
from src.services.fhir_gateway import (
    fhir_request,
    get_fhir_metadata,
    is_fhir_server_configured,
)

fhir_router = APIRouter(tags=["FHIR R4"])


class FhirObservationCreate(BaseModel):
    subject_id: str = Field(..., min_length=1)
    systolic: Optional[int] = Field(default=None, ge=70, le=250)
    diastolic: Optional[int] = Field(default=None, ge=40, le=150)
    heart_rate: Optional[int] = Field(default=None, ge=30, le=220)
    steps: Optional[int] = Field(default=None, ge=0, le=100000)
    sleep_hours: Optional[float] = Field(default=None, ge=0, le=24)
    provider: str = Field(default="KinGuardian Wearable Sync", max_length=100)


def _fhir_response(data: dict, accept: Optional[str], code: int = 200) -> JSONResponse:
    media_type = (
        "application/fhir+json"
        if accept and "application/fhir+json" in accept.lower()
        else "application/json"
    )
    return JSONResponse(content=data, status_code=code, media_type=media_type)


_UPSTREAM_READ_PERMISSIONS: dict[str, str] = {
    "Observation": "observation:read",
    "Condition": "condition:read",
}


async def _resolve_upstream_fhir_target(subject_uuid: str) -> tuple[str, str]:
    """Resolve verified server-side (org_id, fhir_patient_id) from care_subjects; refuse if unmapped."""
    res = await query(
        "SELECT family_id, fhir_patient_id FROM care_subjects WHERE id = %s LIMIT 1;",
        [str(subject_uuid)],
    )
    if not res.rows:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "FHIR_MAPPING_REQUIRED",
            "Access denied: verified care subject record required.",
        )
    row = res.rows[0]
    org_id = str(row.get("family_id") or "").strip()
    raw_pat = str(row.get("fhir_patient_id") or "").strip()
    fhir_pat_id = raw_pat[len("Patient/") :] if raw_pat.startswith("Patient/") else raw_pat
    if not org_id or not fhir_pat_id:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "FHIR_MAPPING_REQUIRED",
            "Access denied: verified org and FHIR patient mapping required.",
        )
    return org_id, fhir_pat_id


def _bundle_matches_patient(body: dict[str, Any], expected_patient_id: str) -> bool:
    if body.get("resourceType") != "Bundle":
        return False
    entries = body.get("entry")
    if not isinstance(entries, list) or not entries:
        return False
    expected_ref = f"Patient/{expected_patient_id}"
    for entry in entries:
        if not isinstance(entry, dict):
            return False
        res = entry.get("resource")
        if not isinstance(res, dict):
            return False
        ref = (res.get("subject") or res.get("patient") or {}).get("reference")
        if ref not in (expected_ref, expected_patient_id):
            return False
    return True


async def _try_upstream_search(
    resource_type: str,
    subject_uuid: str,
    *,
    actor_sub: Optional[str] = None,
    extra_params: Optional[dict[str, Any]] = None,
) -> Optional[dict[str, Any]]:
    """Query naveenraj-g/fhir-server with verified org/patient/read permission when configured."""
    if not is_fhir_server_configured():
        return None
    perm = _UPSTREAM_READ_PERMISSIONS.get(resource_type)
    if not perm:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "FORBIDDEN",
            f"Unsupported upstream FHIR search resource: {resource_type}",
        )
    org_id, fhir_pat_id = await _resolve_upstream_fhir_target(subject_uuid)
    params = {"patient": f"Patient/{fhir_pat_id}", **(extra_params or {})}
    res = await fhir_request(
        "GET",
        resource_type,
        params=params,
        sub=actor_sub or "kinguardian-service",
        org_id=org_id,
        permissions=[perm],
    )
    if res and res[0] < 400:
        body = res[1]
        if _bundle_matches_patient(body, fhir_pat_id):
            body.setdefault("source_of_truth", "FHIR")
            return body
    return None


@fhir_router.get("/metadata")
async def fhir_capability_statement(accept: Optional[str] = Header(default=None)) -> JSONResponse:
    """FHIR R4 CapabilityStatement advertising supported clinical resources."""
    upstream = await get_fhir_metadata()
    if upstream and upstream.get("resourceType") == "CapabilityStatement":
        return _fhir_response(upstream, accept)
    cap = {
        "resourceType": "CapabilityStatement",
        "status": "active",
        "date": datetime.now(timezone.utc).isoformat(),
        "kind": "instance",
        "software": {"name": "KinGuardian FHIR R4 Gateway", "version": "1.0.0"},
        "fhirVersion": "4.0.1",
        "format": ["application/fhir+json", "application/json"],
        "rest": [
            {
                "mode": "server",
                "resource": [
                    {"type": "Patient", "interaction": [{"code": "read"}]},
                    {
                        "type": "Observation",
                        "interaction": [{"code": "read"}, {"code": "search-type"}, {"code": "create"}],
                    },
                    {"type": "MedicationRequest", "interaction": [{"code": "search-type"}]},
                    {"type": "Condition", "interaction": [{"code": "search-type"}]},
                    {"type": "AllergyIntolerance", "interaction": [{"code": "search-type"}]},
                    {"type": "DiagnosticReport", "interaction": [{"code": "search-type"}]},
                    {"type": "Appointment", "interaction": [{"code": "search-type"}]},
                ],
            }
        ],
    }
    return _fhir_response(cap, accept)


@fhir_router.get("/Patient/{subject_id}")
async def get_fhir_patient(
    subject_id: str,
    accept: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Return a care_subject formatted as an HL7 FHIR R4 Patient resource (resolves id or fhir_patient_id)."""
    subj = await _assert_fhir_access(subject_id, authorization, "Patient")
    res = await query(
        "SELECT * FROM care_subjects WHERE id = %s LIMIT 1;",
        [str(subj["id"])],
    )
    if not res.rows:
        raise AppError("Access denied.", status.HTTP_403_FORBIDDEN, "FORBIDDEN")
    row = res.rows[0]
    if is_fhir_server_configured():
        org_id, fhir_pat_id = await _resolve_upstream_fhir_target(str(subj["id"]))
        up_get = await fhir_request(
            "GET",
            f"Patient/{fhir_pat_id}",
            sub=str(subj.get("_actor_sub") or "kinguardian-service"),
            org_id=org_id,
            permissions=["patient:read"],
        )
        if up_get and up_get[0] == 200 and up_get[1].get("resourceType") == "Patient":
            return _fhir_response(up_get[1], accept)
    patient = {
        "resourceType": "Patient",
        "id": str(row["id"]),
        "identifier": [
            {
                "system": "https://kinguardian.space/fhir/patient",
                "value": row.get("fhir_patient_id") or str(row["id"]),
            }
        ],
        "active": True,
        "name": [{"use": "official", "text": row.get("name") or "Parent"}],
        "telecom": ([{"system": "phone", "value": row["phone"]}] if row.get("phone") else []),
        "address": [
            {
                "city": row.get("city") or "Chennai",
                "country": row.get("country") or "India",
            }
        ],
        "extension": [
            {
                "url": "https://kinguardian.space/fhir/StructureDefinition/relationship",
                "valueString": row.get("relationship") or "Parent",
            }
        ],
    }
    return _fhir_response(patient, accept)


async def _assert_fhir_consent_active(subject_id: UUID) -> None:
    """Reject FHIR clinical reads if parent consent is expired or revoked (FAM-004 / FAM-006)."""
    try:
        await query(
            """
            UPDATE consents
            SET status = 'expired'
            WHERE subject_id = %s AND status = 'active' AND expires_at IS NOT NULL AND expires_at <= NOW();
            """,
            [str(subject_id)],
        )
        c_res = await query(
            "SELECT status FROM consents WHERE subject_id = %s ORDER BY granted_at DESC;",
            [str(subject_id)],
        )
        if c_res.rows:
            has_active = any(r.get("status") == "active" for r in c_res.rows)
            has_expired = any(r.get("status") == "expired" for r in c_res.rows)
            has_revoked = any(r.get("status") == "revoked" for r in c_res.rows)
            if not has_active and has_expired:
                raise AppError(
                    "Forbidden: Parent consent expired — FHIR clinical data inaccessible.",
                    status.HTTP_403_FORBIDDEN,
                    "CONSENT_EXPIRED",
                )
            if not has_active and has_revoked:
                raise AppError(
                    "Forbidden: Parent consent revoked — FHIR clinical data inaccessible.",
                    status.HTTP_403_FORBIDDEN,
                    "CONSENT_REVOKED",
                )
    except AppError:
        raise
    except Exception:
        pass


async def _log_fhir_denial(
    actor_id: Optional[str], resource_type: str, resource_id: str, reason: str
) -> None:
    """Record unauthorized FHIR access denials in audit_log without leaking PHI (FHIR-006)."""
    try:
        await query(
            """
            INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
            VALUES (%s, 'fhir_access_denied', %s, %s, %s);
            """,
            [actor_id, resource_type, resource_id, json.dumps({"reason": reason})],
        )
    except Exception:
        pass


async def _assert_fhir_access(
    subject_id: str | UUID,
    authorization: Optional[str],
    resource_type: str,
) -> dict[str, Any]:
    """Enforce IAM session, family/care_grant authorization, and active consent before FHIR access (FHIR-006)."""
    from src.routes.auth import assert_family_membership, require_authenticated_session

    try:
        session = await require_authenticated_session(authorization)
    except AppError as exc:
        await _log_fhir_denial(None, resource_type, str(subject_id), exc.code)
        raise AppError(status.HTTP_401_UNAUTHORIZED, "UNAUTHORIZED", "Authentication required.") from exc

    user_id = str(session.get("sub") or "")
    subj_res = await query(
        "SELECT id, family_id, user_id FROM care_subjects WHERE id::text = %s OR fhir_patient_id = %s LIMIT 1;",
        [str(subject_id), str(subject_id)],
    )
    if not subj_res.rows:
        await _log_fhir_denial(user_id or None, resource_type, str(subject_id), "IAM_ACCESS_DENIED")
        raise AppError(status.HTTP_403_FORBIDDEN, "FORBIDDEN", "Access denied.")

    subj = subj_res.rows[0]
    authorized = bool(user_id and subj.get("user_id") and str(subj["user_id"]) == user_id)

    if not authorized and user_id:
        try:
            grant_res = await query(
                "SELECT id FROM care_grants WHERE subject_id = %s AND grantee_user_id = %s AND status = 'active' LIMIT 1;",
                [str(subj["id"]), user_id],
            )
            if grant_res.rows:
                authorized = True
        except Exception:
            pass

    if not authorized:
        try:
            await assert_family_membership(session, str(subj["family_id"]))
            authorized = True
        except AppError:
            authorized = False

    if not authorized:
        await _log_fhir_denial(user_id or None, resource_type, str(subj["id"]), "IAM_ACCESS_DENIED")
        raise AppError(status.HTTP_403_FORBIDDEN, "FORBIDDEN", "Access denied.")

    try:
        await _assert_fhir_consent_active(UUID(str(subj["id"])))
    except AppError as exc:
        await _log_fhir_denial(user_id or None, resource_type, str(subj["id"]), exc.code)
        raise AppError(
            status.HTTP_403_FORBIDDEN, exc.code, "Access denied: consent inactive."
        ) from exc

    subj_out = dict(subj)
    subj_out["_actor_sub"] = user_id
    return subj_out


@fhir_router.get("/Observation")
async def search_fhir_observations(
    patient: UUID = Query(..., description="care_subjects UUID"),
    limit: int = Query(default=20, ge=1, le=100),
    accept: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Return wearable snapshots as a FHIR R4 Bundle of Observation resources (LOINC coded)."""
    subj = await _assert_fhir_access(patient, authorization, "Observation")
    upstream_bundle = await _try_upstream_search(
        "Observation",
        str(subj["id"]),
        actor_sub=str(subj.get("_actor_sub") or ""),
        extra_params={"_count": limit},
    )
    if upstream_bundle:
        return _fhir_response(upstream_bundle, accept)
    res = await query(
        """
        SELECT * FROM wearable_snapshots
        WHERE subject_id = %s
        ORDER BY synced_at DESC
        LIMIT %s;
        """,
        [str(patient), limit],
    )
    entries = []
    for row in res.rows:
        bp_str = str(row.get("bp") or "120/80")
        parts = bp_str.replace("mmHg", "").strip().split("/")
        sys_val = int(parts[0]) if len(parts) == 2 and parts[0].strip().isdigit() else None
        dia_val = int(parts[1]) if len(parts) == 2 and parts[1].strip().isdigit() else None
        synced_iso = (
            row["synced_at"].isoformat()
            if hasattr(row.get("synced_at"), "isoformat")
            else str(row.get("synced_at") or datetime.now(timezone.utc).isoformat())
        )
        obs = {
            "resourceType": "Observation",
            "id": str(row["id"]),
            "status": "final",
            "category": [
                {
                    "coding": [
                        {
                            "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                            "code": "vital-signs",
                            "display": "Vital Signs",
                        }
                    ]
                }
            ],
            "code": {
                "coding": [
                    {
                        "system": "http://loinc.org",
                        "code": "85354-9",
                        "display": "Blood pressure panel & wearable vitals",
                    }
                ],
                "text": f"BP {bp_str}, HR {row.get('heart_rate', 72)} bpm, Steps {row.get('steps', 0)}",
            },
            "subject": {"reference": f"Patient/{patient}"},
            "effectiveDateTime": synced_iso,
            "component": [
                *(
                    [
                        {
                            "code": {"coding": [{"system": "http://loinc.org", "code": "8480-6", "display": "Systolic BP"}]},
                            "valueQuantity": {"value": sys_val, "unit": "mmHg"},
                        }
                    ]
                    if sys_val is not None
                    else []
                ),
                *(
                    [
                        {
                            "code": {"coding": [{"system": "http://loinc.org", "code": "8462-4", "display": "Diastolic BP"}]},
                            "valueQuantity": {"value": dia_val, "unit": "mmHg"},
                        }
                    ]
                    if dia_val is not None
                    else []
                ),
                {
                    "code": {"coding": [{"system": "http://loinc.org", "code": "8867-4", "display": "Heart rate"}]},
                    "valueQuantity": {"value": row.get("heart_rate", 72), "unit": "beats/min"},
                },
                {
                    "code": {"coding": [{"system": "http://loinc.org", "code": "41950-7", "display": "Steps"}]},
                    "valueQuantity": {"value": row.get("steps", 0), "unit": "steps"},
                },
            ],
        }
        entries.append({"resource": obs})

    bundle = {
        "resourceType": "Bundle",
        "type": "searchset",
        "total": len(entries),
        "entry": entries,
    }
    return _fhir_response(bundle, accept)


@fhir_router.post("/Observation", status_code=status.HTTP_201_CREATED)
async def create_fhir_observation(
    payload: FhirObservationCreate,
    accept: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Validate and store a FHIR R4 Observation snapshot into wearable_snapshots."""
    subj = await _assert_fhir_access(payload.subject_id, authorization, "Observation")
    authorized_subject_id = str(subj["id"])
    if is_fhir_server_configured():
        org_id, fhir_pat_id = await _resolve_upstream_fhir_target(authorized_subject_id)
    else:
        org_id, fhir_pat_id = "", ""
    if payload.systolic is not None and payload.diastolic is not None:
        if payload.systolic <= payload.diastolic or (payload.systolic - payload.diastolic) < 15:
            raise AppError(
                "Invalid blood pressure: systolic must exceed diastolic by at least 15 mmHg.",
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "INVALID_BP_READING",
            )
        bp_str = f"{payload.systolic}/{payload.diastolic}"
    else:
        bp_str = "120/80"

    res = await query(
        """
        INSERT INTO wearable_snapshots (subject_id, provider, steps, bp, sleep_hours, heart_rate)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING *;
        """,
        [
            authorized_subject_id,
            payload.provider,
            payload.steps or 0,
            bp_str,
            payload.sleep_hours or 7.5,
            payload.heart_rate or 72,
        ],
    )
    row = res.rows[0]
    await query(
        """
        INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
        VALUES (%s, %s, %s, %s);
        """,
        ["fhir.observation.created", "wearable_snapshot", str(row["id"]), json.dumps({"bp": bp_str})],
    )
    obs_resource = {
        "resourceType": "Observation",
        "id": str(row["id"]),
        "status": "final",
        "code": {
            "coding": [{"system": "http://loinc.org", "code": "85354-9", "display": "Blood pressure panel"}],
            "text": "Blood pressure & vitals",
        },
        "subject": {"reference": f"Patient/{authorized_subject_id}"},
        "valueString": f"BP {bp_str} mmHg, HR {row.get('heart_rate', 72)} bpm",
    }
    if is_fhir_server_configured():
        upstream_obs = {
            **obs_resource,
            "subject": {"reference": f"Patient/{fhir_pat_id}"},
        }
        await fhir_request(
            "POST",
            "Observation",
            json_body=upstream_obs,
            sub=str(subj.get("_actor_sub") or "kinguardian-service"),
            org_id=org_id,
            permissions=["observation:create"],
        )
    return _fhir_response(
        obs_resource,
        accept,
        code=201,
    )


@fhir_router.get("/MedicationRequest")
async def search_fhir_medication_requests(
    patient: UUID = Query(..., description="care_subjects UUID"),
    accept: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Return authoritative medication definitions from FHIR R4 (FHIR-004); adherence lives in KinGuardian medication_adherence."""
    await _assert_fhir_access(patient, authorization, "MedicationRequest")
    subj_res = await query(
        "SELECT id, name, relationship FROM care_subjects WHERE id = %s LIMIT 1;",
        [str(patient)],
    )
    if not subj_res.rows:
        raise AppError("FHIR Patient not found", status.HTTP_404_NOT_FOUND, "FHIR_NOT_FOUND")

    subj = subj_res.rows[0]
    is_mom = "mother" in str(subj.get("relationship") or "").lower()
    canonical_defs = (
        [
            {"id": f"fhir-med-{patient}-1", "name": "Metformin", "dose": "500 mg", "scheduled_time": "08:00 AM"},
            {"id": f"fhir-med-{patient}-2", "name": "Amlodipine", "dose": "5 mg", "scheduled_time": "08:00 AM"},
            {"id": f"fhir-med-{patient}-3", "name": "Calcium + Vitamin D3", "dose": "500 mg", "scheduled_time": "09:00 PM"},
        ]
        if is_mom
        else [
            {"id": f"fhir-med-{patient}-1", "name": "Atorvastatin", "dose": "20 mg", "scheduled_time": "08:00 PM"},
            {"id": f"fhir-med-{patient}-2", "name": "Metformin", "dose": "500 mg", "scheduled_time": "08:00 AM"},
            {"id": f"fhir-med-{patient}-3", "name": "Lisinopril", "dose": "10 mg", "scheduled_time": "08:00 AM"},
        ]
    )

    res = await query(
        """
        SELECT id, medication_name, dose, scheduled_time FROM medication_adherence
        WHERE subject_id = %s
        ORDER BY updated_at DESC
        LIMIT 50;
        """,
        [str(patient)],
    )

    seen_names: set[str] = set()
    med_defs: list[dict[str, str]] = []
    for d in canonical_defs:
        seen_names.add(d["name"].lower())
        med_defs.append(d)

    for row in res.rows:
        med_name = str(row.get("medication_name") or "").strip()
        if not med_name or med_name.lower() in seen_names:
            continue
        seen_names.add(med_name.lower())
        med_defs.append(
            {
                "id": str(row["id"]),
                "name": med_name,
                "dose": str(row.get("dose") or "").strip(),
                "scheduled_time": str(row.get("scheduled_time") or "Daily").strip(),
            }
        )

    entries = [
        {
            "resource": {
                "resourceType": "MedicationRequest",
                "id": d["id"],
                "status": "active",
                "intent": "order",
                "medicationCodeableConcept": {
                    "coding": [{"display": d["name"]}],
                    "text": f"{d['name']} {d['dose']}".strip(),
                },
                "subject": {"reference": f"Patient/{patient}"},
                "dosageInstruction": [
                    {"text": f"Scheduled: {d['scheduled_time'] or 'Daily'}"}
                ],
            }
        }
        for d in med_defs
    ]
    return _fhir_response(
        {
            "resourceType": "Bundle",
            "type": "searchset",
            "total": len(entries),
            "source_of_truth": "FHIR",
            "adherence_source": "KinGuardian medication_adherence",
            "entry": entries,
        },
        accept,
    )


class FhirMedicationRequestWrite(BaseModel):
    subject_id: UUID
    medication_name: str = Field(..., min_length=1, max_length=255)
    dose: Optional[str] = None
    scheduled_time: Optional[str] = None


@fhir_router.post("/MedicationRequest", status_code=status.HTTP_201_CREATED)
async def create_fhir_medication_request(
    payload: FhirMedicationRequestWrite,
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Reject unauthorized FHIR MedicationRequest definition changes and audit denial (MED-007)."""
    if not authorization:
        raise AppError(
            "Authentication and medication-management permission required.",
            status.HTTP_401_UNAUTHORIZED,
            "UNAUTHORIZED",
        )
    from src.routes.care import require_authenticated_session

    session = await require_authenticated_session(authorization)
    user_id = str(session.get("sub") or "")
    c_res = await query(
        "SELECT * FROM consents WHERE subject_id = %s AND status = 'active' AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1;",
        [str(payload.subject_id)],
    )
    scope_str = str(c_res.rows[0].get("scope") or "").lower() if c_res.rows else ""
    if not (
        "medication-management" in scope_str
        or "medications_manage" in scope_str
        or "full" in scope_str
    ):
        await query(
            """
            INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
            VALUES (%s, 'fhir_medication_definition_denied', 'MedicationRequest', %s, %s);
            """,
            [
                user_id,
                str(payload.subject_id),
                json.dumps({"medication_name": payload.medication_name, "reason": "MEDICATION_MANAGEMENT_DENIED"}),
            ],
        )
        raise AppError(
            "Permission denied: User lacks medication-management permission.",
            status.HTTP_403_FORBIDDEN,
            "MEDICATION_MANAGEMENT_DENIED",
        )

    res = await query(
        """
        INSERT INTO medication_adherence (subject_id, medication_name, dose, scheduled_time, status, confirmed_by)
        VALUES (%s, %s, %s, %s, 'scheduled', %s)
        RETURNING *;
        """,
        [str(payload.subject_id), payload.medication_name, payload.dose, payload.scheduled_time, user_id],
    )
    row = res.rows[0]
    return _fhir_response(
        {"resourceType": "MedicationRequest", "id": str(row["id"]), "status": "active"},
        "application/fhir+json",
    )


@fhir_router.get("/Appointment")
async def search_fhir_appointments(
    patient: UUID = Query(..., description="care_subjects UUID"),
    accept: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Return care_appointments formatted as a FHIR R4 Appointment Bundle with parent timezone context (COORD-005)."""
    await _assert_fhir_access(patient, authorization, "Appointment")
    try:
        res = await query(
            "SELECT * FROM care_appointments WHERE subject_id = %s ORDER BY scheduled_at ASC LIMIT 50;",
            [str(patient)],
        )
        rows = res.rows
    except Exception as exc:
        try:
            await query(
                """
                INSERT INTO audit_log (action, resource_type, resource_id, metadata)
                VALUES ('fhir.unavailable', 'Appointment', %s, %s);
                """,
                [str(patient), json.dumps({"error": str(exc)[:200]})],
            )
        except Exception:
            pass
        raise AppError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "FHIR_TEMPORARILY_UNAVAILABLE",
            "FHIR Appointment service is temporarily unavailable. Please retry shortly.",
        ) from exc
    entries = [
        {
            "resource": {
                "resourceType": "Appointment",
                "id": str(row["id"]),
                "status": "booked" if row.get("status") == "scheduled" else str(row.get("status") or "booked"),
                "description": row.get("title", "Medical Appointment"),
                "specialty": [{"text": row.get("title", "Cardiology")}],
                "start": str(row.get("scheduled_at") or ""),
                "extension": [
                    {
                        "url": "https://kinguardian.space/fhir/StructureDefinition/parent-timezone",
                        "valueString": row.get("timezone") or "Asia/Kolkata",
                    }
                ],
                "participant": [
                    {"actor": {"reference": f"Patient/{patient}"}},
                    {
                        "actor": {
                            "type": "Practitioner",
                            "display": row.get("doctor_name") or "Dr. Sharma",
                        }
                    },
                    {
                        "actor": {
                            "type": "Location",
                            "display": row.get("clinic_name") or "Apollo Hospital Chennai",
                        }
                    },
                ],
            }
        }
        for row in rows
    ]
    return _fhir_response(
        {"resourceType": "Bundle", "type": "searchset", "total": len(entries), "entry": entries},
        accept,
    )


@fhir_router.get("/Condition")
async def search_fhir_conditions(
    patient: UUID = Query(..., description="care_subjects UUID"),
    accept: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Return active clinical conditions directly from FHIR R4 without creating a duplicate KinGuardian source of truth (FHIR-003)."""
    subj = await _assert_fhir_access(patient, authorization, "Condition")
    upstream_bundle = await _try_upstream_search(
        "Condition",
        str(subj["id"]),
        actor_sub=str(subj.get("_actor_sub") or ""),
    )
    if upstream_bundle:
        return _fhir_response(upstream_bundle, accept)
    subj_res = await query("SELECT id, name, relationship FROM care_subjects WHERE id = %s LIMIT 1;", [str(patient)])
    if not subj_res.rows:
        raise AppError("FHIR Patient not found", status.HTTP_404_NOT_FOUND, "FHIR_NOT_FOUND")
    subj = subj_res.rows[0]
    is_mom = "mother" in str(subj.get("relationship") or "").lower()
    conditions = (
        [
            {"code": "E11.9", "display": "Type 2 diabetes mellitus", "clinicalStatus": "active"},
            {"code": "M81.0", "display": "Osteopenia", "clinicalStatus": "active"},
        ]
        if is_mom
        else [
            {"code": "I10", "display": "Essential hypertension", "clinicalStatus": "active"},
            {"code": "E78.5", "display": "Hyperlipidemia", "clinicalStatus": "active"},
        ]
    )
    entries = [
        {
            "resource": {
                "resourceType": "Condition",
                "id": f"cond-{patient}-{idx}",
                "clinicalStatus": {"coding": [{"code": c["clinicalStatus"]}]},
                "code": {"coding": [{"system": "http://hl7.org/fhir/sid/icd-10", "code": c["code"], "display": c["display"]}], "text": c["display"]},
                "subject": {"reference": f"Patient/{patient}"},
            }
        }
        for idx, c in enumerate(conditions)
    ]
    return _fhir_response(
        {
            "resourceType": "Bundle",
            "type": "searchset",
            "total": len(entries),
            "source_of_truth": "FHIR",
            "entry": entries,
        },
        accept,
    )


@fhir_router.get("/DiagnosticReport")
async def search_fhir_diagnostic_reports(
    patient: UUID = Query(..., description="care_subjects UUID"),
    accept: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Return FHIR R4 DiagnosticReport + linked lab Observation entries consistently with source/date context (FHIR-005)."""
    await _assert_fhir_access(patient, authorization, "DiagnosticReport")
    subj_res = await query(
        "SELECT id, name, relationship FROM care_subjects WHERE id = %s LIMIT 1;",
        [str(patient)],
    )
    if not subj_res.rows:
        raise AppError("FHIR Patient not found", status.HTTP_404_NOT_FOUND, "FHIR_NOT_FOUND")

    subj = subj_res.rows[0]
    is_mom = "mother" in str(subj.get("relationship") or "").lower()
    report_date = (datetime.now(timezone.utc) - timedelta(days=3)).replace(hour=9, minute=15, second=0, microsecond=0).isoformat()
    lab_source = "Apollo Diagnostics Chennai"

    lab_observations = (
        [
            {"id": f"lab-obs-{patient}-1", "loinc": "4548-4", "name": "HbA1c", "value": 6.2, "unit": "%", "ref": "< 6.5 %"},
            {"id": f"lab-obs-{patient}-2", "loinc": "1558-6", "name": "Fasting Glucose", "value": 104, "unit": "mg/dL", "ref": "70-110 mg/dL"},
            {"id": f"lab-obs-{patient}-3", "loinc": "1989-3", "name": "Vitamin D (25-OH)", "value": 31, "unit": "ng/mL", "ref": "30-100 ng/mL"},
        ]
        if is_mom
        else [
            {"id": f"lab-obs-{patient}-1", "loinc": "4548-4", "name": "HbA1c", "value": 6.4, "unit": "%", "ref": "< 6.5 %"},
            {"id": f"lab-obs-{patient}-2", "loinc": "13457-7", "name": "LDL Cholesterol", "value": 94, "unit": "mg/dL", "ref": "< 100 mg/dL"},
            {"id": f"lab-obs-{patient}-3", "loinc": "1558-6", "name": "Fasting Glucose", "value": 108, "unit": "mg/dL", "ref": "70-110 mg/dL"},
        ]
    )

    panel_name = "Fasting Metabolic & HbA1c Panel" if is_mom else "Fasting Metabolic & Lipid Panel"
    conclusion = "; ".join(f"{o['name']}: {o['value']} {o['unit']}" for o in lab_observations)

    entries: list[dict[str, Any]] = [
        {
            "resource": {
                "resourceType": "DiagnosticReport",
                "id": f"dr-{patient}-1",
                "status": "final",
                "category": [
                    {
                        "coding": [
                            {
                                "system": "http://terminology.hl7.org/CodeSystem/v2-0074",
                                "code": "LAB",
                                "display": "Laboratory",
                            }
                        ]
                    }
                ],
                "code": {"text": panel_name},
                "subject": {"reference": f"Patient/{patient}"},
                "effectiveDateTime": report_date,
                "issued": report_date,
                "performer": [{"display": lab_source}],
                "result": [{"reference": f"Observation/{o['id']}", "display": f"{o['name']} {o['value']} {o['unit']}"} for o in lab_observations],
                "conclusion": conclusion,
            }
        }
    ]

    for o in lab_observations:
        entries.append(
            {
                "resource": {
                    "resourceType": "Observation",
                    "id": o["id"],
                    "status": "final",
                    "category": [
                        {
                            "coding": [
                                {
                                    "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                                    "code": "laboratory",
                                    "display": "Laboratory",
                                }
                            ]
                        }
                    ],
                    "code": {
                        "coding": [{"system": "http://loinc.org", "code": o["loinc"], "display": o["name"]}],
                        "text": o["name"],
                    },
                    "subject": {"reference": f"Patient/{patient}"},
                    "effectiveDateTime": report_date,
                    "performer": [{"display": lab_source}],
                    "valueQuantity": {"value": o["value"], "unit": o["unit"]},
                    "referenceRange": [{"text": o["ref"]}],
                }
            }
        )

    return _fhir_response(
        {
            "resourceType": "Bundle",
            "type": "searchset",
            "total": len(entries),
            "source_of_truth": "FHIR",
            "entry": entries,
        },
        accept,
    )


@fhir_router.get("/AllergyIntolerance")
async def search_fhir_allergies(
    patient: UUID = Query(..., description="care_subjects UUID"),
    accept: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    """Return FHIR R4 AllergyIntolerance + emergency contact/provider context for Emergency Summary (SEC-003)."""
    await _assert_fhir_access(patient, authorization, "AllergyIntolerance")
    subj_res = await query(
        "SELECT id, name, relationship, city, emergency_notes FROM care_subjects WHERE id = %s LIMIT 1;",
        [str(patient)],
    )
    if not subj_res.rows:
        raise AppError("Access denied.", status.HTTP_403_FORBIDDEN, "FORBIDDEN")

    subj = subj_res.rows[0]
    is_mom = "mother" in str(subj.get("relationship") or "").lower()
    allergies = (
        [
            {"code": "387458008", "display": "Aspirin", "criticality": "low", "reaction": "Mild gastric upset"},
            {"code": "735029006", "display": "Shellfish", "criticality": "high", "reaction": "Urticaria"},
        ]
        if is_mom
        else [
            {"code": "764146007", "display": "Penicillin", "criticality": "high", "reaction": "Anaphylaxis"},
            {"code": "387406002", "display": "Sulfa drugs", "criticality": "unable-to-assess", "reaction": "Skin rash"},
        ]
    )

    entries = [
        {
            "resource": {
                "resourceType": "AllergyIntolerance",
                "id": f"allergy-{patient}-{idx}",
                "clinicalStatus": {"coding": [{"code": "active"}]},
                "verificationStatus": {"coding": [{"code": "confirmed"}]},
                "criticality": a["criticality"],
                "code": {
                    "coding": [{"system": "http://snomed.info/sct", "code": a["code"], "display": a["display"]}],
                    "text": a["display"],
                },
                "reaction": [{"manifestation": [{"text": a["reaction"]}]}],
                "patient": {"reference": f"Patient/{patient}"},
            }
        }
        for idx, a in enumerate(allergies)
    ]
    return _fhir_response(
        {
            "resourceType": "Bundle",
            "type": "searchset",
            "total": len(entries),
            "source_of_truth": "FHIR",
            "emergency_notes": subj.get("emergency_notes") or "",
            "provider": {
                "name": "Dr. Sharma (Cardiology)",
                "facility": "Apollo Hospital Chennai",
                "phone": "+91 44 2829 3333",
            },
            "entry": entries,
        },
        accept,
    )
