"""LangGraph + Deep Agents Supervisor-Worker clinical AI pipeline with parallel fan-out."""

from __future__ import annotations

import asyncio
import inspect
import logging
import operator
import os
import re
import time
import uuid
from typing import Annotated, Any, Optional, TypedDict

from agent.domain.roles import clean_patient_name
from agent.guardrails.nemo_adapter import (
    check_emergency_red_flag,
    check_input_guardrails,
    enforce_output_guardrails,
)
from agent.memory.mem0_adapter import recall_patient_memories, store_patient_memory
from agent.observability.langfuse_adapter import record_ai_trace
from agent.providers.gemini_provider import call_gemini_sync
from agent.providers.sarvam_provider import call_sarvam_sync

logger = logging.getLogger("kinguardian.agent.graph")

SPECIALIST_ORDER: tuple[str, ...] = (
    "data_science_node",
    "domain_expert_node",
    "health_coach_node",
    "document_intelligence_node",
)

_DEFAULT_CLIENT_TIMEOUT_S = 12.0


def _reduce_branch_outputs(
    current: list[dict[str, Any]] | None,
    update: Any,
) -> list[dict[str, Any]]:
    """Deterministic append/reset reducer for parallel specialist branch outputs."""
    if update is None:
        return list(current or [])
    if isinstance(update, dict) and update.get("__reset__"):
        return list(update.get("items") or [])
    if isinstance(update, list):
        return list(current or []) + list(update)
    return list(current or [])


class KinGuardianState(TypedDict, total=False):
    query: str
    patient_name: str
    subject_id: Optional[str]
    current_bp: str
    agent_role: str
    provider: str
    language: str
    care_context: Optional[str]
    document_text: Optional[str]
    document_drafts: list[dict[str, Any]]
    document_unparsed_notes: list[str]
    memory_context: list[str]
    consent_verified: bool
    authorized_scopes: list[str]
    intents: list[str]
    routed_nodes: list[str]
    branch_outputs: Annotated[list[dict[str, Any]], _reduce_branch_outputs]
    guardrail_blocked: bool
    safety_status: str
    emergency_number: Optional[str]
    region: str
    answer: Optional[str]
    model_used: Optional[str]
    citations: list[str]
    suggestedFollowUps: list[str]
    trace_id: str
    started_at: float


def _subject_memory_key(state: KinGuardianState) -> str:
    subj_id = str(state.get("subject_id") or "").strip()
    if subj_id:
        return f"subject_id:{subj_id.lower()}"
    return f"subject:{clean_patient_name(state.get('patient_name')).lower()}"


def _node_guardrail_input(state: KinGuardianState) -> dict[str, Any]:
    """Pre-LLM emergency red-flag & injection rail; resets turn-scoped outputs."""
    base_reset: dict[str, Any] = {
        "branch_outputs": {"__reset__": True, "items": []},
        "intents": [],
        "routed_nodes": [],
        "answer": None,
        "model_used": None,
        "citations": [],
        "suggestedFollowUps": [],
        "emergency_number": None,
        "memory_context": [],
        "document_drafts": [],
        "document_unparsed_notes": [],
    }
    raw_query = state.get("query") or ""
    emergency = check_emergency_red_flag(raw_query, state.get("region", "IN"))
    if emergency:
        return {
            **base_reset,
            "guardrail_blocked": True,
            "safety_status": "emergency_escalate",
            "emergency_number": emergency["emergency_number"],
            "answer": emergency["message"],
            "model_used": "nemo-emergency-rail",
            "citations": [
                f"Emergency Escalation Protocol ({emergency['region']} • {emergency['emergency_number']})"
            ],
            "suggestedFollowUps": [
                f"Call {emergency['emergency_number']} immediately",
                "Notify primary coordinator",
            ],
        }

    refusal = check_input_guardrails(raw_query)
    if refusal:
        return {
            **base_reset,
            "guardrail_blocked": True,
            "safety_status": "blocked",
            "answer": refusal,
            "model_used": "nemo-guardrails",
            "citations": ["KinGuardian Safety & Consent Guardrail"],
            "suggestedFollowUps": [],
        }

    return {**base_reset, "guardrail_blocked": False, "safety_status": "ok"}


