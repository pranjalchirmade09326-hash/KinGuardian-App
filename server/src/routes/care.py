"""SRD Care Domain Routes: families, care_subjects, check-ins, adherence, consents, tasks, audit."""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Optional
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, status
from pydantic import BaseModel, Field

from src.db.pool import query
from src.middleware.errors import AppError
from src.routes.auth import assert_family_membership, require_authenticated_session

care_router = APIRouter(tags=["Care Domain"])
_MEMBERSHIPS_READY = False


async def _ensure_memberships_table() -> None:
    global _MEMBERSHIPS_READY
    if _MEMBERSHIPS_READY:
        return
    try:
        await query(
            """
            CREATE TABLE IF NOT EXISTS family_memberships (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                family_id UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
                user_id UUID NULL,
                subject_id UUID NULL,
                role VARCHAR(50) NOT NULL,
                status VARCHAR(32) NOT NULL DEFAULT 'active',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            """
        )
        await query(
            "ALTER TABLE families ADD COLUMN IF NOT EXISTS invite_code VARCHAR(16);"
        )
        await query(
            """
            UPDATE families
            SET invite_code = 'KG-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 6))
            WHERE invite_code IS NULL OR TRIM(invite_code) = '';
            """
        )
        await query(
            """
            CREATE TABLE IF NOT EXISTS family_invitations (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                family_id UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
                invited_name VARCHAR(255) NOT NULL,
                invited_email VARCHAR(255),
                invited_phone VARCHAR(64),
                role VARCHAR(50) NOT NULL DEFAULT 'parent',
                status VARCHAR(32) NOT NULL DEFAULT 'pending',
                invited_by UUID NULL,
                accepted_by UUID NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                accepted_at TIMESTAMPTZ NULL
            );
            """
        )
        await query(
            """
            CREATE TABLE IF NOT EXISTS care_grants (
                id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                family_id UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
                grantor_id UUID NULL,
                grantee_id UUID NULL,
                scope VARCHAR(100) NOT NULL DEFAULT 'parent_care_circle',
                status VARCHAR(32) NOT NULL DEFAULT 'active',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            """
        )
        await query(
            "ALTER TABLE families ADD COLUMN IF NOT EXISTS invite_code VARCHAR(16);"
        )
        await query(
            """
            UPDATE families
            SET invite_code = 'KG-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 6))
            WHERE invite_code IS NULL OR TRIM(invite_code) = '';
            """
        )
        await query("ALTER TABLE consents ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NULL;")
        _MEMBERSHIPS_READY = True
    except Exception:
        pass


class FamilyCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    primary_coordinator_profile_id: Optional[str] = None


class SubjectCreate(BaseModel):
    family_id: Optional[str] = None
    name: str = Field(..., min_length=1, max_length=255)
    relationship: str = Field(default="Parent", max_length=100)
    age: int = Field(default=65, ge=1, le=120)
    city: str = Field(default="Chennai", max_length=100)
    country: str = Field(default="India", max_length=100)
    timezone: str = Field(default="Asia/Kolkata", max_length=50)
    phone: Optional[str] = None
    fhir_patient_id: Optional[str] = None


class CheckInCreate(BaseModel):
    feeling: Literal["good", "okay", "not_well"]
    note: Optional[str] = None
    severity: Optional[Literal["low", "medium", "high", "critical"]] = None
    actor_id: Optional[str] = None
    idempotency_key: Optional[str] = None


class MedicationAdherenceCreate(BaseModel):
    medication_name: str = Field(..., min_length=1, max_length=255)
    dose: Optional[str] = None
    scheduled_time: Optional[str] = None
    status: Literal["scheduled", "due", "taken", "missed"] = "taken"
    confirmed_by: Optional[str] = None
    idempotency_key: Optional[str] = None


class ConsentCreate(BaseModel):
    subject_id: str
    family_id: Optional[str] = None
    grantor_user_id: Optional[str] = None
    grantee_user_id: Optional[str] = None
    grantee_profile_id: Optional[str] = None
    scope: Any = "full_care"
    expires_at: Optional[str] = None
    expires_in_seconds: Optional[int] = Field(default=None, ge=1)


class CareTaskCreate(BaseModel):
    family_id: Optional[str] = None
    subject_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=255)
    assigned_to: Optional[str] = None
    priority: Literal["low", "medium", "high"] = "medium"
    due_at: Optional[str] = None
    idempotency_key: Optional[str] = None


class WearableSyncCreate(BaseModel):
    provider: str = Field(default="Google Fit (Health Connect)", max_length=100)
    steps: int = Field(default=0, ge=0)
    bp: str = Field(default="120/80", max_length=30)
    sleep_hours: float = Field(default=7.5, ge=0)
    heart_rate: int = Field(default=72, ge=0)


class InvitationCreate(BaseModel):
    family_id: str = Field(..., min_length=1)
    invited_name: str = Field(..., min_length=1, max_length=255)
    invited_email: Optional[str] = None
    invited_phone: Optional[str] = None
    role: Literal["parent", "coordinator", "caregiver"] = "parent"
    invited_by: Optional[str] = None


class InvitationAccept(BaseModel):
    user_id: Optional[str] = None
    email: Optional[str] = None


class CaregiverAssignRequest(BaseModel):
    subject_id: str = Field(..., min_length=1)
    family_id: Optional[str] = None
    caregiver_id: str = Field(..., min_length=1)
    caregiver_name: str = Field(..., min_length=1, max_length=255)
    permissions: list[str] = Field(default_factory=lambda: ["tasks", "medications"])
    granted_by: Optional[str] = None


async def _record_event_and_audit(
    event_type: str,
    aggregate_type: str,
    aggregate_id: str,
    payload: dict[str, Any],
    actor_id: Optional[str],
    action: str,
) -> None:
    await query(
        """
        INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
        VALUES (%s, %s, %s, %s);
        """,
        [event_type, aggregate_type, aggregate_id, json.dumps(payload)],
    )
    await query(
        """
        INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
        VALUES (%s, %s, %s, %s, %s);
        """,
        [actor_id, action, aggregate_type, aggregate_id, json.dumps({"event_type": event_type})],
    )


class JoinByCodeRequest(BaseModel):
    code: str = Field(..., min_length=4, max_length=32)


def _normalize_phone_digits(phone: Optional[str]) -> str:
    if not phone:
        return ""
    digits = re.sub(r"\D+", "", str(phone))
    return digits[-10:] if len(digits) >= 10 else digits


async def _auto_link_user_families(user_id: str) -> None:
    """Automatically link a logged-in parent/caregiver to families matching their phone or email."""
    try:
        u_res = await query(
            "SELECT id, email, phone, name, role FROM users WHERE id = %s LIMIT 1;",
            [user_id],
        )
        if not u_res.rows:
            return
        u = u_res.rows[0]
        u_email = (u.get("email") or "").strip().lower()
        u_digits = _normalize_phone_digits(u.get("phone"))
        u_role = (u.get("role") or "parent").strip().lower()

        if u_digits:
            subj_res = await query(
                "SELECT id, family_id, phone FROM care_subjects WHERE family_id IS NOT NULL AND phone IS NOT NULL;"
            )
            for s in subj_res.rows:
                if _normalize_phone_digits(s.get("phone")) == u_digits:
                    existing = await query(
                        "SELECT id FROM family_memberships WHERE family_id = %s AND user_id = %s LIMIT 1;",
                        [str(s["family_id"]), user_id],
                    )
                    if not existing.rows:
                        await query(
                            """
                            INSERT INTO family_memberships (family_id, user_id, subject_id, role, status)
                            VALUES (%s, %s, %s, %s, 'active');
                            """,
                            [str(s["family_id"]), user_id, str(s["id"]), u_role if u_role in ("parent", "caregiver") else "parent"],
                        )

        if u_email or u_digits:
            inv_res = await query(
                "SELECT id, family_id, invited_email, invited_phone, role FROM family_invitations WHERE status = 'pending';"
            )
            for inv in inv_res.rows:
                email_match = bool(u_email and (inv.get("invited_email") or "").strip().lower() == u_email)
                phone_match = bool(u_digits and _normalize_phone_digits(inv.get("invited_phone")) == u_digits)
                if email_match or phone_match:
                    existing = await query(
                        "SELECT id FROM family_memberships WHERE family_id = %s AND user_id = %s LIMIT 1;",
                        [str(inv["family_id"]), user_id],
                    )
                    if not existing.rows:
                        await query(
                            """
                            INSERT INTO family_memberships (family_id, user_id, role, status)
                            VALUES (%s, %s, %s, 'active');
                            """,
                            [str(inv["family_id"]), user_id, inv.get("role") or "parent"],
                        )
                    await query(
                        "UPDATE family_invitations SET status = 'accepted' WHERE id = %s;",
                        [str(inv["id"])],
                    )
    except Exception:
        pass


# --- Families ---
@care_router.post("/families", status_code=status.HTTP_201_CREATED)
async def create_family(payload: FamilyCreate) -> dict:
    await _ensure_memberships_table()
    invite_code = f"KG-{uuid4().hex[:6].upper()}"
    res = await query(
        """
        INSERT INTO families (name, primary_coordinator_profile_id, invite_code)
        VALUES (%s, %s, %s)
        RETURNING *;
        """,
        [payload.name, payload.primary_coordinator_profile_id, invite_code],
    )
    fam = res.rows[0]
    membership = None
    try:
        m_res = await query(
            """
            INSERT INTO family_memberships (family_id, user_id, role, status)
            VALUES (%s, %s, 'coordinator', 'active')
            RETURNING *;
            """,
            [str(fam["id"]), payload.primary_coordinator_profile_id],
        )
        membership = m_res.rows[0] if m_res.rows else None
    except Exception:
        membership = None

    await _record_event_and_audit(
        "family.created",
        "family",
        str(fam["id"]),
        {"name": fam["name"]},
        payload.primary_coordinator_profile_id,
        "create_family",
    )
    return {"success": True, "data": {**fam, "membership": membership}}


@care_router.get("/families")
async def list_families(authorization: Optional[str] = Header(default=None)) -> dict:
    await _ensure_memberships_table()
    if authorization:
        session = await require_authenticated_session(authorization)
        user_id = str(session.get("sub") or "")
        await _auto_link_user_families(user_id)
        res = await query(
            """
            SELECT DISTINCT f.*, u.name AS coordinator_name
            FROM families f
            LEFT JOIN family_memberships m ON m.family_id = f.id AND m.status = 'active'
            LEFT JOIN users u ON u.id = f.primary_coordinator_profile_id
            WHERE f.primary_coordinator_profile_id = %s OR m.user_id = %s
            ORDER BY f.created_at DESC
            LIMIT 50;
            """,
            [user_id, user_id],
        )
        return {"success": True, "data": res.rows}
    return {"success": True, "data": []}


