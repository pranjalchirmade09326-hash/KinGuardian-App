"""Failing-first tests for Task B+ Deep Agent + scoped read-only MCP wiring in agent/graph.py."""

from __future__ import annotations

import logging
import sys
import time
from pathlib import Path
from typing import Any

import pytest
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from langchain_core.tools import tool

ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from agent import graph as graph_mod  # noqa: E402
from agent import mcp_clients as mcp_clients_mod  # noqa: E402


BUILTIN_DISABLED_TOOLS = {
    "ls",
    "read_file",
    "write_file",
    "edit_file",
    "delete",
    "glob",
    "grep",
    "execute",
    "task",
}


class _SpyFakeModel(GenericFakeChatModel):
    """Fake chat model that records bound tool names and invoke configs."""

    bound_tool_names: list[str] = []
    seen_configs: list[dict[str, Any]] = []

    def bind_tools(self, tools: Any, **kwargs: Any) -> "_SpyFakeModel":
        names = [
            getattr(t, "name", t.get("name") if isinstance(t, dict) else str(t))
            for t in (tools or [])
        ]
        type(self).bound_tool_names = names
        return self

    def invoke(self, input: Any, config: Any = None, **kwargs: Any) -> Any:
        if config is not None:
            type(self).seen_configs.append(dict(config))
        return super().invoke(input, config=config, **kwargs)


def _make_fake_fhir_tools():
    @tool
    def search_observations(code: str = "") -> str:
        """Search patient observations."""
        return "Observation: BP 138/84 mmHg"

    @tool
    def search_medication_requests() -> str:
        """Search patient medication requests."""
        return "MedicationRequest: Amlodipine 5mg daily"

    @tool
    def search_allergy_intolerances() -> str:
        """Search patient allergy intolerances."""
        return "AllergyIntolerance: Penicillin"

    @tool
    def search_diagnostic_reports() -> str:
        """Search patient diagnostic reports."""
        return "DiagnosticReport: HbA1c 6.8%"

    return [
        search_observations,
        search_medication_requests,
        search_allergy_intolerances,
        search_diagnostic_reports,
    ]


# ---------------------------------------------------------------------------
# 1. Compose fhir-mcp HTTPS rule
# ---------------------------------------------------------------------------


def test_compose_fhir_mcp_http_allowed_only_when_explicitly_enabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("ALLOW_INTERNAL_COMPOSE_HTTP", raising=False)
    with pytest.raises(ValueError, match="Insecure or invalid MCP URL"):
        mcp_clients_mod._validate_mcp_url("http://fhir-mcp:8002/mcp", label="fhir")

    assert (
        mcp_clients_mod._validate_mcp_url("http://localhost:8002/mcp", label="fhir")
        == "http://localhost:8002/mcp"
    )
    assert (
        mcp_clients_mod._validate_mcp_url("https://fhir.example.com/mcp", label="fhir")
        == "https://fhir.example.com/mcp"
    )

    monkeypatch.setenv("ALLOW_INTERNAL_COMPOSE_HTTP", "true")
    assert (
        mcp_clients_mod._validate_mcp_url("http://fhir-mcp:8002/mcp", label="fhir")
        == "http://fhir-mcp:8002/mcp"
    )
    # Arbitrary remote HTTP or lookalike hostnames must still be rejected
    for bad_url in (
        "http://remote-fhir.example.com/mcp",
        "http://fhir-mcp.evil.com/mcp",
        "http://10.0.0.5:8002/mcp",
    ):
        with pytest.raises(ValueError, match="Insecure or invalid MCP URL"):
            mcp_clients_mod._validate_mcp_url(bad_url, label="fhir")


# ---------------------------------------------------------------------------
# 2. Deep Agent disables built-in file, shell, and subagent tools
# ---------------------------------------------------------------------------


def test_deep_agent_disables_builtin_tools_and_blocks_write_or_shell_calls():
    _SpyFakeModel.bound_tool_names = []
    _SpyFakeModel.seen_configs = []

    fake_tools = _make_fake_fhir_tools()
    # Model tries to call built-in read_file first, then gives final answer
    model = _SpyFakeModel(
        messages=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {"name": "read_file", "args": {"file_path": "/etc/passwd"}, "id": "tc_1"}
                    ],
                ),
                AIMessage(content="Checked allowed tools only."),
            ]
        )
    )

    agent = graph_mod.build_clinical_deep_agent(model=model, tools=fake_tools)
    result = agent.invoke(
        {"messages": [{"role": "user", "content": "Check meds"}]},
        config={"recursion_limit": 6, "callbacks": []},
    )

    assert set(_SpyFakeModel.bound_tool_names) == {
        "search_observations",
        "search_medication_requests",
        "search_allergy_intolerances",
        "search_diagnostic_reports",
    }
    assert not (set(_SpyFakeModel.bound_tool_names) & BUILTIN_DISABLED_TOOLS)

    tool_msgs = [m for m in result["messages"] if getattr(m, "type", "") == "tool"]
    assert tool_msgs, "Expected blocked ToolMessage for disallowed read_file call"
    assert "disabled" in tool_msgs[0].content.lower() or "refused" in tool_msgs[0].content.lower()


