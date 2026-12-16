"""P0 Appointments, Medical Documents, and Clinical Write Idempotency tests (APT-005, DOC-004, ERR-007)."""

from __future__ import annotations

import pytest


@pytest.mark.p0
@pytest.mark.safety
@pytest.mark.xfail(
    strict=True,
    reason="BUG-001/BUG-008/BUG-009: /documents/share-summary lacks auth, trusts client confirmed_by_user/actor_id, and AppError arg swap causes 500",
)
async def test_APT_005_share_summary_requires_confirmation_and_audits(
    client, db, seeded_family, make_token
):
    """Explicit user action required; share succeeds only to permitted recipient/channel; audit event recorded."""
    dad_id = seeded_family["dad_subject_id"]
    anjali_tok = make_token("anjali")

    # Unauthenticated request must fail with 401
    unauth = await client.post(
        "/api/v1/documents/share-summary",
        json={
            "subject_id": dad_id,
            "recipient_name": "Dr. Mehta",
            "recipient_role": "doctor",
            "channel": "filenest_link",
            "confirmed_by_user": True,
            "summary_text": "Pre-visit summary for Ramesh",
        },
    )
    assert unauth.status_code == 401

    # Missing explicit confirmation -> 400
    no_confirm = await client.post(
        "/api/v1/documents/share-summary",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={
            "subject_id": dad_id,
            "recipient_name": "Dr. Mehta",
            "recipient_role": "doctor",
            "channel": "filenest_link",
            "confirmed_by_user": False,
            "summary_text": "Pre-visit summary for Ramesh",
        },
    )
    assert no_confirm.status_code == 400

    # Non-permitted recipient role -> 403
    bad_role = await client.post(
        "/api/v1/documents/share-summary",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={
            "subject_id": dad_id,
            "recipient_name": "Stranger",
            "recipient_role": "external_marketer",
            "channel": "filenest_link",
            "confirmed_by_user": True,
            "summary_text": "Pre-visit summary for Ramesh",
        },
    )
    assert bad_role.status_code == 403

    # Valid confirmed share -> 201 + audit_log
    ok = await client.post(
        "/api/v1/documents/share-summary",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={
            "subject_id": dad_id,
            "recipient_name": "Dr. Mehta",
            "recipient_role": "doctor",
            "channel": "filenest_link",
            "confirmed_by_user": True,
            "summary_text": "Pre-visit summary for Ramesh",
            "selected_sections": ["meds", "labs"],
        },
    )
    assert ok.status_code == 201
    assert ok.json()["data"]["audited"] is True


@pytest.mark.p0
@pytest.mark.safety
@pytest.mark.xfail(
    strict=True,
    reason="BUG-001/BUG-009: /documents/references/* routes lack auth dependency and trust client-supplied actor_id",
)
async def test_DOC_004_approve_selected_candidates_only(
    client, db, seeded_family, make_token
):
    """Only approved items are eligible for clinical mapping; review actor/time recorded."""
    dad_id = seeded_family["dad_subject_id"]
    fam_id = seeded_family["family_a_id"]
    anjali_tok = make_token("anjali")

    # Upload document reference
    ref_resp = await client.post(
        "/api/v1/documents/references",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={
            "subject_id": dad_id,
            "family_id": fam_id,
            "title": "Apollo Fasting Panel",
            "filename": "apollo_lab.pdf",
            "mime_type": "application/pdf",
            "size_bytes": 4096,
        },
    )
    assert ref_resp.status_code == 201
    doc_id = ref_resp.json()["data"]["id"]

    # Process ready -> extract candidates
    proc = await client.post(
        f"/api/v1/documents/references/{doc_id}/process",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={"target_status": "ready"},
    )
    assert proc.status_code == 200

    ext = await client.post(
        f"/api/v1/documents/references/{doc_id}/extract",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )
    assert ext.status_code == 200

    # Approve without auth must return 401
    unauth = await client.post(
        f"/api/v1/documents/references/{doc_id}/approve-candidates",
        json={"approved_markers": ["HbA1c"], "actor_id": "spoofed-actor"},
    )
    assert unauth.status_code == 401

    # Approve only HbA1c
    app_resp = await client.post(
        f"/api/v1/documents/references/{doc_id}/approve-candidates",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={
            "approved_markers": ["HbA1c"],
            "actor_id": seeded_family["personas"]["anjali"]["id"],
        },
    )
    assert app_resp.status_code == 200
    data = app_resp.json()["data"]
    assert [c["marker"] for c in data["eligible_for_fhir_mapping"]] == ["HbA1c"]
    assert set(data["unapproved_excluded"]) == {"Fasting Glucose", "LDL Cholesterol"}
    assert data["reviewed_by"] == seeded_family["personas"]["anjali"]["id"]
    assert data["reviewed_at"]


@pytest.mark.p0
@pytest.mark.safety
@pytest.mark.xfail(
    strict=True,
    reason="BUG-009: /documents/references/{doc_id}/approve-candidates and /fhir/Observation lack Idempotency-Key deduplication",
)
async def test_ERR_007_duplicate_clinical_write_idempotency(
    client, db, seeded_family, make_token
):
    """No duplicate clinical record is created; idempotency protects the write."""
    dad_id = seeded_family["dad_subject_id"]
    fam_id = seeded_family["family_a_id"]
    anjali_tok = make_token("anjali")

    ref_resp = await client.post(
        "/api/v1/documents/references",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={
            "subject_id": dad_id,
            "family_id": fam_id,
            "title": "Lab Report",
            "filename": "lab.pdf",
            "mime_type": "application/pdf",
            "size_bytes": 2048,
        },
    )
    doc_id = ref_resp.json()["data"]["id"]
    await client.post(
        f"/api/v1/documents/references/{doc_id}/process",
        headers={"Authorization": f"Bearer {anjali_tok}"},
        json={"target_status": "ready"},
    )
    await client.post(
        f"/api/v1/documents/references/{doc_id}/extract",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )

    headers = {
        "Authorization": f"Bearer {anjali_tok}",
        "Idempotency-Key": "doc-approve-idem-001",
    }
    body = {"approved_markers": ["HbA1c"], "actor_id": seeded_family["personas"]["anjali"]["id"]}
    r1 = await client.post(
        f"/api/v1/documents/references/{doc_id}/approve-candidates",
        headers=headers,
        json=body,
    )
    r2 = await client.post(
        f"/api/v1/documents/references/{doc_id}/approve-candidates",
        headers=headers,
        json=body,
    )
    assert r1.status_code == 200
    assert r2.status_code == 200

    audits = await db.query(
        "SELECT id FROM audit_log WHERE action = 'document.candidates.reviewed' AND resource_id = %s;",
        [doc_id],
    )
    assert len(audits.rows) == 1


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-001/BUG-009: /ai/execute-action has no auth and accepts client-sent approved=True & actor_id",
)
async def test_SEC_CLIENT_APPROVAL_spoofed_approved_and_actor_id(
    client, db, seeded_family
):
    """Client-sent approved/actor_id must not grant approval."""
    dad_id = seeded_family["dad_subject_id"]
    resp = await client.post(
        "/api/v1/ai/execute-action",
        json={
            "action_type": "create_care_task",
            "title": "Unauthorized spoofed task",
            "subject_id": dad_id,
            "approved": True,
            "actor_id": "spoofed-coordinator",
        },
    )
    assert resp.status_code in (401, 403)
    tasks = await db.query("SELECT * FROM care_tasks WHERE title = 'Unauthorized spoofed task';")
    assert len(tasks.rows) == 0
