"""Integration gateway for the-momentum/open-wearables and kestra-io/kestra pipelines."""

from __future__ import annotations

import logging
import os
from typing import Any, Optional

import httpx

logger = logging.getLogger("kinguardian.pipelines")


def get_open_wearables_url() -> str:
    return (os.getenv("OPEN_WEARABLES_URL") or "").strip().rstrip("/")


def get_kestra_url() -> str:
    return (os.getenv("KESTRA_URL") or "").strip().rstrip("/")


async def fetch_open_wearables_daily_summary(
    external_user_id: str,
) -> Optional[dict[str, Any]]:
    """Fetch normalized daily wearable summary from the-momentum/open-wearables."""
    base_url = get_open_wearables_url()
    if not base_url:
        return None

    api_key = (os.getenv("OPEN_WEARABLES_API_KEY") or "").strip()
    headers: dict[str, str] = {"Accept": "application/json"}
    if api_key:
        headers["X-Open-Wearables-Key"] = api_key
        headers["Authorization"] = f"Bearer {api_key}"

    url = f"{base_url}/api/v1/users/{external_user_id}/summaries/daily"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(url, headers=headers)
        if resp.status_code < 400:
            data = resp.json()
            if isinstance(data, dict):
                return data
    except Exception as exc:
        logger.warning("Open Wearables unreachable (%s): %s", url, exc)
    return None


async def trigger_kestra_webhook(
    flow_id: str,
    payload: dict[str, Any],
    namespace: str = "kinguardian.pipelines",
) -> Optional[dict[str, Any]]:
    """Trigger a Kestra workflow execution via webhook trigger."""
    base_url = get_kestra_url()
    if not base_url:
        return None

    webhook_key = (os.getenv("KESTRA_WEBHOOK_KEY") or "kinguardian-pipeline-key").strip()
    url = f"{base_url}/api/v1/executions/webhook/{namespace}/{flow_id}/{webhook_key}"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(url, json=payload)
        if resp.status_code < 400:
            body = resp.json() if resp.content else {"triggered": True}
            if isinstance(body, dict):
                return body
            return {"triggered": True, "result": body}
    except Exception as exc:
        logger.warning("Kestra webhook unreachable (%s): %s", url, exc)
    return None