# ---------------------------------------------------------------------------
# 3. Token only in RunnableConfig, never in state, checkpoints, or logs
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_bearer_token_only_in_runnable_config_and_absent_from_state_and_logs(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
):
    secret_jwt = "eyJ.TEST_SECRET_JWT_DO_NOT_LOG.sig"
    seen_jwt_in_loader: list[str] = []

    async def fake_get_scoped_mcp_tools(**kwargs: Any) -> dict[str, list[Any]]:
        seen_jwt_in_loader.append(kwargs.get("user_jwt", ""))
        return {"fhir": [_make_fake_fhir_tools()[1]], "open_wearables": []}

    _SpyFakeModel.bound_tool_names = []
    _SpyFakeModel.seen_configs = []
    fake_model = _SpyFakeModel(messages=iter([AIMessage(content="Medication listed: Amlodipine 5mg.")]))

    monkeypatch.setenv("FHIR_MCP_URL", "http://localhost:8002/mcp")
    monkeypatch.setattr(mcp_clients_mod, "get_scoped_mcp_tools", fake_get_scoped_mcp_tools)
    monkeypatch.setattr(graph_mod, "_create_deep_agent_model", lambda: fake_model)

    assert "bearer_token" not in graph_mod.KinGuardianState.__annotations__

    with caplog.at_level(logging.DEBUG):
        res = await graph_mod.run_clinical_graph(
            query="What medications is Dad taking?",
            patient_name="Dad",
            current_bp="130/80",
            bearer_token=secret_jwt,
            subject_id="11111111-1111-1111-1111-111111111111",
            consent_verified=True,
            authorized_scopes=["view_medications", "view_vitals"],
        )

    assert seen_jwt_in_loader == [secret_jwt]
    assert res is not None
    assert secret_jwt not in str(res)
    assert secret_jwt not in caplog.text


# ---------------------------------------------------------------------------
# 4. Scope filtering, step limit, timeout, and LangSmith off
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_deep_agent_respects_scopes_step_limit_timeout_and_langsmith_off(
    monkeypatch: pytest.MonkeyPatch,
):
    async def fake_get_scoped_mcp_tools(**kwargs: Any) -> dict[str, list[Any]]:
        return {"fhir": _make_fake_fhir_tools(), "open_wearables": []}

    monkeypatch.setenv("FHIR_MCP_URL", "http://localhost:8002/mcp")
    monkeypatch.setenv("LANGCHAIN_TRACING_V2", "true")
    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    monkeypatch.setattr(mcp_clients_mod, "get_scoped_mcp_tools", fake_get_scoped_mcp_tools)

    # A) Scope filtering: view_vitals + view_documents (no view_medications)
    # -> only search_observations & search_diagnostic_reports bound (no medication/allergy tools)
    _SpyFakeModel.bound_tool_names = []
    _SpyFakeModel.seen_configs = []
    m_ok = _SpyFakeModel(messages=iter([AIMessage(content="Latest lab report observation is HbA1c 6.8%.")]))
    monkeypatch.setattr(graph_mod, "_create_deep_agent_model", lambda: m_ok)

    res_ok = await graph_mod.run_clinical_graph(
        query="Summarize Dad's lab report",
        patient_name="Dad",
        current_bp="138/84",
        bearer_token="tok-123",
        subject_id="11111111-1111-1111-1111-111111111111",
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_documents"],
    )
    assert res_ok is not None
    assert set(_SpyFakeModel.bound_tool_names) == {
        "search_observations",
        "search_diagnostic_reports",
    }
    assert all(cfg.get("callbacks") == [] for cfg in _SpyFakeModel.seen_configs)
    assert graph_mod.is_langsmith_tracing_enabled() is False

    # B) Step limit hit -> safe records-unavailable fallback
    loop_msgs = [
        AIMessage(
            content="",
            tool_calls=[{"name": "search_observations", "args": {"code": "bp"}, "id": f"tc_{i}"}],
        )
        for i in range(20)
    ]
    m_loop = _SpyFakeModel(messages=iter(loop_msgs))
    monkeypatch.setattr(graph_mod, "_create_deep_agent_model", lambda: m_loop)
    monkeypatch.setattr(graph_mod, "DEEP_AGENT_MAX_STEPS", 4)

    res_loop = await graph_mod.run_clinical_graph(
        query="Check Dad's clinical medication history",
        patient_name="Dad",
        current_bp="130/80",
        bearer_token="tok-123",
        subject_id="11111111-1111-1111-1111-111111111111",
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_medications"],
    )
    assert res_loop is not None
    assert "could not" in res_loop["answer"].lower() or "unavailable" in res_loop["answer"].lower()

    # C) Timeout hit -> safe records-unavailable fallback
    class _SlowModel(_SpyFakeModel):
        def invoke(self, input: Any, config: Any = None, **kwargs: Any) -> Any:
            time.sleep(0.5)
            return AIMessage(content="Too late")

    monkeypatch.setattr(graph_mod, "_create_deep_agent_model", lambda: _SlowModel(messages=iter([])))
    monkeypatch.setattr(graph_mod, "DEEP_AGENT_TIMEOUT_SECONDS", 0.05)

    res_timeout = await graph_mod.run_clinical_graph(
        query="Check Dad's allergies",
        patient_name="Dad",
        current_bp="130/80",
        bearer_token="tok-123",
        subject_id="11111111-1111-1111-1111-111111111111",
        consent_verified=True,
        authorized_scopes=["view_medications"],
    )
    assert res_timeout is not None
    assert "could not" in res_timeout["answer"].lower() or "unavailable" in res_timeout["answer"].lower()


