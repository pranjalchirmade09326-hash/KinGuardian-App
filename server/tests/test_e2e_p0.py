"""P0 End-to-End Business Journeys (E2E-001, E2E-002, E2E-006, E2E-007, E2E-008)."""

from __future__ import annotations

import pytest


@pytest.mark.p0
@pytest.mark.e2e
@pytest.mark.xfail(
    strict=True,
    reason="BUG-006/BUG-011: outbox_events remain pending forever (no consumer); check-in 'not_well' vs 'not well' mismatch",
)
async def test_E2E_001_full_cross_side_journey(
    client, db, seeded_family, make_token
):
    """All steps succeed; cross-side state is consistent; audit/events created; no unauthorized data exposed."""
    fam_id = seeded_family["family_a_id"]
    dad_id = seeded_family["dad_subject_id"]
    anjali_headers = {"Authorization": f"Bearer {make_token('anjali')}"}
    ramesh_headers = {"Authorization": f"Bearer {make_token('ramesh')}"}

    # 1. Anjali signs in -> views Home
    sign_in = await client.post(
        "/api/v1/auth/sign-in",
        json={"email": "anjali@kinguardian.com", "password": "password123"},
    )
    assert sign_in.status_code == 200

    # Create a Guardian Moment for Dad
    await client.post(
        f"/api/v1/subjects/{dad_id}/insights",
        headers=anjali_headers,
        json={
            "insight_type": "guardian_moment",
            "title": "Dad's sleep dipped slightly",
            "summary": "Sleep averaged 5.2h over 3 nights.",
            "severity": "medium",
            "evidence": {"sleep_hours": 5.2},
        },
    )
    home1 = await client.get(f"/api/v1/families/{fam_id}/home", headers=anjali_headers)
    assert home1.status_code == 200
    assert home1.json()["data"]["guardian_moment"] is not None

    # 2. Anjali asks AI about Dad
    ai_resp = await client.post(
        "/api/v1/ai/ask",
        headers=anjali_headers,
        json={"query": "How is Dad doing?", "patientName": "Ramesh Sharma", "subjectId": dad_id},
    )
    assert ai_resp.status_code == 200
    assert "Ramesh" in ai_resp.json()["data"]["answer"]

    # 3. Anjali contacts Dad via family conversation
    msg_resp = await client.post(
        f"/api/v1/conversations/{fam_id}/messages",
        headers=anjali_headers,
        json={
            "body": "Hi Dad, how are you feeling today?",
            "sender_name": "Anjali Sharma",
            "sender_role": "coordinator",
            "recipient_role": "parent",
            "subject_id": dad_id,
        },
    )
    assert msg_resp.status_code == 201

    # 4. Dad checks in & marks evening medication taken
    chk_resp = await client.post(
        f"/api/v1/subjects/{dad_id}/check-ins",
        headers=ramesh_headers,
        json={"feeling": "good", "note": "Had a nice evening walk"},
    )
    assert chk_resp.status_code == 201

    med_resp = await client.post(
        f"/api/v1/subjects/{dad_id}/medications/adherence",
        headers=ramesh_headers,
        json={
            "medication_name": "Atorvastatin",
            "dose": "20mg",
            "scheduled_time": "08:00 PM",
            "status": "taken",
            "confirmed_by": "Ramesh Sharma",
        },
    )
    assert med_resp.status_code == 201

    # 5. Anjali sees updates in Coordinator Home without Mom/Family B leaks
    home2 = await client.get(f"/api/v1/families/{fam_id}/home", headers=anjali_headers)
    assert home2.status_code == 200
    h2_data = home2.json()["data"]
    assert any(c["feeling"] == "good" for c in h2_data["checkins"])
    assert any(m["medication_name"] == "Atorvastatin" and m["status"] == "taken" for m in h2_data["medications"])
    assert "Meera Nair" not in str(h2_data)

    # 6. Outbox events must be published (currently stuck pending - BUG-006)
    pending_outbox = await db.query("SELECT * FROM outbox_events WHERE status = 'pending';")
    assert len(pending_outbox.rows) == 0


