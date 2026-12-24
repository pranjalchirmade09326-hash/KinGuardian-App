"""Dual-MCP client loader (fhir-mcp + open-wearables MCP) with per-request JWT forwarding."""

from __future__ import annotations

import logging
import os
from typing import Any, Iterable

logger = logging.getLogger("kinguardian.agent.mcp")

WRITE_PREFIXES = ("create_", "post_", "update_", "put_", "patch_", "delete_")


def filter_mcp_tools(
    tools: Iterable[Any],
    *,
    allow_fhir_writes: bool = False,
) -> dict[str, list[Any]]:
    """Split MCP tools into fhir and open_wearables buckets, enforcing read-only by default."""
    fhir_tools: list[Any] = []
    ow_tools: list[Any] = []

    for tool in tools:
        name = str(getattr(tool, "name", "") or "")
        meta = getattr(tool, "metadata", None) or {}
        is_fhir = name.lower().startswith("fhir") or meta.get("server") == "fhir"
        if is_fhir:
            if not allow_fhir_writes and name.lower().startswith(WRITE_PREFIXES):
                continue
            fhir_tools.append(tool)
        else:
            ow_tools.append(tool)

    return {"fhir": fhir_tools, "open_wearables": ow_tools}


async def get_scoped_mcp_tools(
    *,
    user_jwt: str,
    allow_fhir_writes: bool = False,
    fhir_mcp_url: str | None = None,
    ow_mcp_url: str | None = None,
) -> dict[str, list[Any]]:
    """Connect to Streamable-HTTP MCP servers with per-request Bearer JWT forwarding."""
    fhir_url = (fhir_mcp_url or os.getenv("FHIR_MCP_URL") or "").strip()
    ow_url = (ow_mcp_url or os.getenv("OW_MCP_URL") or "").strip()
    if not fhir_url and not ow_url:
        return {"fhir": [], "open_wearables": []}

    try:
        from langchain_mcp_adapters.client import MultiServerMCPClient  # type: ignore

        servers: dict[str, dict[str, Any]] = {}
        if fhir_url:
            servers["fhir"] = {
                "transport": "streamable_http",
                "url": fhir_url,
                "headers": {
                    "Authorization": f"Bearer {user_jwt}",
                    "Accept": "application/json",
                },
            }
        if ow_url:
            servers["open_wearables"] = {
                "transport": "streamable_http",
                "url": ow_url,
                "headers": {"Authorization": f"Bearer {user_jwt}"},
            }

        client = MultiServerMCPClient(servers)
        all_tools = await client.get_tools()
        return filter_mcp_tools(all_tools, allow_fhir_writes=allow_fhir_writes)
    except Exception as exc:
        logger.debug("MCP servers unavailable (%s), continuing with local providers", exc)
        return {"fhir": [], "open_wearables": []}
