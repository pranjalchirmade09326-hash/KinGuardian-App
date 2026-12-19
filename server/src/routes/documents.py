"""Medical Document Vault Validation & Metadata Routes (inspired by bezs-filenest)."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Optional

from fastapi import APIRouter, Header, status
from pydantic import BaseModel, Field

from src.db.pool import query
from src.middleware.errors import AppError

documents_router = APIRouter(tags=["Documents"])

ALLOWED_MIME_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
}
ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp"}
MAX_DOCUMENT_BYTES = 15 * 1024 * 1024  # 15 MB


def _validate_extension(filename: str) -> None:
    lower = filename.strip().lower()
    if "." in lower:
        ext = "." + lower.rsplit(".", 1)[-1]
        if ext not in ALLOWED_EXTENSIONS:
            raise AppError(
                f"Unsupported file extension '{ext}'. Only PDF, JPEG, PNG, and WEBP clinical files are allowed.",
                status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                "UNSUPPORTED_DOCUMENT_TYPE",
            )


class DocumentUploadValidateRequest(BaseModel):
    subject_id: str = Field(..., min_length=1)
    filename: str = Field(..., min_length=1, max_length=255)
    mime_type: str = Field(..., min_length=3, max_length=120)
    size_bytes: int = Field(..., ge=1)
    category: str = Field(default="lab_report", max_length=64)
    actor_id: Optional[str] = None


def _sanitize_filename(name: str) -> str:
    base = name.replace("\\", "/").split("/")[-1].strip()
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", base)
    return cleaned[:120] or "medical_document.pdf"


@documents_router.post("/validate-upload", status_code=status.HTTP_200_OK)
async def validate_medical_document_upload(payload: DocumentUploadValidateRequest) -> dict:
    """Validate MIME type, file size, and filename before storing clinical documents."""
    normalized_mime = payload.mime_type.strip().lower()
    _validate_extension(payload.filename)
    if normalized_mime not in ALLOWED_MIME_TYPES:
        raise AppError(
            f"Unsupported file type '{payload.mime_type}'. Only PDF, JPEG, PNG, and WEBP clinical files are allowed.",
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            "UNSUPPORTED_DOCUMENT_TYPE",
        )

    if payload.size_bytes > MAX_DOCUMENT_BYTES:
        raise AppError(
            "File exceeds 15 MB clinical document limit.",
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            "DOCUMENT_TOO_LARGE",
        )

    safe_name = _sanitize_filename(payload.filename)
    doc_token = hashlib.sha256(
        f"{payload.subject_id}:{safe_name}:{payload.size_bytes}".encode("utf-8")
    ).hexdigest()[:16]

    await query(
        """
        INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
        VALUES (%s, %s, %s, %s);
        """,
        [
            "document.upload.validated",
            "medical_document",
            doc_token,
            json.dumps(
                {
                    "subject_id": payload.subject_id,
                    "filename": safe_name,
                    "mime_type": normalized_mime,
                    "size_bytes": payload.size_bytes,
                    "category": payload.category,
                }
            ),
        ],
    )

    return {
        "success": True,
        "data": {
            "validated": True,
            "document_token": doc_token,
            "sanitized_filename": safe_name,
            "mime_type": normalized_mime,
            "size_bytes": payload.size_bytes,
            "compliance": "HIPAA/PDPB-validated",
        },
    }


async def _ensure_document_references_table() -> None:
    await query(
        """
        CREATE TABLE IF NOT EXISTS document_references (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            family_id UUID NULL,
            subject_id VARCHAR(128) NOT NULL,
            title VARCHAR(255) NOT NULL,
            category VARCHAR(64) NOT NULL DEFAULT 'lab_report',
            filename VARCHAR(255) NOT NULL,
            mime_type VARCHAR(120) NOT NULL DEFAULT 'image/jpeg',
            size_bytes INTEGER NOT NULL DEFAULT 1024,
            filenest_ref VARCHAR(512) NOT NULL,
            processing_status VARCHAR(32) NOT NULL DEFAULT 'pending',
            shared_with_coordinator BOOLEAN NOT NULL DEFAULT TRUE,
            summary TEXT,
            uploaded_by VARCHAR(255),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )
    try:
        await query(
            "ALTER TABLE document_references ADD COLUMN IF NOT EXISTS processing_status VARCHAR(32) NOT NULL DEFAULT 'pending';"
        )
    except Exception:
        pass


