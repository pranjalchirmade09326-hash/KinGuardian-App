"""P0 Insights, Wearables Stale Data, FHIR Resolution & Emergency Summary tests (INS-004, FHIR-001, SEC-003, SEC-004)."""

from __future__ import annotations

import pytest


@pytest.mark.p0
@pytest.mark.safety
async def test_INS_004_stale_wearable_creates_availability_notice_not_health_alert(
    client, db, seeded_family, make_token, clock
):
    """System shows data availability issue, not a health-change alert."""
    clock.freeze("2026-12-10T08:00:00+00:00")
    dad_id = seeded_family["dad_subject_id"]
    anjali_tok = make_token("anjali")

    # Sync normal wearable reading at T=0
    sync_resp = await client.post(
        f"/api/v1/subjects/{dad_id}/wearables/sync",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={
            "provider": "Google Fit (Health Connect)",
            "steps": 4200,
            "bp": "122/78",
            "sleep_hours": 7.4,
            "heart_rate": 70,
        },
    )
    assert sync_resp.status_code == 201

    # Advance clock 25 hours without new syncs (stale >24h)
    clock.advance(hours=25)
    # Note: PostgreSQL NOW() vs Python datetime.now(timezone.utc) in latest endpoint
    await db.query(
        "UPDATE wearable_telemetry SET synced_at = %s WHERE subject_id = %s;",
        [clock.now() - __import__("datetime").timedelta(hours=25), dad_id],
    )

    latest = await client.get(
        f"/api/v1/subjects/{dad_id}/wearables/latest",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )
    assert latest.status_code == 200
    assert latest.json()["is_stale"] is True
    assert latest.json()["data_availability_issue"] is True
    assert latest.json()["health_change_alert"] is False

    stale_resp = await client.post(
        f"/api/v1/subjects/{dad_id}/wearables/stale-check",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )
    assert stale_resp.status_code == 200
    s_data = stale_resp.json()["data"]
    assert s_data["data_availability_issue"] is True
    assert s_data["health_change_alert"] is False
    assert s_data["insight"]["insight_type"] == "data_availability"

    # Must NOT create any health alert in alerts table
    alerts = await db.query(
        "SELECT * FROM alerts WHERE user_id = %s;",
        [seeded_family["personas"]["ramesh"]["id"]],
    )
    assert len(alerts.rows) == 0


@pytest.mark.p0
@pytest.mark.xfail(
    strict=True,
    reason="BUG-003/BUG-012: /fhir/Patient queries non-existent care_subjects.user_id and /summary queries missing wearable_snapshots/updated_at",
)
async def test_FHIR_001_resolve_fhir_patient_identity(
    client, db, seeded_family, make_token
):
    """FHIR Patient identity is resolved to correct care subject."""
    anjali_tok = make_token("anjali")
    headers = {"Authorization": f"Bearer {anjali_tok}"}
    dad_id = seeded_family["dad_subject_id"]

    # Resolve via FHIR Patient endpoint using linked fhir_patient_id
    fhir_patient = await client.get(
        "/api/v1/fhir/Patient/fhir-ramesh-001",
        headers=headers,
    )
    assert fhir_patient.status_code == 200
    p_body = fhir_patient.json()
    assert p_body["resourceType"] == "Patient"
    assert p_body["id"] == dad_id

    # Resolve via summary endpoint using linked fhir_patient_id
    summary = await client.get(
        "/api/v1/subjects/fhir-ramesh-001/summary",
        headers=headers,
    )
    assert summary.status_code == 200
    s_data = summary.json()["data"]
    assert s_data["care_subject_id"] == dad_id
    assert s_data["fhir_patient_id"] == "fhir-ramesh-001"
    assert s_data["fhir_identity_resolved"] is True


@pytest.mark.p0
@pytest.mark.safety
@pytest.mark.xfail(
    strict=True,
    reason="BUG-003/BUG-012: FHIR AllergyIntolerance & MedicationRequest & _assert_fhir_access query missing columns (user_id, emergency_notes, updated_at)",
)
async def test_SEC_003_emergency_summary_authorized_sources(
    client, db, seeded_family, make_token
):
    """Allergies/conditions/medications/contact/provider info display from authorized sources."""
    dad_id = seeded_family["dad_subject_id"]
    ramesh_id = seeded_family["personas"]["ramesh"]["id"]
    headers = {"Authorization": f"Bearer {make_token('anjali')}"}

    allergies = await client.get(
        f"/api/v1/fhir/AllergyIntolerance?patient={dad_id}", headers=headers
    )
    assert allergies.status_code == 200
    a_body = allergies.json()
    assert a_body["source_of_truth"] == "FHIR"
    assert a_body["provider"]["facility"] == "Apollo Hospital Chennai"
    assert any("Penicillin" in str(e) for e in a_body["entry"])

    conditions = await client.get(
        f"/api/v1/fhir/Condition?patient={dad_id}", headers=headers
    )
    assert conditions.status_code == 200
    assert any("Hypertension" in str(e) for e in conditions.json()["entry"])

    meds = await client.get(
        f"/api/v1/fhir/MedicationRequest?patient={dad_id}", headers=headers
    )
    assert meds.status_code == 200
    assert any("Atorvastatin" in str(e) for e in meds.json()["entry"])

    contacts = await client.get(
        f"/api/v1/users/{ramesh_id}/contacts", headers=headers
    )
    assert contacts.status_code == 200
    assert any(c["name"] == "Priya" for c in contacts.json()["data"])


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-008/BUG-012: Revoked FHIR/summary emergency endpoints crash with 500 due to AppError arg swap & missing columns",
)
async def test_SEC_004_revoked_consent_denies_emergency_summary(
    client, db, seeded_family, make_token
):
    """Access denied; no cached sensitive data is exposed."""
    dad_id = seeded_family["dad_subject_id"]
    consent_id = seeded_family["dad_consent_id"]
    headers = {"Authorization": f"Bearer {make_token('anjali')}"}

    rev = await client.post(
        f"/api/v1/consents/{consent_id}/revoke",
        headers={"Authorization": f"Bearer {make_token('ramesh')}"},
    )
    assert rev.status_code == 200

    for path in (
        f"/api/v1/subjects/{dad_id}/summary",
        f"/api/v1/fhir/AllergyIntolerance?patient={dad_id}",
        f"/api/v1/fhir/Condition?patient={dad_id}",
        f"/api/v1/fhir/MedicationRequest?patient={dad_id}",
    ):
        resp = await client.get(path, headers=headers)
        assert resp.status_code == 403, f"{path} returned {resp.status_code}: {resp.text}"
        for leaked in ("Penicillin", "Atorvastatin", "Hypertension", "Apollo Hospital"):
            assert leaked not in resp.text