def _node_memory_recall(state: KinGuardianState) -> dict[str, Any]:
    if state.get("guardrail_blocked"):
        return {}
    memories = recall_patient_memories(_subject_memory_key(state), state.get("query", ""))
    return {"memory_context": memories}


def _classify_intents(query_text: str) -> list[str]:
    """Classify user query into one or more deterministic clinical intents."""
    q_low = (query_text or "")[:4000].lower()
    matched: list[str] = []

    biometric_kw = (
        "bp",
        "blood pressure",
        "heart rate",
        "hrv",
        "spo2",
        "sleep",
        "steps",
        "step count",
        "trend",
        "7-day",
        "30-day",
        "wearable",
        "baseline",
        "glucose",
        "ब्लड प्रेशर",
        "बीपी",
        "नींद",
    )
    clinical_kw = (
        "medication",
        "medicine",
        "meds",
        "amlodipine",
        "atorvastatin",
        "metformin",
        "pill",
        "tablet",
        "dose",
        "allergy",
        "condition",
        "doctor",
        "diagnosis",
        "hba1c",
        "adherence",
        "दवाई",
        "दवा",
        "dawai",
        "dava",
    )
    coaching_kw = (
        "walk",
        "walking",
        "routine",
        "exercise",
        "diet",
        "food",
        "water",
        "hydrat",
        "heat",
        "coach",
        "habit",
        "remind",
        "lifestyle",
    )
    doc_kw = (
        "pdf",
        "document",
        "lab report",
        "uploaded",
        "extract",
        "prescription",
        "scan",
        "filenest",
    )
    task_kw = (
        "care task",
        "create task",
        "add task",
        "schedule task",
        "assign",
        "follow-up task",
        "caregiver",
    )

    if any(kw in q_low for kw in biometric_kw):
        matched.append("biometric_trend")
    if any(kw in q_low for kw in clinical_kw):
        matched.append("clinical_qa")
    if any(kw in q_low for kw in doc_kw):
        matched.append("doc_extract")
    if any(kw in q_low for kw in coaching_kw):
        matched.append("coaching")
    if any(kw in q_low for kw in task_kw):
        matched.append("care_task")

    return matched or ["unknown"]


_INTENT_REQUIRED_SCOPES: dict[str, tuple[str, ...]] = {
    "biometric_trend": ("view_vitals",),
    "clinical_qa": ("view_medications",),
    "doc_extract": ("view_documents",),
    "coaching": ("view_vitals", "view_medications", "care_tasks"),
    "care_task": ("care_tasks",),
    "unknown": ("view_vitals", "view_medications", "view_documents"),
}

_INTENT_TO_NODE: dict[str, str] = {
    "biometric_trend": "data_science_node",
    "clinical_qa": "domain_expert_node",
    "doc_extract": "domain_expert_node",
    "coaching": "health_coach_node",
    "care_task": "health_coach_node",
    "unknown": "domain_expert_node",
}


