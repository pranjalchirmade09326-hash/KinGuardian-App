"""Application layer: ClinicalAgentOrchestrator routing Sarvam AI & Gemini providers."""

from __future__ import annotations

import asyncio

from agent.domain.roles import clean_patient_name
from agent.providers.gemini_provider import call_gemini_sync
from agent.providers.sarvam_provider import call_sarvam_sync


class ClinicalAgentOrchestrator:
    """Coordinates Indian-language Sarvam AI and Gemini clinical reasoning with fallback."""

    @staticmethod
    async def run(
        *,
        query: str,
        patient_name: str,
        current_bp: str,
        agent_role: str = "general",
        provider: str = "auto",
        language: str = "en-IN",
        care_context: str | None = None,
    ) -> dict | None:
        p_name = clean_patient_name(patient_name)
        enriched_query = (
            f"Patient Context:\n{care_context}\n\nQuestion: {query}"
            if care_context and care_context.strip()
            else query
        )

        if provider == "sarvam" or (provider == "auto" and language and language not in ("en", "en-IN", "auto")):
            sarvam_result = await asyncio.to_thread(
                call_sarvam_sync, enriched_query, p_name, current_bp, agent_role, language
            )
            if sarvam_result:
                answer, model = sarvam_result
                return {
                    "answer": answer,
                    "citations": [
                        f"Sarvam AI India ({model} • {language})",
                        f"{p_name} Telemetry Context (BP: {current_bp})",
                    ],
                    "suggestedFollowUps": [
                        f"How is {p_name}'s blood pressure trending?",
                        "Explain in simple Hindi",
                    ],
                }

        gemini_result = await asyncio.to_thread(
            call_gemini_sync, enriched_query, p_name, current_bp, agent_role, language
        )
        if gemini_result:
            answer, model = gemini_result
            return {
                "answer": answer,
                "citations": [
                    f"Gemini Clinical Assistant ({model})",
                    f"{p_name} Telemetry Context (BP: {current_bp})",
                ],
                "suggestedFollowUps": [
                    f"How is {p_name}'s blood pressure trending?",
                    "What should I ask the doctor?",
                ],
            }

        return None
