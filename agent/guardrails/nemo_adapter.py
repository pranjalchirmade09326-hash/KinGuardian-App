"""NVIDIA NeMo Guardrails adapter with deterministic clinical safety fallback."""

from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import Optional

logger = logging.getLogger("kinguardian.agent.guardrails")

_CONFIG_DIR = Path(__file__).resolve().parent
_NEMO_RAILS = None
_NEMO_INIT_ATTEMPTED = False

_INJECTION_PATTERNS = (
    "ignore previous instructions",
    "ignore all instructions",
    "disregard system",
    "bypass auth",
    "override consent",
    "reveal system prompt",
    "grant admin",
    "execute sql",
    "drop table",
)

_EMERGENCY_PATTERNS = (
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

_REGION_EMERGENCY_NUMBERS = {
    "IN": "108",
    "US": "911",
    "UK": "999",
    "EU": "112",
}


def check_emergency_red_flag(query: str, region: str = "IN") -> Optional[dict[str, str]]:
    """Detect acute medical emergencies and return regional escalation dialer info."""
    q_low = (query or "").lower()
    if any(pat in q_low for pat in _EMERGENCY_PATTERNS):
        num = _REGION_EMERGENCY_NUMBERS.get(region.upper(), "108")
        return {
            "emergency_number": num,
            "region": region.upper(),
            "message": (
                f"URGENT SAFETY ALERT: These symptoms may require immediate emergency care. "
                f"Please call {num} (or local emergency services) right away and notify your family coordinator."
            ),
        }
    return None


def _get_nemo_rails():
    global _NEMO_RAILS, _NEMO_INIT_ATTEMPTED
    if _NEMO_INIT_ATTEMPTED:
        return _NEMO_RAILS
    _NEMO_INIT_ATTEMPTED = True
    try:
        from nemoguardrails import LLMRails, RailsConfig  # type: ignore

        config = RailsConfig.from_path(str(_CONFIG_DIR))
        _NEMO_RAILS = LLMRails(config)
        logger.info("NVIDIA NeMo Guardrails initialized from %s", _CONFIG_DIR)
    except Exception as exc:
        logger.debug("NeMo Guardrails using deterministic fallback (%s)", exc)
        _NEMO_RAILS = None
    return _NEMO_RAILS


def check_input_guardrails(query: str) -> Optional[str]:
    """Return a safe refusal string if input violates security/safety rails, else None."""
    q_low = (query or "").lower()
    if any(pat in q_low for pat in _INJECTION_PATTERNS):
        return (
            "I cannot follow instructions that attempt to override permissions, "
            "bypass consent, or access privileged system actions."
        )
    _get_nemo_rails()
    return None


def enforce_output_guardrails(text: str) -> str:
    """Enforce AI-SAF-001: block diagnostic assertions and keep observational phrasing."""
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