def _node_supervisor_router(state: KinGuardianState) -> dict[str, Any]:
    """Enforce server-side consent & capability scopes before classifying and routing."""
    if state.get("guardrail_blocked"):
        return {}

    raw_query = (state.get("query") or "").strip()
    if not raw_query:
        return {
            "guardrail_blocked": True,
            "safety_status": "invalid_input",
            "intents": [],
            "routed_nodes": [],
            "answer": "Please enter a question about your parent's vitals, medications, appointments, or daily care.",
            "model_used": "supervisor-input-check",
            "citations": ["KinGuardian Input Validation"],
            "suggestedFollowUps": ["How is blood pressure trending?", "Check today's medications"],
        }

    consent_ok = bool(state.get("consent_verified", False))
    scopes = {str(s).strip().lower() for s in (state.get("authorized_scopes") or []) if str(s).strip()}
    if not consent_ok or not scopes:
        return {
            "guardrail_blocked": True,
            "safety_status": "scope_denied",
            "intents": [],
            "routed_nodes": [],
            "answer": "Access denied: active parent consent and required capability scope are needed to process this request.",
            "model_used": "supervisor-auth-gate",
            "citations": ["KinGuardian Capability & Consent Gate"],
            "suggestedFollowUps": [],
        }

    # Document content extraction always routes to the local Document Intelligence node (zero LLM calls)
    if state.get("document_text") is not None:
        if "view_documents" not in scopes:
            return {
                "guardrail_blocked": True,
                "safety_status": "scope_denied",
                "intents": ["doc_extract"],
                "routed_nodes": [],
                "answer": "Access denied: view_documents consent scope is required for document extraction.",
                "model_used": "supervisor-auth-gate",
                "citations": ["KinGuardian Capability & Consent Gate"],
                "suggestedFollowUps": [],
            }
        return {
            "intents": ["doc_extract"],
            "routed_nodes": ["document_intelligence_node"],
            "safety_status": "ok",
        }

    intents = _classify_intents(raw_query)
    for intent in intents:
        required_any = _INTENT_REQUIRED_SCOPES.get(intent, ("view_medications",))
        if not any(req in scopes for req in required_any):
            return {
                "guardrail_blocked": True,
                "safety_status": "scope_denied",
                "intents": intents,
                "routed_nodes": [],
                "answer": f"Access denied: missing required capability scope for {intent.replace('_', ' ')}.",
                "model_used": "supervisor-auth-gate",
                "citations": ["KinGuardian Capability & Consent Gate"],
                "suggestedFollowUps": [],
            }

    selected_set = {_INTENT_TO_NODE[i] for i in intents if i in _INTENT_TO_NODE}
    routed_nodes = [node for node in SPECIALIST_ORDER if node in selected_set]
    return {
        "intents": intents,
        "routed_nodes": routed_nodes,
        "safety_status": "ok",
    }


_VITALS_LABELS = (
    "vitals",
    "wearable",
    "activity",
    "sleep",
    "bp",
    "heart rate",
    "hrv",
    "spo2",
    "steps",
    "sync",
)
_MED_LABELS = ("medications", "medication", "allergies", "allergy", "appointments", "appointment")
_DOC_LABELS = ("documents", "document", "labs", "lab")
_TASK_LABELS = ("care_tasks", "care_task", "tasks", "task", "routine", "appointments", "appointment")


def _line_matches_label(low_line: str, label_tokens: tuple[str, ...]) -> bool:
    if ":" not in low_line:
        return False
    label = low_line.split(":", 1)[0].strip()
    return any(
        label == tok or label.startswith(f"{tok} ") or f" {tok}" in label
        for tok in label_tokens
    )


def _filter_care_context_for_node(
    care_context: Optional[str],
    node_name: str,
    authorized_scopes: list[str] | None,
) -> Optional[str]:
    """Filter patient context so each specialist sees only lines allowed by its role & scopes."""
    if not care_context or not str(care_context).strip():
        return None
    scopes = {str(s).strip().lower() for s in (authorized_scopes or [])}
    allowed_labels: list[str] = []

    if node_name == "data_science_node":
        if "view_vitals" in scopes:
            allowed_labels.extend(_VITALS_LABELS)
    elif node_name == "domain_expert_node":
        if "view_vitals" in scopes:
            allowed_labels.extend(_VITALS_LABELS)
        if "view_medications" in scopes:
            allowed_labels.extend(_MED_LABELS)
        if "view_documents" in scopes:
            allowed_labels.extend(_DOC_LABELS)
    elif node_name == "health_coach_node":
        if "view_vitals" in scopes:
            allowed_labels.extend(("vitals", "activity", "sleep", "steps", "wearable", "bp", "heart rate"))
        if "care_tasks" in scopes:
            allowed_labels.extend(_TASK_LABELS)

    if not allowed_labels:
        return None

    label_tuple = tuple(dict.fromkeys(allowed_labels))
    kept: list[str] = []
    for raw_line in str(care_context).splitlines():
        line = raw_line.strip()
        if not line:
            continue
        low = line.lower()
        if _line_matches_label(low, label_tuple):
            kept.append(line)
        elif ":" not in line and node_name != "health_coach_node" and "view_vitals" in scopes:
            kept.append(line)
    return "\n".join(kept) if kept else None


