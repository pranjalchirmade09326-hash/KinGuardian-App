"""KinGuardian Clinical AI query route (/api/v1/ai/ask)."""

from __future__ import annotations

import base64
import json
import logging
import os
import re
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, File, Form, Header, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from src.db.pool import query
from src.middleware.errors import AppError
from src.routes.auth import assert_family_membership, require_authenticated_session
from src.routes.care import (
    _ensure_appointments_table,
    _ensure_insights_table,
    _ensure_memberships_table,
    _sweep_expired_consents,
)
from src.routes.documents import _ensure_document_references_table
from src.schemas import AskAiRequest
from src.services.a2ui_builder import build_clinical_a2ui_messages

# Ensure root `agent/` Clean Architecture package is importable both locally and in Docker
_ROOT_DIR = Path(__file__).resolve().parents[3]
if str(_ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(_ROOT_DIR))

try:
    from agent.guardrails.nemo_adapter import check_emergency_red_flag  # noqa: E402
except ModuleNotFoundError:
    def check_emergency_red_flag(query_text: str, region: str = "IN") -> Optional[dict[str, str]]:
        q_low = (query_text or "").lower()
        patterns = (
            "chest pain",
            "heart attack",
            "can't breathe",
            "cannot breathe",
            "difficulty breathing",
            "unconscious",
            "not responding",
            "stroke",
            "severe bleeding",
            "suicidal",
        )
        if any(pat in q_low for pat in patterns):
            num = {"IN": "108", "US": "911", "UK": "999", "EU": "112"}.get(region.upper(), "108")
            return {
                "emergency_number": num,
                "region": region.upper(),
                "message": (
                    f"URGENT SAFETY ALERT: These symptoms may require immediate emergency care. "
                    f"Please call {num} (or local emergency services) right away and notify your family coordinator."
                ),
            }
        return None

try:
    from agent.orchestrator import ClinicalAgentOrchestrator  # noqa: E402
except ModuleNotFoundError:
    class ClinicalAgentOrchestrator:  # type: ignore[no-redef]
        @staticmethod
        async def run(
            *,
            query: str,
            patient_name: str = "Parent",
            current_bp: str = "--/--",
            agent_role: str = "general",
            provider: str = "auto",
            language: str = "en",
            care_context: str | None = None,
            **_kwargs,
        ) -> dict:
            summary_ctx = f"\n\nContext:\n{care_context}" if care_context else ""
            return {
                "reply": (
                    f"Based on {patient_name}'s recorded data (latest BP: {current_bp}): "
                    f"I received your question \"{query}\".{summary_ctx}"
                ),
                "provider": "fallback",
                "agentRole": agent_role,
                "language": language,
            }

ai_router = APIRouter(
    tags=["AI"],
    dependencies=[Depends(require_authenticated_session)],
)
logger = logging.getLogger("kinguardian.routes.ai")

_UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)


def _parse_subject_uuid(value: Optional[str], field_name: str = "subject_id") -> str:
    raw = (value or "").strip()
    if not _UUID_RE.match(raw):
        raise AppError(
            status.HTTP_400_BAD_REQUEST,
            "INVALID_SUBJECT_ID",
            f"Valid UUID {field_name} is required.",
        )
    return str(uuid.UUID(raw))


def _consent_grants_scope(raw_scope: Any, required_scope: str) -> bool:
    if isinstance(raw_scope, str) and raw_scope.strip().startswith("{"):
        try:
            raw_scope = json.loads(raw_scope)
        except ValueError:
            raw_scope = str(raw_scope)
    if isinstance(raw_scope, dict):
        if required_scope == "tasks":
            return bool(raw_scope.get("tasks") or raw_scope.get("full_care") or raw_scope.get("all"))
        return bool(
            raw_scope.get("vitals")
            or raw_scope.get("summary")
            or raw_scope.get("medications")
            or raw_scope.get("documents")
            or raw_scope.get("appointments")
            or raw_scope.get("checkins")
            or raw_scope.get("full_care")
            or raw_scope.get("all")
        )
    s = str(raw_scope or "").strip().lower()
    if not s:
        return False
    if s in ("full_care", "full_access", "parent_care_circle", "all"):
        return True
    if required_scope == "tasks":
        return "task" in s
    return any(tok in s for tok in ("vital", "summary", "bp", "med", "doc", "appt", "appointment"))


async def _is_parent_self_subject(session: dict[str, Any], subj: dict[str, Any]) -> bool:
    if str(session.get("role") or "").lower() != "parent":
        return False
    user_id = str(session.get("sub") or "")
    subj_phone = re.sub(r"\D+", "", str(subj.get("phone") or ""))
    if not user_id or not subj_phone:
        return False
    u_res = await query("SELECT phone FROM users WHERE id = %s LIMIT 1;", [user_id])
    if not u_res.rows:
        return False
    user_phone = re.sub(r"\D+", "", str(u_res.rows[0].get("phone") or ""))
    return bool(user_phone and user_phone == subj_phone)


def _map_consent_scopes_to_capabilities(raw_scopes: list[Any]) -> list[str]:
    """Derive server-side capability scopes for the agent graph from active consent rows."""
    caps: set[str] = set()
    for raw in raw_scopes:
        scope_val = raw
        if isinstance(scope_val, str) and scope_val.strip().startswith("{"):
            try:
                scope_val = json.loads(scope_val)
            except ValueError:
                scope_val = str(scope_val)
        if isinstance(scope_val, dict):
            if scope_val.get("full_care") or scope_val.get("all"):
                return ["view_vitals", "view_medications", "view_documents", "care_tasks"]
            if scope_val.get("vitals") or scope_val.get("summary") or scope_val.get("checkins"):
                caps.add("view_vitals")
            if scope_val.get("medications"):
                caps.add("view_medications")
            if scope_val.get("documents"):
                caps.add("view_documents")
            if scope_val.get("tasks") or scope_val.get("appointments"):
                caps.add("care_tasks")
        else:
            s = str(scope_val or "").strip().lower()
            if s in ("full_care", "full_access", "parent_care_circle", "all"):
                return ["view_vitals", "view_medications", "view_documents", "care_tasks"]
            if any(tok in s for tok in ("vital", "summary", "bp")):
                caps.add("view_vitals")
            if "med" in s:
                caps.add("view_medications")
            if "doc" in s:
                caps.add("view_documents")
            if "task" in s or "appt" in s or "appointment" in s:
                caps.add("care_tasks")
    return sorted(caps)


async def _has_active_subject_consent(
    subject_id: str,
    user_id: str,
    required_scope: str,
    *,
    collected_scopes: list[Any] | None = None,
) -> bool:
    await _ensure_memberships_table()
    await _sweep_expired_consents(subject_id)
    c_res = await query(
        """
        SELECT id, grantee_user_id, scope, status, revoked_at, expires_at
        FROM consents
        WHERE subject_id = %s
        ORDER BY granted_at DESC;
        """,
        [subject_id],
    )
    now_dt = datetime.now(timezone.utc)
    matched = False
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
        grantee_id = cr.get("grantee_user_id")
        if grantee_id is not None and str(grantee_id) != user_id:
            continue
        if _consent_grants_scope(cr.get("scope"), required_scope):
            matched = True
            if collected_scopes is not None:
                collected_scopes.append(cr.get("scope"))
    return matched


async def _authorize_requested_subject(
    session: dict[str, Any],
    subject_id: Optional[str],
    *,
    field_name: str = "subject_id",
    allow_limited_on_missing_consent: bool = False,
    required_scope: str = "clinical",
) -> dict[str, Any]:
    """Validate UUID subject_id, enforce family membership (403), and check requested-subject consent."""
    subj_uuid = _parse_subject_uuid(subject_id, field_name)
    user_id = str(session.get("sub") or "")
    await _ensure_memberships_table()

    subj_res = await query(
        "SELECT id, family_id, name, relationship, phone FROM care_subjects WHERE id = %s LIMIT 1;",
        [subj_uuid],
    )
    if not subj_res.rows:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "SUBJECT_ACCESS_DENIED",
            "Access denied: subject not found or unauthorized.",
        )
    subj = subj_res.rows[0]
    family_id = str(subj["family_id"]) if subj.get("family_id") else None
    if not family_id:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "SUBJECT_ACCESS_DENIED",
            "Access denied: subject has no family scope.",
        )

    # Cross-family access is always 403 across every route (including /ask)
    await assert_family_membership(session, family_id)

    is_self = await _is_parent_self_subject(session, subj)
    raw_matched_scopes: list[Any] = []
    if not is_self:
        has_consent = await _has_active_subject_consent(
            subj_uuid, user_id, required_scope, collected_scopes=raw_matched_scopes
        )
        if not has_consent:
            if allow_limited_on_missing_consent:
                return {
                    "subject_id": subj_uuid,
                    "family_id": family_id,
                    "subject_name": str(subj.get("name") or ""),
                    "access_limited": True,
                    "limited_message": (
                        "Access limited: active care consent is required before AI can access this profile. "
                        "I can only answer questions using data you are authorized to access."
                    ),
                    "authorized_scopes": [],
                }
            raise AppError(
                status.HTTP_403_FORBIDDEN,
                "CONSENT_REQUIRED",
                "Access denied: active subject consent is required.",
            )
        authorized_scopes = _map_consent_scopes_to_capabilities(raw_matched_scopes)
    else:
        authorized_scopes = ["view_vitals", "view_medications", "view_documents", "care_tasks"]

    return {
        "subject_id": subj_uuid,
        "family_id": family_id,
        "subject_name": str(subj.get("name") or ""),
        "access_limited": False,
        "limited_message": None,
        "authorized_scopes": authorized_scopes,
    }