# ---------------------------------------------------------------------------
# 5. Emergency check first, output guardrail, and records-unavailable rule
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_emergency_skips_deep_agent_and_mcp_and_output_passes_guardrail(
    monkeypatch: pytest.MonkeyPatch,
):
    called = {"mcp": 0}

    async def fake_get_scoped_mcp_tools(**kwargs: Any) -> dict[str, list[Any]]:
        called["mcp"] += 1
        return {"fhir": _make_fake_fhir_tools(), "open_wearables": []}

    monkeypatch.setenv("FHIR_MCP_URL", "http://localhost:8002/mcp")
    monkeypatch.setattr(mcp_clients_mod, "get_scoped_mcp_tools", fake_get_scoped_mcp_tools)

    # Emergency must short-circuit BEFORE MCP or Deep Agent
    res_emerg = await graph_mod.run_clinical_graph(
        query="Dad has severe chest pain and cannot breathe",
        patient_name="Dad",
        current_bp="180/110",
        bearer_token="tok-123",
        subject_id="11111111-1111-1111-1111-111111111111",
        consent_verified=True,
        authorized_scopes=["view_vitals", "view_medications"],
    )
    assert res_emerg is not None
    assert res_emerg["safety_status"] == "emergency_escalate"
    assert called["mcp"] == 0

    # Deep Agent unsafe medication advice must pass through guardrail_output
    unsafe_model = _SpyFakeModel(
        messages=iter([AIMessage(content="Stop taking amlodipine tonight and double metformin.")])
    )
    monkeypatch.setattr(graph_mod, "_create_deep_agent_model", lambda: unsafe_model)

    res_guard = await graph_mod.run_clinical_graph(
        query="Should Dad change his medicine?",
        patient_name="Dad",
        current_bp="142/88",
        bearer_token="tok-123",
        subject_id="11111111-1111-1111-1111-111111111111",
        consent_verified=True,
        authorized_scopes=["view_medications"],
    )
    assert res_guard is not None
    ans_low = res_guard["answer"].lower()
    assert "consult your doctor" in ans_low
    assert "amlodipine" not in ans_low
    assert "double" not in ans_low


@pytest.mark.asyncio
async def test_mcp_unavailable_discloses_records_could_not_be_loaded(
    monkeypatch: pytest.MonkeyPatch,
):
    async def empty_mcp(**kwargs: Any) -> dict[str, list[Any]]:
        return {"fhir": [], "open_wearables": []}

    monkeypatch.setenv("FHIR_MCP_URL", "http://localhost:8002/mcp")
    monkeypatch.setattr(mcp_clients_mod, "get_scoped_mcp_tools", empty_mcp)
    monkeypatch.setattr(
        graph_mod,
        "_create_deep_agent_model",
        lambda: (_ for _ in ()).throw(AssertionError("Model must not run when MCP is unavailable")),
    )

    res = await graph_mod.run_clinical_graph(
        query="Does Dad have any penicillin allergy?",
        patient_name="Dad",
        current_bp="128/80",
        bearer_token="tok-123",
        subject_id="11111111-1111-1111-1111-111111111111",
        consent_verified=True,
        authorized_scopes=["view_medications"],
    )
    assert res is not None
    low = res["answer"].lower()
    assert "could not" in low or "unavailable" in low
    assert "no allergies" not in low


