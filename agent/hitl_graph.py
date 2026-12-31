"""LangGraph interrupt()/resume HITL approval workflow for FHIR commits and doctor summary sharing.

Security guarantees:
- bearer_token, raw document_text, and file bytes are NEVER placed in graph state or checkpoints.
- Emergency red-flag check runs FIRST on every invocation, even if an approval is pending.
- Resumed nodes can replay from the start; side effects are guarded by an idempotent executed flag.
"""

from __future__ import annotations

from typing import Any, Optional, TypedDict

from langchain_core.runnables import RunnableConfig
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt

from agent.guardrails.nemo_adapter import check_emergency_red_flag


class HitlApprovalState(TypedDict, total=False):
    query: str
    region: str
    action_type: str
    user_id: str
    subject_id: str
    family_id: str
    draft_id: Optional[str]
    summary: str
    safety_status: str
    emergency_number: Optional[str]
    message: Optional[str]
    approved: bool
    executed: bool
    decision_status: str
    external_delivery_performed: bool


def _node_emergency_first(state: HitlApprovalState) -> dict[str, Any]:
    """Run emergency red-flag check before any approval pause or resume."""
    emergency = check_emergency_red_flag(str(state.get("query") or ""), str(state.get("region") or "IN"))
    if emergency:
        return {
            "safety_status": "emergency_escalate",
            "emergency_number": emergency["emergency_number"],
            "message": emergency["message"],
            "decision_status": "emergency_escalate",
        }
    return {
        "safety_status": "ok",
        "emergency_number": None,
    }


def _route_after_emergency(state: HitlApprovalState) -> str:
    if state.get("safety_status") == "emergency_escalate":
        return END
    return "await_approval_and_execute"


def _node_await_approval_and_execute(state: HitlApprovalState, config: RunnableConfig) -> dict[str, Any]:
    """Pause with interrupt(); on resume, verify coordinator approval and run idempotent action once."""
    if state.get("executed"):
        return {
            "decision_status": state.get("decision_status") or "committed",
        }

    decision = interrupt(
        {
            "action_type": state.get("action_type"),
            "subject_id": state.get("subject_id"),
            "family_id": state.get("family_id"),
            "draft_id": state.get("draft_id"),
            "summary": state.get("summary"),
            "requires_role": "coordinator",
        }
    )
    decision_dict = decision if isinstance(decision, dict) else {}
    approved = bool(decision_dict.get("approved", False))
    role = str(decision_dict.get("role") or "").strip().lower()

    if role != "coordinator":
        return {
            "approved": False,
            "executed": True,
            "decision_status": "forbidden",
            "external_delivery_performed": False,
            "message": "Only a family coordinator can approve this action.",
        }

    if not approved:
        return {
            "approved": False,
            "executed": True,
            "decision_status": "rejected",
            "external_delivery_performed": False,
            "message": "Action rejected by coordinator; nothing was saved or shared.",
        }

    action_type = str(state.get("action_type") or "")
    if action_type == "doctor_summary_share":
        return {
            "approved": True,
            "executed": True,
            "decision_status": "share_unavailable",
            "external_delivery_performed": False,
            "message": (
                "Approved, but no real external doctor summary sharing service "
                "(FileNest/email/WhatsApp delivery) is configured in this environment. "
                "Nothing was sent externally."
            ),
        }

    cfg = (config or {}).get("configurable") or {}
    execute_fn = cfg.get("execute_fn")
    if callable(execute_fn):
        result = execute_fn()
        res_dict = result if isinstance(result, dict) else {}
        return {
            "approved": True,
            "executed": True,
            "decision_status": str(res_dict.get("status") or "committed"),
            "external_delivery_performed": False,
            "message": str(res_dict.get("message") or "Saved to Health Record."),
        }

    return {
        "approved": True,
        "executed": False,
        "decision_status": "pending_commit",
        "external_delivery_performed": False,
        "message": "Approval recorded; awaiting server-side FHIR commit execution.",
    }


def build_hitl_graph(*, checkpointer: Any):
    """Compile the HITL interrupt()/resume graph with an explicit checkpointer."""
    builder = StateGraph(HitlApprovalState)
    builder.add_node("emergency_first", _node_emergency_first)
    builder.add_node("await_approval_and_execute", _node_await_approval_and_execute)
    builder.add_edge(START, "emergency_first")
    builder.add_conditional_edges(
        "emergency_first",
        _route_after_emergency,
        [END, "await_approval_and_execute"],
    )
    builder.add_edge("await_approval_and_execute", END)
    return builder.compile(checkpointer=checkpointer)
