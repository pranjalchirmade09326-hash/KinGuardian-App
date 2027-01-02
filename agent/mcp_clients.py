"""Hardened MCP client loader enforcing exact tool allowlists and request scoping."""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Any, Iterable
from urllib.parse import urlparse

import httpx
from langchain_core.tools import BaseTool
from pydantic import PrivateAttr

logger = logging.getLogger("kinguardian.agent.mcp")

WRITE_PREFIXES: tuple[str, ...] = ("create_", "post_", "update_", "put_", "patch_", "delete_")

ALLOWED_FHIR_TOOLS: frozenset[str] = frozenset(
    {
        "search_observations",
        "search_medication_requests",
        "search_allergy_intolerances",
        "search_diagnostic_reports",
    }
)
ALLOWED_OW_TOOLS: frozenset[str] = frozenset()

_FORBIDDEN_MODEL_ARG_KEYS: frozenset[str] = frozenset(
    {
        "patient",
        "patient_id",
        "subject",
        "subject_id",
        "org_id",
        "activeOrganizationId",
        "_include",
        "_revinclude",
    }
)


_COMPOSE_INTERNAL_HOSTS = frozenset({"fhir-mcp", "open-wearables"})


def _validate_mcp_url(raw_url: str, *, label: str) -> str:
    """Require HTTPS except for localhost loopback or explicitly opted-in Compose services."""
    parsed = urlparse(raw_url.strip())
    host = (parsed.hostname or "").lower()
    if parsed.scheme == "https" and host:
        return raw_url.strip()
    if parsed.scheme == "http" and host in {"localhost", "127.0.0.1", "::1"}:
        return raw_url.strip()
    allow_compose = os.getenv("ALLOW_INTERNAL_COMPOSE_HTTP", "").strip().lower() in {
        "1",
        "true",
        "yes",
    }
    if parsed.scheme == "http" and allow_compose and host in _COMPOSE_INTERNAL_HOSTS:
        return raw_url.strip()
    raise ValueError(f"Insecure or invalid MCP URL for {label}")


def _no_redirect_httpx_factory(
    headers: dict[str, str] | None = None,
    timeout: httpx.Timeout | None = None,
    auth: httpx.Auth | None = None,
) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        headers=headers,
        timeout=timeout or httpx.Timeout(8.0),
        auth=auth,
        follow_redirects=False,
    )


def _is_tool_allowed(tool_name: str, server_name: str | None = None) -> bool:
    if not tool_name:
        return False
    if tool_name.lower().startswith(WRITE_PREFIXES):
        return False
    if server_name == "open_wearables":
        return tool_name in ALLOWED_OW_TOOLS
    return tool_name in ALLOWED_FHIR_TOOLS


def _sanitize_call_args(args: dict[str, Any] | None) -> dict[str, Any]:
    return {
        k: v
        for k, v in (args or {}).items()
        if k not in _FORBIDDEN_MODEL_ARG_KEYS
    }


class _ScopedMcpToolWrapper(BaseTool):
    """Proper BaseTool wrapper enforcing exact allowlist, arg stripping, and safe failures."""

    name: str
    description: str = "Scoped read-only FHIR MCP tool"
    args_schema: Any = None
    _inner: Any = PrivateAttr()

    def __init__(self, inner: Any, **kwargs: Any) -> None:
        raw_name = str(getattr(inner, "name", "") or kwargs.pop("name", "") or "unknown_mcp_tool")
        raw_desc = str(
            getattr(inner, "description", "") or kwargs.pop("description", "") or "Scoped read-only FHIR MCP tool"
        )
        raw_meta = getattr(inner, "metadata", None) or kwargs.pop("metadata", None) or {}
        raw_schema = getattr(inner, "args_schema", None)
        super().__init__(
            name=raw_name,
            description=raw_desc,
            metadata=dict(raw_meta) if isinstance(raw_meta, dict) else {},
            args_schema=raw_schema,
            **kwargs,
        )
        self._inner = inner

    def _run(self, **kwargs: Any) -> Any:
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            return asyncio.run(self._arun(**kwargs))
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=1) as pool:
            return pool.submit(asyncio.run, self._arun(**kwargs)).result()

    async def _arun(self, **kwargs: Any) -> Any:
        server_name = (self.metadata or {}).get("server")
        if not _is_tool_allowed(self.name, server_name):
            logger.warning("Refused disallowed MCP tool invocation")
            return "Tool refused: requested MCP tool is not allowlisted."

        safe_args = _sanitize_call_args(kwargs)
        try:
            coroutine = getattr(self._inner, "coroutine", None)
            inner_ainvoke = getattr(self._inner, "ainvoke", None)
            if callable(inner_ainvoke):
                return await inner_ainvoke(safe_args)
            if callable(coroutine):
                return await coroutine(**safe_args)
            raise RuntimeError("Invalid MCP tool handler")
        except Exception as exc:
            logger.warning("FHIR MCP tool call failed (%s)", type(exc).__name__)
            return "FHIR records unavailable."


