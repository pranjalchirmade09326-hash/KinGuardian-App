"""LangGraph + Deep Agents Supervisor-Worker clinical AI pipeline."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from typing import Any, Optional, TypedDict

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


class KinGuardianState(TypedDict, total=False):
    query: str
    patient_name: str
    current_bp: str
    agent_role: str
    provider: str
    language: str
    care_context: Optional[str]
    memory_context: list[str]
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


def _node_guardrail_input(state: KinGuardianState) -> dict[str, Any]:
    emergency = check_emergency_red_flag(state.get("query", ""), state.get("region", "IN"))
    if emergency:
        return {
            "guardrail_blocked": True,
            "safety_status": "emergency_escalate",
            "emergency_number": emergency["emergency_number"],
            "answer": emergency["message"],
            "model_used": "nemo-emergency-rail",
            "citations": [f"Emergency Escalation Protocol ({emergency['region']} • {emergency['emergency_number']})"],
            "suggestedFollowUps": [f"Call {emergency['emergency_number']} immediately", "Notify primary coordinator"],
        }

    refusal = check_input_guardrails(state.get("query", ""))
    if refusal:
        return {
            "guardrail_blocked": True,
            "safety_status": "blocked",
            "answer": refusal,
            "model_used": "nemo-guardrails",
            "citations": ["KinGuardian Safety & Consent Guardrail"],
            "suggestedFollowUps": [],
        }
    return {"guardrail_blocked": False, "safety_status": "ok"}


def _node_memory_recall(state: KinGuardianState) -> dict[str, Any]:
    if state.get("guardrail_blocked"):
        return {}
    subject_key = f"subject:{state.get('patient_name', 'parent').lower()}"
    memories = recall_patient_memories(subject_key, state.get("query", ""))
    return {"memory_context": memories}


def _node_clinical_deep_agent(state: KinGuardianState) -> dict[str, Any]:
    if state.get("guardrail_blocked"):
        return {}

    p_name = clean_patient_name(state.get("patient_name"))
    current_bp = state.get("current_bp") or "--/--"
    agent_role = state.get("agent_role") or "general"
    provider = state.get("provider") or "auto"
    language = state.get("language") or "en-IN"
    raw_query = state.get("query") or ""

    ctx_blocks: list[str] = []
    if state.get("care_context") and str(state["care_context"]).strip():
        ctx_blocks.append(f"Patient Context:\n{str(state['care_context']).strip()}")
    if state.get("memory_context"):
        ctx_blocks.append("Long-Term Care Memory:\n" + "\n".join(f"- {m}" for m in state["memory_context"]))

    enriched_query = (
        "\n\n".join(ctx_blocks) + f"\n\nQuestion: {raw_query}"
        if ctx_blocks
        else raw_query
    )

    if provider == "sarvam" or (provider == "auto" and language and language not in ("en", "en-IN", "auto")):
        sarvam_res = call_sarvam_sync(enriched_query, p_name, current_bp, agent_role, language)
        if sarvam_res:
            ans, model = sarvam_res
            return {
                "answer": ans,
                "model_used": model,
                "citations": [
                    f"Sarvam AI India ({model} • {language})",
                    f"{p_name} Telemetry Context (BP: {current_bp})",
                ],
                "suggestedFollowUps": [
                    f"How is {p_name}'s blood pressure trending?",
                    "Explain in simple Hindi",
                ],
            }

    gemini_res = call_gemini_sync(enriched_query, p_name, current_bp, agent_role, language)
    if gemini_res:
        ans, model = gemini_res
        return {
            "answer": ans,
            "model_used": model,
            "citations": [
                f"Gemini Clinical Assistant ({model})",
                f"{p_name} Telemetry Context (BP: {current_bp})",
            ],
            "suggestedFollowUps": [
                f"How is {p_name}'s blood pressure trending?",
                "What should I ask the doctor?",
            ],
        }

    if provider != "gemini":
        sarvam_fallback = call_sarvam_sync(enriched_query, p_name, current_bp, agent_role, language)
        if sarvam_fallback:
            ans, model = sarvam_fallback
            return {
                "answer": ans,
                "model_used": model,
                "citations": [
                    f"Sarvam AI Clinical Fallback ({model})",
                    f"{p_name} Telemetry Context (BP: {current_bp})",
                ],
                "suggestedFollowUps": [
                    f"How is {p_name}'s blood pressure trending?",
                    "What should I ask the doctor?",
                ],
            }

    return {"answer": None}


def _node_guardrail_output(state: KinGuardianState) -> dict[str, Any]:
    ans = state.get("answer")
    if not ans:
        return {}
    return {"answer": enforce_output_guardrails(ans)}


def _node_memory_and_observability(state: KinGuardianState) -> dict[str, Any]:
    ans = state.get("answer")
    if not ans:
        return {}
    p_name = clean_patient_name(state.get("patient_name"))
    if not state.get("guardrail_blocked"):
        store_patient_memory(f"subject:{p_name.lower()}", state.get("query", ""), ans)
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


def _compile_langgraph():
    try:
        from langgraph.graph import END, START, StateGraph  # type: ignore

        builder = StateGraph(KinGuardianState)
        builder.add_node("guardrail_input", _node_guardrail_input)
        builder.add_node("memory_recall", _node_memory_recall)
        builder.add_node("clinical_deep_agent", _node_clinical_deep_agent)
        builder.add_node("guardrail_output", _node_guardrail_output)
        builder.add_node("memory_and_observability", _node_memory_and_observability)

        builder.add_edge(START, "guardrail_input")
        builder.add_edge("guardrail_input", "memory_recall")
        builder.add_edge("memory_recall", "clinical_deep_agent")
        builder.add_edge("clinical_deep_agent", "guardrail_output")
        builder.add_edge("guardrail_output", "memory_and_observability")
        builder.add_edge("memory_and_observability", END)
        return builder.compile()
    except Exception as exc:
        logger.debug("LangGraph not installed, using sequential graph runner (%s)", exc)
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
    for fn in (
        _node_guardrail_input,
        _node_memory_recall,
        _node_clinical_deep_agent,
        _node_guardrail_output,
        _node_memory_and_observability,
    ):
        state.update(fn(state))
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
    region: str = "IN",
    bearer_token: str | None = None,
) -> dict | None:
    """Execute the LangGraph Supervisor-Worker clinical AI pipeline asynchronously."""
    initial_state: KinGuardianState = {
        "query": query,
        "patient_name": clean_patient_name(patient_name),
        "current_bp": current_bp,
        "agent_role": agent_role,
        "provider": provider,
        "language": language,
        "care_context": care_context,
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
    }