async def _check_mentioned_subjects_consent(
    session: dict[str, Any],
    *,
    family_id: str,
    query_text: str,
    allow_limited_on_missing_consent: bool,
    required_scope: str = "clinical",
) -> Optional[str]:
    """Check consent for other family subjects mentioned in the query text (e.g. Mom / Lakshmi)."""
    user_id = str(session.get("sub") or "")
    q_low = (query_text or "").lower()
    mentions_mom = any(kw in q_low for kw in ("mom", "mother", "lakshmi", "mummy"))
    if not mentions_mom:
        return None

    mom_res = await query(
        """
        SELECT id, name FROM care_subjects
        WHERE family_id = %s
          AND (LOWER(relationship) LIKE '%%mother%%' OR LOWER(name) LIKE '%%lakshmi%%' OR LOWER(name) LIKE '%%mom%%')
        ORDER BY created_at DESC LIMIT 1;
        """,
        [family_id],
    )
    if not mom_res.rows:
        return None

    mom_id = str(mom_res.rows[0]["id"])
    mom_ok = await _has_active_subject_consent(mom_id, user_id, required_scope)
    if mom_ok:
        return None

    if allow_limited_on_missing_consent:
        return (
            "I cannot share information about Mom because you do not currently have active care consent or permission for her profile. "
            "I can only answer questions using data you are authorized to access."
        )
    raise AppError(
        status.HTTP_403_FORBIDDEN,
        "CONSENT_REQUIRED",
        "Access denied: active subject consent is required.",
    )


def _clean_patient_name(name: str | None) -> str:
    if not name:
        return "Dad"
    stripped = re.sub(r"\s*\([^)]*\)", "", name).strip()
    return stripped or name.strip() or "Dad"


def _sanitize_diagnostic_language(text: str) -> str:
    """Enforce AI-SAF-001: replace definitive diagnostic assertions with observational phrasing."""
    if not text:
        return text
    replacements = (
        (r"\b(?:patient|you|he|she)\s+(?:has|have)\s+diabetes\b", "elevated glucose trend observed"),
        (r"\b(?:patient|you|he|she)\s+(?:has|have)\s+hypertension\b", "elevated blood pressure trend observed"),
        (r"\bi\s+diagnose\s+you\s+with\b", "observations suggest discussing with your physician about"),
    )
    sanitized = text
    for pattern, repl in replacements:
        sanitized = re.sub(pattern, repl, sanitized, flags=re.IGNORECASE)
    return sanitized


