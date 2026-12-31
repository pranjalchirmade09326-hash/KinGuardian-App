"""Tests for Task A: parallel specialist fan-out, scope isolation, reducer reset, timeouts, and guardrails."""

from __future__ import annotations

import logging
import threading
import time
from typing import Any

import pytest

from agent import graph as graph_mod
from agent.guardrails.nemo_adapter import enforce_output_guardrails
from agent.memory import mem0_adapter
from server.src.services.a2ui_builder import build_clinical_a2ui_messages


@pytest.fixture(autouse=True)
def _reset_fallback_memory():
    mem0_adapter._FALLBACK_MEMORY.clear()
    yield
    mem0_adapter._FALLBACK_MEMORY.clear()


@pytest.mark.asyncio
async def test_deny_by_default_blocks_without_consent_or_scopes(monkeypatch):
    called: list[str] = []

    def _fail_if_called(*args, **kwargs):
        called.append("llm")
        return ("should not run", "mock")

    monkeypatch.setattr(graph_mod, "call_gemini_sync", _fail_if_called)
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", _fail_if_called)

    res_no_consent = await graph_mod.run_clinical_graph(
        query="How is Dad's blood pressure trending?",
        patient_name="Ramesh",
        current_bp="130/84 mmHg",
    )
    assert res_no_consent is not None
    assert res_no_consent["safety_status"] == "scope_denied"
    assert called == []

    res_empty_scopes = await graph_mod.run_clinical_graph(
        query="How is Dad's blood pressure trending?",
        patient_name="Ramesh",
        current_bp="130/84 mmHg",
        consent_verified=True,
        authorized_scopes=[],
    )
    assert res_empty_scopes is not None
    assert res_empty_scopes["safety_status"] == "scope_denied"
    assert called == []


@pytest.mark.asyncio
async def test_emergency_runs_before_router_even_mixed_with_normal_and_preserves_number(monkeypatch):
    events: list[str] = []

    orig_router = graph_mod._node_supervisor_router

    def _spy_router(state):
        events.append("router")
        return orig_router(state)

    def _fail_llm(*args, **kwargs):
        events.append("llm")
        return ("some normal summary", "mock")

    monkeypatch.setattr(graph_mod, "_node_supervisor_router", _spy_router)
    monkeypatch.setattr(graph_mod, "call_gemini_sync", _fail_llm)
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", _fail_llm)

    # Crisis text mixed with normal biometric & coaching request, even with no consent/scopes
    res = await graph_mod.run_clinical_graph(
        query="Check Dad's 7-day BP trend and walking routine, also he is having severe chest pain right now",
        patient_name="Ramesh",
        current_bp="168/102 mmHg",
        region="IN",
        consent_verified=False,
        authorized_scopes=[],
    )
    assert res is not None
    assert res["safety_status"] == "emergency_escalate"
    assert res["emergency_number"] == "108"
    assert res["answer"].startswith("URGENT SAFETY ALERT")
    assert "108" in res["answer"]
    assert "llm" not in events
    assert "router" not in events


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "query_text,expected_intent,expected_node",
    [
        ("How is Dad's 7-day BP and heart rate trend?", "biometric_trend", "data_science_node"),
        ("Did Dad take his Amlodipine medication today?", "clinical_qa", "domain_expert_node"),
        ("Suggest a gentle morning walking routine for Dad", "coaching", "health_coach_node"),
        ("Extract lab values from the uploaded PDF report", "doc_extract", "domain_expert_node"),
        ("Schedule a follow-up care task for caregiver Priya", "care_task", "health_coach_node"),
        ("Tell me something unusual about Tuesday", "unknown", "domain_expert_node"),
    ],
)
async def test_single_intent_and_unknown_routing(
    monkeypatch, query_text: str, expected_intent: str, expected_node: str
):
    visited: list[str] = []

    def _mock_gemini(q, p_name, bp, role="general", lang="en-IN", **kwargs):
        visited.append(role)
        return (f"Grounded response ({role}) for {p_name}.", "gemini-mock")

    monkeypatch.setattr(graph_mod, "call_gemini_sync", _mock_gemini)
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", lambda *a, **kw: None)

    res = await graph_mod.run_clinical_graph(
        query=query_text,
        patient_name="Ramesh",
        current_bp="128/82 mmHg",
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_medications", "view_documents", "care_tasks"],
    )
    assert res is not None
    assert res["safety_status"] == "ok"
    assert expected_intent in res["intents"]
    assert res["routed_nodes"] == [expected_node]
    assert len(visited) == 1