def wrap_scoped_mcp_tool(tool: Any) -> _ScopedMcpToolWrapper:
    return _ScopedMcpToolWrapper(tool)


async def _scoped_tool_interceptor(request: Any, handler: Any) -> Any:
    """langchain-mcp-adapters ToolCallInterceptor enforcing call-time allowlist & arg strip."""
    if not _is_tool_allowed(str(getattr(request, "name", "") or ""), getattr(request, "server_name", None)):
        raise ValueError("Refused disallowed MCP tool.")
    clean_args = _sanitize_call_args(getattr(request, "args", None))
    return await handler(request.override(args=clean_args))


def filter_mcp_tools(
    tools: Iterable[Any],
    *,
    allow_fhir_writes: bool = False,
) -> dict[str, list[Any]]:
    """Filter MCP tools using exact allowlists only (FHIR reads only, OW empty)."""
    _ = allow_fhir_writes  # Write tools remain strictly disabled.
    fhir_tools: list[Any] = []

    for tool in tools:
        name = str(getattr(tool, "name", "") or "")
        meta = getattr(tool, "metadata", None) or {}
        server_name = meta.get("server")
        if _is_tool_allowed(name, server_name) and server_name != "open_wearables":
            fhir_tools.append(tool)

    return {"fhir": fhir_tools, "open_wearables": []}


async def get_scoped_mcp_tools(
    *,
    user_jwt: str,
    subject_id: str | None = None,
    allow_fhir_writes: bool = False,
    fhir_mcp_url: str | None = None,
    ow_mcp_url: str | None = None,
) -> dict[str, list[Any]]:
    """Connect to configured Streamable-HTTP MCP server with strict auth and allowlists."""
    _ = allow_fhir_writes, ow_mcp_url  # Writes disabled; Open-Wearables allowlist is empty.

    raw_jwt = (user_jwt or "").strip()
    if not raw_jwt or len(raw_jwt.split(".")) != 3:
        return {"fhir": [], "open_wearables": []}

    raw_fhir_url = (fhir_mcp_url or os.getenv("FHIR_MCP_URL") or "").strip()
    if not raw_fhir_url:
        return {"fhir": [], "open_wearables": []}

    try:
        validated_url = _validate_mcp_url(raw_fhir_url, label="fhir")
        from langchain_mcp_adapters.client import MultiServerMCPClient  # type: ignore

        headers: dict[str, str] = {
            "Authorization": f"Bearer {raw_jwt}",
            "Accept": "application/json",
        }
        if subject_id and subject_id.strip():
            headers["X-Subject-Id"] = subject_id.strip()

        servers: dict[str, Any] = {
            "fhir": {
                "transport": "streamable_http",
                "url": validated_url,
                "headers": headers,
                "httpx_client_factory": _no_redirect_httpx_factory,
            }
        }
        client = MultiServerMCPClient(
            servers,
            tool_interceptors=[_scoped_tool_interceptor],
        )
        all_tools = await client.get_tools()
        filtered = filter_mcp_tools(all_tools, allow_fhir_writes=False)
        return {
            "fhir": [wrap_scoped_mcp_tool(t) for t in filtered["fhir"]],
            "open_wearables": [],
        }
    except Exception as exc:
        logger.warning("FHIR MCP client unavailable (%s)", type(exc).__name__)
        return {"fhir": [], "open_wearables": []}