@pytest.mark.p0
@pytest.mark.e2e
@pytest.mark.xfail(
    strict=True,
    reason="BUG-013: consents table has granted_at not created_at; POST /ai/ask fails at ai.py:207 with UndefinedColumn",
)
async def test_E2E_002_wearable_to_guardian_moment_e2e(
    client, db, seeded_family, make_token
):
    """Wearable signal flows through normalized gateway to derived insight without duplicating raw source records."""
    dad_id = seeded_family["dad_subject_id"]
    headers = {"Authorization": f"Bearer {make_token('anjali')}"}

    # Connect wearable provider (zero-credential OAuth)
    conn = await client.post(
        f"/api/v1/subjects/{dad_id}/wearables/connect",
        headers=headers,
        json={"provider": "google_fit", "scopes": ["activity", "sleep", "heart_rate"]},
    )
    assert conn.status_code == 201
    assert conn.json()["data"]["credentials_stored"] is False

    # Seed 3 baseline readings + 1 low reading to trigger insight engine
    for steps in (4000, 4200, 3900, 1200):
        sync = await client.post(
            f"/api/v1/subjects/{dad_id}/wearables/sync",
            headers=headers,
            json={
                "provider": "Google Fit (Health Connect)",
                "steps": steps,
                "bp": "126/82",
                "sleep_hours": 6.5,
                "heart_rate": 74,
            },
        )
        assert sync.status_code == 201

    # Normalized gateway output
    act = await client.get(f"/api/v1/subjects/{dad_id}/wearables/activity", headers=headers)
    assert act.status_code == 200
    assert act.json()["gateway"] == "WearableDataGateway"
    assert act.json()["data"][0]["provenance"]["double_counting_prevented"] is True

    # Run Insight Engine -> creates Guardian Moment once
    eng1 = await client.post(f"/api/v1/subjects/{dad_id}/insights/run-engine", headers=headers)
    assert eng1.status_code == 200
    assert eng1.json()["data"]["created"] is True
    gm = eng1.json()["data"]["guardian_moment"]
    assert gm["insight_type"] == "guardian_moment"

    # Re-run Insight Engine -> deduplicated
    eng2 = await client.post(f"/api/v1/subjects/{dad_id}/insights/run-engine", headers=headers)
    assert eng2.status_code == 200
    assert eng2.json()["data"]["deduplicated"] is True

    # AI explanation references Dad context
    ai_resp = await client.post(
        "/api/v1/ai/ask",
        headers=headers,
        json={"query": "Explain Dad's activity drop", "patientName": "Ramesh Sharma", "subjectId": dad_id},
    )
    assert ai_resp.status_code == 200
    assert ai_resp.json()["data"]["answer"]


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.e2e
@pytest.mark.xfail(
    strict=True,
    reason="BUG-008/BUG-010: AppError arg swap causes 500 on document open after consent revocation",
)
async def test_E2E_006_consent_revoked_mid_workflow(
    client, db, seeded_family, make_token
):
    """New access is denied; cached stale data is not shown as current; audit trail exists."""
    dad_id = seeded_family["dad_subject_id"]
    fam_id = seeded_family["family_a_id"]
    consent_id = seeded_family["dad_consent_id"]
    anjali_headers = {"Authorization": f"Bearer {make_token('anjali')}"}
    ramesh_headers = {"Authorization": f"Bearer {make_token('ramesh')}"}

    # Upload document while consent active
    doc_resp = await client.post(
        "/api/v1/documents/references",
        headers=anjali_headers,
        json={
            "subject_id": dad_id,
            "family_id": fam_id,
            "title": "Dad Lipid Report",
            "filename": "lipid.pdf",
            "mime_type": "application/pdf",
            "size_bytes": 1024,
        },
    )
    assert doc_resp.status_code == 201
    doc_id = doc_resp.json()["data"]["id"]

    # Parent revokes consent mid-workflow
    rev = await client.post(
        f"/api/v1/consents/{consent_id}/revoke", headers=ramesh_headers
    )
    assert rev.status_code == 200

    # Coordinator refreshes home (check-in notes restricted) & attempts AI + document open
    home = await client.get(f"/api/v1/families/{fam_id}/home", headers=anjali_headers)
    assert home.status_code == 200

    ai_resp = await client.post(
        "/api/v1/ai/ask",
        headers=anjali_headers,
        json={"query": "How is Dad doing?", "patientName": "Ramesh Sharma", "subjectId": dad_id},
    )
    assert ai_resp.status_code == 200
    assert ai_resp.json()["data"].get("access_limited") is True

    doc_open = await client.get(
        f"/api/v1/documents/references/{doc_id}/open", headers=anjali_headers
    )
    assert doc_open.status_code == 403

    audits = await db.query(
        "SELECT * FROM audit_log WHERE action IN ('revoke_consent', 'document.access.denied');"
    )
    assert len(audits.rows) >= 2