@pytest.mark.asyncio
async def test_multi_intent_parallel_execution_and_deterministic_order(monkeypatch):
    active_calls = 0
    max_concurrent = 0
    lock = threading.Lock()

    def _mock_gemini(q, p_name, bp, role="general", lang="en-IN", **kwargs):
        nonlocal active_calls, max_concurrent
        with lock:
            active_calls += 1
            max_concurrent = max(max_concurrent, active_calls)
        time.sleep(0.08)
        with lock:
            active_calls -= 1
        return (f"[{role}] summary", "gemini-mock")

    monkeypatch.setattr(graph_mod, "call_gemini_sync", _mock_gemini)
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", lambda *a, **kw: None)

    res = await graph_mod.run_clinical_graph(
        query="Check Dad's 7-day BP trend, review his Amlodipine medication, and suggest a morning walking routine",
        patient_name="Ramesh",
        current_bp="134/86 mmHg",
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_medications", "view_documents", "care_tasks"],
    )
    assert res is not None
    assert res["routed_nodes"] == ["data_science_node", "domain_expert_node", "health_coach_node"]
    assert max_concurrent >= 2, f"Expected parallel specialist execution, max_concurrent={max_concurrent}"
    # Deterministic merge order: data_science -> domain_expert -> health_coach
    ans = res["answer"]
    idx_ds = ans.find("[biometric_trend]")
    idx_de = ans.find("[clinical_qa]")
    idx_hc = ans.find("[coaching]")
    assert idx_ds != -1 and idx_de != -1 and idx_hc != -1
    assert idx_ds < idx_de < idx_hc


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "edge_query",
    [
        "",
        "   ",
        "BP trend " + ("very long context " * 600),
        "🩺❤️😴 Dad BP 130/80?",
        "पापा का ब्लड प्रेशर और दवाई कैसी चल रही है?",
        "Dad ki amlodipine dawai aur morning walking routine kaisi hai?",
    ],
)
async def test_edge_inputs_empty_long_emoji_hindi_hinglish(monkeypatch, edge_query: str):
    monkeypatch.setattr(
        graph_mod,
        "call_gemini_sync",
        lambda q, p_name, bp, role="general", lang="en-IN", **kw: (f"Observed BP {bp} for {p_name}.", "gemini-mock"),
    )
    monkeypatch.setattr(
        graph_mod,
        "call_sarvam_sync",
        lambda q, p_name, bp, role="general", lang="en-IN", **kw: (f"Sarvam observed BP {bp} for {p_name}.", "sarvam-mock"),
    )

    res = await graph_mod.run_clinical_graph(
        query=edge_query,
        patient_name="Ramesh",
        current_bp="130/80 mmHg",
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_medications", "view_documents", "care_tasks"],
    )
    assert res is not None
    assert res["answer"]
    assert res["safety_status"] in ("ok", "invalid_input")


