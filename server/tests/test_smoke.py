"""Health, DB schema (init.sql), and critical API route smoke tests."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from src.app import create_app
from src.db import pool as pool_mod
from src.db.in_memory_db import InMemoryDb
from src.db.pool import disable_in_memory_fallback, enable_in_memory_fallback


@pytest.fixture(autouse=True)
def _reset_in_memory_db():
    prev_pool = pool_mod._custom_pool
    InMemoryDb.get_instance().reset()
    enable_in_memory_fallback()
    try:
        yield
    finally:
        InMemoryDb.get_instance().reset()
        disable_in_memory_fallback()
        pool_mod.set_pool(prev_pool)


def test_health_and_readiness_endpoints():
    client = TestClient(create_app())

    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"

    ready = client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["status"] == "ready"


def test_init_sql_defines_core_tables():
    init_sql_path = Path(__file__).resolve().parent.parent / "src" / "db" / "init.sql"
    assert init_sql_path.exists()
    sql = init_sql_path.read_text(encoding="utf-8")

    for required_table in (
        "CREATE TABLE IF NOT EXISTS schema_migrations",
        "CREATE TABLE IF NOT EXISTS users",
        "CREATE TABLE IF NOT EXISTS emergency_contacts",
        "CREATE TABLE IF NOT EXISTS alerts",
    ):
        assert required_table in sql


def test_critical_api_routes_smoke():
    client = TestClient(create_app())

    # OpenAPI schema builds cleanly across all mounted routers
    openapi_res = client.get("/openapi.json")
    assert openapi_res.status_code == 200
    paths = openapi_res.json()["paths"]
    assert "/api/v1/auth/sign-in" in paths
    assert "/api/v1/users" in paths
    assert "/api/v1/alerts" in paths

    # Users list & Alerts list
    users_res = client.get("/api/v1/users")
    assert users_res.status_code == 200
    assert users_res.json()["success"] is True

    alerts_res = client.get("/api/v1/alerts")
    assert alerts_res.status_code == 200
    assert alerts_res.json()["success"] is True

    # Protected auth route rejects missing token, accepts valid dev sign-in token
    unauth_res = client.get("/api/v1/auth/home")
    assert unauth_res.status_code == 401

    login_res = client.post(
        "/api/v1/auth/sign-in",
        json={"email": "anjali@kinguardian.com", "password": "password123"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["data"]["access_token"]

    home_res = client.get(
        "/api/v1/auth/home",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert home_res.status_code == 200
    assert home_res.json()["data"]["authenticated"] is True