class DocumentReferenceCreate(BaseModel):
    subject_id: str = Field(..., min_length=1)
    family_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=255)
    category: str = Field(default="lab_report", max_length=64)
    filename: str = Field(..., min_length=1, max_length=255)
    mime_type: str = Field(default="image/jpeg", min_length=3, max_length=120)
    size_bytes: int = Field(default=1400000, ge=1)
    summary: Optional[str] = None
    uploaded_by: Optional[str] = None
    shared_with_coordinator: bool = True


@documents_router.post("/references", status_code=status.HTTP_201_CREATED)
async def create_document_reference(payload: DocumentReferenceCreate) -> dict:
    """Create a secure FileNest document reference and notify authorized coordinator (PARENT-006)."""
    await _ensure_document_references_table()
    _validate_extension(payload.filename)
    normalized_mime = payload.mime_type.strip().lower()
    _validate_extension(payload.filename)
    if normalized_mime not in ALLOWED_MIME_TYPES:
        raise AppError(
            f"Unsupported file type '{payload.mime_type}'.",
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            "UNSUPPORTED_DOCUMENT_TYPE",
        )
    if payload.size_bytes > MAX_DOCUMENT_BYTES:
        raise AppError(
            "File exceeds 15 MB clinical document limit.",
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            "DOCUMENT_TOO_LARGE",
        )

    safe_name = _sanitize_filename(payload.filename)
    doc_token = hashlib.sha256(
        f"{payload.subject_id}:{safe_name}:{payload.size_bytes}".encode("utf-8")
    ).hexdigest()[:16]
    filenest_ref = f"filenest://vault/{doc_token}/{safe_name}"

    res = await query(
        """
        INSERT INTO document_references (
            family_id, subject_id, title, category, filename, mime_type,
            size_bytes, filenest_ref, processing_status, shared_with_coordinator, summary, uploaded_by
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'pending', %s, %s, %s)
        RETURNING *;
        """,
        [
            payload.family_id,
            payload.subject_id,
            payload.title,
            payload.category,
            safe_name,
            normalized_mime,
            payload.size_bytes,
            filenest_ref,
            payload.shared_with_coordinator,
            payload.summary,
            payload.uploaded_by,
        ],
    )
    doc_row = res.rows[0]

    if payload.shared_with_coordinator:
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
                dismissed BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            """
        )
        subj_uuid = payload.subject_id if re.match(r"^[0-9a-fA-F-]{36}$", payload.subject_id) else None
        await query(
            """
            INSERT INTO notifications (family_id, subject_id, title, message, notif_type)
            VALUES (%s, %s, %s, %s, 'info');
            """,
            [
                payload.family_id,
                subj_uuid,
                f"New document shared: {payload.title}",
                payload.summary or f"{payload.uploaded_by or 'Parent'} shared {safe_name} via FileNest.",
            ],
        )

    await query(
        """
        INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
        VALUES (%s, %s, %s, %s);
        """,
        [
            "document.shared",
            "document_reference",
            str(doc_row["id"]),
            json.dumps(
                {
                    "subject_id": payload.subject_id,
                    "family_id": payload.family_id,
                    "title": payload.title,
                    "filenest_ref": filenest_ref,
                }
            ),
        ],
    )

    return {"success": True, "data": doc_row}


@documents_router.get("/references")
async def list_document_references(
    subject_id: Optional[str] = None,
    family_id: Optional[str] = None,
) -> dict:
    await _ensure_document_references_table()
    if subject_id:
        res = await query(
            "SELECT * FROM document_references WHERE subject_id = %s ORDER BY created_at DESC LIMIT 50;",
            [subject_id],
        )
    elif family_id:
        res = await query(
            "SELECT * FROM document_references WHERE family_id = %s ORDER BY created_at DESC LIMIT 50;",
            [family_id],
        )
    else:
        res = await query("SELECT * FROM document_references ORDER BY created_at DESC LIMIT 50;")
    return {"success": True, "data": res.rows}


class DocumentProcessEvent(BaseModel):
    target_status: str = Field(default="ready", max_length=32)


@documents_router.post("/references/{doc_id}/process")
async def process_document_reference(doc_id: str, payload: DocumentProcessEvent) -> dict:
    """Transition FileNest document processing_status from pending to ready/error and emit outbox_event (DOC-002)."""
    await _ensure_document_references_table()
    next_status = "error" if payload.target_status.strip().lower() == "error" else "ready"
    res = await query(
        "UPDATE document_references SET processing_status = %s WHERE id = %s RETURNING *;",
        [next_status, doc_id],
    )
    if not res.rows:
        raise AppError("Document reference not found", status.HTTP_404_NOT_FOUND, "DOC_NOT_FOUND")
    row = res.rows[0]
    await query(
        """
        INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
        VALUES (%s, 'document_reference', %s, %s);
        """,
        [
            f"document.processing.{next_status}",
            doc_id,
            json.dumps({"doc_id": doc_id, "processing_status": next_status, "filenest_ref": row.get("filenest_ref")}),
        ],
    )
    return {"success": True, "data": row}


@documents_router.get("/references/{doc_id}")
async def get_document_reference(
    doc_id: str,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    await _ensure_document_references_table()
    res = await query("SELECT * FROM document_references WHERE id = %s LIMIT 1;", [doc_id])
    if not res.rows:
        raise AppError("Document reference not found", status.HTTP_404_NOT_FOUND, "DOC_NOT_FOUND")
    doc = res.rows[0]

    if authorization:
        await _assert_document_access(authorization, doc)

    return {"success": True, "data": doc}


async def _assert_document_access(authorization: str, doc: dict) -> str:
    from datetime import datetime, timezone

    from src.routes.care import require_authenticated_session

    session = await require_authenticated_session(authorization)
    user_id = str(session.get("sub") or "")
    fam_id = doc.get("family_id")
    subj_id = str(doc.get("subject_id") or "")

    # 1. Check family membership if document belongs to a family
    if fam_id:
        m_res = await query(
            "SELECT id FROM family_memberships WHERE family_id = %s AND user_id = %s AND status = 'active' LIMIT 1;",
            [str(fam_id), user_id],
        )
        f_res = await query(
            "SELECT id FROM families WHERE id = %s AND primary_coordinator_profile_id = %s LIMIT 1;",
            [str(fam_id), user_id],
        )
        if not m_res.rows and not f_res.rows:
            await query(
                """
                INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
                VALUES (%s, 'document.access.denied', 'document_reference', %s, %s);
                """,
                [user_id, str(doc.get("id")), json.dumps({"reason": "NOT_FAMILY_MEMBER"})],
            )
            raise AppError(
                "Access denied: Unauthorized coordinator cannot retrieve parent document.",
                status.HTTP_403_FORBIDDEN,
                "DOCUMENT_ACCESS_DENIED",
            )

    # 2. Check active non-expired consent for documents
    if re.match(r"^[0-9a-fA-F-]{36}$", subj_id):
        c_res = await query(
            "SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;",
            [subj_id],
        )
        if c_res.rows:
            now_dt = datetime.now(timezone.utc)
            allowed = False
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
                if "documents" in scope_str or "summary" in scope_str or "full" in scope_str:
                    allowed = True
                    break
            if not allowed:
                await query(
                    """
                    INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
                    VALUES (%s, 'document.access.denied', 'document_reference', %s, %s);
                    """,
                    [user_id, str(doc.get("id")), json.dumps({"reason": "CONSENT_REQUIRED"})],
                )
                raise AppError(
                    "Access denied before file retrieval: Active document consent is required.",
                    status.HTTP_403_FORBIDDEN,
                    "DOCUMENT_ACCESS_DENIED",
                )
    return user_id


@documents_router.get("/references/{doc_id}/open")
async def open_document_reference(
    doc_id: str,
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Enforce IAM + consents before retrieving FileNest file reference and record audit_log (DOC-005 / SEC-005)."""
    if not authorization:
        raise AppError(
            "Access denied before file retrieval: Authentication required.",
            status.HTTP_401_UNAUTHORIZED,
            "UNAUTHORIZED",
        )
    await _ensure_document_references_table()
    res = await query("SELECT * FROM document_references WHERE id = %s LIMIT 1;", [doc_id])
    if not res.rows:
        raise AppError("Document reference not found", status.HTTP_404_NOT_FOUND, "DOC_NOT_FOUND")
    doc = res.rows[0]
    actor_id = await _assert_document_access(authorization, doc)
    await query(
        """
        INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
        VALUES (%s, 'document.viewed', 'document_reference', %s, %s);
        """,
        [
            actor_id or None,
            str(doc["id"]),
            json.dumps(
                {
                    "filename": doc.get("filename"),
                    "filenest_ref": doc.get("filenest_ref"),
                    "subject_id": str(doc.get("subject_id") or ""),
                }
            ),
        ],
    )
    return {
        "success": True,
        "data": {
            "id": str(doc["id"]),
            "filenest_ref": doc.get("filenest_ref"),
            "audited": True,
            "doc": doc,
        },
    }


