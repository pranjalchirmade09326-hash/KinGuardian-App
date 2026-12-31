"""Explicit LangGraph checkpointer factory (PostgreSQL default, in-memory only when configured)."""

from __future__ import annotations

from contextlib import contextmanager
import os
from typing import Any, Iterator

from langgraph.checkpoint.memory import InMemorySaver


def create_checkpointer() -> Any:
    """Create a checkpointer without falling back silently on missing/failing DATABASE_URL.

    In-memory mode is allowed ONLY when LANGGRAPH_CHECKPOINTER=memory is explicitly set.
    Checkpoint tables must already exist from migrations (never created at request time).
    """
    mode = (os.getenv("LANGGRAPH_CHECKPOINTER") or "postgres").strip().lower()
    if mode == "memory":
        return InMemorySaver()
    if mode != "postgres":
        raise RuntimeError(f"Unsupported LANGGRAPH_CHECKPOINTER mode: {mode}")

    db_url = (os.getenv("DATABASE_URL") or "").strip()
    if not db_url:
        raise RuntimeError(
            "DATABASE_URL is required for PostgreSQL checkpointing. "
            "Set LANGGRAPH_CHECKPOINTER=memory only for explicit in-memory mode."
        )

    from langgraph.checkpoint.postgres import PostgresSaver

    return PostgresSaver.from_conn_string(db_url)


@contextmanager
def open_checkpointer() -> Iterator[Any]:
    """Context manager yielding a ready checkpointer (supports PostgresSaver context manager or direct saver)."""
    saver_or_cm = create_checkpointer()
    if hasattr(saver_or_cm, "__enter__") and hasattr(saver_or_cm, "__exit__"):
        with saver_or_cm as saver:
            yield saver
    else:
        yield saver_or_cm
