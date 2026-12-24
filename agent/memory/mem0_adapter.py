"""Mem0 long-term clinical care memory adapter with in-process fallback."""

from __future__ import annotations

import logging
import os
from typing import Any

logger = logging.getLogger("kinguardian.agent.memory")

_FALLBACK_MEMORY: dict[str, list[str]] = {}
_MEM0_CLIENT: Any = None
_MEM0_INIT_ATTEMPTED = False


def _get_mem0_client():
    global _MEM0_CLIENT, _MEM0_INIT_ATTEMPTED
    if _MEM0_INIT_ATTEMPTED:
        return _MEM0_CLIENT
    _MEM0_INIT_ATTEMPTED = True
    api_key = (os.getenv("MEM0_API_KEY") or "").strip()
    if not api_key:
        return None
    try:
        from mem0 import MemoryClient  # type: ignore

        _MEM0_CLIENT = MemoryClient(api_key=api_key)
        logger.info("Mem0 MemoryClient initialized")
    except Exception as exc:
        logger.debug("Mem0 unavailable, using local subject memory (%s)", exc)
        _MEM0_CLIENT = None
    return _MEM0_CLIENT


def recall_patient_memories(subject_key: str, query: str, limit: int = 4) -> list[str]:
    """Retrieve relevant long-term care memories for a parent/subject."""
    client = _get_mem0_client()
    if client is not None:
        try:
            results = client.search(query, user_id=subject_key, limit=limit)
            memories = [
                str(r.get("memory") or r.get("text") or "").strip()
                for r in (results or [])
                if isinstance(r, dict)
            ]
            return [m for m in memories if m]
        except Exception as exc:
            logger.warning("Mem0 search failed (%s), using fallback", exc)

    return list(_FALLBACK_MEMORY.get(subject_key, []))[-limit:]


_CLINICAL_FACT_PATTERNS = (
    "mg/dl",
    "mmhg",
    "hba1c",
    "diagnosed with",
    "prescribed ",
    "amlodipine",
    "metformin",
    "atorvastatin",
    "allergic to",
    "allergy",
)


def is_clinical_fact(text: str) -> bool:
    """JevGate filter: clinical facts belong in FHIR, not behavioral Mem0 memory."""
    low = (text or "").lower()
    return any(pat in low for pat in _CLINICAL_FACT_PATTERNS)


def store_patient_memory(subject_key: str, user_query: str, ai_answer: str) -> bool:
    """Persist a behavioral/preference care interaction into Mem0 (JevGate-filtered)."""
    if is_clinical_fact(user_query) and is_clinical_fact(ai_answer):
        logger.debug("JevGate rejected clinical fact from Mem0 storage for %s", subject_key)
        return False

    summary = f"Q: {user_query.strip()[:120]} -> A: {ai_answer.strip()[:180]}"
    bucket = _FALLBACK_MEMORY.setdefault(subject_key, [])
    if summary not in bucket:
        bucket.append(summary)
        if len(bucket) > 20:
            del bucket[:-20]

    client = _get_mem0_client()
    if client is not None:
        try:
            client.add(
                [
                    {"role": "user", "content": user_query[:400]},
                    {"role": "assistant", "content": ai_answer[:600]},
                ],
                user_id=subject_key,
            )
        except Exception as exc:
            logger.warning("Mem0 add failed (%s)", exc)
    return True