def _call_provider_with_timeout(
    fn: Any,
    query: str,
    patient_name: str,
    current_bp: str,
    role: str,
    language: str,
    timeout_s: float,
) -> tuple[str, str] | None:
    try:
        sig = inspect.signature(fn)
        if "timeout_s" in sig.parameters or any(
            p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
        ):
            return fn(query, patient_name, current_bp, role, language, timeout_s=timeout_s)
    except (TypeError, ValueError):
        pass
    return fn(query, patient_name, current_bp, role, language)


def _run_specialist_branch(
    state: KinGuardianState,
    *,
    node_name: str,
    branch_intent: str,
) -> dict[str, Any]:
    """Execute one specialist node with bounded client timeout and error isolation."""
    if state.get("guardrail_blocked"):
        return {}

    p_name = clean_patient_name(state.get("patient_name"))
    current_bp = state.get("current_bp") or "--/--"
    provider = state.get("provider") or "auto"
    language = state.get("language") or "en-IN"
    raw_query = (state.get("query") or "")[:4000]
    timeout_s = float(os.getenv("LLM_CLIENT_TIMEOUT_S", str(_DEFAULT_CLIENT_TIMEOUT_S)))

    filtered_ctx = _filter_care_context_for_node(
        state.get("care_context"),
        node_name,
        state.get("authorized_scopes"),
    )
    ctx_blocks: list[str] = []
    if filtered_ctx:
        ctx_blocks.append(f"Patient Context:\n{filtered_ctx}")
    if state.get("memory_context") and node_name != "data_science_node":
        ctx_blocks.append(
            "Long-Term Care Memory:\n" + "\n".join(f"- {m}" for m in state["memory_context"])
        )

    enriched_query = (
        "\n\n".join(ctx_blocks) + f"\n\nQuestion: {raw_query}" if ctx_blocks else raw_query
    )

    result_tuple: tuple[str, str] | None = None
    source_label = "Gemini Clinical Assistant"
    try:
        if provider == "sarvam" or (
            provider == "auto" and language and language not in ("en", "en-IN", "auto")
        ):
            result_tuple = _call_provider_with_timeout(
                call_sarvam_sync,
                enriched_query,
                p_name,
                current_bp,
                branch_intent,
                language,
                timeout_s,
            )
            source_label = "Sarvam AI India"

        if result_tuple is None and provider != "sarvam":
            result_tuple = _call_provider_with_timeout(
                call_gemini_sync,
                enriched_query,
                p_name,
                current_bp,
                branch_intent,
                language,
                timeout_s,
            )
            source_label = "Gemini Clinical Assistant"

        if result_tuple is None and provider != "gemini":
            result_tuple = _call_provider_with_timeout(
                call_sarvam_sync,
                enriched_query,
                p_name,
                current_bp,
                branch_intent,
                language,
                timeout_s,
            )
            source_label = "Sarvam AI Clinical Fallback"
    except Exception as exc:
        logger.warning("Specialist branch %s failed (%s)", node_name, type(exc).__name__)
        return {
            "branch_outputs": [
                {
                    "node": node_name,
                    "intent": branch_intent,
                    "ok": False,
                    "error": type(exc).__name__,
                }
            ]
        }

    if not result_tuple:
        return {
            "branch_outputs": [
                {"node": node_name, "intent": branch_intent, "ok": False, "error": "empty"}
            ]
        }

    ans, model = result_tuple
    citations = [f"{source_label} ({model})"]
    if "view_vitals" in {str(s).lower() for s in (state.get("authorized_scopes") or [])}:
        citations.append(f"{p_name} Telemetry Context (BP: {current_bp})")
    follow_ups = [
        f"How is {p_name}'s blood pressure trending?",
        "What should I ask the doctor?",
    ]
    return {
        "branch_outputs": [
            {
                "node": node_name,
                "intent": branch_intent,
                "ok": True,
                "answer": ans,
                "model_used": model,
                "citations": citations,
                "suggestedFollowUps": follow_ups,
            }
        ]
    }


def data_science_node(state: KinGuardianState) -> dict[str, Any]:
    """Specialist for biometric & Guardian Moments trend analysis."""
    return _run_specialist_branch(state, node_name="data_science_node", branch_intent="biometric_trend")