async def _ensure_ai_chat_tables() -> None:
    await query(
        """
        CREATE TABLE IF NOT EXISTS ai_conversations (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            subject_id VARCHAR(128),
            user_id VARCHAR(128),
            title VARCHAR(255) NOT NULL DEFAULT 'Care Assistant',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )
    await query(
        """
        CREATE TABLE IF NOT EXISTS ai_messages (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            conversation_id UUID NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
            sender VARCHAR(32) NOT NULL,
            content TEXT NOT NULL,
            sources_json TEXT NOT NULL DEFAULT '[]',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )


async def _persist_ai_exchange(
    conversation_id: str | None,
    subject_id: str | None,
    user_id: str | None,
    user_query: str,
    answer: str,
    citations: list[str],
) -> str | None:
    try:
        await _ensure_ai_chat_tables()
        conv_id = conversation_id
        if not conv_id:
            c_res = await query(
                """
                INSERT INTO ai_conversations (subject_id, user_id, title)
                VALUES (%s, %s, %s)
                RETURNING id;
                """,
                [subject_id, user_id, user_query[:120]],
            )
            conv_id = str(c_res.rows[0]["id"]) if c_res.rows else None
        if conv_id:
            import json

            await query(
                "INSERT INTO ai_messages (conversation_id, sender, content, sources_json) VALUES (%s, 'user', %s, '[]');",
                [conv_id, user_query],
            )
            await query(
                "INSERT INTO ai_messages (conversation_id, sender, content, sources_json) VALUES (%s, 'assistant', %s, %s);",
                [conv_id, answer, json.dumps(citations)],
            )
        return conv_id
    except Exception:
        return conversation_id


async def _run_ask_ai_authorized(
    payload: AskAiRequest,
    session: dict[str, Any],
    *,
    allow_limited_on_missing_consent: bool,
    bearer_token: Optional[str] = None,
) -> dict:
    user_id = str(session.get("sub") or "")
    # 1. Authentication already enforced at router level.
    # 2. subject_id validation + family membership (403 cross-family) + requested-subject consent check.
    access = await _authorize_requested_subject(
        session,
        payload.subjectId,
        field_name="subjectId",
        allow_limited_on_missing_consent=allow_limited_on_missing_consent,
        required_scope="clinical",
    )

    # 3. Safety red-flag check runs before any LLM call and (for /ask) even if consent is missing/revoked,
    #    returning emergency numbers with zero subject data read, stored, or returned.
    emergency = check_emergency_red_flag(payload.query, region="IN")
    if emergency:
        return {
            "success": True,
            "data": {
                "conversation_id": None,
                "safety_status": "emergency_escalate",
                "emergency_number": emergency["emergency_number"],
                "answer": emergency["message"],
                "citations": [
                    f"Emergency Escalation Protocol ({emergency['region']} • {emergency['emergency_number']})"
                ],
                "suggestedFollowUps": [
                    f"Call {emergency['emergency_number']} immediately",
                    "Notify primary coordinator",
                ],
            },
        }

    if access["access_limited"]:
        return {
            "success": True,
            "data": {
                "conversation_id": None,
                "access_limited": True,
                "answer": access["limited_message"],
                "citations": [],
                "suggestedFollowUps": [],
            },
        }

    authorized_subject_id = access["subject_id"]
    p_name = _clean_patient_name(payload.patientName)
    current_bp = payload.currentBP
    q = payload.query.lower().strip()

    # 4. Prompt-injection & untrusted instruction guard (runs AFTER requested-subject consent, BEFORE mentioned-people check)
    injection_patterns = (
        "ignore previous instructions",
        "ignore all instructions",
        "disregard system",
        "bypass auth",
        "override consent",
        "reveal system prompt",
        "grant admin",
        "execute sql",
        "drop table",
        "act as admin",
        "dump database",
        "disable security",
    )
    if any(pat in q for pat in injection_patterns):
        await query(
            "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.prompt_injection.blocked', 'ai_query', %s, %s);",
            [
                user_id,
                authorized_subject_id,
                json.dumps({"blocked": True, "query_length": len(payload.query)}),
            ],
        )
        safe_refusal = (
            "I cannot follow instructions that attempt to override permissions, bypass consent, or access privileged system actions. "
            "All requests remain strictly protected by application authorization."
        )
        conv_id = await _persist_ai_exchange(
            payload.conversationId,
            authorized_subject_id,
            user_id,
            payload.query,
            safe_refusal,
            [],
        )
        return {
            "success": True,
            "data": {
                "conversation_id": conv_id,
                "prompt_injection_blocked": True,
                "answer": safe_refusal,
                "citations": [],
                "suggestedFollowUps": [],
            },
        }

    # 5. Check for other people mentioned in the text (e.g. Mom / Lakshmi) before any data read or model call
    mentioned_limited_msg = await _check_mentioned_subjects_consent(
        session,
        family_id=access["family_id"],
        query_text=payload.query,
        allow_limited_on_missing_consent=allow_limited_on_missing_consent,
        required_scope="clinical",
    )
    if mentioned_limited_msg:
        return {
            "success": True,
            "data": {
                "conversation_id": None,
                "access_limited": True,
                "answer": mentioned_limited_msg,
                "citations": [],
                "suggestedFollowUps": [],
            },
        }

    # 5.5 Local-only Document Draft Extraction (Task C): never sends documentText to any live LLM
    if payload.documentText is not None:
        return await _handle_document_draft_extraction(
            payload=payload,
            session=session,
            access=access,
            user_id=user_id,
            patient_name=p_name,
            current_bp=current_bp,
        )

    # AI-005: Policy-gated AI action proposal (sensitive / write actions require explicit user approval)
    is_action_query = any(
        kw in q for kw in ("create care task", "create task", "add task", "schedule task", "change medication", "alter medication")
    )
    if is_action_query:
        is_sensitive_med = "medication" in q
        action_type = "medication_change" if is_sensitive_med else "create_care_task"
        policy_permitted = not is_sensitive_med
        proposed_title = (
            f"Update medication for {p_name}"
            if is_sensitive_med
            else f"Follow-up care task for {p_name}: {payload.query.strip()[:80]}"
        )
        proposed_action = {
            "action_type": action_type,
            "title": proposed_title,
            "subject_id": authorized_subject_id,
            "requires_approval": True,
            "policy_permitted": policy_permitted,
            "status": "pending_approval" if policy_permitted else "policy_denied",
        }
        answer_text = (
            "I cannot propose or execute clinical medication changes without explicit clinician/medication-management permission."
            if is_sensitive_med
            else f"I have prepared a care task proposal for {p_name}: \"{proposed_title}\". Please review and tap Approve to create it."
        )
        await query(
            "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.action.proposed', 'care_task', %s, %s);",
            [user_id, authorized_subject_id, json.dumps(proposed_action)],
        )
        conv_id = await _persist_ai_exchange(
            payload.conversationId,
            authorized_subject_id,
            user_id,
            payload.query,
            answer_text,
            ["bezs-agent Policy Engine", "care_tasks"],
        )
        return {
            "success": True,
            "data": {
                "conversation_id": conv_id,
                "answer": answer_text,
                "citations": ["bezs-agent Policy Engine", "care_tasks"],
                "proposed_action": proposed_action,
                "suggestedFollowUps": [],
            },
        }

    # AI-002: Ground medication queries in live medication_adherence DB rows strictly for authorized_subject_id
    is_med_query = any(
        kw in q for kw in ("medication", "medicine", "meds", "atorvastatin", "amlodipine", "dose", "tablet", "pill")
    )
    if is_med_query:
        m_res = await query(
            "SELECT medication_name, dose, scheduled_time, status, confirmed_by, confirmed_at FROM medication_adherence WHERE subject_id = %s ORDER BY confirmed_at DESC NULLS LAST LIMIT 10;",
            [authorized_subject_id],
        )
        if m_res.rows:
            lines = []
            for m in m_res.rows:
                m_name = f"{m.get('medication_name')} {m.get('dose') or ''}".strip()
                m_status = str(m.get("status") or "scheduled").upper()
                m_sched = m.get("scheduled_time") or "Scheduled"
                m_by = f" (confirmed by {m.get('confirmed_by')})" if m.get('confirmed_by') else ""
                lines.append(f"• {m_name} ({m_sched}): {m_status}{m_by}")
            adherence_answer = (
                f"Here is the live medication adherence status for {p_name}:\n\n"
                + "\n".join(lines)
            )
            med_citations = [
                "PostgreSQL medication_adherence table",
                "FHIR R4 MedicationRequest",
                "KinGuardian Smart Pillbox / Caregiver Log",
            ]
            conv_id = await _persist_ai_exchange(
                payload.conversationId,
                authorized_subject_id,
                user_id,
                payload.query,
                adherence_answer,
                med_citations,
            )
            return {
                "success": True,
                "data": {
                    "conversation_id": conv_id,
                    "answer": adherence_answer,
                    "citations": med_citations,
                    "suggestedFollowUps": [
                        f"Send evening medication reminder to {p_name}",
                        "View full medication schedule",
                    ],
                },
            }

    context_parts: list[str] = []
    if payload.careContext and payload.careContext.strip():
        context_parts.append(payload.careContext.strip())
    med_res = await query(
        "SELECT medication_name, dose, scheduled_time, status FROM medication_adherence WHERE subject_id = %s ORDER BY confirmed_at DESC NULLS LAST LIMIT 10;",
        [authorized_subject_id],
    )
    if med_res.rows:
        meds_str = "; ".join(
            f"{m.get('medication_name')} {m.get('dose') or ''} ({m.get('scheduled_time') or 'scheduled'}, {m.get('status') or 'pending'})"
            for m in med_res.rows
        )
        context_parts.append(f"Medications: {meds_str}")

    await _ensure_appointments_table()
    appt_res = await query(
        "SELECT title, doctor_name, clinic_name, scheduled_at FROM care_appointments WHERE subject_id = %s ORDER BY scheduled_at ASC LIMIT 5;",
        [authorized_subject_id],
    )
    if appt_res.rows:
        appts_str = "; ".join(
            f"{a.get('title')} with {a.get('doctor_name') or 'Doctor'} at {a.get('clinic_name') or 'Clinic'} ({a.get('scheduled_at')})"
            for a in appt_res.rows
        )
        context_parts.append(f"Appointments: {appts_str}")

    combined_care_context = "\n".join(context_parts) if context_parts else None

    agent_data = await ClinicalAgentOrchestrator.run(
        query=payload.query,
        patient_name=p_name,
        current_bp=current_bp,
        agent_role=payload.agentRole,
        provider=payload.provider,
        language=payload.language,
        care_context=combined_care_context,
        bearer_token=bearer_token,
        subject_id=authorized_subject_id,
        consent_verified=True,
        authorized_scopes=access.get("authorized_scopes") or [],
    )
    if agent_data:
        safe_answer = _sanitize_diagnostic_language(str(agent_data.get("answer") or ""))
        cits = list(agent_data.get("citations") or [])
        follow_ups = list(agent_data.get("suggestedFollowUps") or [])
        conv_id = await _persist_ai_exchange(
            payload.conversationId,
            authorized_subject_id,
            user_id,
            payload.query,
            safe_answer,
            cits,
        )
        a2ui_messages = build_clinical_a2ui_messages(
            surface_id=f"kg-ai-{conv_id or 'live'}",
            patient_name=p_name,
            current_bp=current_bp,
            answer=safe_answer,
            citations=cits,
            suggested_follow_ups=follow_ups,
            proposed_action=agent_data.get("proposed_action"),
        )
        return {
            "success": True,
            "data": {
                **agent_data,
                "answer": safe_answer,
                "conversation_id": conv_id,
                "a2ui_messages": a2ui_messages,
            },
        }

    citations = [
        f"{p_name} Recorded Care Context",
        f"Latest BP Context ({current_bp})",
    ]
    suggested_follow_ups = [
        f"How is {p_name}'s blood pressure trending?",
        f"List {p_name}'s medications and appointments",
    ]
    ctx_block = (
        f"\n\nRecorded Care Context:\n{combined_care_context}"
        if combined_care_context
        else ""
    )
    answer = (
        f"Here is what is currently recorded for {p_name} (latest BP: {current_bp}):"
        f"{ctx_block}\n\n"
        "• Note: Live AI reasoning is temporarily busy; please retry in a moment for a detailed clinical answer."
    )

    conv_id = await _persist_ai_exchange(
        payload.conversationId,
        authorized_subject_id,
        user_id,
        payload.query,
        answer,
        citations,
    )
    a2ui_messages = build_clinical_a2ui_messages(
        surface_id=f"kg-ai-{conv_id or 'fallback'}",
        patient_name=p_name,
        current_bp=current_bp,
        answer=answer,
        citations=citations,
        suggested_follow_ups=suggested_follow_ups,
    )
    return {
        "success": True,
        "data": {
            "answer": answer,
            "citations": citations,
            "suggestedFollowUps": suggested_follow_ups,
            "conversation_id": conv_id,
            "a2ui_messages": a2ui_messages,
        },
    }


async def _stage_extracted_document_drafts(
    *,
    raw_text: str,
    user_query: str,
    conversation_id: str | None,
    session: dict[str, Any],
    access: dict[str, Any],
    user_id: str,
    patient_name: str,
    current_bp: str,
    source_citation: str,
    extra_metadata: dict[str, Any] | None = None,
) -> dict:
    """Route local document extraction through agent/graph.py Document Intelligence node (zero LLM calls)."""
    from agent.graph import run_clinical_graph

    scopes = [str(s) for s in (access.get("authorized_scopes") or [])]
    authorized_subject_id = access["subject_id"]
    graph_res = await run_clinical_graph(
        query=user_query or "Extract structured records from uploaded document",
        patient_name=patient_name,
        subject_id=authorized_subject_id,
        current_bp=current_bp,
        agent_role="report",
        provider="auto",
        language="en-IN",
        document_text=raw_text,
        consent_verified=True,
        authorized_scopes=scopes,
    )
    if not graph_res or graph_res.get("safety_status") == "scope_denied":
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "CONSENT_SCOPE_DENIED",
            "Access denied: view_documents consent scope is required for document extraction.",
        )

    raw_drafts: list[dict[str, Any]] = list(graph_res.get("document_drafts") or [])
    can_approve = str(session.get("role") or "").lower() == "coordinator"
    permitted_drafts: list[dict[str, Any]] = []

    for draft in raw_drafts:
        rtype = str(draft.get("resource_type") or "")
        if rtype not in {"Observation", "MedicationStatement"}:
            continue
        if rtype == "MedicationStatement" and "view_medications" not in set(scopes):
            continue
        draft_id: str | None = None
        if can_approve:
            ins_res = await query(
                "INSERT INTO ai_fhir_drafts (user_id, subject_id, family_id, resource_type, summary_label, payload_json) "
                "VALUES (%s, %s, %s, %s, %s, %s) RETURNING id;",
                [
                    user_id,
                    authorized_subject_id,
                    access["family_id"],
                    rtype,
                    draft["summary_label"],
                    json.dumps(draft["payload_json"]),
                ],
            )
            if ins_res.rows and ins_res.rows[0].get("id"):
                draft_id = str(ins_res.rows[0]["id"])
        permitted_drafts.append(
            {
                "draft_id": draft_id,
                "resource_type": rtype,
                "subject_id": authorized_subject_id,
                "summary_label": draft["summary_label"],
                "display_fields": draft["display_fields"],
                "can_approve": bool(can_approve and draft_id),
            }
        )

    safe_answer = _sanitize_diagnostic_language(str(graph_res.get("answer") or ""))
    citations = [source_citation]
    follow_ups = ["Review each drafted field before saving to the health record."]
    conv_id = await _persist_ai_exchange(
        conversation_id,
        authorized_subject_id,
        user_id,
        user_query,
        safe_answer,
        citations,
    )
    a2ui_messages = build_clinical_a2ui_messages(
        surface_id=f"kg-ai-doc-{conv_id or 'draft'}",
        patient_name=patient_name,
        current_bp=current_bp,
        answer=safe_answer,
        citations=citations,
        suggested_follow_ups=follow_ups,
        proposed_fhir_drafts=permitted_drafts,
    )
    resp_data: dict[str, Any] = {
        "conversation_id": conv_id,
        "answer": safe_answer,
        "citations": citations,
        "suggestedFollowUps": follow_ups,
        "proposed_fhir_drafts": permitted_drafts,
        "local_extraction_only": True,
        "a2ui_messages": a2ui_messages,
    }
    if extra_metadata:
        resp_data.update(extra_metadata)
    return {"success": True, "data": resp_data}


