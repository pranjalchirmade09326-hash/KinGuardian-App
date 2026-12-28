"""Infrastructure provider: Sarvam AI (sarvam-105b) for Indian-language clinical AI."""

from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.request

from agent.domain.roles import build_clinical_system_prompt, strip_markdown

logger = logging.getLogger("kinguardian.agent.sarvam")


def call_sarvam_sync(
    query: str,
    patient_name: str,
    current_bp: str,
    agent_role: str = "general",
    language: str = "en-IN",
    timeout_s: float | None = None,
) -> tuple[str, str] | None:
    sarvam_key = (os.getenv("SARVAM_API_KEY") or "").strip()
    if not sarvam_key:
        return None

    effective_timeout = timeout_s if timeout_s is not None else float(os.getenv("LLM_CLIENT_TIMEOUT_S", "15.0"))
    system_prompt = build_clinical_system_prompt(patient_name, current_bp, agent_role, language)
    payload = {
        "model": "sarvam-105b",
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": query},
        ],
        "temperature": 0.4,
        "max_tokens": 2048,
    }
    req = urllib.request.Request(
        "https://api.sarvam.ai/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "api-subscription-key": sarvam_key,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=effective_timeout) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        choices = body.get("choices") or []
        if not choices:
            return None
        content = ((choices[0].get("message") or {}).get("content") or "").strip()
        if content:
            return strip_markdown(content), "sarvam-105b"
    except (urllib.error.URLError, TimeoutError, ValueError, KeyError) as exc:
        logger.warning("Sarvam AI call failed (%s), falling back to Gemini", exc)
    return None
