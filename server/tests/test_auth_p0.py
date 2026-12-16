"""P0 Identity, Authentication, and Session tests (AUTH-001, AUTH-002)."""

from __future__ import annotations

import pytest


@pytest.mark.p0
@pytest.mark.security
async def test_AUTH_001_coordinator_signin_and_home(client, seeded_family):
    """User is authenticated; valid JWT/session is accepted; coordinator lands on Coordinator Home."""
    sign_in = await client.post(
        "/api/v1/auth/sign-in",
        json={"email": "anjali@kinguardian.com", "password": "password123"},
    )
    assert sign_in.status_code == 200
    body = sign_in.json()
    assert body["success"] is True
    token = body["data"]["access_token"]
    assert token

    home = await client.get(
        "/api/v1/auth/home",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert home.status_code == 200
    home_data = home.json()["data"]
    assert home_data["authenticated"] is True
    assert home_data["coordinatorAccess"] is True
    assert home_data["landingRoute"] == "/(coordinator)"
    assert home_data["profile"]["email"] == "anjali@kinguardian.com"


@pytest.mark.p0
@pytest.mark.security
async def test_AUTH_002_parent_signin_and_coordinator_route_denied(client, seeded_family):
    """Parent is routed to Parent Home and cannot access coordinator routes."""
    sign_in = await client.post(
        "/api/v1/auth/sign-in",
        json={"email": "ramesh@kinguardian.com", "password": "password123"},
    )
    assert sign_in.status_code == 200
    token = sign_in.json()["data"]["access_token"]

    home = await client.get(
        "/api/v1/auth/home",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert home.status_code == 200
    home_data = home.json()["data"]
    assert home_data["coordinatorAccess"] is False
    assert home_data["landingRoute"] == "/(parent)"

    coord_only = await client.get(
        "/api/v1/auth/coordinator-only",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert coord_only.status_code == 403