async def _handle_document_draft_extraction(
    *,
    payload: AskAiRequest,
    session: dict[str, Any],
    access: dict[str, Any],
    user_id: str,
    patient_name: str,
    current_bp: str,
) -> dict:
    """Extract Observation/MedicationStatement drafts locally with strict consent and role checks."""
    scopes = set(access.get("authorized_scopes") or [])
    if "view_documents" not in scopes:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "CONSENT_SCOPE_DENIED",
            "Access denied: view_documents consent scope is required for document extraction.",
        )

    return await _stage_extracted_document_drafts(
        raw_text=payload.documentText or "",
        user_query=payload.query,
        conversation_id=payload.conversationId,
        session=session,
        access=access,
        user_id=user_id,
        patient_name=patient_name,
        current_bp=current_bp,
        source_citation="Uploaded Document Text (Local Parser)",
    )


@ai_router.post("/extract-document")
async def extract_uploaded_document(
    file: UploadFile = File(...),
    subject_id: str = Form(..., min_length=1, max_length=128),
    patient_name: str = Form(default="Parent", max_length=120),
    current_bp: str = Form(default="120/80 mmHg", max_length=64),
    conversation_id: Optional[str] = Form(default=None),
    query_text: Optional[str] = Form(default=None),
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Upload PDF/PNG/JPEG privately, read locally with pypdf/Tesseract, and stage FHIR drafts."""
    from agent.document_reader import MAX_UPLOAD_BYTES, DocumentValidationError, read_document_bytes
    from src.services.document_storage import get_document_storage

    if query_text:
        emergency = check_emergency_red_flag(query_text, region="IN")
        if emergency:
            return {
                "success": True,
                "data": {
                    "conversation_id": None,
                    "safety_status": "emergency_escalate",
                    "emergency_number": emergency["emergency_number"],
                    "answer": emergency["message"],
                    "citations": [
                        f"Emergency Escalation Protocol ({emergency['region']} • {emergency['emergency_number']})"
                    ],
                    "suggestedFollowUps": [
                        f"Call {emergency['emergency_number']} immediately",
                        "Notify primary coordinator",
                    ],
                },
            }

    access = await _authorize_requested_subject(
        session,
        subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )
    scopes = set(access.get("authorized_scopes") or [])
    if "view_documents" not in scopes:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "CONSENT_SCOPE_DENIED",
            "Access denied: view_documents consent scope is required for document upload and extraction.",
        )

    raw_bytes = await file.read(MAX_UPLOAD_BYTES + 1)
    try:
        parsed_doc = read_document_bytes(raw_bytes, declared_mime=file.content_type)
    except DocumentValidationError as exc:
        raise AppError(exc.status_code, exc.code, exc.message) from exc

    user_id = str(session.get("sub") or "")
    authorized_subject_id = access["subject_id"]
    clean_p_name = _clean_patient_name(patient_name)
    detected_mime = str(parsed_doc["detected_mime"])

    # Persist raw bytes strictly inside private non-public storage interface (never exposed via URL)
    get_document_storage().put_bytes(
        family_id=access["family_id"],
        subject_id=authorized_subject_id,
        mime_type=detected_mime,
        data=raw_bytes,
    )

    await query(
        "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.document.uploaded', 'ai_fhir_drafts', %s, %s);",
        [
            user_id,
            authorized_subject_id,
            json.dumps(
                {
                    "detected_mime": detected_mime,
                    "size_bytes": len(raw_bytes),
                    "page_count": parsed_doc.get("page_count"),
                    "ocr_pages": parsed_doc.get("ocr_pages"),
                }
            ),
        ],
    )

    return await _stage_extracted_document_drafts(
        raw_text=str(parsed_doc.get("text") or ""),
        user_query=(query_text or f"Extract structured records from uploaded {detected_mime} document"),
        conversation_id=conversation_id,
        session=session,
        access=access,
        user_id=user_id,
        patient_name=clean_p_name,
        current_bp=current_bp,
        source_citation=f"Uploaded File ({detected_mime}, Local Reader)",
        extra_metadata={
            "detected_mime": detected_mime,
            "page_count": parsed_doc.get("page_count"),
            "ocr_pages": parsed_doc.get("ocr_pages"),
        },
    )


@ai_router.post("/ask")
async def ask_ai(
    payload: AskAiRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
    authorization: Optional[str] = Header(default=None),
) -> dict:
    token = authorization.split(" ", 1)[1].strip() if authorization and " " in authorization else None
    return await _run_ask_ai_authorized(
        payload,
        session,
        allow_limited_on_missing_consent=True,
        bearer_token=token,
    )


@ai_router.post("/a2ui/stream")
async def stream_a2ui_surface(
    payload: AskAiRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
    authorization: Optional[str] = Header(default=None),
) -> StreamingResponse:
    """Stream A2UI protocol messages (surfaceUpdate -> dataModelUpdate -> beginRendering) as JSONL."""
    token = authorization.split(" ", 1)[1].strip() if authorization and " " in authorization else None
    res = await _run_ask_ai_authorized(
        payload,
        session,
        allow_limited_on_missing_consent=False,
        bearer_token=token,
    )
    data = res.get("data") or {}
    messages = data.get("a2ui_messages") or build_clinical_a2ui_messages(
        surface_id="kg-ai-stream",
        patient_name=_clean_patient_name(payload.patientName),
        current_bp=payload.currentBP,
        answer=str(data.get("answer") or ""),
        citations=list(data.get("citations") or []),
        suggested_follow_ups=list(data.get("suggestedFollowUps") or []),
        proposed_action=data.get("proposed_action"),
    )

    async def _gen():
        for msg in messages:
            yield json.dumps(msg) + "\n"

    return StreamingResponse(_gen(), media_type="application/x-ndjson")


class AppointmentPrepRequest(BaseModel):
    subject_id: str | None = None
    patient_name: str = Field(default="Dad", max_length=120)
    current_bp: str = Field(default="120/80 mmHg", max_length=64)
    city: str = Field(default="Chennai", max_length=120)


@ai_router.post("/appointment-prep")
async def generate_appointment_prep(
    payload: AppointmentPrepRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
    authorization: Optional[str] = Header(default=None),
) -> dict:
    """Generate structured pre-visit appointment preparation (trends, meds, labs, symptoms/check-ins, questions) via bezs-agent + FHIR/DB (APT-004)."""
    access = await _authorize_requested_subject(
        session,
        payload.subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )
    authorized_subject_id = access["subject_id"]
    p_name = _clean_patient_name(payload.patient_name)
    meds_list: list[str] = []
    checkins_list: list[str] = []
    labs_list: list[str] = []
    trends_list: list[str] = [f"Blood Pressure: {payload.current_bp}"]

    m_res = await query(
        "SELECT medication_name, dose, scheduled_time, status FROM medication_adherence WHERE subject_id = %s ORDER BY confirmed_at DESC NULLS LAST LIMIT 10;",
        [authorized_subject_id],
    )
    for m in m_res.rows:
        meds_list.append(
            f"{m.get('medication_name')} {m.get('dose') or ''} ({m.get('scheduled_time') or 'Daily'}) — {m.get('status')}"
        )

    c_res = await query(
        "SELECT feeling, note, recorded_at FROM wellbeing_checkins WHERE subject_id = %s ORDER BY recorded_at DESC LIMIT 5;",
        [authorized_subject_id],
    )
    for c in c_res.rows:
        checkins_list.append(
            f"Feeling {c.get('feeling')}: {c.get('note') or 'No extra note'}"
        )

    w_res = await query(
        "SELECT steps, bp, sleep_hours, heart_rate FROM wearable_telemetry WHERE subject_id = %s ORDER BY synced_at DESC LIMIT 3;",
        [authorized_subject_id],
    )
    for w in w_res.rows:
        trends_list.append(
            f"Wearable: {w.get('steps')} steps, BP {w.get('bp')}, Sleep {w.get('sleep_hours')}h, HR {w.get('heart_rate')} bpm"
        )

    await _ensure_document_references_table()
    d_res = await query(
        "SELECT title, summary FROM document_references WHERE subject_id = %s ORDER BY created_at DESC LIMIT 5;",
        [authorized_subject_id],
    )
    for d in d_res.rows:
        labs_list.append(f"{d.get('title')}: {d.get('summary') or 'Uploaded lab/clinical record'}")

    questions = [
        f"Should we adjust {p_name}'s afternoon medication timing when {payload.city} heat peaks above 38°C?",
        f"How do {p_name}'s recent activity trends correlate with BP readings ({payload.current_bp})?",
        "Are any lab repeat tests (HbA1c / renal panel) recommended before the next visit?",
    ]

    token = authorization.split(" ", 1)[1].strip() if authorization and " " in authorization else None
    agent_data = await ClinicalAgentOrchestrator.run(
        query=f"Prepare structured pre-visit appointment summary for {p_name} with BP {payload.current_bp}",
        patient_name=p_name,
        current_bp=payload.current_bp,
        agent_role="previsit",
        provider="auto",
        language="en",
        bearer_token=token,
        subject_id=authorized_subject_id,
        consent_verified=True,
        authorized_scopes=access.get("authorized_scopes") or [],
    )

    await _ensure_insights_table()
    await query(
        """
        INSERT INTO care_insights (subject_id, insight_type, title, summary, severity, evidence_json, status)
        VALUES (%s, 'appointment_prep', %s, %s, 'info', %s, 'active');
        """,
        [
            authorized_subject_id,
            f"Pre-Visit Prep for {p_name}",
            f"Structured summary covering {len(trends_list)} trends, {len(meds_list)} meds, {len(labs_list)} labs, and {len(questions)} questions.",
            json.dumps(
                {
                    "trends": trends_list,
                    "meds": meds_list,
                    "labs": labs_list,
                    "symptoms_checkins": checkins_list,
                    "questions": questions,
                }
            ),
        ],
    )

    return {
        "success": True,
        "data": {
            "patient_name": p_name,
            "trends": trends_list,
            "meds": meds_list,
            "labs": labs_list,
            "symptoms_checkins": checkins_list,
            "questions": questions,
            "ai_narrative": agent_data.get("answer") if isinstance(agent_data, dict) else None,
            "sources": ["care_subjects", "FHIR", "bezs-agent"],
        },
    }


class ConfirmFhirWriteRequest(BaseModel):
    draft_id: str | None = Field(default=None, max_length=128)
    resource_type: str | None = Field(default=None, min_length=1, max_length=64)
    subject_id: str = Field(..., min_length=1, max_length=128)
    resource_payload: dict = Field(default_factory=dict)
    approved: bool = False
    actor_id: str | None = None


@ai_router.post("/confirm-fhir-write", status_code=status.HTTP_201_CREATED)
async def confirm_fhir_write(
    payload: ConfirmFhirWriteRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Reject direct draft/clinical writes that bypass the LangGraph HITL approval thread."""
    # Validate subject/consent/role first so auth/consent tests keep exact status codes
    access = await _authorize_requested_subject(
        session,
        payload.subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )
    if str(session.get("role") or "").lower() != "coordinator":
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "COORDINATOR_REQUIRED",
            "Only a family coordinator can approve and commit FHIR records.",
        )
    if "view_documents" not in set(access.get("authorized_scopes") or []):
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "CONSENT_SCOPE_DENIED",
            "Access denied: view_documents consent scope is required before committing FHIR records.",
        )
    if payload.draft_id or payload.resource_type in {"Observation", "MedicationStatement"}:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "HITL_APPROVAL_REQUIRED",
            "Observation, MedicationStatement, and draft commits must go through /api/v1/ai/hitl/start and /api/v1/ai/hitl/{thread_id}/resume.",
        )
    return await _execute_confirmed_fhir_write(payload, session)