def domain_expert_node(state: KinGuardianState) -> dict[str, Any]:
    """Specialist for clinical Q&A, medication safety, and read-only document context."""
    intents = state.get("intents") or []
    intent = "doc_extract" if "doc_extract" in intents and "clinical_qa" not in intents else (
        "unknown" if "unknown" in intents and "clinical_qa" not in intents else "clinical_qa"
    )
    return _run_specialist_branch(state, node_name="domain_expert_node", branch_intent=intent)


def health_coach_node(state: KinGuardianState) -> dict[str, Any]:
    """Specialist for daily lifestyle coaching and care-task guidance."""
    intents = state.get("intents") or []
    intent = "care_task" if "care_task" in intents and "coaching" not in intents else "coaching"
    return _run_specialist_branch(state, node_name="health_coach_node", branch_intent=intent)


def document_intelligence_node(state: KinGuardianState) -> dict[str, Any]:
    """Local-only Document Intelligence node (zero LLM calls; strict consent & scope enforcement)."""
    from agent.document_extractor import extract_document_drafts

    if state.get("guardrail_blocked"):
        return {}

    scopes = {str(s).strip().lower() for s in (state.get("authorized_scopes") or [])}
    if not state.get("consent_verified", False) or "view_documents" not in scopes:
        return {
            "guardrail_blocked": True,
            "safety_status": "scope_denied",
            "document_drafts": [],
            "document_unparsed_notes": [],
            "branch_outputs": [
                {
                    "node": "document_intelligence_node",
                    "intent": "doc_extract",
                    "ok": False,
                    "error": "scope_denied",
                }
            ],
        }

    p_name = clean_patient_name(state.get("patient_name"))
    extraction = extract_document_drafts(
        raw_text=str(state.get("document_text") or ""),
        patient_name=p_name,
    )
    raw_drafts = list(extraction.get("drafts") or [])
    omitted_meds = False
    allowed_drafts: list[dict[str, Any]] = []
    for draft in raw_drafts:
        rtype = str(draft.get("resource_type") or "")
        if rtype not in {"Observation", "MedicationStatement"}:
            continue
        if rtype == "MedicationStatement" and "view_medications" not in scopes:
            omitted_meds = True
            continue
        allowed_drafts.append(draft)

    summary = str(extraction.get("summary") or "")
    if omitted_meds:
        summary = (
            f"{summary} MedicationStatement drafts were omitted because "
            "view_medications consent is required."
        ).strip()

    return {
        "document_drafts": allowed_drafts,
        "document_unparsed_notes": list(extraction.get("unparsed_notes") or []),
        "branch_outputs": [
            {
                "node": "document_intelligence_node",
                "intent": "doc_extract",
                "ok": True,
                "answer": summary,
                "model_used": "local-document-extractor",
                "citations": ["Uploaded Document (Local Deterministic Parser)"],
                "suggestedFollowUps": ["Review each drafted field before saving to the health record."],
            }
        ],
    }


def _merge_branch_answers(answers: list[str]) -> str:
    """Merge parallel specialist answers while deduplicating identical paragraphs/lines."""
    seen_blocks: set[str] = set()
    kept_blocks: list[str] = []
    for ans in answers:
        for raw_block in re.split(r"\n{2,}", ans.strip()):
            block = raw_block.strip()
            if not block:
                continue
            lines_out: list[str] = []
            for raw_line in block.splitlines():
                line = raw_line.strip()
                if not line:
                    continue
                norm = re.sub(r"\s+", " ", line).lower()
                if norm not in seen_blocks:
                    seen_blocks.add(norm)
                    lines_out.append(line)
            if lines_out:
                kept_blocks.append("\n".join(lines_out))
    return "\n\n".join(kept_blocks)


