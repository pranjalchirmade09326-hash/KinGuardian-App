"""P0 Coordinator Home & Parent Mobile Experience tests (COORD-003, PARENT-005)."""

from __future__ import annotations

import pytest


@pytest.mark.p0
async def test_COORD_003_guardian_moment_prominent_and_cited(
    client, db, seeded_family, make_token
):
    """Guardian Moment is prominent and actionable; summary cites underlying data."""
    dad_id = seeded_family["dad_subject_id"]
    fam_id = seeded_family["family_a_id"]
    anjali_tok = make_token("anjali")

    insight_resp = await client.post(
        f"/api/v1/subjects/{dad_id}/insights",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={
            "insight_type": "guardian_moment",
            "title": "Dad's walking dropped 35% this week",
            "summary": "Wearable step count averaged 1,900 vs 30-day baseline of 3,100 steps.",
            "severity": "medium",
            "evidence": {
                "source": "Google Fit (Health Connect)",
                "baseline_30d_steps": 3100,
                "current_steps": 1900,
            },
        },
    )
    assert insight_resp.status_code == 201

    home_resp = await client.get(
        f"/api/v1/families/{fam_id}/home",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )
    assert home_resp.status_code == 200
    data = home_resp.json()["data"]
    gm = data["guardian_moment"]
    assert gm is not None
    assert gm["insight_type"] == "guardian_moment"
    assert "35%" in gm["title"]
    assert gm["evidence"]["source"] == "Google Fit (Health Connect)"
    assert gm["evidence"]["baseline_30d_steps"] == 3100
    assert data["attention_state"] == "attention_required"


@pytest.mark.p0
@pytest.mark.safety
@pytest.mark.xfail(
    strict=True,
    reason="BUG-011/BUG-001: care.py:802 checks 'not well' instead of 'not_well' so Coordinator Home misses attention_required; check-ins POST lacks auth",
)
async def test_PARENT_005_not_well_checkin_notifies_coordinator(
    client, db, seeded_family, make_token
):
    """Check-in is recorded with severity/context and appropriate coordinator notification is generated."""
    dad_id = seeded_family["dad_subject_id"]
    fam_id = seeded_family["family_a_id"]
    ramesh_tok = make_token("ramesh")
    anjali_tok = make_token("anjali")

    # Unauthenticated check-in must be rejected
    unauth = await client.post(
        f"/api/v1/subjects/{dad_id}/check-ins",
        json={"feeling": "not_well", "note": "Feeling tired since morning"},
    )
    assert unauth.status_code == 401

    resp = await client.post(
        f"/api/v1/subjects/{dad_id}/check-ins",
        headers={"Authorization": f"Bearer {ramesh_tok}"},
        json={
            "feeling": "not_well",
            "note": "Feeling tired and lightheaded after lunch",
            "actor_id": seeded_family["personas"]["ramesh"]["id"],
        },
    )
    assert resp.status_code == 201
    data = resp.json()["data"]
    assert data["feeling"] == "not_well"
    assert data["severity"] in ("high", "critical")
    assert data["notification"] is not None
    assert data["notification"]["notif_type"] == "alert"

    # Coordinator Home should reflect attention_required for not_well check-in
    home_resp = await client.get(
        f"/api/v1/families/{fam_id}/home",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )
    assert home_resp.status_code == 200
    assert home_resp.json()["data"]["attention_state"] == "attention_required"