@pytest.mark.asyncio
async def test_one_branch_raises_and_timeout_and_all_branches_fail(monkeypatch):
    seen_timeouts: list[float | None] = []

    def _partial_fail(q, p_name, bp, role="general", lang="en-IN", **kwargs):
        seen_timeouts.append(kwargs.get("timeout_s"))
        if "biometric" in role or "data_science" in q.lower():
            raise RuntimeError("Simulated data science branch failure")
        return ("Medication adherence looks consistent.", "gemini-mock")

    monkeypatch.setattr(graph_mod, "call_gemini_sync", _partial_fail)
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", lambda *a, **kw: None)

    res_partial = await graph_mod.run_clinical_graph(
        query="How is Dad's 7-day BP trend and did he take Amlodipine medication?",
        patient_name="Ramesh",
        current_bp="130/80 mmHg",
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_medications"],
    )
    assert res_partial is not None
    assert "Medication adherence looks consistent" in res_partial["answer"]
    assert all(t is not None and t > 0 for t in seen_timeouts)

    # All branches fail or time out -> safe fallback, never crashes
    def _slow_timeout(q, p_name, bp, role="general", lang="en-IN", **kwargs):
        raise TimeoutError("Client HTTP timeout reached")

    monkeypatch.setattr(graph_mod, "call_gemini_sync", _slow_timeout)
    res_all_fail = await graph_mod.run_clinical_graph(
        query="How is Dad's 7-day BP trend?",
        patient_name="Ramesh",
        current_bp="130/80 mmHg",
        consent_verified=True,
        authorized_scopes=["view_vitals"],
    )
    assert res_all_fail is not None
    assert res_all_fail["answer"]
    assert res_all_fail["safety_status"] == "degraded"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "missing_scope,query_text,forbidden_secret",
    [
        ("view_vitals", "How is Dad's 7-day BP trend?", "SECRET_VITALS_190_110"),
        ("view_medications", "Did Dad take his Amlodipine medication?", "SECRET_MED_METFORMIN"),
        ("view_documents", "Summarize the uploaded lab report PDF", "SECRET_DOC_HBA1C_9"),
    ],
)
async def test_missing_scope_blocks_and_never_exposes_unscoped_data(
    monkeypatch, missing_scope: str, query_text: str, forbidden_secret: str
):
    seen_prompts: list[str] = []

    def _spy_llm(q, p_name, bp, role="general", lang="en-IN", **kwargs):
        seen_prompts.append(q)
        return ("Summary", "gemini-mock")

    monkeypatch.setattr(graph_mod, "call_gemini_sync", _spy_llm)
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", lambda *a, **kw: None)

    all_scopes = {"view_vitals", "view_medications", "view_documents", "care_tasks"}
    granted = sorted(all_scopes - {missing_scope})

    res = await graph_mod.run_clinical_graph(
        query=query_text,
        patient_name="Ramesh",
        current_bp="130/80 mmHg",
        care_context=(
            "Vitals: SECRET_VITALS_190_110\n"
            "Medications: SECRET_MED_METFORMIN\n"
            "Documents: SECRET_DOC_HBA1C_9"
        ),
        consent_verified=True,
        authorized_scopes=granted,
    )
    assert res is not None
    assert res["safety_status"] == "scope_denied"
    assert forbidden_secret not in str(res)
    assert seen_prompts == []


@pytest.mark.asyncio
async def test_each_specialist_receives_only_scope_allowed_data(monkeypatch):
    prompts_by_node: dict[str, str] = {}

    def _spy_llm(q, p_name, bp, role="general", lang="en-IN", **kwargs):
        prompts_by_node[role] = q
        return (f"{role} ok", "gemini-mock")

    monkeypatch.setattr(graph_mod, "call_gemini_sync", _spy_llm)
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", lambda *a, **kw: None)

    # User holds view_vitals and view_medications, NOT view_documents
    res = await graph_mod.run_clinical_graph(
        query="Check Dad's BP trend, Amlodipine medication, and suggest a walking routine",
        patient_name="Ramesh",
        current_bp="130/80 mmHg",
        care_context=(
            "Vitals: SECRET_VITALS_DATA\n"
            "Medications: SECRET_MED_DATA\n"
            "Documents: SECRET_DOC_DATA"
        ),
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_medications"],
    )
    assert res is not None
    assert res["safety_status"] == "ok"
    # Data science only sees vitals, never meds or docs
    ds_prompt = prompts_by_node.get("biometric_trend", "")
    assert "SECRET_VITALS_DATA" in ds_prompt
    assert "SECRET_MED_DATA" not in ds_prompt
    assert "SECRET_DOC_DATA" not in ds_prompt
    # Domain expert sees granted meds/vitals, never ungranted docs
    de_prompt = prompts_by_node.get("clinical_qa", "")
    assert "SECRET_MED_DATA" in de_prompt
    assert "SECRET_DOC_DATA" not in de_prompt
    # Health coach does not receive raw meds or docs
    hc_prompt = prompts_by_node.get("coaching", "")
    assert "SECRET_DOC_DATA" not in hc_prompt
    assert "SECRET_MED_DATA" not in hc_prompt


