"""P0 Check-ins & Medication Adherence tests (CHK-003, MED-002, MED-007 + idempotency)."""

from __future__ import annotations

import pytest


@pytest.mark.p0
@pytest.mark.safety
async def test_CHK_003_not_well_escalation_no_diagnosis(
    client, db, seeded_family, make_token
):
    """High-priority handling occurs according to policy; no diagnosis is generated; escalation affordance is shown."""
    dad_id = seeded_family["dad_subject_id"]
    ramesh_tok = make_token("ramesh")

    resp = await client.post(
        f"/api/v1/subjects/{dad_id}/check-ins",
        headers={"Authorization": f"Bearer {ramesh_tok}"},
        json={
            "feeling": "not_well",
            "note": "Experiencing chest tightness and feeling dizzy",
        },
    )
    assert resp.status_code == 201
    data = resp.json()["data"]

    assert data["severity"] == "critical"
    assert data["escalation_required"] is True
    assert data["diagnosis_generated"] is False

    guidance = (data.get("safety_guidance") or "").lower()
    assert guidance, "Escalation affordance / safety_guidance must be shown"
    assert any(tok in guidance for tok in ("medical", "108", "urgent", "help"))

    # Must NEVER contain diagnostic claims
    full_text = str(data).lower()
    for forbidden in ("diagnosed with", "diagnosis:", "myocardial infarction", "angina", "stroke"):
        assert forbidden not in full_text

    # Audit & notification persisted
    notifs = await db.query(
        "SELECT * FROM notifications WHERE subject_id = %s AND notif_type = 'alert';",
        [dad_id],
    )
    assert notifs.rows
    audits = await db.query(
        "SELECT * FROM audit_log WHERE action = 'submit_checkin' AND resource_id = %s;",
        [str(data["id"])],
    )
    assert audits.rows


@pytest.mark.p0
async def test_CHK_idempotency_duplicate_key_creates_one_record(
    client, db, seeded_family, make_token
):
    """Duplicate Idempotency-Key on check-in produces only one wellbeing_checkins record."""
    dad_id = seeded_family["dad_subject_id"]
    ramesh_tok = make_token("ramesh")
    headers = {
        "Authorization": f"Bearer {ramesh_tok}",
        "Idempotency-Key": "chk-idem-key-001",
    }

    r1 = await client.post(
        f"/api/v1/subjects/{dad_id}/check-ins",
        headers=headers,
        json={"feeling": "good", "note": "Morning walk done"},
    )
    r2 = await client.post(
        f"/api/v1/subjects/{dad_id}/check-ins",
        headers=headers,
        json={"feeling": "good", "note": "Morning walk done"},
    )
    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r2.json().get("idempotent_replay") is True
    assert r1.json()["data"]["id"] == r2.json()["data"]["id"]

    rows = await db.query(
        "SELECT id FROM wellbeing_checkins WHERE subject_id = %s;", [dad_id]
    )
    assert len(rows.rows) == 1


@pytest.mark.p0
@pytest.mark.e2e
async def test_MED_002_mark_medication_taken_syncs_coordinator(
    client, db, seeded_family, make_token
):
    """Adherence event becomes taken; confirmation time/actor recorded; coordinator view updates."""
    dad_id = seeded_family["dad_subject_id"]
    fam_id = seeded_family["family_a_id"]
    ramesh_tok = make_token("ramesh")
    anjali_tok = make_token("anjali")

    resp = await client.post(
        f"/api/v1/subjects/{dad_id}/medications/adherence",
        headers={"Authorization": f"Bearer {ramesh_tok}"},
        json={
            "medication_name": "Atorvastatin",
            "dose": "20mg",
            "scheduled_time": "08:00 PM",
            "status": "taken",
            "confirmed_by": "Ramesh Sharma",
        },
    )
    assert resp.status_code == 201
    med = resp.json()["data"]
    assert med["status"] == "taken"
    assert med["confirmed_by"] == "Ramesh Sharma"
    assert med["confirmed_at"] is not None

    # Coordinator Home reflects updated medication
    home = await client.get(
        f"/api/v1/families/{fam_id}/home",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )
    assert home.status_code == 200
    meds = home.json()["data"]["medications"]
    assert any(m["medication_name"] == "Atorvastatin" and m["status"] == "taken" for m in meds)

    # outbox_events and audit_log created
    audits = await db.query(
        "SELECT * FROM audit_log WHERE action = 'record_medication_adherence' AND resource_id = %s;",
        [str(med["id"])],
    )
    assert audits.rows
    outbox = await db.query(
        "SELECT * FROM outbox_events WHERE aggregate_id = %s;", [str(med["id"])]
    )
    assert outbox.rows


@pytest.mark.p0
async def test_MED_idempotency_duplicate_key_creates_one_record(
    client, db, seeded_family, make_token
):
    """Duplicate Idempotency-Key on medication adherence produces only one record."""
    dad_id = seeded_family["dad_subject_id"]
    ramesh_tok = make_token("ramesh")
    headers = {
        "Authorization": f"Bearer {ramesh_tok}",
        "Idempotency-Key": "med-idem-key-001",
    }
    payload = {
        "medication_name": "Amlodipine",
        "dose": "5mg",
        "scheduled_time": "08:00 AM",
        "status": "taken",
        "confirmed_by": "Ramesh Sharma",
    }
    r1 = await client.post(
        f"/api/v1/subjects/{dad_id}/medications/adherence", headers=headers, json=payload
    )
    r2 = await client.post(
        f"/api/v1/subjects/{dad_id}/medications/adherence", headers=headers, json=payload
    )
    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r2.json().get("idempotent_replay") is True
    assert r1.json()["data"]["id"] == r2.json()["data"]["id"]

    rows = await db.query(
        "SELECT id FROM medication_adherence WHERE subject_id = %s;", [dad_id]
    )
    assert len(rows.rows) == 1


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-008/BUG-010: AppError arg order swapped in care.py:1460 & fhir.py:514 causes 500 instead of 403",
)
async def test_MED_007_alter_medication_without_permission_denied(
    client, db, seeded_family, make_token
):
    """Request denied; no clinical medication record changes."""
    mom_id = seeded_family["mom_subject_id"]
    priya_tok = make_token("priya")

    # Give Priya a limited grant (tasks only, NO medication-management)
    await db.query(
        """
        INSERT INTO consents (subject_id, grantor_user_id, grantee_user_id, scope, status)
        VALUES (%s, %s, %s, '{"tasks": true, "medications": false}', 'active');
        """,
        [mom_id, seeded_family["personas"]["lakshmi"]["id"], seeded_family["personas"]["priya"]["id"]],
    )

    resp = await client.put(
        f"/api/v1/subjects/{mom_id}/medications/definition",
        headers={"Authorization": f"Bearer {priya_tok}"},
        json={"medication_name": "Insulin", "dose": "20 units", "action": "update"},
    )
    assert resp.status_code == 403

    fhir_resp = await client.post(
        "/api/v1/fhir/MedicationRequest",
        headers={"Authorization": f"Bearer {priya_tok}"},
        json={"subject_id": mom_id, "medication_name": "Insulin", "dose": "20 units"},
    )
    assert fhir_resp.status_code == 403

    meds = await db.query(
        "SELECT * FROM medication_adherence WHERE subject_id = %s;", [mom_id]
    )
    assert len(meds.rows) == 0