@pytest.mark.p0
@pytest.mark.e2e
@pytest.mark.xfail(
    strict=True,
    reason="BUG-013: consents table has granted_at not created_at; POST /ai/ask fails at ai.py:207 with UndefinedColumn",
)
async def test_E2E_007_ai_service_unavailable_degrades_gracefully(
    client, db, seeded_family, make_token, mock_externals
):
    """AI failure does not take down core care workflows."""
    mock_externals.ai_available = False
    dad_id = seeded_family["dad_subject_id"]
    fam_id = seeded_family["family_a_id"]
    headers = {"Authorization": f"Bearer {make_token('anjali')}"}

    home = await client.get(f"/api/v1/families/{fam_id}/home", headers=headers)
    assert home.status_code == 200

    ai_resp = await client.post(
        "/api/v1/ai/ask",
        headers=headers,
        json={"query": "How is Dad's BP?", "patientName": "Ramesh Sharma", "subjectId": dad_id},
    )
    assert ai_resp.status_code == 200
    assert "temporarily busy" in ai_resp.json()["data"]["answer"].lower()

    # Core care workflows still work
    appt = await client.post(
        f"/api/v1/subjects/{dad_id}/appointments",
        headers=headers,
        json={
            "title": "Cardiology Follow-up",
            "doctor_name": "Dr. Rao",
            "scheduled_at": "2026-12-20T10:30:00+05:30",
            "timezone": "Asia/Kolkata",
        },
    )
    assert appt.status_code == 201

    task = await client.post(
        "/api/v1/care/tasks",
        headers=headers,
        json={"family_id": fam_id, "subject_id": dad_id, "title": "Refill Amlodipine"},
    )
    assert task.status_code == 201


@pytest.mark.p0
@pytest.mark.e2e
async def test_E2E_008_wearable_service_unavailable_shows_status_no_false_alert(
    client, db, seeded_family, make_token, mock_externals
):
    """Family/clinical information still loads; wearable section shows unavailable status; no false alert."""
    mock_externals.wearable_available = False
    dad_id = seeded_family["dad_subject_id"]
    fam_id = seeded_family["family_a_id"]
    headers = {"Authorization": f"Bearer {make_token('anjali')}"}

    # No wearable telemetry synced -> wearable latest reports unavailable/stale without health alert
    latest = await client.get(f"/api/v1/subjects/{dad_id}/wearables/latest", headers=headers)
    assert latest.status_code == 200
    assert latest.json()["data_availability_issue"] is True
    assert latest.json()["health_change_alert"] is False

    # Family/clinical home still loads cleanly
    home = await client.get(f"/api/v1/families/{fam_id}/home", headers=headers)
    assert home.status_code == 200
    assert home.json()["data"]["family_id"] == fam_id
    assert len(home.json()["data"]["subjects"]) >= 1

    alerts = await db.query(
        "SELECT * FROM alerts WHERE user_id = %s;",
        [seeded_family["personas"]["ramesh"]["id"]],
    )
    assert len(alerts.rows) == 0
