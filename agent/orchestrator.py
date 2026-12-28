"""Application layer: ClinicalAgentOrchestrator backed by LangGraph + Guardrails + Mem0 + Langfuse."""

from __future__ import annotations

from agent.graph import run_clinical_graph


class ClinicalAgentOrchestrator:
    """Coordinates LangGraph Supervisor-Worker AI reasoning with NeMo Guardrails, Mem0, and Langfuse."""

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
        bearer_token: str | None = None,
        subject_id: str | None = None,
        consent_verified: bool = False,
        authorized_scopes: list[str] | None = None,
    ) -> dict | None:
        return await run_clinical_graph(
            query=query,
            patient_name=patient_name,
            current_bp=current_bp,
            agent_role=agent_role,
            provider=provider,
            language=language,
            care_context=care_context,
            bearer_token=bearer_token,
            subject_id=subject_id,
            consent_verified=consent_verified,
            authorized_scopes=authorized_scopes,
        )
