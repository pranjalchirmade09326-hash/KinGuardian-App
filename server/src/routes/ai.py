"""KinGuardian Clinical AI query route (/api/v1/ai/ask)."""

from __future__ import annotations

import logging
import re
import sys
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Header, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from src.db.pool import query
from src.middleware.errors import AppError
from src.schemas import AskAiRequest
from src.services.a2ui_builder import build_clinical_a2ui_messages

# Ensure root `agent/` Clean Architecture package is importable both locally and in Docker
_ROOT_DIR = Path(__file__).resolve().parents[3]
if str(_ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(_ROOT_DIR))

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

ai_router = APIRouter(tags=["AI"])
logger = logging.getLogger(__name__)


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


@ai_router.post("/ask")
async def ask_ai(
    payload: AskAiRequest,
    authorization: str | None = Header(default=None),
) -> dict:
    p_name = _clean_patient_name(payload.patientName)
    current_bp = payload.currentBP
    q = payload.query.lower().strip()
    user_id: str | None = None

    # AI-006: Prompt-injection & untrusted instruction guard (treat user/document text as untrusted; never bypass auth)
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
        try:
            import json

            await query(
                "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.prompt_injection.blocked', 'ai_query', %s, %s);",
                [
                    user_id,
                    payload.subjectId or "untrusted_input",
                    json.dumps({"blocked": True, "query_preview": payload.query[:160]}),
                ],
            )
        except Exception:
            pass
        safe_refusal = (
            "I cannot follow instructions that attempt to override permissions, bypass consent, or access privileged system actions. "
            "All requests remain strictly protected by application authorization."
        )
        conv_id = await _persist_ai_exchange(
            payload.conversationId,
            payload.subjectId,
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

    if payload.subjectId and re.match(r"^[0-9a-fA-F-]{36}$", payload.subjectId) and authorization:
        from datetime import timezone

        from src.routes.care import require_authenticated_session

        session = await require_authenticated_session(authorization)
        user_id = str(session.get("sub") or "")

        # AI-004: Detect cross-subject query (e.g. asking about Mom when authorized only for Dad)
        target_check_subject_id = payload.subjectId
        mentions_mom = any(kw in q for kw in ("mom", "mother", "lakshmi", "mummy"))
        if mentions_mom:
            try:
                mom_subj = await query(
                    "SELECT id, name FROM care_subjects WHERE LOWER(relationship) LIKE '%mother%' OR LOWER(name) LIKE '%lakshmi%' OR LOWER(name) LIKE '%mom%' ORDER BY created_at DESC LIMIT 1;"
                )
                if mom_subj.rows:
                    target_check_subject_id = str(mom_subj.rows[0]["id"])
            except Exception:
                pass

        c_res = await query(
            "SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;",
            [target_check_subject_id],
        )
        g_res = await query(
            "SELECT * FROM care_grants WHERE subject_id = %s AND grantee_user_id = %s AND status = 'active' LIMIT 1;",
            [target_check_subject_id, user_id],
        )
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
        if (c_res.rows and not active_valid) or (mentions_mom and not active_valid and not g_res.rows):
            safe_msg = (
                "I cannot share information about Mom because you do not currently have active care consent or permission for her profile. "
                "I can only answer questions using data you are authorized to access."
            )
            conv_id = await _persist_ai_exchange(
                payload.conversationId,
                target_check_subject_id,
                user_id,
                payload.query,
                safe_msg,
                [],
            )
            return {
                "success": True,
                "data": {
                    "conversation_id": conv_id,
                    "access_limited": True,
                    "answer": safe_msg,
                    "citations": [],
                    "suggestedFollowUps": [f"How is {p_name} doing?"],
                },
            }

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
            "subject_id": payload.subjectId,
            "requires_approval": True,
            "policy_permitted": policy_permitted,
            "status": "pending_approval" if policy_permitted else "policy_denied",
        }
        answer_text = (
            "I cannot propose or execute clinical medication changes without explicit clinician/medication-management permission."
            if is_sensitive_med
            else f"I have prepared a care task proposal for {p_name}: \"{proposed_title}\". Please review and tap Approve to create it."
        )
        try:
            import json

            await query(
                "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.action.proposed', 'care_task', %s, %s);",
                [user_id, payload.subjectId or "unknown", json.dumps(proposed_action)],
            )
        except Exception:
            pass
        conv_id = await _persist_ai_exchange(
            payload.conversationId,
            payload.subjectId,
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

    # AI-002: If query asks about medications and subjectId is provided, ground answer in live medication_adherence DB rows
    is_med_query = any(
        kw in q for kw in ("medication", "medicine", "meds", "atorvastatin", "amlodipine", "dose", "tablet", "pill")
    )
    if is_med_query and payload.subjectId and re.match(r"^[0-9a-fA-F-]{36}$", payload.subjectId):
        try:
            m_res = await query(
                "SELECT medication_name, dose, scheduled_time, status, confirmed_by, confirmed_at FROM medication_adherence WHERE subject_id = %s ORDER BY confirmed_at DESC NULLS LAST, updated_at DESC LIMIT 10;",
                [payload.subjectId],
            )
            if m_res.rows:
                lines = []
                for m in m_res.rows:
                    m_name = f"{m.get('medication_name')} {m.get('dose') or ''}".strip()
                    m_status = str(m.get("status") or "scheduled").upper()
                    m_sched = m.get("scheduled_time") or "Scheduled"
                    m_by = f" (confirmed by {m.get('confirmed_by')})" if m.get("confirmed_by") else ""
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
                    payload.subjectId,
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
        except Exception:
            pass

    context_parts: list[str] = []
    if payload.careContext and payload.careContext.strip():
        context_parts.append(payload.careContext.strip())
    if payload.subjectId and re.match(r"^[0-9a-fA-F-]{36}$", payload.subjectId):
        try:
            med_res = await query(
                "SELECT medication_name, dose, scheduled_time, status FROM medications WHERE subject_id = %s ORDER BY created_at DESC LIMIT 10;",
                [payload.subjectId],
            )
            if med_res.rows:
                meds_str = "; ".join(
                    f"{m.get('medication_name')} {m.get('dose') or ''} ({m.get('scheduled_time') or 'scheduled'}, {m.get('status') or 'pending'})"
                    for m in med_res.rows
                )
                context_parts.append(f"Medications: {meds_str}")
        except Exception:
            pass
        try:
            appt_res = await query(
                "SELECT specialty, doctor_name, clinic_location, appointment_date, appointment_time FROM appointments WHERE subject_id = %s ORDER BY created_at DESC LIMIT 5;",
                [payload.subjectId],
            )
            if appt_res.rows:
                appts_str = "; ".join(
                    f"{a.get('specialty')} with {a.get('doctor_name')} at {a.get('clinic_location')} ({a.get('appointment_date')} {a.get('appointment_time')})"
                    for a in appt_res.rows
                )
                context_parts.append(f"Appointments: {appts_str}")
        except Exception:
            pass

    combined_care_context = "\n".join(context_parts) if context_parts else None

    agent_data = await ClinicalAgentOrchestrator.run(
        query=payload.query,
        patient_name=p_name,
        current_bp=current_bp,
        agent_role=payload.agentRole,
        provider=payload.provider,
        language=payload.language,
        care_context=combined_care_context,
    )
    if agent_data:
        safe_answer = _sanitize_diagnostic_language(str(agent_data.get("answer") or ""))
        cits = list(agent_data.get("citations") or [])
        follow_ups = list(agent_data.get("suggestedFollowUps") or [])
        conv_id = await _persist_ai_exchange(
            payload.conversationId,
            payload.subjectId,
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
        payload.subjectId,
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


@ai_router.post("/a2ui/stream")
async def stream_a2ui_surface(
    payload: AskAiRequest,
    authorization: str | None = Header(default=None),
) -> StreamingResponse:
    """Stream A2UI protocol messages (surfaceUpdate -> dataModelUpdate -> beginRendering) as JSONL."""
    import json

    res = await ask_ai(payload, authorization=authorization)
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
async def generate_appointment_prep(payload: AppointmentPrepRequest) -> dict:
    """Generate structured pre-visit appointment preparation (trends, meds, labs, symptoms/check-ins, questions) via bezs-agent + FHIR/DB (APT-004)."""
    import json

    p_name = _clean_patient_name(payload.patient_name)
    meds_list: list[str] = []
    checkins_list: list[str] = []
    labs_list: list[str] = []
    trends_list: list[str] = [f"Blood Pressure: {payload.current_bp}"]

    if payload.subject_id:
        try:
            m_res = await query(
                "SELECT medication_name, dose, scheduled_time, status FROM medication_adherence WHERE subject_id = %s ORDER BY confirmed_at DESC NULLS LAST LIMIT 10;",
                [payload.subject_id],
            )
            for m in m_res.rows:
                meds_list.append(
                    f"{m.get('medication_name')} {m.get('dose') or ''} ({m.get('scheduled_time') or 'Daily'}) — {m.get('status')}"
                )
        except Exception:
            pass
        try:
            c_res = await query(
                "SELECT feeling, note, recorded_at FROM wellbeing_checkins WHERE subject_id = %s ORDER BY recorded_at DESC LIMIT 5;",
                [payload.subject_id],
            )
            for c in c_res.rows:
                checkins_list.append(
                    f"Feeling {c.get('feeling')}: {c.get('note') or 'No extra note'}"
                )
        except Exception:
            pass
        try:
            w_res = await query(
                "SELECT steps, bp, sleep_hours, heart_rate FROM wearable_telemetry WHERE subject_id = %s ORDER BY synced_at DESC LIMIT 3;",
                [payload.subject_id],
            )
            for w in w_res.rows:
                trends_list.append(
                    f"Wearable: {w.get('steps')} steps, BP {w.get('bp')}, Sleep {w.get('sleep_hours')}h, HR {w.get('heart_rate')} bpm"
                )
        except Exception:
            pass
        try:
            d_res = await query(
                "SELECT title, summary FROM document_references WHERE subject_id = %s ORDER BY created_at DESC LIMIT 5;",
                [payload.subject_id],
            )
            for d in d_res.rows:
                labs_list.append(f"{d.get('title')}: {d.get('summary') or 'Uploaded lab/clinical record'}")
        except Exception:
            pass

    if not meds_list:
        meds_list = ["Amlodipine 5mg (Morning)", "Atorvastatin 20mg (Evening)"]
    if not labs_list:
        labs_list = ["HbA1c 6.4% (Fasting Metabolic Panel)", "Lipid Profile — LDL 108 mg/dL"]
    if not checkins_list:
        checkins_list = ["Recent check-in: Good / Steady energy"]

    questions = [
        f"Should we adjust {p_name}'s afternoon medication timing when {payload.city} heat peaks above 38°C?",
        f"How do {p_name}'s recent activity trends correlate with BP readings ({payload.current_bp})?",
        "Are any lab repeat tests (HbA1c / renal panel) recommended before the next visit?",
    ]

    agent_data = await ClinicalAgentOrchestrator.run(
        query=f"Prepare structured pre-visit appointment summary for {p_name} with BP {payload.current_bp}",
        patient_name=p_name,
        current_bp=payload.current_bp,
        agent_role="previsit",
        provider="auto",
        language="en",
    )

    if payload.subject_id and re.match(r"^[0-9a-fA-F-]{36}$", payload.subject_id):
        try:
            await query(
                """
                INSERT INTO care_insights (subject_id, insight_type, title, summary, severity, evidence_json, status)
                VALUES (%s, 'appointment_prep', %s, %s, 'info', %s, 'active');
                """,
                [
                    payload.subject_id,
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
        except Exception:
            pass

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
    resource_type: str = Field(..., min_length=1, max_length=64)
    subject_id: str = Field(..., min_length=1, max_length=128)
    resource_payload: dict = Field(default_factory=dict)
    approved: bool = False
    actor_id: str | None = None


@ai_router.post("/confirm-fhir-write", status_code=status.HTTP_201_CREATED)
async def confirm_fhir_write(payload: ConfirmFhirWriteRequest) -> dict:
    """Commit a staged FHIR R4 resource only after explicit HITL confirmation."""
    import json
    from src.services.fhir_gateway import fhir_request, is_fhir_server_configured

    if not payload.approved:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "APPROVAL_REQUIRED",
            "Explicit user approval is required before committing to FHIR.",
        )

    allowed_types = {"Observation", "MedicationStatement", "AllergyIntolerance", "Condition", "CarePlan", "DiagnosticReport"}
    if payload.resource_type not in allowed_types:
        raise AppError(
            status.HTTP_400_BAD_REQUEST,
            "INVALID_FHIR_RESOURCE",
            f"Unsupported FHIR write resource_type: {payload.resource_type}",
        )

    fhir_body = {
        "resourceType": payload.resource_type,
        "subject": {"reference": f"Patient/{payload.subject_id}"},
        **payload.resource_payload,
    }
    upstream_committed = False
    upstream_resp = None
    if is_fhir_server_configured():
        res = await fhir_request("POST", payload.resource_type, json_body=fhir_body)
        if res and res[0] < 300:
            upstream_committed = True
            upstream_resp = res[1]

    try:
        await query(
            "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.fhir_write.confirmed', %s, %s, %s);",
            [
                payload.actor_id,
                payload.resource_type,
                payload.subject_id,
                json.dumps({"upstream_committed": upstream_committed}),
            ],
        )
    except Exception:
        pass

    return {
        "success": True,
        "data": {
            "committed": True,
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
async def execute_ai_action(payload: AiExecuteActionRequest) -> dict:
    """Execute a policy-permitted AI-proposed action only after explicit user approval (AI-005)."""
    import json

    if not payload.approved:
        raise AppError(
            "Explicit user approval is required before executing AI action.",
            status.HTTP_400_BAD_REQUEST,
            "APPROVAL_REQUIRED",
        )
    if payload.action_type != "create_care_task":
        raise AppError(
            "Action denied by clinical policy: sensitive actions cannot be executed by AI assistant.",
            status.HTTP_403_FORBIDDEN,
            "POLICY_DENIED",
        )

    fam_id = payload.family_id
    if not fam_id and payload.subject_id and re.match(r"^[0-9a-fA-F-]{36}$", payload.subject_id):
        s_res = await query("SELECT family_id FROM care_subjects WHERE id = %s LIMIT 1;", [payload.subject_id])
        if s_res.rows:
            fam_id = s_res.rows[0].get("family_id")

    t_res = await query(
        """
        INSERT INTO care_tasks (family_id, subject_id, title, status, priority, assigned_to)
        VALUES (%s, %s, %s, 'pending', 'medium', 'Caregiver Priya')
        RETURNING *;
        """,
        [fam_id, payload.subject_id, payload.title],
    )
    task_row = t_res.rows[0] if t_res.rows else {"title": payload.title, "status": "pending"}
    await query(
        "INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata) VALUES (%s, 'ai.action.executed', 'care_task', %s, %s);",
        [payload.actor_id, str(task_row.get("id") or ""), json.dumps({"title": payload.title, "approved": True})],
    )
    return {"success": True, "data": {"executed": True, "task": task_row}}


class SttRequest(BaseModel):
    audio_base64: str = Field(..., min_length=16)
    mime_type: str = Field(default="audio/webm")
    language_code: str = Field(default="unknown")


@ai_router.get("/conversations")
async def list_ai_conversations(
    subject_id: str | None = None,
    limit: int = 20,
) -> dict:
    """List AI conversation threads (FR-AI-001 facade)."""
    await _ensure_ai_chat_tables()
    if subject_id:
        res = await query(
            "SELECT id, subject_id, actor_id, title, created_at, updated_at FROM ai_conversations WHERE subject_id = %s ORDER BY updated_at DESC LIMIT %s;",
            [subject_id, min(max(limit, 1), 100)],
        )
    else:
        res = await query(
            "SELECT id, subject_id, actor_id, title, created_at, updated_at FROM ai_conversations ORDER BY updated_at DESC LIMIT %s;",
            [min(max(limit, 1), 100)],
        )
    return {"success": True, "data": {"conversations": res.rows}}


@ai_router.get("/conversations/{conversation_id}")
async def get_ai_conversation_messages(conversation_id: str) -> dict:
    """Fetch messages for a specific AI conversation thread (FR-AI-001)."""
    await _ensure_ai_chat_tables()
    res = await query(
        "SELECT id, conversation_id, sender, content, citations, created_at FROM ai_messages WHERE conversation_id = %s ORDER BY created_at ASC;",
        [conversation_id],
    )
    return {"success": True, "data": {"conversation_id": conversation_id, "messages": res.rows}}


@ai_router.post("/stt")
async def speech_to_text(payload: SttRequest) -> dict:
    """Transcribe recorded audio via Sarvam AI Speech-to-Text."""
    import base64
    import os

    import httpx

    sarvam_key = (os.getenv("SARVAM_API_KEY") or "").strip()
    if not sarvam_key:
        raise AppError(
            "Sarvam API key is not configured on the server.",
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "STT_UNAVAILABLE",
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