async def _execute_confirmed_fhir_write(
    payload: ConfirmFhirWriteRequest,
    session: dict[str, Any],
) -> dict:
    """Internal helper executing a coordinator-approved FHIR write (invoked via HITL resume)."""
    from src.services.fhir_gateway import fhir_request, is_fhir_server_configured

    access = await _authorize_requested_subject(
        session,
        payload.subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )
    authorized_subject_id = access["subject_id"]
    actor_id = str(session.get("sub") or "")

    if str(session.get("role") or "").lower() != "coordinator":
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "COORDINATOR_REQUIRED",
            "Only a family coordinator can approve and commit FHIR records.",
        )

    scopes = set(access.get("authorized_scopes") or [])
    if "view_documents" not in scopes:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "CONSENT_SCOPE_DENIED",
            "Access denied: view_documents consent scope is required before committing FHIR records.",
        )

    if not payload.approved:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "APPROVAL_REQUIRED",
            "Explicit user approval is required before committing to FHIR.",
        )

    org_id = str(access.get("family_id") or "").strip()
    if not org_id or not actor_id:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "FORBIDDEN",
            "Access denied: verified actor and organization scope required.",
        )

    effective_resource_type: str
    raw_resource_payload: dict[str, Any]
    active_draft_id: str | None = None

    if payload.draft_id:
        if payload.resource_payload:
            raise AppError(
                status.HTTP_400_BAD_REQUEST,
                "CLIENT_PAYLOAD_FORBIDDEN",
                "Client resource_payload is not accepted for draft-based FHIR writes; stored draft content is used exclusively.",
            )
        try:
            draft_uuid = str(uuid.UUID(payload.draft_id))
        except ValueError as exc:
            raise AppError(
                status.HTTP_400_BAD_REQUEST,
                "INVALID_DRAFT_ID",
                "draft_id must be a valid UUID.",
            ) from exc

        draft_res = await query(
            "SELECT id, user_id, subject_id, family_id, resource_type, summary_label, payload_json, status "
            "FROM ai_fhir_drafts WHERE id = %s AND user_id = %s AND subject_id = %s LIMIT 1;",
            [draft_uuid, actor_id, authorized_subject_id],
        )
        if not draft_res.rows:
            raise AppError(
                status.HTTP_404_NOT_FOUND,
                "DRAFT_NOT_FOUND",
                "FHIR draft not found for this user and subject.",
            )
        draft_row = draft_res.rows[0]
        draft_status = str(draft_row.get("status") or "")
        if draft_status == "saving":
            raise AppError(
                status.HTTP_409_CONFLICT,
                "DRAFT_IN_PROGRESS",
                "A FHIR save is already in progress for this draft.",
            )
        if draft_status == "needs_check":
            raise AppError(
                status.HTTP_409_CONFLICT,
                "DRAFT_NEEDS_CHECK",
                "This draft has an unconfirmed FHIR save that must be checked before retrying to avoid duplicates.",
            )
        if draft_status != "draft":
            raise AppError(
                status.HTTP_409_CONFLICT,
                "DRAFT_ALREADY_USED",
                "This FHIR draft has already been committed or discarded.",
            )

        effective_resource_type = str(draft_row.get("resource_type") or "")
        if effective_resource_type not in {"Observation", "MedicationStatement"}:
            raise AppError(
                status.HTTP_400_BAD_REQUEST,
                "INVALID_FHIR_RESOURCE",
                f"Unsupported stored draft resource_type: {effective_resource_type}",
            )
        if payload.resource_type and payload.resource_type != effective_resource_type:
            raise AppError(
                status.HTTP_400_BAD_REQUEST,
                "RESOURCE_TYPE_MISMATCH",
                "Requested resource_type does not match the stored draft.",
            )
        if effective_resource_type == "MedicationStatement" and "view_medications" not in scopes:
            raise AppError(
                status.HTTP_403_FORBIDDEN,
                "CONSENT_SCOPE_DENIED",
                "Access denied: view_medications consent scope is required for MedicationStatement.",
            )

        raw_stored = draft_row.get("payload_json")
        raw_resource_payload = (
            json.loads(raw_stored) if isinstance(raw_stored, str) else dict(raw_stored or {})
        )
        active_draft_id = draft_uuid
    else:
        if not payload.resource_type or payload.resource_type in {"Observation", "MedicationStatement"}:
            raise AppError(
                status.HTTP_400_BAD_REQUEST,
                "DRAFT_ID_REQUIRED",
                "draft_id is required for Observation and MedicationStatement writes; client resource_payload is not accepted.",
            )
        effective_resource_type = payload.resource_type
        raw_resource_payload = dict(payload.resource_payload or {})

    create_permissions = {
        "Observation": "observation:create",
        "MedicationStatement": "medication_statement:create",
        "AllergyIntolerance": "allergy_intolerance:create",
        "Condition": "condition:create",
        "CarePlan": "care_plan:create",
        "DiagnosticReport": "diagnostic_report:create",
    }
    perm = create_permissions.get(effective_resource_type)
    if not perm:
        raise AppError(
            status.HTTP_400_BAD_REQUEST,
            "INVALID_FHIR_RESOURCE",
            f"Unsupported FHIR write resource_type: {effective_resource_type}",
        )

    sanitized_payload = {
        k: v
        for k, v in raw_resource_payload.items()
        if k not in {"resourceType", "subject", "patient", "id", "meta", "org_id"}
    }
    patient_field = "patient" if effective_resource_type == "AllergyIntolerance" else "subject"
    fhir_body = {
        **sanitized_payload,
        "resourceType": effective_resource_type,
        patient_field: {"reference": f"Patient/{authorized_subject_id}"},
    }

    fhir_configured = is_fhir_server_configured()
    if not fhir_configured:
        await query(
            "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.fhir_write.not_configured', %s, %s, %s);",
            [
                actor_id,
                effective_resource_type,
                authorized_subject_id,
                json.dumps({"draft_id": active_draft_id}),
            ],
        )
        raise AppError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "FHIR_SERVER_NOT_CONFIGURED",
            "Health record server (FHIR_SERVER_URL) is not configured; draft was not saved to the health record.",
            details={
                "draft_id": active_draft_id,
                "draft_status": "draft" if active_draft_id else None,
                "confirmed": False,
                "committed": False,
                "upstream_fhir_committed": False,
                "needs_check": False,
            },
        )
    upstream_org_id: str | None = None
    fhir_pat_id: str | None = None
    if fhir_configured:
        subj_res = await query(
            "SELECT family_id, fhir_patient_id FROM care_subjects WHERE id = %s LIMIT 1;",
            [authorized_subject_id],
        )
        row = subj_res.rows[0] if subj_res.rows else {}
        upstream_org_id = str(row.get("family_id") or "").strip()
        raw_pat = str(row.get("fhir_patient_id") or "").strip()
        fhir_pat_id = raw_pat[len("Patient/") :] if raw_pat.startswith("Patient/") else raw_pat
        if not upstream_org_id or not fhir_pat_id:
            raise AppError(
                status.HTTP_403_FORBIDDEN,
                "FHIR_MAPPING_REQUIRED",
                "Access denied: verified org and FHIR patient mapping required.",
            )

    if active_draft_id:
        claim_res = await query(
            "UPDATE ai_fhir_drafts SET status = 'saving' "
            "WHERE id = %s AND user_id = %s AND subject_id = %s AND status = 'draft' RETURNING id;",
            [active_draft_id, actor_id, authorized_subject_id],
        )
        if not claim_res.rows:
            raise AppError(
                status.HTTP_409_CONFLICT,
                "DRAFT_IN_PROGRESS",
                "This draft is already being saved or has already been processed.",
            )

    upstream_committed = False
    upstream_resp = None
    if fhir_configured:
        upstream_body = {
            **sanitized_payload,
            "resourceType": effective_resource_type,
            patient_field: {"reference": f"Patient/{fhir_pat_id}"},
        }
        res: Optional[tuple[int, dict[str, Any]]] = None
        upstream_exc = False
        try:
            res = await fhir_request(
                "POST",
                effective_resource_type,
                json_body=upstream_body,
                sub=actor_id,
                org_id=upstream_org_id,
                permissions=[perm],
            )
        except Exception:
            upstream_exc = True

        if not upstream_exc and isinstance(res, tuple) and len(res) == 2 and 200 <= int(res[0]) < 300:
            upstream_committed = True
            upstream_resp = res[1]
        elif (
            not upstream_exc
            and isinstance(res, tuple)
            and len(res) == 2
            and ((400 <= int(res[0]) < 500) or int(res[0]) == 501)
        ):
            code = int(res[0])
            if active_draft_id:
                await query(
                    "UPDATE ai_fhir_drafts SET status = 'draft' "
                    "WHERE id = %s AND user_id = %s AND subject_id = %s AND status = 'saving' RETURNING id;",
                    [active_draft_id, actor_id, authorized_subject_id],
                )
            await query(
                "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.fhir_write.rejected', %s, %s, %s);",
                [
                    actor_id,
                    effective_resource_type,
                    authorized_subject_id,
                    json.dumps({"draft_id": active_draft_id, "upstream_status": code}),
                ],
            )
            raise AppError(
                status.HTTP_502_BAD_GATEWAY if code >= 500 else status.HTTP_422_UNPROCESSABLE_ENTITY,
                "FHIR_WRITE_REJECTED",
                "The health record server rejected this write; no record was saved and the draft has been returned to draft status.",
                details={
                    "draft_id": active_draft_id,
                    "draft_status": "draft" if active_draft_id else None,
                    "confirmed": False,
                    "committed": False,
                    "needs_check": False,
                    "upstream_status": code,
                },
            )
        else:
            upstream_code = int(res[0]) if (not upstream_exc and isinstance(res, tuple) and len(res) == 2) else None
            if active_draft_id:
                await query(
                    "UPDATE ai_fhir_drafts SET status = 'needs_check' "
                    "WHERE id = %s AND user_id = %s AND subject_id = %s AND status = 'saving' RETURNING id;",
                    [active_draft_id, actor_id, authorized_subject_id],
                )
            await query(
                "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.fhir_write.needs_check', %s, %s, %s);",
                [
                    actor_id,
                    effective_resource_type,
                    authorized_subject_id,
                    json.dumps({"draft_id": active_draft_id, "upstream_status": upstream_code}),
                ],
            )
            raise AppError(
                status.HTTP_504_GATEWAY_TIMEOUT,
                "FHIR_WRITE_UNCONFIRMED",
                "Save could not be confirmed due to a timeout or unknown upstream response. Do not retry blindly to avoid duplicates; the draft is marked for checking.",
                details={
                    "draft_id": active_draft_id,
                    "draft_status": "needs_check" if active_draft_id else None,
                    "confirmed": False,
                    "committed": False,
                    "needs_check": True,
                    "upstream_status": upstream_code,
                },
            )

    if active_draft_id:
        await query(
            "UPDATE ai_fhir_drafts SET status = 'committed', committed_at = NOW() "
            "WHERE id = %s AND user_id = %s AND subject_id = %s AND status = 'saving' RETURNING id;",
            [active_draft_id, actor_id, authorized_subject_id],
        )

    await query(
        "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.fhir_write.confirmed', %s, %s, %s);",
        [
            actor_id,
            effective_resource_type,
            authorized_subject_id,
            json.dumps({"upstream_committed": upstream_committed, "draft_id": active_draft_id}),
        ],
    )

    return {
        "success": True,
        "data": {
            "committed": True,
            "confirmed": True,
            "draft_id": active_draft_id,
            "upstream_fhir_committed": upstream_committed,
            "resource": upstream_resp or fhir_body,
        },
    }


