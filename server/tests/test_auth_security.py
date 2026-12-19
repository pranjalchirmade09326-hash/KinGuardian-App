"""Unit tests for authentication security hardening."""

from __future__ import annotations

import os
from dataclasses import replace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from src.app import create_app
from src.db.in_memory_db import QueryResult
from src.routes import auth as auth_module


class _FakeAuthStore:
    def __init__(self) -> None:
        self.users: dict[str, dict] = {}
        self.credentials: dict[str, dict] = {}
        self.session_versions: dict[str, int] = {}

    async def query(self, sql: str, params: list | None = None) -> QueryResult:
        params = list(params or [])
        norm = " ".join(sql.split())

        if norm.startswith("SELECT id FROM users WHERE LOWER(email)"):
            email = params[0].lower()
            row = self.users.get(email)
            return QueryResult(rows=[{"id": row["id"]}] if row else [], row_count=1 if row else 0)

        if norm.startswith("SELECT * FROM users WHERE LOWER(email)"):
            email = params[0].lower()
            row = self.users.get(email)
            return QueryResult(rows=[row] if row else [], row_count=1 if row else 0)

        if norm.startswith("INSERT INTO users"):
            name, email, role, city, country, phone = params
            row = {
                "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                "name": name,
                "email": email.lower(),
                "role": role,
                "city": city,
                "country": country,
                "phone": phone,
            }
            self.users[email.lower()] = row
            return QueryResult(rows=[row], row_count=1)

        if norm.startswith("SELECT email FROM auth_credentials WHERE LOWER(email)"):
            email = params[0].lower()
            row = self.credentials.get(email)
            return QueryResult(
                rows=[{"email": row["email"]}] if row else [],
                row_count=1 if row else 0,
            )

        if norm.startswith("SELECT password_hash FROM auth_credentials WHERE LOWER(email)"):
            email = params[0].lower()
            row = self.credentials.get(email)
            return QueryResult(
                rows=[{"password_hash": row["password_hash"]}] if row else [],
                row_count=1 if row else 0,
            )

        if norm.startswith("INSERT INTO auth_credentials"):
            email, user_id, pw_hash = params
            if email.lower() not in self.credentials:
                self.credentials[email.lower()] = {
                    "email": email.lower(),
                    "user_id": user_id,
                    "password_hash": pw_hash,
                }
            return QueryResult(rows=[], row_count=1)

        if norm.startswith("UPDATE auth_credentials SET password_hash"):
            pw_hash, email = params
            if email.lower() in self.credentials:
                self.credentials[email.lower()]["password_hash"] = pw_hash
            return QueryResult(rows=[], row_count=1)

        if norm.startswith("SELECT version FROM auth_session_versions"):
            uid = params[0]
            v = self.session_versions.get(uid)
            return QueryResult(rows=[{"version": v}] if v else [], row_count=1 if v else 0)

        return QueryResult(rows=[], row_count=0)


def test_password_hashing_uses_unique_salts_and_verifies():
    h1 = auth_module._hash_password("Str0ng!Pass")
    h2 = auth_module._hash_password("Str0ng!Pass")
    assert h1.startswith("pbkdf2_sha256$")
    assert h1 != h2
    assert len(h1) <= 128

    ok, needs_rehash = auth_module._verify_password("Str0ng!Pass", h1)
    assert ok is True
    assert needs_rehash is False

    bad, _ = auth_module._verify_password("WrongPass", h1)
    assert bad is False


def test_sign_up_duplicate_email_returns_409_and_sign_in_enforces_credentials():
    store = _FakeAuthStore()
    client = TestClient(create_app())

    with patch.object(auth_module, "query", side_effect=store.query):
        payload = {
            "name": "Meera Nair",
            "email": "meera@example.com",
            "password": "Str0ng!Password1",
            "role": "coordinator",
            "phone": "+919876543210",
        }
        res1 = client.post("/api/v1/auth/sign-up", json=payload)
        assert res1.status_code == 201
        assert res1.json()["data"]["access_token"]

        # Duplicate sign-up must NOT overwrite existing user's password
        res2 = client.post(
            "/api/v1/auth/sign-up", json={**payload, "password": "Hacked!Password1"}
        )
        assert res2.status_code == 409
        assert res2.json()["error"]["code"] == "EMAIL_ALREADY_EXISTS"

        # Original password works
        res_ok = client.post(
            "/api/v1/auth/sign-in",
            json={"email": "meera@example.com", "password": "Str0ng!Password1"},
        )
        assert res_ok.status_code == 200

        # Wrong / hijacked password fails
        res_bad = client.post(
            "/api/v1/auth/sign-in",
            json={"email": "meera@example.com", "password": "Hacked!Password1"},
        )
        assert res_bad.status_code == 401


def test_sign_in_rejects_user_without_credentials_row():
    store = _FakeAuthStore()
    store.users["nocreds@example.com"] = {
        "id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "name": "No Creds",
        "email": "nocreds@example.com",
        "role": "coordinator",
    }
    client = TestClient(create_app())

    with patch.object(auth_module, "query", side_effect=store.query):
        res = client.post(
            "/api/v1/auth/sign-in",
            json={"email": "nocreds@example.com", "password": "anything"},
        )
        assert res.status_code == 401


def test_production_requires_strong_jwt_secret():
    prod_config = replace(auth_module.config, node_env="production")
    with patch.object(auth_module, "config", prod_config):
        with patch.dict(os.environ, {"AUTH_JWT_SECRET": ""}, clear=False):
            with pytest.raises(RuntimeError):
                auth_module._load_jwt_secret()

        with patch.dict(os.environ, {"AUTH_JWT_SECRET": "short"}, clear=False):
            with pytest.raises(RuntimeError):
                auth_module._load_jwt_secret()

        strong = "a" * 32
        with patch.dict(os.environ, {"AUTH_JWT_SECRET": strong}, clear=False):
            assert auth_module._load_jwt_secret() == strong.encode("utf-8")