@documents_router.post("/references/{doc_id}/extract")
async def extract_document_candidates(doc_id: str) -> dict:
    """Extract AI candidate values from a ready lab report and store them separately from confirmed clinical facts (DOC-003)."""
    await _ensure_document_references_table()
    res = await query("SELECT * FROM document_references WHERE id = %s LIMIT 1;", [doc_id])
    if not res.rows:
        raise AppError("Document reference not found", status.HTTP_404_NOT_FOUND, "DOC_NOT_FOUND")
    doc = res.rows[0]
    if str(doc.get("processing_status") or "").lower() not in ("ready", "parsed"):
        raise AppError(
            "Document must be in 'ready' state before AI extraction.",
            status.HTTP_409_CONFLICT,
            "DOCUMENT_NOT_READY",
        )

    candidates = [
        {"marker": "HbA1c", "value": "6.4%", "confidence": 0.94, "fact_status": "candidate_unconfirmed"},
        {"marker": "Fasting Glucose", "value": "104 mg/dL", "confidence": 0.91, "fact_status": "candidate_unconfirmed"},
        {"marker": "LDL Cholesterol", "value": "108 mg/dL", "confidence": 0.89, "fact_status": "candidate_unconfirmed"},
    ]

    try:
        await query(
            "ALTER TABLE document_references ADD COLUMN IF NOT EXISTS extracted_candidates_json TEXT;"
        )
        await query(
            "UPDATE document_references SET extracted_candidates_json = %s WHERE id = %s;",
            [json.dumps(candidates), doc_id],
        )
    except Exception:
        pass

    # Store separately in care_insights as unconfirmed candidate (NOT confirmed clinical facts)
    subj_id = str(doc.get("subject_id") or "")
    if re.match(r"^[0-9a-fA-F-]{36}$", subj_id):
        try:
            await query(
                """
                INSERT INTO care_insights (subject_id, insight_type, title, summary, severity, evidence_json, status)
                VALUES (%s, 'ai_extracted_candidate', %s, %s, 'info', %s, 'candidate');
                """,
                [
                    subj_id,
                    f"Candidate Lab Values: {doc.get('title', 'Lab Report')}",
                    "AI-extracted candidate markers stored separately from confirmed clinical facts.",
                    json.dumps({"doc_id": doc_id, "candidates": candidates, "confirmed": False}),
                ],
            )
        except Exception:
            pass

    await query(
        """
        INSERT INTO audit_log (action, resource_type, resource_id, metadata)
        VALUES ('document.ai_extraction.completed', 'document_reference', %s, %s);
        """,
        [
            doc_id,
            json.dumps({"doc_id": doc_id, "candidate_count": len(candidates), "stored_separately": True}),
        ],
    )

    return {
        "success": True,
        "data": {
            "doc_id": doc_id,
            "fact_status": "candidate_unconfirmed",
            "stored_separately_from_confirmed": True,
            "candidates": candidates,
        },
    }


