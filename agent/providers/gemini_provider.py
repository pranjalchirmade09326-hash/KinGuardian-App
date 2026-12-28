"""Infrastructure provider: Google Gemini multi-model fallback chain."""

from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.request

from agent.domain.roles import build_clinical_system_prompt, strip_markdown

logger = logging.getLogger("kinguardian.agent.gemini")

GEMINI_MODELS = [
    "gemini-flash-lite-latest",
    "gemini-flash-latest",
    "gemini-3.8-flash",
]


def call_gemini_sync(
    query: str,
    patient_name: str,
    current_bp: str,
    agent_role: str = "general",
    language: str = "en-IN",
    timeout_s: float | None = None,
) -> tuple[str, str] | None:
    api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if not api_key:
        return None

    effective_timeout = timeout_s if timeout_s is not None else float(os.getenv("LLM_CLIENT_TIMEOUT_S", "12.0"))
    system_prompt = build_clinical_system_prompt(patient_name, current_bp, agent_role, language)
    payload = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": query}]}],
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": 512},
    }
    encoded_payload = json.dumps(payload).encode("utf-8")

    for model_name in GEMINI_MODELS:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model_name}:generateContent?key={api_key}"
        )
        req = urllib.request.Request(
            url,
            data=encoded_payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=effective_timeout) as resp:
                body = json.loads(resp.read().decode("utf-8"))
            candidates = body.get("candidates") or []
            if not candidates:
                continue
            parts = (candidates[0].get("content") or {}).get("parts") or []
            text = "".join(p.get("text", "") for p in parts).strip()
            if text:
                return strip_markdown(text), model_name
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError) as exc:
            logger.warning("Gemini model %s failed (%s), trying next model", model_name, exc)
            continue

    return None