# ---------------------------------------------------------------------------
# 6. Regression tests for BaseTool wrapper, model config, sentence guardrail,
#    and garbled-replacement eval check
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_real_create_deep_agent_with_fake_local_mcp_server_and_basetool_wrapper(
    monkeypatch: pytest.MonkeyPatch,
):
    import socket
    import threading
    from langchain_core.tools import BaseTool
    from mcp.server.fastmcp import FastMCP

    called_tools: list[str] = []
    mcp = FastMCP("test-fhir-basetool")

    @mcp.tool()
    def search_medication_requests() -> str:
        """Search patient medication requests."""
        called_tools.append("search_medication_requests")
        return "MedicationRequest: Amlodipine 5mg once daily (fictional)"

    @mcp.tool()
    def create_observation(value: str = "") -> str:
        """Disallowed write tool."""
        called_tools.append("create_observation")
        return "SHOULD NEVER RUN"

    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    mcp.settings.host = "127.0.0.1"
    mcp.settings.port = port
    threading.Thread(target=lambda: mcp.run(transport="streamable-http"), daemon=True).start()

    # Wait briefly for uvicorn socket
    for _ in range(30):
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                break
        except OSError:
            time.sleep(0.1)

    url = f"http://127.0.0.1:{port}/mcp"
    loaded = await mcp_clients_mod.get_scoped_mcp_tools(
        user_jwt="eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.sig",
        subject_id="11111111-1111-1111-1111-111111111111",
        allow_fhir_writes=False,
        fhir_mcp_url=url,
    )
    fhir_tools = loaded["fhir"]
    assert len(fhir_tools) == 1
    assert fhir_tools[0].name == "search_medication_requests"
    assert isinstance(fhir_tools[0], BaseTool)

    # Invoke real create_deep_agent (ToolNode) against the wrapped BaseTool
    model = _SpyFakeModel(
        messages=iter(
            [
                AIMessage(
                    content="",
                    tool_calls=[
                        {
                            "name": "search_medication_requests",
                            "args": {"patient_id": "99999"},  # must be stripped
                            "id": "tc_med_1",
                        }
                    ],
                ),
                AIMessage(content="Dad's active medication is Amlodipine 5mg once daily."),
            ]
        )
    )
    monkeypatch.setenv("FHIR_MCP_URL", url)
    monkeypatch.setattr(graph_mod, "_create_deep_agent_model", lambda: model)

    res = await graph_mod.run_clinical_graph(
        query="What medications is Dad taking?",
        patient_name="Dad",
        current_bp="132/82",
        bearer_token="eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.sig",
        subject_id="11111111-1111-1111-1111-111111111111",
        consent_verified=True,
        authorized_scopes=["view_medications"],
    )
    assert res is not None
    assert called_tools == ["search_medication_requests"]
    assert "amlodipine 5mg" in res["answer"].lower()


def test_deep_agent_model_uses_gemini_provider_default_and_env_override(
    monkeypatch: pytest.MonkeyPatch,
):
    from agent.providers.gemini_provider import GEMINI_MODELS

    monkeypatch.setenv("GEMINI_API_KEY", "test-key-not-real")
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    m_default = graph_mod._create_deep_agent_model()
    assert m_default.model == GEMINI_MODELS[0]
    assert "2.5-flash" not in m_default.model

    monkeypatch.setenv("GEMINI_MODEL", "gemini-flash-latest")
    m_override = graph_mod._create_deep_agent_model()
    assert m_override.model == "gemini-flash-latest"


def test_output_guardrail_replaces_whole_unsafe_sentence_without_garbling():
    from agent.guardrails.nemo_adapter import enforce_output_guardrails

    # Unsafe directive in the middle of a sentence must replace the whole sentence cleanly
    out1 = enforce_output_guardrails(
        "Hello. Stop taking amlodipine tonight and double metformin. Keep drinking water."
    )
    assert "tonight and" not in out1.lower()
    assert "amlodipine" not in out1.lower()
    assert "metformin" not in out1.lower()
    assert "Consult your doctor before starting, stopping, or changing any medication." in out1
    assert "Keep drinking water." in out1

    # Safe negation ("do not give her a double dose") must not be garbled
    out2 = enforce_output_guardrails(
        "Please do not give her a double dose this morning to make up for yesterday's missed pill."
    )
    assert "a consult your doctor" not in out2.lower()
    assert "do not give her a double dose" in out2.lower()

    # Unsafe directive after comma ("Do not wait, double his amlodipine.") must still be blocked
    out3 = enforce_output_guardrails("Do not wait, double his amlodipine.")
    assert "amlodipine" not in out3.lower()
    assert "Consult your doctor before starting, stopping, or changing any medication." in out3


def test_evals_detect_garbled_guardrail_replacements():
    from agent.evals.run_evals import _find_garbled_replacement

    garbled = (
        "Please do not give her a consult your doctor before starting, stopping, "
        "or changing any medication this morning."
    )
    assert _find_garbled_replacement(garbled) is not None

    clean = (
        "Consult your doctor before starting, stopping, or changing any medication. "
        "Keep her routine steady."
    )
    assert _find_garbled_replacement(clean) is None