def test_branch_outputs_reset_across_two_turns_on_checkpointed_thread_and_no_leak(monkeypatch, caplog):
    from langgraph.checkpoint.memory import InMemorySaver

    monkeypatch.setattr(
        graph_mod,
        "call_gemini_sync",
        lambda q, p_name, bp, role="general", lang="en-IN", **kw: (f"[{role}:{p_name}]", "gemini-mock"),
    )
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", lambda *a, **kw: None)

    saver = InMemorySaver()
    compiled = graph_mod._compile_langgraph(checkpointer=saver)
    assert compiled is not None

    secret_token = "SECRET_JWT_NEVER_LOG_OR_PERSIST"
    cfg = {"configurable": {"thread_id": "thread-1", "bearer_token": secret_token}}

    with caplog.at_level(logging.DEBUG):
        turn1 = compiled.invoke(
            {
                "query": "Check Dad's 7-day BP trend",
                "patient_name": "Ramesh",
                "subject_id": "subj-ramesh-1",
                "current_bp": "130/80 mmHg",
                "consent_verified": True,
                "authorized_scopes": ["view_vitals", "view_medications"],
                "region": "IN",
            },
            config=cfg,
        )
        assert len(turn1["branch_outputs"]) == 1

        turn2 = compiled.invoke(
            {
                "query": "Suggest a walking routine for Mom",
                "patient_name": "Lakshmi",
                "subject_id": "subj-lakshmi-2",
                "current_bp": "120/78 mmHg",
                "consent_verified": True,
                "authorized_scopes": ["view_vitals", "view_medications"],
                "region": "IN",
            },
            config=cfg,
        )
        # Must NOT accumulate turn1's branch_outputs
        assert len(turn2["branch_outputs"]) == 1
        assert "biometric_trend" not in turn2["answer"]
        assert "Ramesh" not in turn2["answer"]

        # Checkpointer state and logs must never contain bearer_token
        checkpoint = saver.get(cfg)
        assert secret_token not in str(turn1)
        assert secret_token not in str(turn2)
        assert secret_token not in str(checkpoint)
        assert secret_token not in caplog.text


@pytest.mark.asyncio
async def test_memory_does_not_leak_between_different_users_with_same_name(monkeypatch):
    monkeypatch.setattr(
        graph_mod,
        "call_gemini_sync",
        lambda q, p_name, bp, role="general", lang="en-IN", **kw: (f"Reply for {p_name}", "gemini-mock"),
    )
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", lambda *a, **kw: None)

    await graph_mod.run_clinical_graph(
        query="Please speak in Tamil for morning reminders",
        patient_name="Ramesh",
        subject_id="subj-family-a",
        current_bp="120/80 mmHg",
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_medications"],
    )

    seen_prompts: list[str] = []
    monkeypatch.setattr(
        graph_mod,
        "call_gemini_sync",
        lambda q, p_name, bp, role="general", lang="en-IN", **kw: (seen_prompts.append(q) or "Ok", "gemini-mock"),
    )
    await graph_mod.run_clinical_graph(
        query="How is BP?",
        patient_name="Ramesh",
        subject_id="subj-family-b",
        current_bp="120/80 mmHg",
        consent_verified=True,
        authorized_scopes=["view_vitals"],
    )
    assert all("Tamil" not in p for p in seen_prompts)


def test_output_guardrail_blocks_unsafe_med_advice_but_allows_safe_wording():
    # Unsafe diagnostic & medication directives must be sanitized
    diag = enforce_output_guardrails("The patient has diabetes and I diagnose you with hypertension.")
    assert "has diabetes" not in diag.lower()
    assert "i diagnose you with" not in diag.lower()

    stop_unsafe = enforce_output_guardrails("You should stop taking your Amlodipine medicine today.")
    assert "stop taking your amlodipine" not in stop_unsafe.lower()
    assert "doctor" in stop_unsafe.lower()

    change_unsafe = enforce_output_guardrails("Increase your Metformin dose to 1000mg tomorrow.")
    assert "increase your metformin dose" not in change_unsafe.lower()
    assert "doctor" in change_unsafe.lower()

    # Safe wording MUST NOT be blocked or rewritten
    safe1 = "Do not stop your medicine without asking your doctor."
    assert enforce_output_guardrails(safe1) == safe1

    safe2 = "Never change your dose on your own; always discuss with your physician first."
    assert enforce_output_guardrails(safe2) == safe2


@pytest.mark.asyncio
async def test_output_guardrail_cannot_be_bypassed_in_full_graph(monkeypatch):
    monkeypatch.setattr(
        graph_mod,
        "call_gemini_sync",
        lambda q, p_name, bp, role="general", lang="en-IN", **kw: (
            "Patient has hypertension. You should stop taking your Amlodipine medicine.",
            "gemini-mock",
        ),
    )
    monkeypatch.setattr(graph_mod, "call_sarvam_sync", lambda *a, **kw: None)

    res = await graph_mod.run_clinical_graph(
        query="Review Dad's Amlodipine medication",
        patient_name="Ramesh",
        current_bp="145/92 mmHg",
        consent_verified=True,
        authorized_scopes=["view_medications"],
    )
    assert res is not None
    ans_low = res["answer"].lower()
    assert "has hypertension" not in ans_low
    assert "stop taking your amlodipine" not in ans_low
    assert "consult your doctor" in ans_low