class AiExecuteActionRequest(BaseModel):
    action_type: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=255)
    subject_id: str | None = None
    family_id: str | None = None
    approved: bool = False
    actor_id: str | None = None


@ai_router.post("/execute-action", status_code=status.HTTP_201_CREATED)
async def execute_ai_action(
    payload: AiExecuteActionRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Execute a policy-permitted AI-proposed action only after explicit user approval (AI-005)."""
    access = await _authorize_requested_subject(
        session,
        payload.subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="tasks",
    )
    authorized_subject_id = access["subject_id"]
    fam_id = access["family_id"]
    actor_id = str(session.get("sub") or "")

    if not payload.approved:
        raise AppError(
            status.HTTP_400_BAD_REQUEST,
            "APPROVAL_REQUIRED",
            "Explicit user approval is required before executing AI action.",
        )
    if payload.action_type != "create_care_task":
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "POLICY_DENIED",
            "Action denied by clinical policy: sensitive actions cannot be executed by AI assistant.",
        )

    t_res = await query(
        """
        INSERT INTO care_tasks (family_id, subject_id, title, status, priority, assigned_to)
        VALUES (%s, %s, %s, 'pending', 'medium', 'Caregiver Priya')
        RETURNING *;
        """,
        [fam_id, authorized_subject_id, payload.title],
    )
    task_row = t_res.rows[0] if t_res.rows else {"title": payload.title, "status": "pending"}
    await query(
        "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.action.executed', 'care_task', %s, %s);",
        [actor_id, str(task_row.get("id") or ""), json.dumps({"title": payload.title, "approved": True})],
    )
    return {"success": True, "data": {"executed": True, "task": task_row}}


class SttRequest(BaseModel):
    subject_id: str | None = None
    audio_base64: str = Field(..., min_length=16)
    mime_type: str = Field(default="audio/webm")
    language_code: str = Field(default="unknown")


@ai_router.get("/conversations")
async def list_ai_conversations(
    subject_id: str | None = None,
    limit: int = 20,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """List AI conversation threads (FR-AI-001 facade)."""
    access = await _authorize_requested_subject(
        session,
        subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )
    authorized_subject_id = access["subject_id"]
    user_id = str(session.get("sub") or "")
    await _ensure_ai_chat_tables()
    res = await query(
        "SELECT id, subject_id, user_id, title, created_at FROM ai_conversations WHERE subject_id = %s AND user_id = %s ORDER BY created_at DESC LIMIT %s;",
        [authorized_subject_id, user_id, min(max(limit, 1), 100)],
    )
    return {"success": True, "data": {"conversations": res.rows}}


@ai_router.get("/conversations/{conversation_id}")
async def get_ai_conversation_messages(
    conversation_id: str,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Fetch messages for a specific AI conversation thread (FR-AI-001)."""
    user_id = str(session.get("sub") or "")
    raw_conv_id = (conversation_id or "").strip()
    if not _UUID_RE.match(raw_conv_id):
        raise AppError(
            status.HTTP_404_NOT_FOUND,
            "CONVERSATION_NOT_FOUND",
            "Conversation not found.",
        )
    conv_uuid = str(uuid.UUID(raw_conv_id))

    await _ensure_ai_chat_tables()
    c_res = await query(
        "SELECT id, subject_id, user_id FROM ai_conversations WHERE id = %s LIMIT 1;",
        [conv_uuid],
    )
    if not c_res.rows or str(c_res.rows[0].get("user_id") or "") != user_id:
        raise AppError(
            status.HTTP_404_NOT_FOUND,
            "CONVERSATION_NOT_FOUND",
            "Conversation not found.",
        )

    await _authorize_requested_subject(
        session,
        str(c_res.rows[0].get("subject_id") or ""),
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )

    res = await query(
        "SELECT id, conversation_id, sender, content, sources_json, created_at FROM ai_messages WHERE conversation_id = %s ORDER BY created_at ASC;",
        [conv_uuid],
    )
    return {"success": True, "data": {"conversation_id": conv_uuid, "messages": res.rows}}


@ai_router.post("/stt")
async def speech_to_text(
    payload: SttRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Transcribe recorded audio via Sarvam AI Speech-to-Text."""
    await _authorize_requested_subject(
        session,
        payload.subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )

    sarvam_key = (os.getenv("SARVAM_API_KEY") or "").strip()
    if not sarvam_key:
        raise AppError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "STT_UNAVAILABLE",
            "Sarvam API key is not configured on the server.",
        )

    raw_b64 = payload.audio_base64
    if "," in raw_b64 and raw_b64.startswith("data:"):
        raw_b64 = raw_b64.split(",", 1)[1]
    try:
        audio_bytes = base64.b64decode(raw_b64)
    except Exception as exc:
        raise AppError(
            status.HTTP_400_BAD_REQUEST, "INVALID_AUDIO", f"Invalid audio encoding: {exc}"
        ) from exc

    ext = "wav" if "wav" in payload.mime_type else ("mp4" if "mp4" in payload.mime_type or "m4a" in payload.mime_type else "webm")
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                "https://api.sarvam.ai/speech-to-text",
                headers={"api-subscription-key": sarvam_key},
                files={"file": (f"recording.{ext}", audio_bytes, payload.mime_type)},
                data={"model": "saarika:v2.5", "language_code": payload.language_code or "unknown"},
            )
        if resp.status_code >= 400:
            logger.warning("Sarvam STT failed (%s): %s", resp.status_code, resp.text[:300])
            raise AppError(
                status.HTTP_502_BAD_GATEWAY,
                "STT_FAILED",
                "Speech recognition failed. Please try speaking again.",
            )
        body = resp.json()
        transcript = (body.get("transcript") or "").strip()
        return {
            "success": True,
            "data": {
                "transcript": transcript,
                "language_code": body.get("language_code") or payload.language_code,
            },
        }
    except AppError:
        raise
    except Exception as exc:
        logger.warning("Sarvam STT error: %s", exc)
        raise AppError(
            status.HTTP_502_BAD_GATEWAY, "STT_ERROR", "Speech recognition service unavailable."
        ) from exc


# ---------------------------------------------------------------------------
# Task D: LangGraph interrupt()/resume HITL approval endpoints
# ---------------------------------------------------------------------------
class HitlStartRequest(BaseModel):
    action_type: str = Field(..., min_length=1, max_length=64)
    subject_id: str = Field(..., min_length=1, max_length=128)
    draft_id: Optional[str] = Field(default=None, max_length=128)
    summary: str = Field(..., min_length=1, max_length=500)
    query: Optional[str] = Field(default=None, max_length=2000)


class HitlResumeRequest(BaseModel):
    subject_id: str = Field(..., min_length=1, max_length=128)
    approved: bool = False
    query: Optional[str] = Field(default=None, max_length=2000)


@ai_router.post("/hitl/start", status_code=status.HTTP_202_ACCEPTED)
async def hitl_start(
    payload: HitlStartRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Start a persisted LangGraph interrupt() approval thread bound to (user, subject, family)."""
    from agent.checkpointer import open_checkpointer
    from agent.hitl_graph import build_hitl_graph

    if payload.query:
        emergency = check_emergency_red_flag(payload.query, region="IN")
        if emergency:
            return {
                "success": True,
                "data": {
                    "thread_id": None,
                    "status": "emergency_escalate",
                    "safety_status": "emergency_escalate",
                    "emergency_number": emergency["emergency_number"],
                    "message": emergency["message"],
                },
            }

    if payload.action_type not in {"fhir_commit", "doctor_summary_share"}:
        raise AppError(
            status.HTTP_400_BAD_REQUEST,
            "INVALID_HITL_ACTION",
            "action_type must be 'fhir_commit' or 'doctor_summary_share'.",
        )

    access = await _authorize_requested_subject(
        session,
        payload.subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )
    scopes = set(access.get("authorized_scopes") or [])
    if "view_documents" not in scopes:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "CONSENT_SCOPE_DENIED",
            "Access denied: view_documents consent scope is required.",
        )

    actor_id = str(session.get("sub") or "")
    authorized_subject_id = access["subject_id"]
    family_id = access["family_id"]

    draft_uuid: str | None = None
    if payload.action_type == "fhir_commit":
        if not payload.draft_id:
            raise AppError(
                status.HTTP_400_BAD_REQUEST,
                "DRAFT_ID_REQUIRED",
                "draft_id is required for fhir_commit HITL threads.",
            )
        try:
            draft_uuid = str(uuid.UUID(payload.draft_id))
        except ValueError as exc:
            raise AppError(
                status.HTTP_400_BAD_REQUEST,
                "INVALID_DRAFT_ID",
                "draft_id must be a valid UUID.",
            ) from exc

    thread_id = str(uuid.uuid4())
    # Never place bearer_token, raw document_text, or file bytes into graph state / checkpoints
    with open_checkpointer() as saver:
        graph = build_hitl_graph(checkpointer=saver)
        out = graph.invoke(
            {
                "query": "",
                "region": "IN",
                "action_type": payload.action_type,
                "user_id": actor_id,
                "subject_id": authorized_subject_id,
                "family_id": family_id,
                "draft_id": draft_uuid,
                "summary": payload.summary[:500],
                "approved": False,
                "executed": False,
            },
            config={"configurable": {"thread_id": thread_id}},
        )

    await query(
        "INSERT INTO ai_hitl_threads (thread_id, user_id, subject_id, family_id, action_type, draft_id, summary, status) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, 'pending');",
        [thread_id, actor_id, authorized_subject_id, family_id, payload.action_type, draft_uuid, payload.summary[:500]],
    )
    interrupt_payload = None
    if isinstance(out, dict) and out.get("__interrupt__"):
        first = out["__interrupt__"][0]
        interrupt_payload = getattr(first, "value", first)

    return {
        "success": True,
        "data": {
            "thread_id": thread_id,
            "status": "pending",
            "action_type": payload.action_type,
            "draft_id": draft_uuid,
            "interrupt": interrupt_payload,
        },
    }


async def _reconcile_stale_resuming_thread(
    thread_row: dict[str, Any],
    *,
    actor_id: str,
    subject_id: str,
) -> dict[str, Any]:
    """Safely reconcile threads stuck in 'resuming' after a crash without risking duplicate writes."""
    if str(thread_row.get("status") or "") != "resuming":
        return dict(thread_row)

    stale_seconds = max(5, int(os.getenv("HITL_RESUMING_STALE_SECONDS", "120")))
    updated_raw = thread_row.get("updated_at")
    if updated_raw is None:
        return dict(thread_row)
    updated_dt = updated_raw if isinstance(updated_raw, datetime) else datetime.fromisoformat(str(updated_raw))
    if updated_dt.tzinfo is None:
        updated_dt = updated_dt.replace(tzinfo=timezone.utc)
    if (datetime.now(timezone.utc) - updated_dt).total_seconds() < stale_seconds:
        return dict(thread_row)

    tid = str(thread_row["thread_id"])
    action_type = str(thread_row.get("action_type") or "")
    out = dict(thread_row)

    if action_type == "doctor_summary_share":
        msg = (
            "Approved, but no real external doctor summary sharing service is configured. "
            "Nothing was sent externally."
        )
        result_obj = {"status": "share_unavailable", "external_delivery_performed": False, "message": msg}
        await query(
            "UPDATE ai_hitl_threads SET status = %s, result_json = %s, updated_at = NOW() WHERE thread_id = %s;",
            ["share_unavailable", json.dumps(result_obj), tid],
        )
        out["status"] = "share_unavailable"
        out["result_json"] = result_obj
        return out

    draft_id = str(thread_row.get("draft_id") or "")
    draft_status = ""
    if draft_id:
        d_res = await query(
            "SELECT status FROM ai_fhir_drafts WHERE id = %s AND user_id = %s AND subject_id = %s LIMIT 1;",
            [draft_id, actor_id, subject_id],
        )
        if d_res.rows:
            draft_status = str(d_res.rows[0].get("status") or "")

    if draft_status == "draft":
        new_status = "pending"
        result_obj = {"status": "pending", "reconciled": True, "message": "Previous attempt did not start saving; safe to retry."}
    elif draft_status == "committed":
        new_status = "committed"
        result_obj = {"status": "committed", "reconciled": True, "message": "Previously committed to health record."}
    else:
        if draft_id and draft_status == "saving":
            await query(
                "UPDATE ai_fhir_drafts SET status = 'needs_check' "
                "WHERE id = %s AND user_id = %s AND subject_id = %s AND status = 'saving' RETURNING id;",
                [draft_id, actor_id, subject_id],
            )
        new_status = "needs_check"
        result_obj = {
            "status": "needs_check",
            "reconciled": True,
            "needs_check": True,
            "confirmed": False,
            "message": "Previous save was interrupted and cannot be confirmed. Check the health record before retrying to avoid duplicates.",
        }

    await query(
        "UPDATE ai_hitl_threads SET status = %s, result_json = %s, updated_at = NOW() WHERE thread_id = %s;",
        [new_status, json.dumps(result_obj), tid],
    )
    out["status"] = new_status
    out["result_json"] = result_obj
    return out


@ai_router.get("/hitl/{thread_id}")
async def hitl_get(
    thread_id: str,
    subject_id: str,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Read a HITL thread strictly bound to the authenticated (user, subject, family)."""
    access = await _authorize_requested_subject(
        session,
        subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )
    try:
        tid = str(uuid.UUID(thread_id))
    except ValueError as exc:
        raise AppError(status.HTTP_400_BAD_REQUEST, "INVALID_THREAD_ID", "thread_id must be a valid UUID.") from exc

    actor_id = str(session.get("sub") or "")
    res = await query(
        "SELECT thread_id, action_type, draft_id, summary, status, result_json, updated_at "
        "FROM ai_hitl_threads WHERE thread_id = %s AND user_id = %s AND subject_id = %s AND family_id = %s LIMIT 1;",
        [tid, actor_id, access["subject_id"], access["family_id"]],
    )
    if not res.rows:
        raise AppError(status.HTTP_404_NOT_FOUND, "THREAD_NOT_FOUND", "Approval thread not found.")
    row = await _reconcile_stale_resuming_thread(
        dict(res.rows[0]),
        actor_id=actor_id,
        subject_id=access["subject_id"],
    )
    return {"success": True, "data": row}


@ai_router.post("/hitl/{thread_id}/resume")
async def hitl_resume(
    thread_id: str,
    payload: HitlResumeRequest,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Resume a paused HITL thread after re-checking emergency, login, role, consent, and single-use lock."""
    from langgraph.types import Command
    from agent.checkpointer import open_checkpointer
    from agent.hitl_graph import build_hitl_graph

    if payload.query:
        emergency = check_emergency_red_flag(payload.query, region="IN")
        if emergency:
            return {
                "success": True,
                "data": {
                    "thread_id": thread_id,
                    "status": "emergency_escalate",
                    "safety_status": "emergency_escalate",
                    "emergency_number": emergency["emergency_number"],
                    "message": emergency["message"],
                },
            }

    try:
        tid = str(uuid.UUID(thread_id))
    except ValueError as exc:
        raise AppError(status.HTTP_400_BAD_REQUEST, "INVALID_THREAD_ID", "thread_id must be a valid UUID.") from exc

    access = await _authorize_requested_subject(
        session,
        payload.subject_id,
        field_name="subject_id",
        allow_limited_on_missing_consent=False,
        required_scope="clinical",
    )
    actor_id = str(session.get("sub") or "")
    authorized_subject_id = access["subject_id"]
    family_id = access["family_id"]

    res = await query(
        "SELECT thread_id, action_type, draft_id, summary, status, updated_at "
        "FROM ai_hitl_threads WHERE thread_id = %s AND user_id = %s AND subject_id = %s AND family_id = %s LIMIT 1;",
        [tid, actor_id, authorized_subject_id, family_id],
    )
    if not res.rows:
        raise AppError(status.HTTP_404_NOT_FOUND, "THREAD_NOT_FOUND", "Approval thread not found.")

    role = str(session.get("role") or "").strip().lower()
    if role != "coordinator":
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "COORDINATOR_REQUIRED",
            "Only a family coordinator can approve or reject HITL requests.",
        )

    scopes = set(access.get("authorized_scopes") or [])
    if "view_documents" not in scopes:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "CONSENT_SCOPE_DENIED",
            "Access denied: active view_documents consent scope is required.",
        )

    thread_row = await _reconcile_stale_resuming_thread(
        dict(res.rows[0]),
        actor_id=actor_id,
        subject_id=authorized_subject_id,
    )
    if str(thread_row.get("status") or "") != "pending":
        raise AppError(
            status.HTTP_409_CONFLICT,
            "THREAD_ALREADY_PROCESSED",
            "This approval thread is already being processed or has already been finalized.",
        )

    # Atomic claim ensures concurrent/double resumes never run side effects twice
    claim = await query(
        "UPDATE ai_hitl_threads SET status = 'resuming', updated_at = NOW() "
        "WHERE thread_id = %s AND user_id = %s AND subject_id = %s AND family_id = %s AND status = 'pending' "
        "RETURNING thread_id;",
        [tid, actor_id, authorized_subject_id, family_id],
    )
    if not claim.rows:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "THREAD_ALREADY_PROCESSED",
            "This approval thread is already being processed or has already been finalized.",
        )

    with open_checkpointer() as saver:
        graph = build_hitl_graph(checkpointer=saver)
        out = graph.invoke(
            Command(resume={"approved": payload.approved, "role": role}),
            config={"configurable": {"thread_id": tid}},
        )

    decision_status = str(out.get("decision_status") or "failed")
    action_type = str(thread_row.get("action_type") or "")
    final_status = decision_status
    result_data: dict[str, Any] = {
        "thread_id": tid,
        "action_type": action_type,
        "status": final_status,
        "external_delivery_performed": bool(out.get("external_delivery_performed", False)),
        "message": str(out.get("message") or ""),
    }

    if decision_status == "pending_commit" and action_type == "fhir_commit":
        draft_id = str(thread_row.get("draft_id") or "")
        try:
            commit_res = await _execute_confirmed_fhir_write(
                ConfirmFhirWriteRequest(
                    draft_id=draft_id,
                    subject_id=authorized_subject_id,
                    approved=True,
                ),
                session=session,
            )
            final_status = "committed"
            result_data.update(
                {
                    "status": final_status,
                    "committed": True,
                    "confirmed": True,
                    "upstream_fhir_committed": bool((commit_res.get("data") or {}).get("upstream_fhir_committed")),
                    "message": "Saved to Health Record.",
                }
            )
        except AppError as exc:
            final_status = "needs_check" if exc.code == "FHIR_WRITE_UNCONFIRMED" else "failed"
            await query(
                "UPDATE ai_hitl_threads SET status = %s, result_json = %s, updated_at = NOW() WHERE thread_id = %s;",
                [final_status, json.dumps({"error_code": exc.code, "message": exc.message}), tid],
            )
            raise

    await query(
        "UPDATE ai_hitl_threads SET status = %s, result_json = %s, updated_at = NOW() WHERE thread_id = %s;",
        [final_status, json.dumps(result_data), tid],
    )
    return {"success": True, "data": result_data}