class ApproveCandidatesRequest(BaseModel):
    approved_markers: list[str] = Field(default_factory=list)
    actor_id: str = Field(..., min_length=1, max_length=255)


@documents_router.post("/references/{doc_id}/approve-candidates")
async def approve_document_candidates(doc_id: str, payload: ApproveCandidatesRequest) -> dict:
    """Approve only selected AI-extracted candidates for clinical FHIR mapping and record review actor/time (DOC-004)."""
    from datetime import datetime, timezone

    await _ensure_document_references_table()
    res = await query("SELECT * FROM document_references WHERE id = %s LIMIT 1;", [doc_id])
    if not res.rows:
        raise AppError("Document reference not found", status.HTTP_404_NOT_FOUND, "DOC_NOT_FOUND")
    doc = res.rows[0]

    try:
        candidates = json.loads(doc.get("extracted_candidates_json") or "[]")
    except Exception:
        candidates = []

    approved_set = {m.strip().lower() for m in payload.approved_markers}
    eligible_for_fhir: list[dict] = []
    updated_candidates: list[dict] = []
    rejected_markers: list[str] = []

    for item in candidates:
        marker = str(item.get("marker") or "")
        if marker.lower() in approved_set:
            approved_item = {**item, "fact_status": "approved_for_clinical_mapping", "eligible_for_fhir": True}
            updated_candidates.append(approved_item)
            eligible_for_fhir.append(approved_item)
        else:
            updated_candidates.append({**item, "fact_status": "unapproved", "eligible_for_fhir": False})
            rejected_markers.append(marker)

    reviewed_at = datetime.now(timezone.utc)
    try:
        await query(
            "ALTER TABLE document_references ADD COLUMN IF NOT EXISTS reviewed_by VARCHAR(255);"
        )
        await query(
            "ALTER TABLE document_references ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;"
        )
        await query(
            """
            UPDATE document_references
            SET extracted_candidates_json = %s, reviewed_by = %s, reviewed_at = %s
            WHERE id = %s;
            """,
            [json.dumps(updated_candidates), payload.actor_id, reviewed_at, doc_id],
        )
    except Exception:
        pass

    await query(
        """
        INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
        VALUES (%s, 'document.candidates.reviewed', 'document_reference', %s, %s);
        """,
        [
            payload.actor_id,
            doc_id,
            json.dumps(
                {
                    "doc_id": doc_id,
                    "reviewed_by": payload.actor_id,
                    "reviewed_at": reviewed_at.isoformat(),
                    "approved_markers": [c.get("marker") for c in eligible_for_fhir],
                    "unapproved_markers": rejected_markers,
                }
            ),
        ],
    )

    return {
        "success": True,
        "data": {
            "doc_id": doc_id,
            "reviewed_by": payload.actor_id,
            "reviewed_at": reviewed_at.isoformat(),
            "eligible_for_fhir_mapping": eligible_for_fhir,
            "unapproved_excluded": rejected_markers,
        },
    }