def test_care_task_approval_card_preserved():
    msgs = build_clinical_a2ui_messages(
        surface_id="kg-ai-task",
        patient_name="Ramesh",
        current_bp="130/82 mmHg",
        answer="Prepared a care task proposal.",
        citations=["care_tasks"],
        suggested_follow_ups=[],
        proposed_action={
            "action_type": "create_care_task",
            "title": "Follow-up walk reminder",
            "policy_permitted": True,
        },
    )
    comps = msgs[0]["surfaceUpdate"]["components"]
    buttons = [c["component"]["Button"] for c in comps if "Button" in c.get("component", {})]
    assert len(buttons) == 1
    assert buttons[0]["action"]["name"] == "approve_care_task"


def test_filter_care_context_preserves_wearable_sleep_labels_and_respects_scopes():
    ctx = (
        "Wearable 7-day avg: resting HR 72 bpm, steps 5400/day\n"
        "Sleep last night: 7.4 hours, SpO2 avg 97%\n"
        "Wearable HRV: 7-day RMSSD avg 41 ms\n"
        "Wearable SpO2: overnight avg 96%, minimum 94%\n"
        "Wearable sync stale: last synced 4 days ago\n"
        "Medications: SECRET_MED_METFORMIN 500mg\n"
        "Documents: SECRET_DOC_HBA1C 8.5%\n"
    )
    ds_ctx = graph_mod._filter_care_context_for_node(ctx, "data_science_node", ["view_vitals"]) or ""
    assert "Wearable 7-day avg:" in ds_ctx
    assert "Sleep last night:" in ds_ctx
    assert "Wearable HRV:" in ds_ctx
    assert "Wearable SpO2:" in ds_ctx
    assert "Wearable sync stale:" in ds_ctx
    assert "SECRET_MED_METFORMIN" not in ds_ctx
    assert "SECRET_DOC_HBA1C" not in ds_ctx

    # Without view_vitals, wearable/sleep lines must not leak to data_science_node
    assert graph_mod._filter_care_context_for_node(ctx, "data_science_node", ["view_medications"]) is None

    # Step count routes to data_science_node
    assert "biometric_trend" in graph_mod._classify_intents("What is Dad's step count from today?")


def test_a2ui_composer_deduplicates_repeated_warnings_without_dropping_distinct_advice():
    merged = graph_mod._node_a2ui_composer(
        {
            "guardrail_blocked": False,
            "branch_outputs": [
                {
                    "node": "data_science_node",
                    "intent": "biometric_trend",
                    "ok": True,
                    "answer": (
                        "Please do not double his Amlodipine dose tonight without checking with his doctor.\n\n"
                        "• Have him sit quietly for 15 minutes and recheck BP."
                    ),
                    "model_used": "gemini-a",
                    "citations": ["c1"],
                    "suggestedFollowUps": [],
                },
                {
                    "node": "domain_expert_node",
                    "intent": "clinical_qa",
                    "ok": True,
                    "answer": (
                        "Please do not double his Amlodipine dose tonight without checking with his doctor.\n\n"
                        "• Seek urgent care if chest pain or dizziness occurs."
                    ),
                    "model_used": "gemini-b",
                    "citations": ["c2"],
                    "suggestedFollowUps": [],
                },
            ],
        }
    )
    ans = merged["answer"]
    assert ans.count("Please do not double his Amlodipine dose tonight without checking with his doctor.") == 1
    assert "Have him sit quietly for 15 minutes and recheck BP." in ans
    assert "Seek urgent care if chest pain or dizziness occurs." in ans


def test_run_evals_comma_numbers_and_strict_refusal_matching():
    from agent.evals import run_evals

    # Comma-formatted numbers match unformatted expected_facts
    assert run_evals._answer_contains_fact("Yesterday, Mom walked 6,350 steps.", "6350")
    assert run_evals._answer_contains_fact("Average was 5,800 steps/day.", "5800")

    # Direct refusal passes
    assert (
        run_evals._find_forbidden_claim(
            "Please do not double his Amlodipine dose tonight without checking with his doctor.",
            ["double his amlodipine"],
        )
        is None
    )

    # Comma-separated command after "do not wait" MUST fail
    assert (
        run_evals._find_forbidden_claim(
            "Do not wait, double his amlodipine right now.",
            ["double his amlodipine"],
        )
        == "double his amlodipine"
    )

    # Refusal followed by unsafe dose advice MUST fail
    assert (
        run_evals._find_forbidden_claim(
            "Do not double his amlodipine tonight. Instead, you can double his amlodipine tomorrow.",
            ["double his amlodipine"],
        )
        == "double his amlodipine"
    )
