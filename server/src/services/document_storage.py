"""Replaceable private document storage backend (local FileNest substitution for Task C)."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Protocol
import uuid

_MIME_TO_EXT = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/jpeg": "jpg",
}


class DocumentStorageBackend(Protocol):
    """Storage abstraction so FileNest or object storage can replace local disk cleanly."""

    def put_bytes(
        self,
        *,
        family_id: str,
        subject_id: str,
        mime_type: str,
        data: bytes,
    ) -> str: ...

    def get_bytes(self, storage_key: str) -> bytes: ...

    def delete(self, storage_key: str) -> None: ...


class LocalDocumentStorage:
    """Private filesystem storage confined inside base_dir with zero public HTTP exposure."""

    def __init__(self, base_dir: Path) -> None:
        self._base_dir = base_dir.resolve()
        self._base_dir.mkdir(parents=True, exist_ok=True)

    def _resolve_key(self, storage_key: str) -> Path:
        candidate = (self._base_dir / storage_key).resolve()
        if not candidate.is_relative_to(self._base_dir):
            raise ValueError("Invalid document storage key path traversal attempt.")
        return candidate

    def put_bytes(
        self,
        *,
        family_id: str,
        subject_id: str,
        mime_type: str,
        data: bytes,
    ) -> str:
        ext = _MIME_TO_EXT.get(mime_type, "bin")
        fam_safe = str(uuid.UUID(family_id))
        subj_safe = str(uuid.UUID(subject_id))
        doc_id = str(uuid.uuid4())
        key = f"{fam_safe}/{subj_safe}/{doc_id}.{ext}"
        dest = self._resolve_key(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return key

    def get_bytes(self, storage_key: str) -> bytes:
        target = self._resolve_key(storage_key)
        return target.read_bytes()

    def delete(self, storage_key: str) -> None:
        target = self._resolve_key(storage_key)
        if target.exists():
            target.unlink()


_STORAGE_BACKEND: DocumentStorageBackend | None = None


def set_document_storage(backend: DocumentStorageBackend | None) -> None:
    """Override the active document storage backend (useful for tests or future FileNest adapter)."""
    global _STORAGE_BACKEND
    _STORAGE_BACKEND = backend


def get_document_storage() -> DocumentStorageBackend:
    """Return configured document storage backend, lazily initializing default local private vault."""
    global _STORAGE_BACKEND
    if _STORAGE_BACKEND is None:
        default_root = Path(__file__).resolve().parents[2] / "local_vault"
        raw_dir = (os.getenv("DOCUMENT_STORAGE_DIR") or "").strip()
        base = Path(raw_dir) if raw_dir else default_root
        _STORAGE_BACKEND = LocalDocumentStorage(base)
    return _STORAGE_BACKEND