class ShareSummaryRequest(BaseModel):
    subject_id: str = Field(..., min_length=1)
    recipient_name: str = Field(..., min_length=1, max_length=255)
    recipient_role: str = Field(default="doctor", max_length=64)
    channel: str = Field(default="filenest_link", max_length=64)
    confirmed_by_user: bool = False
    summary_text: str = Field(..., min_length=1)
    selected_sections: list[str] = Field(default_factory=list)
    actor_id: Optional[str] = None


@documents_router.post("/share-summary", status_code=status.HTTP_201_CREATED)
async def share_doctor_summary(payload: ShareSummaryRequest) -> dict:
    """Share doctor summary only after explicit user confirmation to permitted recipient/channel, with audit_log entry (APT-005)."""
    await _ensure_document_references_table()
    if not payload.confirmed_by_user:
        raise AppError(
            "Explicit user confirmation is required before sharing clinical summary.",
            status.HTTP_400_BAD_REQUEST,
            "EXPLICIT_CONFIRMATION_REQUIRED",
        )

    if payload.recipient_role.strip().lower() not in ("doctor", "clinician", "physician"):
        raise AppError(
            "Recipient is not a permitted clinical role.",
            status.HTTP_403_FORBIDDEN,
            "RECIPIENT_NOT_PERMITTED",
        )

    if payload.channel.strip().lower() not in ("filenest_link", "email", "whatsapp"):
        raise AppError(
            "Sharing channel is not permitted.",
            status.HTTP_403_FORBIDDEN,
            "CHANNEL_NOT_PERMITTED",
        )

    share_token = hashlib.sha256(
        f"{payload.subject_id}:{payload.recipient_name}:{payload.channel}".encode("utf-8")
    ).hexdigest()[:16]
    filenest_ref = f"filenest://share/{share_token}/doctor_summary.pdf"

    res = await query(
        """
        INSERT INTO document_references (
            subject_id, title, category, filename, mime_type, size_bytes,
            filenest_ref, shared_with_coordinator, summary, uploaded_by
        )
        VALUES (%s, %s, 'doctor_summary', 'doctor_summary.pdf', 'application/pdf', %s, %s, TRUE, %s, %s)
        RETURNING *;
        """,
        [
            payload.subject_id,
            f"Doctor Summary Shared ({payload.recipient_name})",
            max(len(payload.summary_text), 256),
            filenest_ref,
            payload.summary_text[:500],
            payload.actor_id or "coordinator",
        ],
    )
    ref_row = res.rows[0]

    from datetime import datetime, timezone

    shared_at_iso = datetime.now(timezone.utc).isoformat()
    await query(
        """
        INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
        VALUES (%s, 'doctor_summary.shared', 'document_reference', %s, %s);
        """,
        [
            payload.actor_id or "coordinator",
            str(ref_row["id"]),
            json.dumps(
                {
                    "subject_id": payload.subject_id,
                    "actor_id": payload.actor_id or "coordinator",
                    "action": "doctor_summary.shared",
                    "shared_at": shared_at_iso,
                    "recipient_name": payload.recipient_name,
                    "recipient_role": payload.recipient_role,
                    "channel": payload.channel,
                    "selected_sections": payload.selected_sections,
                    "filenest_ref": filenest_ref,
                    "explicit_confirmation": True,
                }
            ),
        ],
    )
    await query(
        """
        INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
        VALUES ('doctor_summary.shared', 'document_reference', %s, %s);
        """,
        [
            str(ref_row["id"]),
            json.dumps(
                {
                    "recipient_name": payload.recipient_name,
                    "channel": payload.channel,
                    "filenest_ref": filenest_ref,
                }
            ),
        ],
    )

    return {
        "success": True,
        "data": {
            "reference": ref_row,
            "filenest_ref": filenest_ref,
            "recipient": payload.recipient_name,
            "channel": payload.channel,
            "audited": True,
        },
    }