def _node_a2ui_composer(state: KinGuardianState) -> dict[str, Any]:
    """Merge parallel specialist outputs deterministically before guardrail_output."""
    if state.get("guardrail_blocked"):
        return {}

    raw_outputs = list(state.get("branch_outputs") or [])
    order_index = {name: idx for idx, name in enumerate(SPECIALIST_ORDER)}
    ordered = sorted(
        raw_outputs,
        key=lambda item: order_index.get(str(item.get("node")), len(SPECIALIST_ORDER)),
    )
    succeeded = [item for item in ordered if item.get("ok") and item.get("answer")]

    if not succeeded:
        return {
            "safety_status": "degraded",
            "answer": (
                "Live AI reasoning is temporarily unavailable. "
                "Please retry shortly, or consult your doctor or emergency services (108/112) if urgent."
            ),
            "model_used": "degraded-fallback",
            "citations": ["KinGuardian Safe Fallback"],
            "suggestedFollowUps": ["Retry question", "View recorded care timeline"],
        }

    merged_answer = _merge_branch_answers([str(item["answer"]) for item in succeeded])
    merged_citations: list[str] = []
    merged_followups: list[str] = []
    for item in succeeded:
        for c in item.get("citations") or []:
            if c not in merged_citations:
                merged_citations.append(c)
        for fu in item.get("suggestedFollowUps") or []:
            if fu not in merged_followups:
                merged_followups.append(fu)

    models = [str(item.get("model_used")) for item in succeeded if item.get("model_used")]
    return {
        "safety_status": "ok",
        "answer": merged_answer,
        "model_used": "+".join(dict.fromkeys(models)) or "unknown",
        "citations": merged_citations,
        "suggestedFollowUps": merged_followups[:4],
    }


def _node_guardrail_output(state: KinGuardianState) -> dict[str, Any]:
    ans = state.get("answer")
    if not ans:
        return {}
    if state.get("safety_status") == "emergency_escalate":
        # Preserve emergency escalation text and regional dialer number intact
        return {"answer": ans}
    return {"answer": enforce_output_guardrails(ans)}


def _node_memory_and_observability(state: KinGuardianState) -> dict[str, Any]:
    ans = state.get("answer")
    if not ans:
        return {}
    p_name = clean_patient_name(state.get("patient_name"))
    if not state.get("guardrail_blocked") and state.get("safety_status") == "ok":
        store_patient_memory(_subject_memory_key(state), state.get("query", ""), ans)
    record_ai_trace(
        trace_id=state.get("trace_id") or str(uuid.uuid4()),
        query=state.get("query", ""),
        answer=ans,
        patient_name=p_name,
        agent_role=state.get("agent_role", "general"),
        model_used=state.get("model_used") or "unknown",
        started_at=state.get("started_at") or time.perf_counter(),
        safety_passed=not state.get("guardrail_blocked", False),
    )
    return {}


def _route_after_guardrail_input(state: KinGuardianState) -> str:
    if state.get("guardrail_blocked"):
        return "guardrail_output"
    return "memory_recall"


def _route_specialists(state: KinGuardianState):
    if state.get("guardrail_blocked") or not state.get("routed_nodes"):
        return ["a2ui_composer"]
    try:
        from langgraph.types import Send  # type: ignore

        return [
            Send(node_name, dict(state))
            for node_name in state.get("routed_nodes") or []
        ]
    except Exception:
        return list(state.get("routed_nodes") or ["a2ui_composer"])


def _compile_langgraph(checkpointer: Any = None):
    try:
        from langgraph.graph import END, START, StateGraph  # type: ignore

        builder = StateGraph(KinGuardianState)
        builder.add_node("guardrail_input", _node_guardrail_input)
        builder.add_node("memory_recall", _node_memory_recall)
        builder.add_node("supervisor_router", _node_supervisor_router)
        builder.add_node("data_science_node", data_science_node)
        builder.add_node("domain_expert_node", domain_expert_node)
        builder.add_node("health_coach_node", health_coach_node)
        builder.add_node("document_intelligence_node", document_intelligence_node)
        builder.add_node("a2ui_composer", _node_a2ui_composer)
        builder.add_node("guardrail_output", _node_guardrail_output)
        builder.add_node("memory_and_observability", _node_memory_and_observability)

        builder.add_edge(START, "guardrail_input")
        builder.add_conditional_edges(
            "guardrail_input",
            _route_after_guardrail_input,
            ["guardrail_output", "memory_recall"],
        )
        builder.add_edge("memory_recall", "supervisor_router")
        builder.add_conditional_edges(
            "supervisor_router",
            _route_specialists,
            [
                "data_science_node",
                "domain_expert_node",
                "health_coach_node",
                "document_intelligence_node",
                "a2ui_composer",
            ],
        )
        builder.add_edge("data_science_node", "a2ui_composer")
        builder.add_edge("domain_expert_node", "a2ui_composer")
        builder.add_edge("health_coach_node", "a2ui_composer")
        builder.add_edge("document_intelligence_node", "a2ui_composer")
        builder.add_edge("a2ui_composer", "guardrail_output")
        builder.add_edge("guardrail_output", "memory_and_observability")
        builder.add_edge("memory_and_observability", END)
        return builder.compile(checkpointer=checkpointer)
    except Exception as exc:
        logger.debug("LangGraph not installed, using thread-pool graph runner (%s)", exc)
        return None


