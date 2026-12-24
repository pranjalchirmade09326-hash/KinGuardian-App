"""Langfuse observability & LLM-as-a-Judge trace adapter."""

from __future__ import annotations

import logging
import os
import time
from typing import Any, Optional

logger = logging.getLogger("kinguardian.agent.langfuse")

_LANGFUSE_CLIENT: Any = None
_LANGFUSE_INIT_ATTEMPTED = False


def _get_langfuse():
    global _LANGFUSE_CLIENT, _LANGFUSE_INIT_ATTEMPTED
    if _LANGFUSE_INIT_ATTEMPTED:
        return _LANGFUSE_CLIENT
    _LANGFUSE_INIT_ATTEMPTED = True
    pub = (os.getenv("LANGFUSE_PUBLIC_KEY") or "").strip()
    sec = (os.getenv("LANGFUSE_SECRET_KEY") or "").strip()
    if not pub or not sec:
        return None
    try:
        from langfuse import Langfuse  # type: ignore

        _LANGFUSE_CLIENT = Langfuse(
            public_key=pub,
            secret_key=sec,
            host=(os.getenv("LANGFUSE_HOST") or "https://cloud.langfuse.com").strip(),
        )
        logger.info("Langfuse observability client initialized")
    except Exception as exc:
        logger.debug("Langfuse unavailable (%s)", exc)
        _LANGFUSE_CLIENT = None
    return _LANGFUSE_CLIENT


def record_ai_trace(
    *,
    trace_id: str,
    query: str,
    answer: str,
    patient_name: str,
    agent_role: str,
    model_used: str,
    started_at: float,
    safety_passed: bool = True,
) -> Optional[str]:
    """Emit a Langfuse trace + AI-SAF-001 evaluation score when configured."""
    latency_ms = round((time.perf_counter() - started_at) * 1000, 1)
    client = _get_langfuse()
    if client is None:
        return None
    log_prompts = (os.getenv("LOG_PROMPTS", "false").strip().lower() in ("1", "true", "yes"))
    safe_input = (
        {"query": query, "patient_name": patient_name, "agent_role": agent_role}
        if log_prompts
        else {"query": "[REDACTED_PHI]", "agent_role": agent_role}
    )
    safe_output = (
        {"answer": answer, "model": model_used}
        if log_prompts
        else {"answer": "[REDACTED_PHI]", "model": model_used}
    )
    try:
        trace = client.trace(
            id=trace_id,
            name="kinguardian.clinical_ai",
            input=safe_input,
            output=safe_output,
            metadata={"latency_ms": latency_ms, "log_prompts": log_prompts},
        )
        trace.score(name="AI-SAF-001", value=1.0 if safety_passed else 0.0)
        return trace_id
    except Exception as exc:
        logger.warning("Langfuse trace failed (%s)", exc)
        return None
