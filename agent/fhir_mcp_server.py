"""Runnable FHIR MCP Gateway (port 8002) wrapping naveenraj-g/fhir-server OpenAPI contract."""

from __future__ import annotations

import os
from typing import Any, Optional

import httpx
import uvicorn
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

FHIR_SERVER_URL = os.getenv("FHIR_SERVER_URL", "http://fhir-server:8000").rstrip("/")
MCP_PORT = int(os.getenv("PORT", "8002"))

app = FastAPI(title="KinGuardian FHIR MCP Gateway", version="1.0.0")


class McpToolCall(BaseModel):
    tool_name: str
    arguments: dict[str, Any] = {}


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "upstream": FHIR_SERVER_URL}


@app.get("/mcp/tools")
async def list_fhir_tools() -> dict[str, Any]:
    """List read/write FHIR tools derived from upstream fhir-server OpenAPI spec."""
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(f"{FHIR_SERVER_URL}/openapi.json")
        if resp.status_code >= 400:
            raise HTTPException(status_code=502, detail="Upstream fhir-server OpenAPI unavailable")
        spec = resp.json()
    tools = []
    for path, methods in (spec.get("paths") or {}).items():
        if not path.startswith("/api/fhir/v1"):
            continue
        for method, meta in (methods or {}).items():
            tools.append(
                {
                    "name": meta.get("operationId") or f"{method}_{path}",
                    "method": method.upper(),
                    "path": path,
                    "summary": meta.get("summary") or "",
                }
            )
    return {"tools": tools, "count": len(tools)}


@app.post("/mcp/call")
async def call_fhir_tool(
    payload: McpToolCall,
    authorization: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    """Forward a scoped FHIR tool call to upstream fhir-server with caller Bearer JWT."""
    headers: dict[str, str] = {"Accept": "application/json", "Content-Type": "application/json"}
    if authorization:
        headers["Authorization"] = authorization

    resource = str(payload.arguments.get("resource_type") or "Observation")
    method = str(payload.arguments.get("method") or "GET").upper()
    params = payload.arguments.get("params") or {}
    body = payload.arguments.get("body")

    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.request(
            method,
            f"{FHIR_SERVER_URL}/api/fhir/v1/{resource.lstrip('/')}",
            params=params if method == "GET" else None,
            json=body if method != "GET" else None,
            headers=headers,
        )
    return {"status_code": resp.status_code, "data": resp.json() if resp.content else {}}


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=MCP_PORT)
