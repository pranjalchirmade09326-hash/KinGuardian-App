"""End-to-end API lifecycle tests covering Users, Contacts, Alerts, and Auth."""

from __future__ import annotations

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


def test_full_care_and_alert_e2e_lifecycle():
    client = TestClient(create_app())

    # 1. Health & readiness
    assert client.get("/health").status_code == 200
    assert client.get("/health/ready").status_code == 200

    # 2. Create parent user -> fetch -> update
    user_res = client.post(
        "/api/v1/users",
        json={
            "name": "Kamala Devi",
            "email": "kamala.e2e@example.com",
            "phone": "+919876543211",
            "role": "parent",
            "city": "Pune",
            "country": "India",
        },
    )
    assert user_res.status_code == 201
    user = user_res.json()["data"]
    user_id = user["id"]

    get_user = client.get(f"/api/v1/users/{user_id}")
    assert get_user.status_code == 200
    assert get_user.json()["data"]["email"] == "kamala.e2e@example.com"

    upd_user = client.patch(f"/api/v1/users/{user_id}", json={"city": "Bengaluru"})
    assert upd_user.status_code == 200
    assert upd_user.json()["data"]["city"] == "Bengaluru"

    # 3. Add emergency contact -> list -> update
    contact_res = client.post(
        f"/api/v1/users/{user_id}/contacts",
        json={
            "name": "Vikram Rao",
            "relationship": "Son",
            "phone": "+447700900123",
            "email": "vikram@example.com",
            "is_primary": True,
            "priority": 1,
        },
    )
    assert contact_res.status_code == 201
    contact_id = contact_res.json()["data"]["id"]

    list_contacts = client.get(f"/api/v1/users/{user_id}/contacts")
    assert list_contacts.status_code == 200
    assert any(c["id"] == contact_id for c in list_contacts.json()["data"])

    upd_contact = client.patch(
        f"/api/v1/contacts/{contact_id}",
        json={"relationship": "Primary Caregiver"},
    )
    assert upd_contact.status_code == 200
    assert upd_contact.json()["data"]["relationship"] == "Primary Caregiver"

    # 4. Trigger SOS alert -> acknowledge -> resolve
    alert_res = client.post(
        "/api/v1/alerts",
        json={
            "userId": user_id,
            "type": "sos",
            "severity": "critical",
            "location_name": "Living Room",
            "description": "SOS button pressed",
        },
    )
    assert alert_res.status_code == 201
    alert = alert_res.json()["data"]
    alert_id = alert["id"]
    assert alert["status"] == "triggered"

    ack_res = client.patch(
        f"/api/v1/alerts/{alert_id}/acknowledge",
        json={"acknowledged_by": "Anjali Sharma"},
    )
    assert ack_res.status_code == 200
    assert ack_res.json()["data"]["status"] == "acknowledged"

    resolve_res = client.patch(
        f"/api/v1/alerts/{alert_id}/resolve",
        json={"resolution_notes": "Spoke with parent on phone, false alarm."},
    )
    assert resolve_res.status_code == 200
    assert resolve_res.json()["data"]["status"] == "resolved"

    # 5. Auth session lifecycle: sign-in -> protected home -> revoke -> 401
    login_res = client.post(
        "/api/v1/auth/sign-in",
        json={"email": "anjali@kinguardian.com", "password": "password123"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["data"]["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    home_res = client.get("/api/v1/auth/home", headers=headers)
    assert home_res.status_code == 200
    assert home_res.json()["data"]["authenticated"] is True

    revoke_res = client.post("/api/v1/auth/revoke", headers=headers)
    assert revoke_res.status_code == 200

    after_revoke = client.get("/api/v1/auth/home", headers=headers)
    assert after_revoke.status_code == 401