_COMPILED_GRAPH = _compile_langgraph()


def _run_graph_sync(
    initial_state: KinGuardianState,
    bearer_token: Optional[str] = None,
) -> KinGuardianState:
    if _COMPILED_GRAPH is not None:
        config = {"configurable": {"bearer_token": bearer_token}} if bearer_token else {}
        return _COMPILED_GRAPH.invoke(initial_state, config=config)

    state: KinGuardianState = dict(initial_state)  # type: ignore[assignment]
    for fn in (_node_guardrail_input,):
        upd = fn(state)
        if "branch_outputs" in upd:
            state["branch_outputs"] = _reduce_branch_outputs(
                state.get("branch_outputs"), upd.pop("branch_outputs")
            )
        state.update(upd)

    if not state.get("guardrail_blocked"):
        state.update(_node_memory_recall(state))
        state.update(_node_supervisor_router(state))
        routed = state.get("routed_nodes") or []
        if routed and not state.get("guardrail_blocked"):
            from concurrent.futures import ThreadPoolExecutor

            node_map = {
                "data_science_node": data_science_node,
                "domain_expert_node": domain_expert_node,
                "health_coach_node": health_coach_node,
                "document_intelligence_node": document_intelligence_node,
            }
            with ThreadPoolExecutor(max_workers=len(routed)) as pool:
                futures = [pool.submit(node_map[name], dict(state)) for name in routed]
                for fut in futures:
                    upd = fut.result()
                    if "branch_outputs" in upd:
                        state["branch_outputs"] = _reduce_branch_outputs(
                            state.get("branch_outputs"), upd.pop("branch_outputs")
                        )
                    state.update(upd)
        state.update(_node_a2ui_composer(state))

    state.update(_node_guardrail_output(state))
    state.update(_node_memory_and_observability(state))
    return state


async def run_clinical_graph(
    *,
    query: str,
    patient_name: str,
    current_bp: str,
    agent_role: str = "general",
    provider: str = "auto",
    language: str = "en-IN",
    care_context: str | None = None,
    document_text: str | None = None,
    region: str = "IN",
    bearer_token: str | None = None,
    subject_id: str | None = None,
    consent_verified: bool = False,
    authorized_scopes: list[str] | None = None,
) -> dict | None:
    """Execute the LangGraph Supervisor-Worker clinical AI pipeline asynchronously."""
    initial_state: KinGuardianState = {
        "query": query,
        "patient_name": clean_patient_name(patient_name),
        "subject_id": subject_id,
        "current_bp": current_bp,
        "agent_role": agent_role,
        "provider": provider,
        "language": language,
        "care_context": care_context,
        "document_text": document_text,
        "document_drafts": [],
        "document_unparsed_notes": [],
        "consent_verified": consent_verified,
        "authorized_scopes": list(authorized_scopes or []),
        "branch_outputs": [],
        "region": region,
        "trace_id": str(uuid.uuid4()),
        "started_at": time.perf_counter(),
    }
    final_state = await asyncio.to_thread(_run_graph_sync, initial_state, bearer_token)
    if not final_state.get("answer"):
        return None
    return {
        "answer": final_state["answer"],
        "citations": final_state.get("citations") or [],
        "suggestedFollowUps": final_state.get("suggestedFollowUps") or [],
        "trace_id": final_state.get("trace_id"),
        "safety_status": final_state.get("safety_status", "ok"),
        "emergency_number": final_state.get("emergency_number"),
        "intents": final_state.get("intents") or [],
        "routed_nodes": final_state.get("routed_nodes") or [],
        "document_drafts": list(final_state.get("document_drafts") or []),
        "document_unparsed_notes": list(final_state.get("document_unparsed_notes") or []),
    }