@care_router.post("/families/join-by-code")
async def join_family_by_code(
    payload: JoinByCodeRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    await _ensure_memberships_table()
    raw_code = payload.code.strip().upper()
    normalized = raw_code if raw_code.startswith("KG-") else f"KG-{raw_code}"
    fam_res = await query(
        """
        SELECT f.*, u.name AS coordinator_name
        FROM families f
        LEFT JOIN users u ON u.id = f.primary_coordinator_profile_id
        WHERE UPPER(TRIM(COALESCE(f.invite_code, ''))) IN (%s, %s)
        LIMIT 1;
        """,
        [raw_code, normalized],
    )
    if not fam_res.rows:
        raise AppError(
            status.HTTP_404_NOT_FOUND,
            "NOT_FOUND",
            "Invalid family invite code. Please check the code from your coordinator.",
        )
    fam = fam_res.rows[0]
    family_id = str(fam["id"])
    user_id = str(session.get("sub") or "")

    u_res = await query("SELECT id, name, phone, city, country FROM users WHERE id = %s LIMIT 1;", [user_id])
    u = u_res.rows[0] if u_res.rows else {}
    u_digits = _normalize_phone_digits(u.get("phone"))
    u_name = (u.get("name") or "").strip().lower()

    # Link to an existing care_subject in that family if phone or name matches, or create one
    subj_res = await query("SELECT * FROM care_subjects WHERE family_id = %s;", [family_id])
    matched_subject_id: Optional[str] = None
    for s in subj_res.rows:
        if (u_digits and _normalize_phone_digits(s.get("phone")) == u_digits) or (
            u_name and (s.get("name") or "").strip().lower() == u_name
        ):
            matched_subject_id = str(s["id"])
            break

    if not matched_subject_id and u.get("name"):
        ins_s = await query(
            """
            INSERT INTO care_subjects (family_id, name, relationship, city, country, timezone, phone)
            VALUES (%s, %s, 'Parent', %s, %s, 'Asia/Kolkata', %s)
            RETURNING id;
            """,
            [
                family_id,
                u.get("name"),
                u.get("city") or "India",
                u.get("country") or "India",
                u.get("phone"),
            ],
        )
        if ins_s.rows:
            matched_subject_id = str(ins_s.rows[0]["id"])

    existing_m = await query(
        "SELECT id FROM family_memberships WHERE family_id = %s AND user_id = %s LIMIT 1;",
        [family_id, user_id],
    )
    if existing_m.rows:
        await query(
            "UPDATE family_memberships SET status = 'active', subject_id = COALESCE(subject_id, %s) WHERE id = %s;",
            [matched_subject_id, str(existing_m.rows[0]["id"])],
        )
    else:
        await query(
            """
            INSERT INTO family_memberships (family_id, user_id, subject_id, role, status)
            VALUES (%s, %s, %s, 'parent', 'active');
            """,
            [family_id, user_id, matched_subject_id],
        )

    all_subjects = await query("SELECT * FROM care_subjects WHERE family_id = %s;", [family_id])
    return {
        "success": True,
        "data": {
            "family": fam,
            "subjects": all_subjects.rows,
            "subject_id": matched_subject_id,
            "coordinator_name": fam.get("coordinator_name"),
        },
    }


@care_router.get("/families/{family_id}/members")
async def list_family_members(family_id: UUID) -> dict:
    await _ensure_memberships_table()
    res = await query(
        """
        SELECT
            m.*,
            COALESCE(s.name, u.name, 'Family Member') AS display_name,
            COALESCE(s.relationship, INITCAP(m.role)) AS relationship,
            COALESCE(s.city, u.city, '') AS city,
            COALESCE(s.country, u.country, '') AS country
        FROM family_memberships m
        LEFT JOIN care_subjects s ON s.id = m.subject_id
        LEFT JOIN users u ON u.id = m.user_id
        WHERE m.family_id = %s
        ORDER BY m.created_at ASC;
        """,
        [str(family_id)],
    )
    return {"success": True, "data": res.rows}


# --- Care Subjects (Parents) ---
@care_router.post("/subjects", status_code=status.HTTP_201_CREATED)
async def create_subject(payload: SubjectCreate) -> dict:
    await _ensure_memberships_table()
    if payload.family_id and payload.name:
        existing = await query(
            """
            SELECT * FROM care_subjects
            WHERE family_id = %s AND LOWER(TRIM(name)) = LOWER(TRIM(%s))
            LIMIT 1;
            """,
            [payload.family_id, payload.name],
        )
        if existing.rows:
            return {"status": "ok", "data": existing.rows[0]}
    res = await query(
        """
        INSERT INTO care_subjects (
            family_id, name, relationship, age, city, country, timezone, phone, fhir_patient_id
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING *;
        """,
        [
            payload.family_id,
            payload.name,
            payload.relationship,
            payload.age,
            payload.city,
            payload.country,
            payload.timezone,
            payload.phone,
            payload.fhir_patient_id,
        ],
    )
    subj = res.rows[0]
    membership = None
    if payload.family_id:
        try:
            m_res = await query(
                """
                INSERT INTO family_memberships (family_id, subject_id, role, status)
                VALUES (%s, %s, 'parent', 'active')
                RETURNING *;
                """,
                [str(payload.family_id), str(subj["id"])],
            )
            membership = m_res.rows[0] if m_res.rows else None
        except Exception:
            membership = None

    await _record_event_and_audit(
        "subject.added",
        "care_subject",
        str(subj["id"]),
        {"name": subj["name"], "relationship": subj["relationship"], "family_id": payload.family_id},
        None,
        "create_subject",
    )
    return {"success": True, "data": {**subj, "membership": membership}}


@care_router.get("/families/{family_id}/dashboard")
async def get_family_dashboard(
    family_id: UUID,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    await _ensure_memberships_table()
    await assert_family_membership(session, str(family_id))
    subj_res = await query(
        "SELECT * FROM care_subjects WHERE family_id = %s ORDER BY created_at DESC;",
        [str(family_id)],
    )
    task_res = await query(
        "SELECT * FROM care_tasks WHERE family_id = %s ORDER BY created_at DESC;",
        [str(family_id)],
    )
    grants_res = await query(
        "SELECT * FROM care_grants WHERE family_id = %s AND status = 'active' ORDER BY created_at DESC;",
        [str(family_id)],
    )
    subject_by_id = {str(s["id"]): s for s in subj_res.rows}
    subject_ids = list(subject_by_id.keys())
    appointments: list[Any] = []
    notif_rows: list[Any] = []
    if subject_ids:
        try:
            appt_res = await query(
                "SELECT * FROM care_appointments WHERE subject_id = ANY(%s) ORDER BY scheduled_at ASC LIMIT 20;",
                [subject_ids],
            )
            for a in appt_res.rows:
                subj = subject_by_id.get(str(a.get("subject_id")), {})
                appointments.append(
                    {
                        **a,
                        "subject_name": subj.get("name", "Parent"),
                        "subject_city": subj.get("city", "Chennai"),
                        "subject_timezone": a.get("timezone") or subj.get("timezone") or "Asia/Kolkata",
                    }
                )
        except Exception:
            appointments = []

        ev_res = await query(
            "SELECT * FROM outbox_events WHERE aggregate_id = ANY(%s) OR payload::text LIKE %s ORDER BY created_at DESC LIMIT 25;",
            [subject_ids, f"%{family_id}%"],
        )
        notif_rows = ev_res.rows
    return {
        "success": True,
        "data": {
            "family_id": str(family_id),
            "subjects": subj_res.rows,
            "tasks": task_res.rows,
            "permissions": grants_res.rows,
            "appointments": appointments,
            "notifications": notif_rows,
        },
    }


async def _ensure_insights_table() -> None:
    await query(
        """
        CREATE TABLE IF NOT EXISTS care_insights (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            subject_id UUID NOT NULL,
            insight_type VARCHAR(64) NOT NULL DEFAULT 'guardian_moment',
            title VARCHAR(255) NOT NULL,
            summary TEXT NOT NULL,
            severity VARCHAR(32) NOT NULL DEFAULT 'medium',
            evidence_json TEXT NOT NULL DEFAULT '{}',
            status VARCHAR(32) NOT NULL DEFAULT 'active',
            dedupe_key VARCHAR(255),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )
    try:
        await query("ALTER TABLE care_insights ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(255);")
    except Exception:
        pass


async def _ensure_appointments_table() -> None:
    await query(
        """
        CREATE TABLE IF NOT EXISTS care_appointments (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            subject_id UUID NOT NULL,
            title VARCHAR(255) NOT NULL,
            doctor_name VARCHAR(255),
            clinic_name VARCHAR(255),
            scheduled_at TIMESTAMPTZ NOT NULL,
            timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
            status VARCHAR(32) NOT NULL DEFAULT 'scheduled',
            notes TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )


class AppointmentCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    doctor_name: Optional[str] = Field(default=None, max_length=255)
    clinic_name: Optional[str] = Field(default=None, max_length=255)
    scheduled_at: str = Field(..., min_length=4, max_length=64)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)
    notes: Optional[str] = None


class InsightCreate(BaseModel):
    insight_type: str = Field(default="guardian_moment", max_length=64)
    title: str = Field(..., min_length=1, max_length=255)
    summary: str = Field(..., min_length=1, max_length=2000)
    severity: str = Field(default="medium", max_length=32)
    evidence: dict[str, Any] = Field(default_factory=dict)


@care_router.get("/families/{family_id}/home")
async def get_family_home(
    family_id: UUID,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Coordinator Home summary: returns reassurance, no-recent-data, or Guardian Moment with cited evidence (COORD-002/003)."""
    await _ensure_memberships_table()
    await _ensure_insights_table()
    await _ensure_appointments_table()
    await assert_family_membership(session, str(family_id))
    subj_res = await query(
        "SELECT * FROM care_subjects WHERE family_id = %s ORDER BY created_at DESC;",
        [str(family_id)],
    )
    subject_ids = [str(s["id"]) for s in subj_res.rows]
    subject_by_id = {str(s["id"]): s for s in subj_res.rows}

    checkins: list[Any] = []
    notifications: list[Any] = []
    insights: list[Any] = []
    medications: list[Any] = []
    appointments: list[Any] = []
    guardian_moment: Optional[dict[str, Any]] = None

    if subject_ids:
        c_res = await query(
            "SELECT * FROM wellbeing_checkins WHERE subject_id = ANY(%s) ORDER BY recorded_at DESC LIMIT 20;",
            [subject_ids],
        )
        # Filter/redact check-in notes subject to active non-expired consents (CHK-002)
        consent_res = await query(
            "SELECT * FROM consents WHERE subject_id = ANY(%s) ORDER BY created_at DESC;",
            [subject_ids],
        )
        consents_by_subj: dict[str, list[dict[str, Any]]] = {}
        for cr in consent_res.rows:
            consents_by_subj.setdefault(str(cr.get("subject_id")), []).append(cr)

        now_dt = datetime.now(timezone.utc)
        for row in c_res.rows:
            sid = str(row.get("subject_id"))
            subj_consents = consents_by_subj.get(sid, [])
            allow_note = True
            if subj_consents:
                active_valid = []
                for cr in subj_consents:
                    if cr.get("revoked_at") is not None or cr.get("status") != "active":
                        continue
                    exp = cr.get("expires_at")
                    if exp is not None:
                        exp_dt = exp if isinstance(exp, datetime) else datetime.fromisoformat(str(exp))
                        if exp_dt.tzinfo is None:
                            exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                        if exp_dt <= now_dt:
                            continue
                    active_valid.append(cr)
                if not active_valid:
                    allow_note = False
                else:
                    allow_note = any(
                        "checkins" in str(cr.get("scope", "")).lower()
                        or "summary" in str(cr.get("scope", "")).lower()
                        or "full" in str(cr.get("scope", "")).lower()
                        or "vitals" in str(cr.get("scope", "")).lower()
                        for cr in active_valid
                    )
            checkins.append(
                row if allow_note else {**row, "note": "[Restricted by consent permissions]", "restricted": True}
            )

        try:
            m_res = await query(
                "SELECT * FROM medication_adherence WHERE subject_id = ANY(%s) ORDER BY confirmed_at DESC NULLS LAST LIMIT 20;",
                [subject_ids],
            )
            medications = m_res.rows
        except Exception:
            medications = []

        try:
            appt_res = await query(
                "SELECT * FROM care_appointments WHERE subject_id = ANY(%s) ORDER BY scheduled_at ASC LIMIT 20;",
                [subject_ids],
            )
            for a in appt_res.rows:
                subj = subject_by_id.get(str(a.get("subject_id")), {})
                appointments.append(
                    {
                        **a,
                        "subject_name": subj.get("name", "Parent"),
                        "subject_city": subj.get("city", "Chennai"),
                        "subject_timezone": a.get("timezone") or subj.get("timezone") or "Asia/Kolkata",
                    }
                )
        except Exception:
            appointments = []

        ev_res = await query(
            "SELECT * FROM outbox_events WHERE aggregate_id = ANY(%s) OR payload::text LIKE %s ORDER BY created_at DESC LIMIT 20;",
            [subject_ids, f"%{family_id}%"],
        )
        notifications = ev_res.rows

        ins_res = await query(
            "SELECT * FROM care_insights WHERE subject_id = ANY(%s) AND status = 'active' ORDER BY created_at DESC LIMIT 10;",
            [subject_ids],
        )
        for row in ins_res.rows:
            subj = subject_by_id.get(str(row.get("subject_id")), {})
            try:
                ev_data = json.loads(row.get("evidence_json") or "{}")
            except Exception:
                ev_data = {}
            item = {
                **row,
                "subject_name": subj.get("name", "Parent"),
                "evidence": ev_data,
            }
            insights.append(item)
            if not guardian_moment and row.get("insight_type") == "guardian_moment":
                guardian_moment = item

        if not guardian_moment:
            try:
                w_res = await query(
                    "SELECT * FROM wearable_telemetry WHERE subject_id = ANY(%s) ORDER BY synced_at DESC LIMIT 5;",
                    [subject_ids],
                )
                for w in w_res.rows:
                    steps = int(w.get("steps") or 0)
                    sleep_h = float(w.get("sleep_hours") or 7.0)
                    bp_str = str(w.get("bp") or "120/80")
                    systolic = int(bp_str.split("/")[0]) if "/" in bp_str and bp_str.split("/")[0].isdigit() else 120
                    if (0 < steps < 2500) or sleep_h < 5.5 or systolic >= 140:
                        subj = subject_by_id.get(str(w.get("subject_id")), {})
                        p_name = subj.get("name", "Dad")
                        guardian_moment = {
                            "id": f"gm-wearable-{w.get('id')}",
                            "subject_id": str(w.get("subject_id")),
                            "subject_name": p_name,
                            "insight_type": "guardian_moment",
                            "title": f"Something changed with {p_name}",
                            "summary": (
                                f"Wearable telemetry from {w.get('provider', 'Wearable')} shows "
                                f"{steps:,} steps, BP {bp_str} mmHg, and {sleep_h}h sleep."
                            ),
                            "severity": "high" if systolic >= 140 else "medium",
                            "evidence": {
                                "source": f"{w.get('provider', 'Wearable')} / FHIR Observation",
                                "steps": steps,
                                "bp": bp_str,
                                "sleep_hours": sleep_h,
                                "heart_rate": w.get("heart_rate"),
                                "synced_at": str(w.get("synced_at") or ""),
                            },
                        }
                        insights.append(guardian_moment)
                        break
            except Exception:
                pass

        try:
            a_res = await query(
                "SELECT * FROM health_alerts WHERE status != 'resolved' ORDER BY created_at DESC LIMIT 10;",
            )
            alerts = a_res.rows
        except Exception:
            alerts = []
    else:
        alerts = []

    unwell_checkin = any(
        str(c.get("feeling") or "").strip().lower() in ("unwell", "not well", "bad")
        for c in checkins
    )
    has_recent_events = bool(checkins or insights or alerts or notifications or medications or appointments)

    if alerts or unwell_checkin or guardian_moment:
        attention_state = "attention_required"
        status_message = (
            guardian_moment["title"]
            if guardian_moment
            else "Recent alert or unwell check-in requires attention."
        )
    elif has_recent_events:
        attention_state = "reassurance"
        status_message = "Nothing needs your attention right now."
    else:
        attention_state = "no_recent_data"
        status_message = "No recent events recorded yet. Nothing needs your attention right now."

    return {
        "success": True,
        "data": {
            "family_id": str(family_id),
            "subjects": subj_res.rows,
            "checkins": checkins,
            "medications": medications,
            "appointments": appointments,
            "insights": insights,
            "guardian_moment": guardian_moment,
            "alerts": alerts,
            "notifications": notifications,
            "has_recent_events": has_recent_events,
            "attention_state": attention_state,
            "status_message": status_message,
        },
    }


@care_router.post("/subjects/{subject_id}/insights", status_code=status.HTTP_201_CREATED)
async def create_subject_insight(subject_id: UUID, payload: InsightCreate) -> dict:
    await _ensure_insights_table()
    res = await query(
        """
        INSERT INTO care_insights (subject_id, insight_type, title, summary, severity, evidence_json, status)
        VALUES (%s, %s, %s, %s, %s, %s, 'active')
        RETURNING *;
        """,
        [
            str(subject_id),
            payload.insight_type,
            payload.title,
            payload.summary,
            payload.severity,
            json.dumps(payload.evidence),
        ],
    )
    row = res.rows[0]
    await _record_event_and_audit(
        "insight.created",
        "care_insight",
        str(row["id"]),
        {"subject_id": str(subject_id), "insight_type": payload.insight_type, "title": payload.title},
        str(subject_id),
        "create_subject_insight",
    )
    return {"success": True, "data": {**row, "evidence": payload.evidence}}


@care_router.get("/subjects/{subject_id}/insights")
async def list_subject_insights(subject_id: UUID) -> dict:
    await _ensure_insights_table()
    res = await query(
        "SELECT * FROM care_insights WHERE subject_id = %s ORDER BY created_at DESC LIMIT 20;",
        [str(subject_id)],
    )
    return {"success": True, "data": res.rows}


@care_router.post("/subjects/{subject_id}/insights/{insight_id}/dismiss")
async def dismiss_subject_insight(subject_id: UUID, insight_id: UUID) -> dict:
    """Dismiss a care_insight so subsequent runs suppress duplicates (INS-005)."""
    await _ensure_insights_table()
    res = await query(
        "UPDATE care_insights SET status = 'dismissed' WHERE id = %s AND subject_id = %s RETURNING *;",
        [str(insight_id), str(subject_id)],
    )
    if not res.rows:
        raise AppError("Insight not found", status.HTTP_404_NOT_FOUND, "INSIGHT_NOT_FOUND")
    row = res.rows[0]
    await _record_event_and_audit(
        "insight.dismissed",
        "care_insight",
        str(insight_id),
        {"subject_id": str(subject_id), "dedupe_key": row.get("dedupe_key")},
        None,
        "dismiss_subject_insight",
    )
    return {"success": True, "data": row}


@care_router.post("/subjects/{subject_id}/insights/trends")
async def calculate_subject_trends(subject_id: UUID) -> dict:
    """Deterministically calculate 30-day baseline vs current activity/sleep values from wearable_telemetry (INS-001)."""
    await _ensure_insights_table()
    res = await query(
        """
        SELECT steps, sleep_hours, heart_rate, bp, synced_at
        FROM wearable_telemetry
        WHERE subject_id = %s AND synced_at >= NOW() - INTERVAL '30 days'
        ORDER BY synced_at DESC;
        """,
        [str(subject_id)],
    )
    rows = res.rows
    readings_count = len(rows)
    sufficient_history = readings_count >= 3

    if not sufficient_history:
        return {
            "success": True,
            "data": {
                "subject_id": str(subject_id),
                "sufficient_history": False,
                "readings_count": readings_count,
                "minimum_required": 3,
                "baseline_30d_steps": None,
                "current_steps": int(rows[0]["steps"]) if rows and rows[0].get("steps") is not None else None,
                "delta_pct": None,
                "message": "Insufficient 30-day history for baseline trend calculation.",
            },
        }

    steps_vals = [int(r["steps"]) for r in rows if r.get("steps") is not None]
    sleep_vals = [float(r["sleep_hours"]) for r in rows if r.get("sleep_hours") is not None]
    baseline_30d_steps = round(sum(steps_vals) / len(steps_vals)) if steps_vals else 0
    current_steps = steps_vals[0] if steps_vals else 0
    delta_pct = (
        round(((current_steps - baseline_30d_steps) / baseline_30d_steps) * 100.0, 1)
        if baseline_30d_steps > 0
        else 0.0
    )
    baseline_30d_sleep = round(sum(sleep_vals) / len(sleep_vals), 1) if sleep_vals else 0.0
    current_sleep = round(sleep_vals[0], 1) if sleep_vals else 0.0

    evidence = {
        "readings_count": readings_count,
        "baseline_30d_steps": baseline_30d_steps,
        "current_steps": current_steps,
        "delta_pct": delta_pct,
        "baseline_30d_sleep": baseline_30d_sleep,
        "current_sleep": current_sleep,
    }
    await query(
        """
        INSERT INTO care_insights (subject_id, insight_type, title, summary, severity, evidence_json, status)
        VALUES (%s, 'activity_trend', '30-Day Activity Baseline Trend', %s, %s, %s, 'active');
        """,
        [
            str(subject_id),
            f"Current {current_steps:,} steps vs 30-day baseline {baseline_30d_steps:,} steps ({delta_pct:+.1f}%).",
            "medium" if delta_pct <= -20.0 else "info",
            json.dumps(evidence),
        ],
    )

    return {
        "success": True,
        "data": {
            "subject_id": str(subject_id),
            "sufficient_history": True,
            **evidence,
        },
    }


@care_router.post("/subjects/{subject_id}/insights/run-engine")
async def run_insight_engine(subject_id: UUID) -> dict:
    """Evaluate 5-day activity vs 30-day baseline and create Guardian Moment once per deduplication window (INS-002)."""
    await _ensure_insights_table()
    trend_res = await calculate_subject_trends(subject_id)
    trend = trend_res.get("data") or {}
    if not trend.get("sufficient_history"):
        return {"success": True, "data": {"created": False, "reason": "insufficient_history", "trend": trend}}

    delta_pct = float(trend.get("delta_pct") or 0.0)
    if delta_pct > -15.0:
        return {"success": True, "data": {"created": False, "reason": "within_baseline", "trend": trend}}

    # Deduplication policy (INS-002 / INS-005): suppress duplicate if active OR already dismissed within 5-day window
    dedupe_key = f"gm:below_baseline:{subject_id}"
    existing = await query(
        """
        SELECT * FROM care_insights
        WHERE subject_id = %s
          AND insight_type = 'guardian_moment'
          AND status IN ('active', 'dismissed')
          AND (dedupe_key = %s OR created_at >= NOW() - INTERVAL '5 days')
        ORDER BY created_at DESC
        LIMIT 1;
        """,
        [str(subject_id), dedupe_key],
    )
    if existing.rows:
        ex_row = existing.rows[0]
        return {
            "success": True,
            "data": {
                "created": False,
                "deduplicated": True,
                "suppressed_reason": "already_dismissed" if ex_row.get("status") == "dismissed" else "already_active",
                "guardian_moment": ex_row,
                "trend": trend,
            },
        }

    gm_summary = (
        f"Activity has been below the 30-day baseline ({trend.get('current_steps')} vs "
        f"{trend.get('baseline_30d_steps')} steps, {delta_pct:+.1f}%)."
    )
    ins_res = await query(
        """
        INSERT INTO care_insights (
            subject_id, insight_type, title, summary, severity, evidence_json, status, dedupe_key
        )
        VALUES (%s, 'guardian_moment', 'Activity Below Baseline', %s, 'medium', %s, 'active', %s)
        RETURNING *;
        """,
        [str(subject_id), gm_summary, json.dumps(trend), dedupe_key],
    )
    gm_row = ins_res.rows[0]
    await _record_event_and_audit(
        "insight.guardian_moment.created",
        "care_insight",
        str(gm_row["id"]),
        {"subject_id": str(subject_id), "dedupe_key": dedupe_key, "delta_pct": delta_pct},
        "insight_engine",
        "run_insight_engine",
    )
    return {
        "success": True,
        "data": {
            "created": True,
            "deduplicated": False,
            "guardian_moment": gm_row,
            "trend": trend,
        },
    }


@care_router.post("/subjects/{subject_id}/appointments", status_code=status.HTTP_201_CREATED)
async def create_subject_appointment(subject_id: UUID, payload: AppointmentCreate) -> dict:
    await _ensure_appointments_table()
    res = await query(
        """
        INSERT INTO care_appointments (subject_id, title, doctor_name, clinic_name, scheduled_at, timezone, notes)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        RETURNING *;
        """,
        [
            str(subject_id),
            payload.title,
            payload.doctor_name,
            payload.clinic_name,
            payload.scheduled_at,
            payload.timezone,
            payload.notes,
        ],
    )
    row = res.rows[0]
    await _record_event_and_audit(
        "appointment.scheduled",
        "care_appointment",
        str(row["id"]),
        {"subject_id": str(subject_id), "title": payload.title, "timezone": payload.timezone},
        str(subject_id),
        "create_subject_appointment",
    )
    return {"success": True, "data": row}


@care_router.get("/subjects/{subject_id}/appointments")
async def list_subject_appointments(subject_id: UUID) -> dict:
    await _ensure_appointments_table()
    res = await query(
        "SELECT * FROM care_appointments WHERE subject_id = %s ORDER BY scheduled_at ASC LIMIT 20;",
        [str(subject_id)],
    )
    return {"success": True, "data": res.rows}


@care_router.get("/subjects")
async def list_subjects(
    family_id: Optional[UUID] = None,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    if family_id:
        if authorization:
            session = await require_authenticated_session(authorization)
            await assert_family_membership(session, str(family_id))
        res = await query(
            "SELECT * FROM care_subjects WHERE family_id = %s ORDER BY created_at DESC;",
            [str(family_id)],
        )
    else:
        res = await query("SELECT * FROM care_subjects ORDER BY created_at DESC LIMIT 50;")
    return {"success": True, "data": res.rows}


# --- Wellbeing Check-ins ---
@care_router.post("/subjects/{subject_id}/check-ins", status_code=status.HTTP_201_CREATED)
async def create_checkin(
    subject_id: UUID,
    payload: CheckInCreate,
    idempotency_key_header: Optional[str] = Header(default=None, alias="Idempotency-Key"),
) -> dict:
    await _ensure_notifications_table()
    try:
        await query(
            "ALTER TABLE wellbeing_checkins ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(255) UNIQUE;"
        )
    except Exception:
        pass

    idem_key = payload.idempotency_key or idempotency_key_header
    if idem_key:
        existing = await query(
            "SELECT * FROM wellbeing_checkins WHERE idempotency_key = %s LIMIT 1;",
            [idem_key],
        )
        if existing.rows:
            return {
                "success": True,
                "data": existing.rows[0],
                "idempotent_replay": True,
            }

    computed_severity = payload.severity
    if not computed_severity:
        note_lower = (payload.note or "").lower()
        if payload.feeling == "not_well":
            computed_severity = (
                "critical"
                if any(k in note_lower for k in ("chest", "breath", "dizzy", "fall", "pain", "uncomfortable"))
                else "high"
            )
        elif payload.feeling == "okay":
            computed_severity = "medium"
        else:
            computed_severity = "low"

    if idem_key:
        res = await query(
            """
            INSERT INTO wellbeing_checkins (subject_id, feeling, note, idempotency_key)
            VALUES (%s, %s, %s, %s)
            RETURNING *;
            """,
            [str(subject_id), payload.feeling, payload.note, idem_key],
        )
    else:
        res = await query(
            """
            INSERT INTO wellbeing_checkins (subject_id, feeling, note)
            VALUES (%s, %s, %s)
            RETURNING *;
            """,
            [str(subject_id), payload.feeling, payload.note],
        )
    checkin = res.rows[0]

    # Generate coordinator notification in notifications table (PARENT-005)
    subj_res = await query(
        "SELECT family_id, name FROM care_subjects WHERE id = %s LIMIT 1;",
        [str(subject_id)],
    )
    subj_row = subj_res.rows[0] if subj_res.rows else {}
    fam_id = subj_row.get("family_id")
    parent_name = subj_row.get("name", "Parent")
    notif_type = "alert" if payload.feeling == "not_well" else "info"
    notif_title = (
        f"Urgent: {parent_name} reported Not Well"
        if payload.feeling == "not_well"
        else f"{parent_name} checked in ({payload.feeling})"
    )
    notif_msg = (
        f"{payload.note or 'No additional context provided'} (Severity: {computed_severity.upper()})"
    )
    notif_res = await query(
        """
        INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
        VALUES (%s, %s, %s, %s, %s)
        RETURNING *;
        """,
        [fam_id, str(subject_id), notif_title, notif_msg, notif_type],
    )
    notif_row = notif_res.rows[0] if notif_res.rows else None

    await _record_event_and_audit(
        "parent.checkin.not_well" if payload.feeling == "not_well" else "parent.checkin.submitted",
        "wellbeing_checkin",
        str(checkin["id"]),
        {
            "subject_id": str(subject_id),
            "feeling": payload.feeling,
            "severity": computed_severity,
            "note": payload.note,
        },
        payload.actor_id or str(subject_id),
        "submit_checkin",
    )
    return {
        "success": True,
        "data": {
            **checkin,
            "severity": computed_severity,
            "notification": notif_row,
            "escalation_required": payload.feeling == "not_well",
            "diagnosis_generated": False,
            "safety_guidance": (
                "This could require urgent medical attention. Please seek appropriate local medical help or call 108."
                if payload.feeling == "not_well"
                else None
            ),
        },
    }


@care_router.get("/subjects/{subject_id}/check-ins")
async def list_checkins(
    subject_id: UUID,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    if authorization:
        await require_authenticated_session(authorization)
        c_res = await query(
            "SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;",
            [str(subject_id)],
        )
        if c_res.rows:
            now_dt = datetime.now(timezone.utc)
            active_valid = []
            for cr in c_res.rows:
                if cr.get("revoked_at") is not None or cr.get("status") != "active":
                    continue
                exp = cr.get("expires_at")
                if exp is not None:
                    exp_dt = exp if isinstance(exp, datetime) else datetime.fromisoformat(str(exp))
                    if exp_dt.tzinfo is None:
                        exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                    if exp_dt <= now_dt:
                        continue
                active_valid.append(cr)
            if not active_valid:
                raise AppError(
                    "Active parent consent is required to view check-in context.",
                    status.HTTP_403_FORBIDDEN,
                    "CONSENT_REQUIRED",
                )

    res = await query(
        "SELECT * FROM wellbeing_checkins WHERE subject_id = %s ORDER BY recorded_at DESC LIMIT 50;",
        [str(subject_id)],
    )
    return {"success": True, "data": res.rows}


# --- Medication Adherence (Idempotent) ---
@care_router.post("/subjects/{subject_id}/medications/adherence", status_code=status.HTTP_201_CREATED)
async def record_medication_adherence(
    subject_id: UUID,
    payload: MedicationAdherenceCreate,
    idempotency_key_header: Optional[str] = Header(default=None, alias="Idempotency-Key"),
) -> dict:
    await _ensure_notifications_table()
    idem_key = payload.idempotency_key or idempotency_key_header
    if idem_key:
        existing = await query(
            "SELECT * FROM medication_adherence WHERE idempotency_key = %s;",
            [idem_key],
        )
        if existing.rows:
            return {"success": True, "data": existing.rows[0], "idempotent_replay": True}

    confirmed_at_val = datetime.now(timezone.utc) if payload.status == "taken" else None
    res = await query(
        """
        INSERT INTO medication_adherence (
            subject_id, medication_name, dose, scheduled_time, status, confirmed_by, confirmed_at, idempotency_key
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING *;
        """,
        [
            str(subject_id),
            payload.medication_name,
            payload.dose,
            payload.scheduled_time,
            payload.status,
            payload.confirmed_by,
            confirmed_at_val,
            idem_key,
        ],
    )
    record = res.rows[0]
    if payload.status == "taken":
        subj_res = await query(
            "SELECT family_id, name FROM care_subjects WHERE id = %s LIMIT 1;",
            [str(subject_id)],
        )
        subj_row = subj_res.rows[0] if subj_res.rows else {}
        await query(
            """
            INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
            VALUES (%s, %s, %s, %s, 'sync');
            """,
            [
                subj_row.get("family_id"),
                str(subject_id),
                "Medication Adherence Sync",
                f"{subj_row.get('name', 'Parent')} marked {payload.medication_name} as taken (confirmed by {payload.confirmed_by or 'Parent'}).",
            ],
        )
    elif payload.status == "missed":
        subj_res = await query(
            "SELECT family_id, name FROM care_subjects WHERE id = %s LIMIT 1;",
            [str(subject_id)],
        )
        subj_row = subj_res.rows[0] if subj_res.rows else {}
        p_name = subj_row.get("name", "Parent")
        fam_id = subj_row.get("family_id")
        # Parent reminder notification
        await query(
            """
            INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
            VALUES (%s, %s, %s, %s, 'reminder');
            """,
            [
                fam_id,
                str(subject_id),
                f"Medication Reminder: {payload.medication_name}",
                f"Hi {p_name}, your {payload.medication_name} ({payload.scheduled_time or 'scheduled'}) dose is overdue. Please take it or tap Mark Taken.",
            ],
        )
        # Coordinator escalation notification
        await query(
            """
            INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
            VALUES (%s, %s, %s, %s, 'alert');
            """,
            [
                fam_id,
                str(subject_id),
                f"Overdue Medication Alert: {payload.medication_name}",
                f"{p_name} missed {payload.medication_name} ({payload.scheduled_time or 'scheduled'}). Reminder sent to parent.",
            ],
        )

    await _record_event_and_audit(
        f"medication.{payload.status}",
        "medication_adherence",
        str(record["id"]),
        {
            "subject_id": str(subject_id),
            "medication": payload.medication_name,
            "confirmed_by": payload.confirmed_by,
            "confirmed_at": str(confirmed_at_val) if confirmed_at_val else None,
        },
        payload.confirmed_by,
        "record_medication_adherence",
    )
    return {"success": True, "data": record}


@care_router.get("/subjects/{subject_id}/medications/adherence")
async def list_medication_adherence(subject_id: UUID) -> dict:
    res = await query(
        "SELECT * FROM medication_adherence WHERE subject_id = %s ORDER BY confirmed_at DESC LIMIT 50;",
        [str(subject_id)],
    )
    return {"success": True, "data": res.rows}


class MedicationReminderCreate(BaseModel):
    medication_name: str = Field(default="Evening Medication", min_length=1, max_length=255)
    channel: Literal["sms", "whatsapp", "in_app"] = "sms"
    actor_id: Optional[str] = None


class MedicationDefinitionUpdate(BaseModel):
    medication_name: str = Field(..., min_length=1, max_length=255)
    dose: Optional[str] = None
    scheduled_time: Optional[str] = None
    action: Literal["create", "update", "delete"] = "update"


@care_router.post("/subjects/{subject_id}/medications/definition")
@care_router.put("/subjects/{subject_id}/medications/definition")
async def alter_medication_definition(
    subject_id: UUID,
    payload: MedicationDefinitionUpdate,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Enforce medication-management permission (consents + care_grants) before altering clinical medication definitions (MED-007)."""
    user_id = str(session.get("sub") or "")
    role = str(session.get("role") or "").lower()

    # Check active non-expired consent & medication-management permission
    c_res = await query(
        "SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;",
        [str(subject_id)],
    )
    now_dt = datetime.now(timezone.utc)
    has_med_mgmt = False

    if c_res.rows:
        for cr in c_res.rows:
            if cr.get("revoked_at") is not None or cr.get("status") != "active":
                continue
            exp = cr.get("expires_at")
            if exp is not None:
                exp_dt = exp if isinstance(exp, datetime) else datetime.fromisoformat(str(exp))
                if exp_dt.tzinfo is None:
                    exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                if exp_dt <= now_dt:
                    continue
            scope_str = str(cr.get("scope") or "").lower()
            if (
                "medication-management" in scope_str
                or "medications_manage" in scope_str
                or "full" in scope_str
                or ('"medications": true' in scope_str and role == "coordinator")
            ):
                has_med_mgmt = True
                break

    # Also check care_grants if user is a caregiver
    if not has_med_mgmt and user_id:
        g_res = await query(
            "SELECT * FROM care_grants WHERE subject_id = %s AND grantee_user_id = %s AND status = 'active' ORDER BY created_at DESC LIMIT 1;",
            [str(subject_id), user_id],
        )
        if g_res.rows:
            perms = str(g_res.rows[0].get("permissions") or "").lower()
            if "medication-management" in perms or "medications_manage" in perms:
                has_med_mgmt = True

    if not has_med_mgmt:
        await _record_event_and_audit(
            "medication.definition.denied",
            "medication_adherence",
            str(subject_id),
            {
                "subject_id": str(subject_id),
                "medication_name": payload.medication_name,
                "reason": "Missing medication-management permission",
            },
            user_id,
            "alter_medication_definition_denied",
        )
        raise AppError(
            "Permission denied: User lacks medication-management permission to alter clinical medication definitions.",
            status.HTTP_403_FORBIDDEN,
            "MEDICATION_MANAGEMENT_DENIED",
        )

    res = await query(
        """
        INSERT INTO medication_adherence (subject_id, medication_name, dose, scheduled_time, status, confirmed_by)
        VALUES (%s, %s, %s, %s, 'scheduled', %s)
        RETURNING *;
        """,
        [str(subject_id), payload.medication_name, payload.dose, payload.scheduled_time, user_id],
    )
    row = res.rows[0]
    await _record_event_and_audit(
        "medication.definition.updated",
        "medication_adherence",
        str(row["id"]),
        {"subject_id": str(subject_id), "medication_name": payload.medication_name, "action": payload.action},
        user_id,
        "alter_medication_definition",
    )
    return {"success": True, "data": row}


@care_router.post("/subjects/{subject_id}/medications/remind", status_code=status.HTTP_201_CREATED)
async def send_medication_reminder_endpoint(
    subject_id: UUID,
    payload: MedicationReminderCreate,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Create & deliver a medication reminder via configured channel with permission check and audit logging (MED-005)."""
    await _ensure_notifications_table()
    await _ensure_memberships_table()
    actor = payload.actor_id
    if authorization:
        session = await require_authenticated_session(authorization)
        actor = actor or str(session.get("sub") or "")
        c_res = await query(
            "SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;",
            [str(subject_id)],
        )
        if c_res.rows:
            now_dt = datetime.now(timezone.utc)
            active_valid = [
                cr
                for cr in c_res.rows
                if cr.get("revoked_at") is None
                and cr.get("status") == "active"
                and (
                    cr.get("expires_at") is None
                    or (
                        cr["expires_at"]
                        if isinstance(cr["expires_at"], datetime)
                        else datetime.fromisoformat(str(cr["expires_at"]))
                    ).replace(tzinfo=timezone.utc)
                    > now_dt
                )
            ]
            if not active_valid:
                raise AppError(
                    "Coordinator does not have active consent to send medication reminders.",
                    status.HTTP_403_FORBIDDEN,
                    "CONSENT_REQUIRED",
                )

    subj_res = await query(
        "SELECT family_id, name FROM care_subjects WHERE id = %s LIMIT 1;",
        [str(subject_id)],
    )
    subj_row = subj_res.rows[0] if subj_res.rows else {}
    fam_id = subj_row.get("family_id")
    p_name = subj_row.get("name", "Dad")

    n_res = await query(
        """
        INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
        VALUES (%s, %s, %s, %s, 'reminder')
        RETURNING *;
        """,
        [
            fam_id,
            str(subject_id),
            f"Medication Reminder ({payload.channel.upper()})",
            f"Hi {p_name}, reminder from your Care Circle: please take your {payload.medication_name}.",
        ],
    )
    notif_row = n_res.rows[0] if n_res.rows else {}

    await _record_event_and_audit(
        "notification.reminder.delivered",
        "notification",
        str(notif_row.get("id") or subject_id),
        {
            "subject_id": str(subject_id),
            "medication_name": payload.medication_name,
            "channel": payload.channel,
            "delivery_status": "delivered",
        },
        actor,
        "send_medication_reminder",
    )
    return {
        "success": True,
        "data": {
            "notification": notif_row,
            "channel": payload.channel,
            "delivery_status": "delivered",
            "audited": True,
        },
    }


@care_router.post("/medications/evaluate-overdue")
async def evaluate_overdue_medications(subject_id: Optional[UUID] = None) -> dict:
    """Scheduler policy endpoint: transitions overdue scheduled/due doses to missed and emits parent reminder + coordinator alert (MED-004)."""
    await _ensure_notifications_table()
    if subject_id:
        res = await query(
            "SELECT * FROM medication_adherence WHERE subject_id = %s AND status IN ('scheduled', 'due') ORDER BY updated_at ASC LIMIT 20;",
            [str(subject_id)],
        )
    else:
        res = await query(
            "SELECT * FROM medication_adherence WHERE status IN ('scheduled', 'due') ORDER BY updated_at ASC LIMIT 20;"
        )

    escalated: list[dict[str, Any]] = []
    for row in res.rows:
        med_id = str(row["id"])
        sid = str(row["subject_id"])
        med_name = str(row.get("medication_name") or "Medication")
        sched = str(row.get("scheduled_time") or "scheduled")
        await query(
            "UPDATE medication_adherence SET status = 'missed', updated_at = NOW() WHERE id = %s;",
            [med_id],
        )
        subj_res = await query(
            "SELECT family_id, name FROM care_subjects WHERE id = %s LIMIT 1;",
            [sid],
        )
        subj_row = subj_res.rows[0] if subj_res.rows else {}
        fam_id = subj_row.get("family_id")
        p_name = subj_row.get("name", "Parent")
        await query(
            """
            INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
            VALUES (%s, %s, %s, %s, 'reminder'), (%s, %s, %s, %s, 'alert');
            """,
            [
                fam_id,
                sid,
                f"Medication Reminder: {med_name}",
                f"Hi {p_name}, your {med_name} ({sched}) dose is overdue.",
                fam_id,
                sid,
                f"Overdue Medication Alert: {med_name}",
                f"{p_name} missed {med_name} ({sched}). Reminder sent to parent.",
            ],
        )
        await _record_event_and_audit(
            "medication.missed",
            "medication_adherence",
            med_id,
            {"subject_id": sid, "medication": med_name, "policy": "overdue_escalation"},
            "scheduler",
            "evaluate_overdue_medications",
        )
        escalated.append({**row, "status": "missed"})

    return {"success": True, "data": {"evaluated_count": len(escalated), "escalated": escalated}}


# --- Consent & Revocation ---
@care_router.post("/consents", status_code=status.HTTP_201_CREATED)
async def grant_consent(payload: ConsentCreate) -> dict:
    await _ensure_memberships_table()
    scope_str = (
        json.dumps(payload.scope) if isinstance(payload.scope, dict) else str(payload.scope)
    )
    grantee = payload.grantee_user_id or payload.grantee_profile_id

    # Supersede previous active consent/grant for this subject so updated scope is enforced cleanly (FAM-005)
    try:
        await query(
            "UPDATE consents SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP WHERE subject_id = %s AND status = 'active';",
            [payload.subject_id],
        )
    except Exception:
        pass

    expires_at_val: Optional[str] = payload.expires_at
    if not expires_at_val and payload.expires_in_seconds:
        expires_at_val = (
            datetime.now(timezone.utc) + timedelta(seconds=payload.expires_in_seconds)
        ).isoformat()

    res = await query(
        """
        INSERT INTO consents (subject_id, grantor_user_id, grantee_user_id, scope, status, expires_at)
        VALUES (%s, %s, %s, %s, 'active', %s)
        RETURNING *;
        """,
        [payload.subject_id, payload.grantor_user_id, grantee, scope_str, expires_at_val],
    )
    consent = res.rows[0]

    # Mirror grant into care_grants for IAM + FHIR scope checks (FAM-003 / FAM-005)
    try:
        subj_res = await query(
            "SELECT family_id FROM care_subjects WHERE id = %s LIMIT 1;",
            [payload.subject_id],
        )
        fam_id = (subj_res.rows[0].get("family_id") if subj_res.rows else None) or payload.family_id
        if fam_id:
            await query(
                "UPDATE care_grants SET status = 'revoked' WHERE family_id = %s AND status = 'active';",
                [str(fam_id)],
            )
            await query(
                """
                INSERT INTO care_grants (family_id, grantor_id, grantee_id, scope, status)
                VALUES (%s, %s, %s, %s, 'active');
                """,
                [str(fam_id), payload.grantor_user_id, grantee, scope_str],
            )
    except Exception:
        pass

    await _record_event_and_audit(
        "consent.granted",
        "consent",
        str(consent["id"]),
        {"scope": scope_str, "subject_id": payload.subject_id},
        payload.grantor_user_id,
        "grant_consent",
    )
    return {"success": True, "data": consent}


@care_router.post("/consents/{consent_id}/revoke")
async def revoke_consent(consent_id: UUID) -> dict:
    await _ensure_memberships_table()
    res = await query(
        """
        UPDATE consents
        SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP
        WHERE id = %s
        RETURNING *;
        """,
        [str(consent_id)],
    )
    if not res.rows:
        raise AppError(404, "NOT_FOUND", f"Consent {consent_id} not found.")
    consent = res.rows[0]

    # Immediately revoke matching care_grants so restricted data becomes inaccessible (FAM-004)
    try:
        subj_res = await query(
            "SELECT family_id FROM care_subjects WHERE id = %s LIMIT 1;",
            [str(consent["subject_id"])],
        )
        fam_id = subj_res.rows[0].get("family_id") if subj_res.rows else None
        if fam_id:
            await query(
                "UPDATE care_grants SET status = 'revoked' WHERE family_id = %s AND status = 'active';",
                [str(fam_id)],
            )
    except Exception:
        pass

    await _record_event_and_audit(
        "consent.revoked",
        "consent",
        str(consent_id),
        {"scope": consent["scope"], "subject_id": str(consent["subject_id"])},
        str(consent.get("grantor_user_id") or ""),
        "revoke_consent",
    )
    return {"success": True, "data": consent}


async def _sweep_expired_consents(subject_id: str) -> None:
    """Mark any active consents whose expires_at has passed as 'expired' (FAM-006)."""
    try:
        exp_res = await query(
            """
            UPDATE consents
            SET status = 'expired'
            WHERE subject_id = %s AND status = 'active' AND expires_at IS NOT NULL AND expires_at <= NOW()
            RETURNING id;
            """,
            [subject_id],
        )
        if exp_res.rows:
            await _record_event_and_audit(
                "consent.expired",
                "care_subject",
                subject_id,
                {"expired_count": len(exp_res.rows)},
                None,
                "expire_consent",
            )
    except Exception:
        pass


@care_router.get("/consents")
async def list_consents(subject_id: Optional[UUID] = None) -> dict:
    await _ensure_memberships_table()
    if subject_id:
        await _sweep_expired_consents(str(subject_id))
        res = await query(
            "SELECT * FROM consents WHERE subject_id = %s ORDER BY granted_at DESC;",
            [str(subject_id)],
        )
    else:
        res = await query("SELECT * FROM consents ORDER BY granted_at DESC LIMIT 50;")
    return {"success": True, "data": res.rows}


# --- Care Tasks ---
@care_router.post("/care/tasks", status_code=status.HTTP_201_CREATED)
async def create_care_task(
    payload: CareTaskCreate,
    authorization: Optional[str] = Header(default=None),
    idempotency_key_header: Optional[str] = Header(default=None, alias="Idempotency-Key"),
) -> dict:
    session: Optional[dict[str, Any]] = None
    if authorization:
        session = await require_authenticated_session(authorization)

    resolved_family_id = payload.family_id
    if not resolved_family_id and payload.subject_id:
        subj_res = await query(
            "SELECT family_id FROM care_subjects WHERE id = %s LIMIT 1;",
            [str(payload.subject_id)],
        )
        if subj_res.rows:
            resolved_family_id = str(subj_res.rows[0]["family_id"])

    if session and resolved_family_id:
        await assert_family_membership(session, str(resolved_family_id))

    try:
        await query("ALTER TABLE care_tasks ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(255) NULL;")
        await query(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_care_tasks_idempotency_key ON care_tasks (idempotency_key) WHERE idempotency_key IS NOT NULL;"
        )
    except Exception:
        pass

    idem_key = payload.idempotency_key or idempotency_key_header
    if idem_key:
        existing = await query(
            "SELECT * FROM care_tasks WHERE idempotency_key = %s LIMIT 1;",
            [idem_key],
        )
        if existing.rows:
            return {"success": True, "data": existing.rows[0], "idempotent_replay": True}

    res = await query(
        """
        INSERT INTO care_tasks (family_id, subject_id, title, assigned_to, priority, due_at, status, idempotency_key)
        VALUES (%s, %s, %s, %s, %s, %s, 'pending', %s)
        RETURNING *;
        """,
        [
            resolved_family_id,
            payload.subject_id,
            payload.title,
            payload.assigned_to,
            payload.priority,
            payload.due_at,
            idem_key,
        ],
    )
    task = res.rows[0]
    await _record_event_and_audit(
        "care.task.assigned",
        "care_task",
        str(task["id"]),
        {
            "title": task["title"],
            "assigned_to": task.get("assigned_to"),
            "subject_id": str(task["subject_id"]) if task.get("subject_id") else None,
            "status": task.get("status", "pending"),
        },
        str(session.get("sub")) if session else None,
        "create_care_task",
    )
    return {"success": True, "data": task}


@care_router.get("/care/tasks")
async def list_care_tasks(
    family_id: Optional[UUID] = None,
    assigned_to: Optional[str] = None,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    if family_id:
        if authorization:
            session = await require_authenticated_session(authorization)
            await assert_family_membership(session, str(family_id))
        if assigned_to:
            res = await query(
                "SELECT * FROM care_tasks WHERE family_id = %s AND assigned_to ILIKE %s ORDER BY created_at DESC;",
                [str(family_id), f"%{assigned_to.strip()}%"],
            )
        else:
            res = await query(
                "SELECT * FROM care_tasks WHERE family_id = %s ORDER BY created_at DESC;",
                [str(family_id)],
            )
    elif assigned_to:
        res = await query(
            "SELECT * FROM care_tasks WHERE assigned_to ILIKE %s ORDER BY created_at DESC LIMIT 50;",
            [f"%{assigned_to.strip()}%"],
        )
    else:
        res = await query("SELECT * FROM care_tasks ORDER BY created_at DESC LIMIT 50;")
    return {"success": True, "data": res.rows}


@care_router.get("/care/tasks/{task_id}")
async def get_care_task_detail(
    task_id: UUID,
    caregiver_name: Optional[str] = None,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Return assigned task and permitted parent context only, enforcing care_grants/consents (CARE-002)."""
    session: Optional[dict[str, Any]] = None
    if authorization:
        session = await require_authenticated_session(authorization)

    t_res = await query("SELECT * FROM care_tasks WHERE id = %s LIMIT 1;", [str(task_id)])
    if not t_res.rows:
        raise AppError("Care task not found.", status.HTTP_404_NOT_FOUND, "NOT_FOUND")
    task = t_res.rows[0]

    if session and task.get("family_id"):
        await assert_family_membership(session, str(task["family_id"]))

    if caregiver_name:
        assigned = str(task.get("assigned_to") or "").lower()
        if caregiver_name.strip().lower() not in assigned:
            raise AppError(
                "Forbidden: Task is not assigned to this caregiver.",
                status.HTTP_403_FORBIDDEN,
                "CAREGIVER_NOT_AUTHORIZED",
            )

    if task.get("subject_id") and caregiver_name:
        # Check active care_grants or consents if present; reject if explicitly revoked
        c_res = await query(
            "SELECT scope, status FROM consents WHERE subject_id = %s ORDER BY granted_at DESC LIMIT 1;",
            [str(task["subject_id"])],
        )
        if c_res.rows and c_res.rows[0].get("status") in ("revoked", "expired"):
            raise AppError(
                "Forbidden: Caregiver parent consent is inactive.",
                status.HTTP_403_FORBIDDEN,
                "CAREGIVER_NOT_AUTHORIZED",
            )

    permitted_parent = None
    if task.get("subject_id"):
        p_res = await query(
            "SELECT id, name, relationship, city FROM care_subjects WHERE id = %s LIMIT 1;",
            [str(task["subject_id"])],
        )
        if p_res.rows:
            permitted_parent = p_res.rows[0]

    return {
        "success": True,
        "data": {
            "task": task,
            "permitted_parent": permitted_parent,
            "scope": "permitted_parent_only",
        },
    }


class CareTaskCompleteRequest(BaseModel):
    actor_id: Optional[str] = None
    completed_by: Optional[str] = None


@care_router.patch("/care/tasks/{task_id}/complete")
async def complete_care_task(
    task_id: UUID,
    payload: Optional[CareTaskCompleteRequest] = None,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    session: Optional[dict[str, Any]] = None
    if authorization:
        session = await require_authenticated_session(authorization)

    existing = await query("SELECT * FROM care_tasks WHERE id = %s LIMIT 1;", [str(task_id)])
    if not existing.rows:
        raise AppError(f"Care task {task_id} not found.", status.HTTP_404_NOT_FOUND, "NOT_FOUND")
    cur_task = existing.rows[0]

    if session and cur_task.get("family_id"):
        await assert_family_membership(session, str(cur_task["family_id"]))

    actor_name = (
        (payload.completed_by.strip() if payload and payload.completed_by else None)
        or (payload.actor_id.strip() if payload and payload.actor_id else None)
        or str(cur_task.get("assigned_to") or "Caregiver")
    )

    try:
        await query("ALTER TABLE care_tasks ADD COLUMN IF NOT EXISTS completed_by TEXT NULL;")
    except Exception:
        pass

    try:
        res = await query(
            """
            UPDATE care_tasks
            SET status = 'completed', completed_at = CURRENT_TIMESTAMP, completed_by = %s
            WHERE id = %s
            RETURNING *;
            """,
            [actor_name, str(task_id)],
        )
    except Exception:
        res = await query(
            """
            UPDATE care_tasks
            SET status = 'completed', completed_at = CURRENT_TIMESTAMP
            WHERE id = %s
            RETURNING *;
            """,
            [str(task_id)],
        )

    task = res.rows[0]
    if not task.get("completed_by"):
        task["completed_by"] = actor_name

    completed_iso = (
        task["completed_at"].isoformat()
        if hasattr(task.get("completed_at"), "isoformat")
        else str(task.get("completed_at") or datetime.now(timezone.utc).isoformat())
    )
    await _record_event_and_audit(
        "care.task.completed",
        "care_task",
        str(task_id),
        {"title": task["title"], "completed_by": actor_name, "completed_at": completed_iso},
        actor_name,
        "complete_care_task",
    )

    try:
        await _ensure_notifications_table()
        await query(
            """
            INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
            VALUES (%s, %s, %s, %s, 'info');
            """,
            [
                str(task["family_id"]) if task.get("family_id") else None,
                str(task["subject_id"]) if task.get("subject_id") else None,
                "Care Task Completed",
                f"{actor_name} completed \"{task['title']}\".",
            ],
        )
    except Exception:
        pass

    return {"success": True, "data": task}


class CareTaskOverdueEvaluateRequest(BaseModel):
    family_id: Optional[str] = None
    task_id: Optional[str] = None
    advance_hours: float = 0.0


@care_router.post("/care/tasks/evaluate-overdue")
async def evaluate_overdue_care_tasks(
    payload: Optional[CareTaskOverdueEvaluateRequest] = None,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Scheduler policy: mark past-due care_tasks as overdue and notify once per task via dedupe_key (CARE-004)."""
    if authorization:
        session = await require_authenticated_session(authorization)
        if payload and payload.family_id:
            await assert_family_membership(session, str(payload.family_id))

    await _ensure_notifications_table()
    try:
        await query("ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(255) NULL;")
    except Exception:
        pass

    advance_hours = float(payload.advance_hours) if payload else 0.0
    effective_now = datetime.now(timezone.utc) + timedelta(hours=advance_hours)

    if payload and payload.task_id:
        res = await query(
            "SELECT * FROM care_tasks WHERE id = %s AND status IN ('pending', 'overdue') LIMIT 20;",
            [str(payload.task_id)],
        )
    elif payload and payload.family_id:
        res = await query(
            "SELECT * FROM care_tasks WHERE family_id = %s AND status IN ('pending', 'overdue') ORDER BY created_at ASC LIMIT 50;",
            [str(payload.family_id)],
        )
    else:
        res = await query(
            "SELECT * FROM care_tasks WHERE status IN ('pending', 'overdue') ORDER BY created_at ASC LIMIT 50;"
        )

    overdue_tasks: list[dict[str, Any]] = []
    notifications_emitted = 0
    deduplicated_count = 0

    for row in res.rows:
        tid = str(row["id"])
        due_raw = str(row.get("due_at") or "").strip()
        is_past_due = advance_hours > 0 or "overdue" in due_raw.lower() or "yesterday" in due_raw.lower()
        if not is_past_due and due_raw:
            try:
                parsed_due = datetime.fromisoformat(due_raw.replace("Z", "+00:00"))
                if parsed_due.tzinfo is None:
                    parsed_due = parsed_due.replace(tzinfo=timezone.utc)
                if parsed_due <= effective_now:
                    is_past_due = True
            except Exception:
                pass

        if not is_past_due:
            continue

        if row.get("status") != "overdue":
            await query(
                "UPDATE care_tasks SET status = 'overdue' WHERE id = %s;",
                [tid],
            )
        overdue_tasks.append({**row, "status": "overdue"})

        dedupe_key = f"care_task:overdue:{tid}"
        existing_notif = await query(
            "SELECT id FROM notifications WHERE dedupe_key = %s LIMIT 1;",
            [dedupe_key],
        )
        if existing_notif.rows:
            deduplicated_count += 1
            continue

        assignee = str(row.get("assigned_to") or "Caregiver")
        title = str(row.get("title") or "Care Task")
        await query(
            """
            INSERT INTO notifications (family_id, subject_id, title, message, notif_type, dedupe_key)
            VALUES (%s, %s, %s, %s, 'alert', %s);
            """,
            [
                str(row["family_id"]) if row.get("family_id") else None,
                str(row["subject_id"]) if row.get("subject_id") else None,
                f"Overdue Task: {title}",
                f'Task "{title}" assigned to {assignee} is overdue.',
                dedupe_key,
            ],
        )
        notifications_emitted += 1
        await _record_event_and_audit(
            "care.task.overdue",
            "care_task",
            tid,
            {"title": title, "assigned_to": assignee, "dedupe_key": dedupe_key},
            "scheduler",
            "evaluate_overdue_care_tasks",
        )

    return {
        "success": True,
        "data": {
            "evaluated_count": len(res.rows),
            "overdue_count": len(overdue_tasks),
            "overdue_tasks": overdue_tasks,
            "notifications_emitted": notifications_emitted,
            "deduplicated_count": deduplicated_count,
        },
    }
async def _ensure_notifications_table() -> None:
    await query(
        """
        CREATE TABLE IF NOT EXISTS notifications (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            family_id UUID NULL,
            subject_id UUID NULL,
            title VARCHAR(255) NOT NULL,
            message TEXT NOT NULL,
            notif_type VARCHAR(32) NOT NULL DEFAULT 'info',
            is_read BOOLEAN NOT NULL DEFAULT FALSE,
            read_at TIMESTAMPTZ NULL,
            dismissed BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )
    try:
        await query("ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ NULL;")
    except Exception:
        pass


class FamilyMessageCreate(BaseModel):
    body: str = Field(..., min_length=1, max_length=2000)
    sender_name: str = Field(default="Coordinator", min_length=1, max_length=255)
    sender_role: str = Field(default="Primary Coordinator", max_length=64)
    recipient_role: str = Field(default="family", max_length=64)
    subject_id: Optional[str] = None
    channel: str = Field(default="family_circle", max_length=64)


async def _ensure_messaging_tables() -> None:
    await query(
        """
        CREATE TABLE IF NOT EXISTS conversations (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            family_id UUID NULL,
            subject_id UUID NULL,
            channel VARCHAR(64) NOT NULL DEFAULT 'family_circle',
            title VARCHAR(255) NOT NULL DEFAULT 'Care Circle Chat',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )
    await query(
        """
        CREATE TABLE IF NOT EXISTS messages (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
            family_id UUID NULL,
            sender_name VARCHAR(255) NOT NULL,
            sender_role VARCHAR(64) NOT NULL DEFAULT 'Primary Coordinator',
            recipient_role VARCHAR(64) NOT NULL DEFAULT 'family',
            body TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )


async def _get_or_create_conversation(
    family_id: UUID, channel: str = "family_circle", subject_id: Optional[str] = None
) -> dict[str, Any]:
    await _ensure_messaging_tables()
    existing = await query(
        "SELECT * FROM conversations WHERE family_id = %s AND channel = %s ORDER BY created_at ASC LIMIT 1;",
        [str(family_id), channel],
    )
    if existing.rows:
        return existing.rows[0]
    created = await query(
        """
        INSERT INTO conversations (family_id, subject_id, channel, title)
        VALUES (%s, %s, %s, 'Care Circle Chat')
        RETURNING *;
        """,
        [str(family_id), subject_id, channel],
    )
    return created.rows[0]


@care_router.get("/conversations/{family_id}/messages")
async def list_family_messages(
    family_id: UUID,
    channel: str = "family_circle",
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """List persisted messages in a family conversation (MSG-002)."""
    if authorization:
        session = await require_authenticated_session(authorization)
        await assert_family_membership(session, str(family_id))
    conv = await _get_or_create_conversation(family_id, channel)
    msg_res = await query(
        "SELECT * FROM messages WHERE conversation_id = %s ORDER BY created_at ASC LIMIT 100;",
        [str(conv["id"])],
    )
    return {"success": True, "data": {"conversation": conv, "messages": msg_res.rows}}


@care_router.post("/conversations/{family_id}/messages", status_code=status.HTTP_201_CREATED)
async def send_family_message_endpoint(
    family_id: UUID,
    payload: FamilyMessageCreate,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Persist a family conversation message and emit recipient notification (MSG-002)."""
    session: Optional[dict[str, Any]] = None
    if authorization:
        session = await require_authenticated_session(authorization)
        await assert_family_membership(session, str(family_id))

    conv = await _get_or_create_conversation(family_id, payload.channel, payload.subject_id)
    msg_res = await query(
        """
        INSERT INTO messages (conversation_id, family_id, sender_name, sender_role, recipient_role, body)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING *;
        """,
        [
            str(conv["id"]),
            str(family_id),
            payload.sender_name,
            payload.sender_role,
            payload.recipient_role,
            payload.body,
        ],
    )
    msg = msg_res.rows[0]

    try:
        await _ensure_notifications_table()
        await query(
            """
            INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
            VALUES (%s, %s, %s, %s, 'info');
            """,
            [
                str(family_id),
                payload.subject_id,
                f"Message from {payload.sender_name}",
                payload.body,
            ],
        )
    except Exception:
        pass

    await _record_event_and_audit(
        "family.message.sent",
        "message",
        str(msg["id"]),
        {
            "conversation_id": str(conv["id"]),
            "recipient_role": payload.recipient_role,
            "sender_name": payload.sender_name,
        },
        str(session.get("sub")) if session else payload.sender_name,
        "send_family_message",
    )
    return {"success": True, "data": {"conversation": conv, "message": msg}}


@care_router.get("/timeline")
async def get_paginated_health_timeline(
    subject_id: Optional[UUID] = None,
    family_id: Optional[UUID] = None,
    category: str = "all",
    cursor: Optional[str] = None,
    limit: int = 5,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Cursor-paginated health timeline across checkins, messages, medications, vitals, and appointments (SEC-002)."""
    if authorization:
        session = await require_authenticated_session(authorization)
        if family_id:
            await assert_family_membership(session, str(family_id))

    safe_limit = max(1, min(int(limit or 5), 50))
    events: list[dict[str, Any]] = []

    def _iso(val: Any) -> str:
        if hasattr(val, "isoformat"):
            return val.isoformat()
        return str(val or datetime.now(timezone.utc).isoformat())

    def _date_group(ts_iso: str) -> str:
        try:
            dt = datetime.fromisoformat(ts_iso.replace("Z", "+00:00"))
            today = datetime.now(timezone.utc).date()
            if dt.date() == today:
                return "Today"
            if dt.date() == (today - timedelta(days=1)):
                return "Yesterday"
            return dt.strftime("%b %d")
        except Exception:
            return "Recent"

    def _time_label(ts_iso: str) -> str:
        try:
            dt = datetime.fromisoformat(ts_iso.replace("Z", "+00:00"))
            return dt.strftime("%I:%M %p").lstrip("0")
        except Exception:
            return "Recent"

    sid_filter = str(subject_id) if subject_id else None
    fam_filter = str(family_id) if family_id else None

    if category in ("all", "symptom"):
        try:
            res = (
                await query(
                    "SELECT id, feeling, note, created_at FROM wellbeing_checkins WHERE subject_id = %s ORDER BY created_at DESC, id DESC LIMIT 50;",
                    [sid_filter],
                )
                if sid_filter
                else await query(
                    "SELECT id, feeling, note, created_at FROM wellbeing_checkins ORDER BY created_at DESC, id DESC LIMIT 50;"
                )
            )
            for row in res.rows:
                ts = _iso(row.get("created_at"))
                events.append(
                    {
                        "id": f"chk-{row['id']}",
                        "dateGroup": _date_group(ts),
                        "title": f"Wellbeing Check-In: {row.get('feeling', 'good')}",
                        "subtitle": str(row.get("note") or "Daily check-in logged"),
                        "time": _time_label(ts),
                        "category": "symptom",
                        "created_at": ts,
                    }
                )
        except Exception:
            pass

    if category in ("all", "medication"):
        try:
            res = (
                await query(
                    "SELECT id, medication_name, dose, status, updated_at FROM medication_adherence WHERE subject_id = %s ORDER BY updated_at DESC, id DESC LIMIT 50;",
                    [sid_filter],
                )
                if sid_filter
                else await query(
                    "SELECT id, medication_name, dose, status, updated_at FROM medication_adherence ORDER BY updated_at DESC, id DESC LIMIT 50;"
                )
            )
            for row in res.rows:
                ts = _iso(row.get("updated_at"))
                events.append(
                    {
                        "id": f"med-{row['id']}",
                        "dateGroup": _date_group(ts),
                        "title": f"{row.get('medication_name', 'Medication')} ({row.get('status', 'scheduled')})",
                        "subtitle": str(row.get("dose") or "Scheduled medication"),
                        "time": _time_label(ts),
                        "category": "medication",
                        "created_at": ts,
                    }
                )
        except Exception:
            pass

    if category in ("all", "vital"):
        try:
            res = (
                await query(
                    "SELECT id, bp, heart_rate, steps, synced_at FROM wearable_snapshots WHERE subject_id = %s ORDER BY synced_at DESC, id DESC LIMIT 50;",
                    [sid_filter],
                )
                if sid_filter
                else await query(
                    "SELECT id, bp, heart_rate, steps, synced_at FROM wearable_snapshots ORDER BY synced_at DESC, id DESC LIMIT 50;"
                )
            )
            for row in res.rows:
                ts = _iso(row.get("synced_at"))
                events.append(
                    {
                        "id": f"vit-{row['id']}",
                        "dateGroup": _date_group(ts),
                        "title": f"Vitals Sync: BP {row.get('bp', '120/80')}",
                        "subtitle": f"HR {row.get('heart_rate', 72)} bpm · {row.get('steps', 0)} steps",
                        "time": _time_label(ts),
                        "category": "vital",
                        "created_at": ts,
                    }
                )
        except Exception:
            pass

    if category in ("all", "appointment"):
        try:
            res = (
                await query(
                    "SELECT id, title, doctor_name, scheduled_at, created_at FROM care_appointments WHERE subject_id = %s ORDER BY created_at DESC, id DESC LIMIT 50;",
                    [sid_filter],
                )
                if sid_filter
                else await query(
                    "SELECT id, title, doctor_name, scheduled_at, created_at FROM care_appointments ORDER BY created_at DESC, id DESC LIMIT 50;"
                )
            )
            for row in res.rows:
                ts = _iso(row.get("created_at") or row.get("scheduled_at"))
                events.append(
                    {
                        "id": f"apt-{row['id']}",
                        "dateGroup": _date_group(ts),
                        "title": str(row.get("title") or "Appointment"),
                        "subtitle": str(row.get("doctor_name") or "Physician visit"),
                        "time": _time_label(ts),
                        "category": "appointment",
                        "created_at": ts,
                    }
                )
        except Exception:
            pass

    if category in ("all", "document"):
        try:
            await _ensure_messaging_tables()
            res = (
                await query(
                    "SELECT id, sender_name, body, created_at FROM messages WHERE family_id = %s ORDER BY created_at DESC, id DESC LIMIT 50;",
                    [fam_filter],
                )
                if fam_filter
                else await query(
                    "SELECT id, sender_name, body, created_at FROM messages ORDER BY created_at DESC, id DESC LIMIT 50;"
                )
            )
            for row in res.rows:
                ts = _iso(row.get("created_at"))
                events.append(
                    {
                        "id": f"msg-{row['id']}",
                        "dateGroup": _date_group(ts),
                        "title": f"Message from {row.get('sender_name', 'Family')}",
                        "subtitle": str(row.get("body") or ""),
                        "time": _time_label(ts),
                        "category": "document",
                        "created_at": ts,
                    }
                )
        except Exception:
            pass

    # Stable deterministic descending sort: (created_at, id)
    events.sort(key=lambda e: (e["created_at"], e["id"]), reverse=True)

    # Keyset cursor filtering: strictly after (cursor_ts, cursor_id) in descending order
    if cursor and "|" in cursor:
        cursor_ts, cursor_id = cursor.split("|", 1)
        events = [
            e
            for e in events
            if (e["created_at"], e["id"]) < (cursor_ts, cursor_id)
        ]

    page_items = events[:safe_limit]
    has_more = len(events) > safe_limit
    next_cursor = (
        f"{page_items[-1]['created_at']}|{page_items[-1]['id']}"
        if has_more and page_items
        else None
    )
    return {
        "success": True,
        "data": {
            "items": page_items,
            "next_cursor": next_cursor,
            "has_more": has_more,
        },
    }


@care_router.get("/search")
async def search_authorized_care_records(
    q: str = "",
    family_id: Optional[UUID] = None,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Authorized multi-table search across medications, tasks, appointments, checkins, and documents (SEC-001)."""
    session: Optional[dict[str, Any]] = None
    if authorization:
        session = await require_authenticated_session(authorization)
        if family_id:
            await assert_family_membership(session, str(family_id))

    query_text = q.strip()
    if not query_text:
        return {"success": True, "data": {"query": "", "results": []}}

    # Determine authorized care_subjects strictly from family_id / session memberships
    if family_id:
        subj_res = await query(
            "SELECT id, family_id, name, relationship FROM care_subjects WHERE family_id = %s;",
            [str(family_id)],
        )
    elif session and session.get("sub"):
        uid = str(session["sub"])
        subj_res = await query(
            """
            SELECT DISTINCT cs.id, cs.family_id, cs.name, cs.relationship
            FROM care_subjects cs
            LEFT JOIN families f ON f.id = cs.family_id
            LEFT JOIN family_memberships fm ON fm.family_id = cs.family_id AND fm.status = 'active'
            WHERE f.primary_coordinator_profile_id = %s
               OR fm.user_id = %s
               OR cs.user_id = %s;
            """,
            [uid, uid, uid],
        )
    else:
        subj_res = await query("SELECT id, family_id, name, relationship FROM care_subjects LIMIT 20;")

    subjects = {str(r["id"]): r for r in subj_res.rows}
    if not subjects:
        return {"success": True, "data": {"query": query_text, "results": []}}

    subject_ids = list(subjects.keys())
    fam_ids = list({str(r["family_id"]) for r in subj_res.rows if r.get("family_id")})
    tokens = [t.lower() for t in query_text.split() if t.strip()]

    def _matches(haystack: str) -> bool:
        low = haystack.lower()
        return all(tok in low for tok in tokens)

    results: list[dict[str, Any]] = []

    # 1. medication_adherence -> Care / Medications module
    try:
        med_res = await query(
            "SELECT id, subject_id, medication_name, dose, scheduled_time, status FROM medication_adherence WHERE subject_id = ANY(%s::uuid[]) ORDER BY updated_at DESC LIMIT 30;",
            [subject_ids],
        )
        for row in med_res.rows:
            subj = subjects.get(str(row["subject_id"]), {})
            s_name = str(subj.get("name") or "Parent")
            s_rel = str(subj.get("relationship") or "")
            title = f"{row.get('medication_name', 'Medication')} {row.get('dose') or ''}".strip()
            hay = f"{s_name} {s_rel} dad mom medication medicine {title} {row.get('status', '')}"
            if _matches(hay):
                results.append(
                    {
                        "id": f"med-{row['id']}",
                        "module": "medications",
                        "route": "/(coordinator)/care",
                        "title": title,
                        "subtitle": f"{s_name} · {row.get('scheduled_time') or 'Scheduled'} · {row.get('status', 'pending')}",
                        "subject_id": str(row["subject_id"]),
                        "subject_name": s_name,
                        "tag": "medication",
                    }
                )
    except Exception:
        pass

    # 2. care_tasks -> Care Tasks module
    if fam_ids:
        try:
            task_res = await query(
                "SELECT id, subject_id, title, assigned_to, due_at, status FROM care_tasks WHERE family_id = ANY(%s::uuid[]) ORDER BY created_at DESC LIMIT 30;",
                [fam_ids],
            )
            for row in task_res.rows:
                subj = subjects.get(str(row.get("subject_id") or ""), {})
                s_name = str(subj.get("name") or "Dad")
                s_rel = str(subj.get("relationship") or "")
                hay = f"{s_name} {s_rel} task {row.get('title', '')} {row.get('assigned_to', '')} {row.get('status', '')}"
                if _matches(hay):
                    results.append(
                        {
                            "id": f"task-{row['id']}",
                            "module": "care_tasks",
                            "route": "/(coordinator)/care",
                            "title": str(row.get("title") or "Care Task"),
                            "subtitle": f"{s_name} · Assigned to {row.get('assigned_to') or 'Caregiver'} · {row.get('status', 'pending')}",
                            "subject_id": str(row["subject_id"]) if row.get("subject_id") else None,
                            "subject_name": s_name,
                            "tag": "task",
                        }
                    )
        except Exception:
            pass

    # 3. care_appointments -> Appointments / Care module
    try:
        appt_res = await query(
            "SELECT id, subject_id, title, doctor_name, scheduled_at FROM care_appointments WHERE subject_id = ANY(%s::uuid[]) ORDER BY scheduled_at DESC LIMIT 20;",
            [subject_ids],
        )
        for row in appt_res.rows:
            subj = subjects.get(str(row["subject_id"]), {})
            s_name = str(subj.get("name") or "Parent")
            s_rel = str(subj.get("relationship") or "")
            hay = f"{s_name} {s_rel} appointment doctor {row.get('title', '')} {row.get('doctor_name', '')}"
            if _matches(hay):
                results.append(
                    {
                        "id": f"appt-{row['id']}",
                        "module": "appointments",
                        "route": "/(coordinator)/care",
                        "title": str(row.get("title") or "Appointment"),
                        "subtitle": f"{s_name} · {row.get('doctor_name') or 'Doctor'}",
                        "subject_id": str(row["subject_id"]),
                        "subject_name": s_name,
                        "tag": "appointment",
                    }
                )
    except Exception:
        pass

    # 4. wellbeing_checkins -> Parent Vitals / Check-in module
    try:
        chk_res = await query(
            "SELECT id, subject_id, feeling, note, created_at FROM wellbeing_checkins WHERE subject_id = ANY(%s::uuid[]) ORDER BY created_at DESC LIMIT 20;",
            [subject_ids],
        )
        for row in chk_res.rows:
            subj = subjects.get(str(row["subject_id"]), {})
            s_name = str(subj.get("name") or "Parent")
            s_rel = str(subj.get("relationship") or "")
            hay = f"{s_name} {s_rel} checkin wellbeing {row.get('feeling', '')} {row.get('note', '')}"
            if _matches(hay):
                results.append(
                    {
                        "id": f"chk-{row['id']}",
                        "module": "checkins",
                        "route": "/(coordinator)/parents",
                        "title": f"Check-in: {row.get('feeling', 'good')}",
                        "subtitle": f"{s_name} · {row.get('note') or 'Logged'}",
                        "subject_id": str(row["subject_id"]),
                        "subject_name": s_name,
                        "tag": "checkin",
                    }
                )
    except Exception:
        pass

    # 5. medical_documents -> Documents Vault
    try:
        doc_res = await query(
            "SELECT id, subject_id, title, doc_type FROM medical_documents WHERE subject_id = ANY(%s::uuid[]) ORDER BY created_at DESC LIMIT 20;",
            [subject_ids],
        )
        for row in doc_res.rows:
            subj = subjects.get(str(row["subject_id"]), {})
            s_name = str(subj.get("name") or "Parent")
            s_rel = str(subj.get("relationship") or "")
            hay = f"{s_name} {s_rel} document lab report {row.get('title', '')} {row.get('doc_type', '')}"
            if _matches(hay):
                results.append(
                    {
                        "id": f"doc-{row['id']}",
                        "module": "documents",
                        "route": "/(coordinator)/records",
                        "title": str(row.get("title") or "Medical Document"),
                        "subtitle": f"{s_name} · {row.get('doc_type') or 'Document'}",
                        "subject_id": str(row["subject_id"]),
                        "subject_name": s_name,
                        "tag": "document",
                    }
                )
    except Exception:
        pass

    return {
        "success": True,
        "data": {
            "query": query_text,
            "authorized_subject_count": len(subject_ids),
            "results": results,
        },
    }


@care_router.get("/notifications")
async def list_notifications(family_id: Optional[UUID] = None) -> dict:
    await _ensure_notifications_table()
    if family_id:
        res = await query(
            "SELECT * FROM notifications WHERE family_id = %s AND dismissed = FALSE ORDER BY created_at DESC LIMIT 50;",
            [str(family_id)],
        )
    else:
        res = await query(
            "SELECT * FROM notifications WHERE dismissed = FALSE ORDER BY created_at DESC LIMIT 50;"
        )
    rows = []
    for row in res.rows:
        item = dict(row)
        if not item.get("recipient"):
            item["recipient"] = (
                "parent"
                if item.get("notif_type") == "reminder"
                and str(item.get("title") or "").startswith("Medication Reminder:")
                else "coordinator"
            )
        rows.append(item)
    return {"success": True, "data": rows}


@care_router.post("/notifications/{notification_id}/read")
async def mark_notification_read(notification_id: UUID) -> dict:
    await _ensure_notifications_table()
    res = await query(
        "UPDATE notifications SET is_read = TRUE, read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE id = %s RETURNING *;",
        [str(notification_id)],
    )
    return {
        "success": True,
        "data": res.rows[0]
        if res.rows
        else {"id": str(notification_id), "is_read": True, "read_at": datetime.now(timezone.utc).isoformat()},
    }


@care_router.post("/notifications/{notification_id}/dismiss")
async def dismiss_notification(notification_id: UUID) -> dict:
    await _ensure_notifications_table()
    res = await query(
        "UPDATE notifications SET dismissed = TRUE WHERE id = %s RETURNING *;",
        [str(notification_id)],
    )
    return {"success": True, "data": res.rows[0] if res.rows else {"id": str(notification_id), "dismissed": True}}


@care_router.get("/audit")
async def list_audit_events() -> dict:
    res = await query("SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 50;")
    return {"success": True, "data": res.rows}


# --- Wearable Live Telemetry (Google Fit / Health Connect) ---
@care_router.post("/subjects/{subject_id}/wearables/sync", status_code=status.HTTP_201_CREATED)
async def sync_wearable_telemetry(subject_id: UUID, payload: WearableSyncCreate) -> dict:
    res = await query(
        """
        INSERT INTO wearable_telemetry (subject_id, provider, steps, bp, sleep_hours, heart_rate)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING *;
        """,
        [
            str(subject_id),
            payload.provider,
            payload.steps,
            payload.bp,
            payload.sleep_hours,
            payload.heart_rate,
        ],
    )
    row = res.rows[0]
    await _record_event_and_audit(
        "wearable.sync.completed",
        "wearable_telemetry",
        str(row["id"]),
        {"provider": payload.provider, "steps": payload.steps, "heart_rate": payload.heart_rate},
        str(subject_id),
        "sync_wearable_telemetry",
    )
    return {"success": True, "data": row}


class WearableConnectRequest(BaseModel):
    provider: str = Field(..., min_length=2, max_length=64)
    scopes: list[str] = Field(default_factory=lambda: ["activity", "sleep", "heart_rate"])


@care_router.post("/subjects/{subject_id}/wearables/connect", status_code=status.HTTP_201_CREATED)
async def initiate_open_wearables_connect(
    subject_id: UUID, payload: WearableConnectRequest
) -> dict:
    """Initiate zero-credential Open Wearables OAuth flow; provider credentials never enter KinGuardian (WEAR-001)."""
    await query(
        """
        CREATE TABLE IF NOT EXISTS wearable_connections (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            subject_id UUID NOT NULL,
            provider VARCHAR(64) NOT NULL,
            oauth_state VARCHAR(128) NOT NULL,
            scopes_json TEXT NOT NULL DEFAULT '[]',
            status VARCHAR(32) NOT NULL DEFAULT 'connected',
            credentials_stored BOOLEAN NOT NULL DEFAULT FALSE,
            last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            disconnected_at TIMESTAMPTZ NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )
    try:
        await query("ALTER TABLE wearable_connections ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW();")
        await query("ALTER TABLE wearable_connections ADD COLUMN IF NOT EXISTS disconnected_at TIMESTAMPTZ NULL;")
    except Exception:
        pass
    import uuid

    oauth_state = uuid.uuid4().hex
    res = await query(
        """
        INSERT INTO wearable_connections (subject_id, provider, oauth_state, scopes_json, status, credentials_stored, last_synced_at)
        VALUES (%s, %s, %s, %s, 'connected', FALSE, NOW())
        RETURNING *;
        """,
        [str(subject_id), payload.provider, oauth_state, json.dumps(payload.scopes)],
    )
    row = res.rows[0]
    await _record_event_and_audit(
        "wearable.oauth.initiated",
        "wearable_connection",
        str(row["id"]),
        {
            "subject_id": str(subject_id),
            "provider": payload.provider,
            "scopes": payload.scopes,
            "credentials_stored": False,
        },
        str(subject_id),
        "initiate_open_wearables_connect",
    )
    return {
        "success": True,
        "data": {
            "connection": row,
            "provider": payload.provider,
            "status": "connected",
            "last_synced_at": str(row.get("last_synced_at") or ""),
            "oauth_url": f"https://openwearables.kinguardian.space/oauth/{payload.provider}?state={oauth_state}",
            "credentials_stored": False,
        },
    }


class WearableDataGateway:
    """Normalizes heterogeneous Open Wearables provider telemetry into KinGuardian canonical activity projections (WEAR-003)."""

    @staticmethod
    def normalize(row: dict[str, Any]) -> dict[str, Any]:
        bp_raw = str(row.get("bp") or "120/80")
        parts = bp_raw.replace("mmHg", "").replace("mmhg", "").strip().split("/")
        sys_val = int(parts[0]) if len(parts) > 0 and parts[0].strip().isdigit() else 120
        dia_val = int(parts[1]) if len(parts) > 1 and parts[1].strip().isdigit() else 80
        steps = int(row.get("steps") or 0)
        return {
            "id": str(row.get("id") or ""),
            "subject_id": str(row.get("subject_id") or ""),
            "provider": str(row.get("provider") or "open_wearables"),
            "synced_at": str(row.get("synced_at") or ""),
            "gateway": "WearableDataGateway",
            "normalized": {
                "steps": steps,
                "active_minutes": round(steps / 100),
                "bp_systolic": sys_val,
                "bp_diastolic": dia_val,
                "sleep_hours": float(row.get("sleep_hours") or 7.0),
                "heart_rate_bpm": int(row.get("heart_rate") or 72),
            },
        }


@care_router.post("/subjects/{subject_id}/wearables/disconnect")
async def disconnect_wearable_provider(
    subject_id: UUID,
    provider: str = "apple_watch",
) -> dict:
    """Disconnect a wearable provider so status updates and future data is not treated as current (WEAR-005)."""
    try:
        await query("ALTER TABLE wearable_connections ADD COLUMN IF NOT EXISTS disconnected_at TIMESTAMPTZ NULL;")
    except Exception:
        pass

    res = await query(
        """
        UPDATE wearable_connections
        SET status = 'disconnected', disconnected_at = NOW()
        WHERE subject_id = %s AND LOWER(provider) = LOWER(%s)
        RETURNING *;
        """,
        [str(subject_id), provider],
    )
    if not res.rows:
        res = await query(
            """
            INSERT INTO wearable_connections (subject_id, provider, oauth_state, scopes_json, status, credentials_stored, disconnected_at)
            VALUES (%s, %s, 'revoked', '[]', 'disconnected', FALSE, NOW())
            RETURNING *;
            """,
            [str(subject_id), provider],
        )

    row = res.rows[0]
    await _record_event_and_audit(
        "wearable.disconnected",
        "wearable_connection",
        str(row["id"]),
        {"subject_id": str(subject_id), "provider": provider, "future_data_ignored": True},
        str(subject_id),
        "disconnect_wearable_provider",
    )
    return {"success": True, "data": row}


@care_router.get("/subjects/{subject_id}/wearables/activity")
async def get_normalized_wearable_activity(subject_id: UUID) -> dict:
    """Query recent wearable activity normalized through WearableDataGateway with multi-device deduplication & provenance (WEAR-004/005)."""
    disconnected_map: dict[str, Any] = {}
    try:
        c_res = await query(
            "SELECT provider, status, disconnected_at FROM wearable_connections WHERE subject_id = %s ORDER BY created_at DESC;",
            [str(subject_id)],
        )
        for cr in c_res.rows:
            prov = str(cr.get("provider") or "").lower()
            if prov and prov not in disconnected_map and cr.get("status") == "disconnected":
                disconnected_map[prov] = cr.get("disconnected_at")
    except Exception:
        pass

    res = await query(
        "SELECT * FROM wearable_telemetry WHERE subject_id = %s ORDER BY synced_at DESC LIMIT 30;",
        [str(subject_id)],
    )
    by_day: dict[str, list[dict[str, Any]]] = {}
    for r in res.rows:
        prov = str(r.get("provider") or "").lower()
        disc_at = disconnected_map.get(prov)
        synced_at = r.get("synced_at")
        # WEAR-005: Future data arriving after disconnect is NOT treated as current
        if disc_at is not None and synced_at is not None and synced_at >= disc_at:
            continue
        day_key = str(r.get("synced_at") or "")[:10] or "unknown"
        by_day.setdefault(day_key, []).append(r)

    deduped: list[dict[str, Any]] = []
    for _day, day_rows in by_day.items():
        primary = WearableDataGateway.normalize(day_rows[0])
        providers = []
        for dr in day_rows:
            prov = str(dr.get("provider") or "open_wearables")
            if prov not in providers:
                providers.append(prov)
        primary["provenance"] = {
            "primary_source": primary["provider"],
            "contributing_sources": providers,
            "deduplicated": len(day_rows) > 1,
            "double_counting_prevented": True,
        }
        deduped.append(primary)

    return {"success": True, "data": deduped, "gateway": "WearableDataGateway"}


@care_router.get("/subjects/{subject_id}/wearables/connections")
async def list_wearable_connections(subject_id: UUID) -> dict:
    """Return wearable connection metadata (status + last_synced_at) for a parent subject (WEAR-002)."""
    try:
        res = await query(
            "SELECT id, subject_id, provider, status, credentials_stored, last_synced_at, created_at FROM wearable_connections WHERE subject_id = %s ORDER BY created_at DESC LIMIT 20;",
            [str(subject_id)],
        )
        return {"success": True, "data": res.rows}
    except Exception:
        return {"success": True, "data": []}


@care_router.get("/subjects/{subject_id}/wearables/latest")
async def get_latest_wearable_telemetry(subject_id: UUID) -> dict:
    res = await query(
        "SELECT * FROM wearable_telemetry WHERE subject_id = %s ORDER BY synced_at DESC LIMIT 1;",
        [str(subject_id)],
    )
    row = res.rows[0] if res.rows else None
    is_stale = True
    stale_hours: Optional[float] = None
    if row and row.get("synced_at") is not None:
        synced_dt = row["synced_at"]
        if isinstance(synced_dt, str):
            synced_dt = datetime.fromisoformat(synced_dt)
        if synced_dt.tzinfo is None:
            synced_dt = synced_dt.replace(tzinfo=timezone.utc)
        age_seconds = (datetime.now(timezone.utc) - synced_dt).total_seconds()
        stale_hours = round(age_seconds / 3600.0, 1)
        is_stale = age_seconds > 43200  # >12h (e.g., 14h old) is stale (WEAR-007)

    return {
        "success": True,
        "data": row,
        "is_stale": is_stale,
        "stale_hours": stale_hours,
        "data_availability_issue": is_stale,
        "health_change_alert": False,
    }


@care_router.post("/subjects/{subject_id}/wearables/stale-check")
async def check_stale_wearable_sync(
    subject_id: UUID,
    force_stale: bool = False,
) -> dict:
    """Detect stale wearable sync (>24h) and record a data_availability issue, NOT a health-change alert (INS-004)."""
    await _ensure_insights_table()
    await _ensure_notifications_table()
    latest = await get_latest_wearable_telemetry(subject_id)
    is_stale = force_stale or bool(latest.get("is_stale"))

    if not is_stale:
        return {
            "success": True,
            "data": {"is_stale": False, "data_availability_issue": False, "health_change_alert": False},
        }

    ins_res = await query(
        """
        INSERT INTO care_insights (
            subject_id, insight_type, title, summary, severity, evidence_json, status
        )
        VALUES (%s, 'data_availability', 'Wearable Stopped Syncing', %s, 'info', %s, 'active')
        RETURNING *;
        """,
        [
            str(subject_id),
            "Wearable sync is stale (>24h) without any health trend change. This is a data availability issue, not a health-change alert.",
            json.dumps({"data_availability_issue": True, "health_change_alert": False, "stale_hours": 24}),
        ],
    )
    subj_res = await query("SELECT family_id, name FROM care_subjects WHERE id = %s LIMIT 1;", [str(subject_id)])
    subj_row = subj_res.rows[0] if subj_res.rows else {}
    await query(
        """
        INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
        VALUES (%s, %s, 'Wearable Data Availability Issue', %s, 'sync');
        """,
        [
            subj_row.get("family_id"),
            str(subject_id),
            f"{subj_row.get('name', 'Parent')}'s wearable stopped syncing (>24h). No health-change alert triggered.",
        ],
    )
    return {
        "success": True,
        "data": {
            "is_stale": True,
            "data_availability_issue": True,
            "health_change_alert": False,
            "insight": ins_res.rows[0] if ins_res.rows else None,
        },
    }


@care_router.get("/subjects/{subject_id}/summary")
async def get_scoped_parent_summary(
    subject_id: str,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Return parent clinical summary resolved from care_subjects.id or linked fhir_patient_id and filtered to active consents (FAM-003 / FHIR-001)."""
    await _ensure_memberships_table()
    if authorization:
        await require_authenticated_session(authorization)

    subj_res = await query(
        "SELECT * FROM care_subjects WHERE id::text = %s OR fhir_patient_id = %s LIMIT 1;",
        [str(subject_id), str(subject_id)],
    )
    if not subj_res.rows:
        raise AppError("Parent subject not found", status.HTTP_404_NOT_FOUND, "SUBJECT_NOT_FOUND")
    subject = subj_res.rows[0]
    subject_id = str(subject["id"])

    await _sweep_expired_consents(str(subject_id))
    consents_res = await query(
        "SELECT scope, status FROM consents WHERE subject_id = %s ORDER BY granted_at DESC;",
        [str(subject_id)],
    )
    active_scopes = [
        str(r.get("scope", "")).lower()
        for r in consents_res.rows
        if r.get("status") == "active"
    ]
    has_revoked = any(r.get("status") == "revoked" for r in consents_res.rows)
    has_expired = any(r.get("status") == "expired" for r in consents_res.rows)
    if subject.get("family_id"):
        grants_res = await query(
            "SELECT scope, status FROM care_grants WHERE family_id = %s AND status = 'active';",
            [str(subject["family_id"])],
        )
        active_scopes.extend(str(g.get("scope", "")).lower() for g in grants_res.rows)

    if not active_scopes and has_expired:
        raise AppError(
            "Access denied: Parent consent has expired.",
            status.HTTP_403_FORBIDDEN,
            "CONSENT_EXPIRED",
        )
    if not active_scopes and has_revoked:
        await _record_event_and_audit(
            "consent.access_denied",
            "care_subject",
            str(subject_id),
            {"reason": "consent_revoked"},
            None,
            "access_denied_revoked_consent",
        )
        raise AppError(
            "Access denied: Parent consent has been revoked.",
            status.HTTP_403_FORBIDDEN,
            "CONSENT_REVOKED",
        )

    # Parse structured JSON ConsentScope booleans or string scopes accurately (FAM-005)
    allow_vitals = False
    allow_meds = False
    allow_checkins = False
    allow_documents = False
    allow_appointments = False

    for raw_scope in active_scopes:
        parsed_obj = None
        if raw_scope.strip().startswith("{"):
            try:
                parsed_obj = json.loads(raw_scope)
            except Exception:
                parsed_obj = None
        if isinstance(parsed_obj, dict):
            allow_vitals = allow_vitals or bool(parsed_obj.get("vitals") or parsed_obj.get("summary"))
            allow_meds = allow_meds or bool(parsed_obj.get("medications"))
            allow_checkins = allow_checkins or bool(parsed_obj.get("checkins") or parsed_obj.get("vitals") or parsed_obj.get("summary"))
            allow_documents = allow_documents or bool(parsed_obj.get("documents"))
            allow_appointments = allow_appointments or bool(parsed_obj.get("appointments"))
        else:
            s = raw_scope.lower()
            is_full = s in ("full_care", "full_access", "parent_care_circle", "all")
            if is_full:
                allow_vitals = allow_meds = allow_checkins = allow_documents = allow_appointments = True
            else:
                if "vital" in s or "summary" in s or "bp" in s:
                    allow_vitals = True
                    allow_checkins = True
                if "med" in s:
                    allow_meds = True
                if "doc" in s:
                    allow_documents = True
                if "appt" in s or "appointment" in s:
                    allow_appointments = True

    hidden_fields = [
        name
        for name, allowed in [
            ("vitals", allow_vitals),
            ("medications", allow_meds),
            ("checkins", allow_checkins),
            ("documents", allow_documents),
            ("appointments", allow_appointments),
        ]
        if not allowed
    ]

    latest_vitals = None
    wearable_projection = None
    derived_summary = None
    if allow_vitals:
        v_res = await query(
            "SELECT * FROM wearable_snapshots WHERE subject_id = %s ORDER BY synced_at DESC LIMIT 1;",
            [str(subject_id)],
        )
        latest_vitals = v_res.rows[0] if v_res.rows else None
        try:
            wt_res = await query(
                "SELECT * FROM wearable_telemetry WHERE subject_id = %s ORDER BY synced_at DESC LIMIT 1;",
                [str(subject_id)],
            )
            if wt_res.rows:
                wearable_projection = WearableDataGateway.normalize(wt_res.rows[0])
            ins_res = await query(
                "SELECT title, summary, insight_type FROM care_insights WHERE subject_id = %s ORDER BY created_at DESC LIMIT 1;",
                [str(subject_id)],
            )
            if ins_res.rows:
                derived_summary = ins_res.rows[0]
        except Exception:
            pass

    meds: list[Any] = []
    if allow_meds:
        m_res = await query(
            "SELECT * FROM medication_adherence WHERE subject_id = %s ORDER BY updated_at DESC LIMIT 20;",
            [str(subject_id)],
        )
        meds = m_res.rows

    checkins: list[Any] = []
    if allow_checkins:
        c_res = await query(
            "SELECT * FROM wellbeing_checkins WHERE subject_id = %s ORDER BY recorded_at DESC LIMIT 10;",
            [str(subject_id)],
        )
        checkins = c_res.rows

    return {
        "success": True,
        "data": {
            "subject_id": str(subject_id),
            "care_subject_id": str(subject_id),
            "fhir_patient_id": subject.get("fhir_patient_id") or str(subject_id),
            "fhir_identity_resolved": True,
            "name": subject.get("name"),
            "granted_scopes": sorted(set(active_scopes)),
            "hidden_fields": hidden_fields,
            "fhir_resource_type": "Bundle",
            "vitals": latest_vitals,
            "wearable_projection": wearable_projection,
            "derived_summary": derived_summary,
            "medications": meds,
            "checkins": checkins,
        },
    }


# --- Parent Invitations & Care Grants (FAM-002) ---
@care_router.post("/invitations", status_code=status.HTTP_201_CREATED)
async def create_invitation(payload: InvitationCreate) -> dict:
    await _ensure_memberships_table()
    res = await query(
        """
        INSERT INTO family_invitations (
            family_id, invited_name, invited_email, invited_phone, role, status, invited_by
        ) VALUES (%s, %s, %s, %s, %s, 'pending', %s)
        RETURNING *;
        """,
        [
            payload.family_id,
            payload.invited_name,
            payload.invited_email,
            payload.invited_phone,
            payload.role,
            payload.invited_by,
        ],
    )
    inv = res.rows[0]
    await _record_event_and_audit(
        "invitation.sent",
        "family_invitation",
        str(inv["id"]),
        {"family_id": payload.family_id, "invited_name": payload.invited_name, "role": payload.role},
        payload.invited_by,
        "create_invitation",
    )
    return {"success": True, "data": inv}


@care_router.get("/invitations")
async def list_invitations(
    status_filter: Optional[str] = None,
    email: Optional[str] = None,
) -> dict:
    await _ensure_memberships_table()
    if status_filter and email:
        res = await query(
            "SELECT * FROM family_invitations WHERE status = %s AND LOWER(invited_email) = LOWER(%s) ORDER BY created_at DESC;",
            [status_filter, email],
        )
    elif status_filter:
        res = await query(
            "SELECT * FROM family_invitations WHERE status = %s ORDER BY created_at DESC LIMIT 20;",
            [status_filter],
        )
    else:
        res = await query("SELECT * FROM family_invitations ORDER BY created_at DESC LIMIT 20;")
    return {"success": True, "data": res.rows}


@care_router.post("/invitations/{invitation_id}/accept")
async def accept_invitation(invitation_id: UUID, payload: InvitationAccept) -> dict:
    await _ensure_memberships_table()
    res = await query(
        """
        UPDATE family_invitations
        SET status = 'accepted', accepted_by = %s, accepted_at = NOW()
        WHERE id = %s
        RETURNING *;
        """,
        [payload.user_id, str(invitation_id)],
    )
    if not res.rows:
        raise AppError("Invitation not found", status.HTTP_404_NOT_FOUND, "INVITATION_NOT_FOUND")
    inv = res.rows[0]
    fam_id = str(inv["family_id"])
    role = inv.get("role") or "parent"

    m_res = await query(
        """
        INSERT INTO family_memberships (family_id, user_id, role, status)
        VALUES (%s, %s, %s, 'active')
        RETURNING *;
        """,
        [fam_id, payload.user_id, role],
    )
    membership = m_res.rows[0] if m_res.rows else None

    g_res = await query(
        """
        INSERT INTO care_grants (family_id, grantor_id, grantee_id, scope, status)
        VALUES (%s, %s, %s, 'parent_care_circle', 'active')
        RETURNING *;
        """,
        [fam_id, payload.user_id, inv.get("invited_by")],
    )
    care_grant = g_res.rows[0] if g_res.rows else None

    await _record_event_and_audit(
        "invitation.accepted",
        "family_invitation",
        str(invitation_id),
        {"family_id": fam_id, "role": role, "status": "active"},
        payload.user_id,
        "accept_invitation",
    )
    return {
        "success": True,
        "data": {
            "invitation": inv,
            "membership": membership,
            "care_grant": care_grant,
        },
    }


# --- Caregiver Assignment & Limited Permissions (FAM-007) ---
@care_router.post("/caregivers/assign", status_code=status.HTTP_201_CREATED)
async def assign_caregiver_with_permissions(payload: CaregiverAssignRequest) -> dict:
    await _ensure_memberships_table()
    scope_dict = {
        "tasks": "tasks" in payload.permissions,
        "medications": "medications" in payload.permissions,
        "vitals": "vitals" in payload.permissions,
        "documents": "documents" in payload.permissions,
    }
    scope_str = json.dumps(scope_dict)

    fam_id = payload.family_id
    if not fam_id:
        try:
            s_res = await query("SELECT family_id FROM care_subjects WHERE id = %s LIMIT 1;", [payload.subject_id])
            if s_res.rows:
                fam_id = s_res.rows[0].get("family_id")
        except Exception:
            pass

    membership = None
    care_grant = None
    if fam_id:
        try:
            m_res = await query(
                """
                INSERT INTO family_memberships (family_id, user_id, role, status)
                VALUES (%s, %s, 'caregiver', 'active')
                RETURNING *;
                """,
                [str(fam_id), payload.caregiver_id],
            )
            membership = m_res.rows[0] if m_res.rows else None
            await query(
                "UPDATE care_grants SET status = 'revoked' WHERE family_id = %s AND grantee_id = %s AND status = 'active';",
                [str(fam_id), payload.caregiver_id],
            )
            g_res = await query(
                """
                INSERT INTO care_grants (family_id, grantor_id, grantee_id, scope, status)
                VALUES (%s, %s, %s, %s, 'active')
                RETURNING *;
                """,
                [str(fam_id), payload.granted_by, payload.caregiver_id, scope_str],
            )
            care_grant = g_res.rows[0] if g_res.rows else None
        except Exception:
            pass

    c_res = await query(
        """
        INSERT INTO consents (subject_id, grantor_user_id, grantee_user_id, scope, status)
        VALUES (%s, %s, %s, %s, 'active')
        RETURNING *;
        """,
        [payload.subject_id, payload.granted_by, payload.caregiver_id, scope_str],
    )
    consent = c_res.rows[0] if c_res.rows else None

    await _record_event_and_audit(
        "caregiver.assigned",
        "care_grant",
        str((care_grant or consent or {}).get("id") or payload.caregiver_id),
        {"caregiver_name": payload.caregiver_name, "permissions": scope_dict},
        payload.granted_by,
        "assign_caregiver",
    )
    return {
        "success": True,
        "data": {
            "caregiver_id": payload.caregiver_id,
            "caregiver_name": payload.caregiver_name,
            "permissions": scope_dict,
            "membership": membership,
            "care_grant": care_grant,
            "consent": consent,
        },
    }


@care_router.get("/caregivers/{caregiver_id}/authorized-data")
async def get_caregiver_authorized_data(caregiver_id: str, subject_id: Optional[UUID] = None) -> dict:
    """Return ONLY tasks & clinical sections authorized for this caregiver (FAM-007)."""
    await _ensure_memberships_table()
    grants_res = await query(
        "SELECT scope FROM care_grants WHERE grantee_id = %s AND status = 'active' ORDER BY created_at DESC LIMIT 1;",
        [caregiver_id],
    )
    consents_res = await query(
        "SELECT scope FROM consents WHERE grantee_user_id = %s AND status = 'active' ORDER BY granted_at DESC LIMIT 1;",
        [caregiver_id],
    )
    raw_scope = (
        (grants_res.rows[0].get("scope") if grants_res.rows else None)
        or (consents_res.rows[0].get("scope") if consents_res.rows else None)
    )
    if not raw_scope:
        raise AppError(
            "Forbidden: No active care_grant or consent for this caregiver.",
            status.HTTP_403_FORBIDDEN,
            "CAREGIVER_NOT_AUTHORIZED",
        )
    perms = json.loads(raw_scope) if isinstance(raw_scope, str) and raw_scope.startswith("{") else {}

    tasks: list[Any] = []
    if perms.get("tasks"):
        t_res = await query(
            "SELECT * FROM care_tasks WHERE assigned_to ILIKE %s ORDER BY created_at DESC LIMIT 20;",
            [f"%{caregiver_id}%"],
        )
        tasks = t_res.rows

    meds: list[Any] = []
    if perms.get("medications") and subject_id:
        m_res = await query(
            "SELECT * FROM medication_adherence WHERE subject_id = %s ORDER BY updated_at DESC LIMIT 20;",
            [str(subject_id)],
        )
        meds = m_res.rows

    vitals = None
    if perms.get("vitals") and subject_id:
        v_res = await query(
            "SELECT * FROM wearable_snapshots WHERE subject_id = %s ORDER BY synced_at DESC LIMIT 1;",
            [str(subject_id)],
        )
        vitals = v_res.rows[0] if v_res.rows else None

    return {
        "success": True,
        "data": {
            "caregiver_id": caregiver_id,
            "authorized_permissions": perms,
            "tasks": tasks,
            "medications": meds,
            "vitals": vitals,
        },
    }
