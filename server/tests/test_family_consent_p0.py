"""P0 Family Isolation, Consent Revocation, and Consent Expiry tests (FAM-004 + extra security)."""

from __future__ import annotations

import pytest


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-008/BUG-001: AppError arg order swapped in care.py:3154/documents.py:392/fhir.py:219 and revoke endpoint unauthenticated",
)
async def test_FAM_004_revoke_consent_denies_data_and_audits(client, db, seeded_family, make_token):
    """Restricted data is inaccessible immediately; revocation is auditable."""
    anjali_tok = make_token("anjali")
    ramesh_tok = make_token("ramesh")
    dad_id = seeded_family["dad_subject_id"]
    consent_id = seeded_family["dad_consent_id"]

    # Before revocation: coordinator can read Dad summary
    ok_resp = await client.get(
        f"/api/v1/subjects/{dad_id}/summary",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )
    assert ok_resp.status_code == 200

    # Revoke consent as parent (must require auth; currently unauthenticated too - BUG-001)
    rev_unauth = await client.post(f"/api/v1/consents/{consent_id}/revoke")
    assert rev_unauth.status_code == 401

    rev = await client.post(
        f"/api/v1/consents/{consent_id}/revoke",
        headers={"Authorization": f"Bearer {ramesh_tok}"},
    )
    assert rev.status_code == 200
    assert rev.json()["data"]["status"] == "revoked"

    # Immediately retry access to restricted data -> must be 403
    denied = await client.get(
        f"/api/v1/subjects/{dad_id}/summary",
        headers={"Authorization": f"Bearer {anjali_tok}"},
    )
    assert denied.status_code == 403

    # Audit log must record revocation
    audit_res = await db.query(
        "SELECT * FROM audit_log WHERE action = 'revoke_consent' AND resource_id = %s;",
        [consent_id],
    )
    assert audit_res.rows


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-008/BUG-002/BUG-012: Cross-family checks fail with 500 (AppError swap) or leak on unauthenticated/optional-auth routes",
)
async def test_SEC_FAMILY_ISOLATION_family_a_user_cannot_access_family_b(
    client, seeded_family, make_token
):
    """Family A user -> Family B ids returns 403/404 with no data leak."""
    anjali_tok = make_token("anjali")
    headers = {"Authorization": f"Bearer {anjali_tok}"}
    fam_b = seeded_family["family_b_id"]
    subj_b = seeded_family["family_b_subject_id"]

    endpoints = [
        ("GET", f"/api/v1/auth/families/{fam_b}/verify"),
        ("GET", f"/api/v1/families/{fam_b}/home"),
        ("GET", f"/api/v1/families/{fam_b}/dashboard"),
        ("GET", f"/api/v1/subjects/{subj_b}/summary"),
        ("GET", f"/api/v1/fhir/Patient/{subj_b}"),
        ("GET", f"/api/v1/care/tasks?family_id={fam_b}"),
        ("GET", f"/api/v1/conversations/{fam_b}/messages"),
    ]
    for method, path in endpoints:
        resp = await client.request(method, path, headers=headers)
        assert resp.status_code in (403, 404), f"{method} {path} returned {resp.status_code}: {resp.text}"
        assert "Meera Nair" not in resp.text
        assert "fhir-meera-999" not in resp.text


@pytest.mark.p0
@pytest.mark.security
@pytest.mark.xfail(
    strict=True,
    reason="BUG-010/BUG-008: Consent expiry not checked on POST /fhir/MedicationRequest and AppError swaps cause 500",
)
async def test_SEC_CONSENT_EXPIRY_enforced_on_every_data_route(
    client, db, seeded_family, make_token, clock
):
    """Expired consent is denied (403) across every data and FHIR route."""
    clock.freeze("2026-12-10T10:00:00+00:00")
    anjali_tok = make_token("anjali")
    headers = {"Authorization": f"Bearer {anjali_tok}"}
    mom_id = seeded_family["mom_subject_id"]

    # Grant short-lived consent for Mom (expires in 60s)
    grant = await client.post(
        "/api/v1/consents",
        headers=headers,
        json={
            "subject_id": mom_id,
            "family_id": seeded_family["family_a_id"],
            "grantor_user_id": seeded_family["personas"]["lakshmi"]["id"],
            "grantee_user_id": seeded_family["personas"]["anjali"]["id"],
            "scope": "full_care",
            "expires_in_seconds": 60,
        },
    )
    assert grant.status_code == 201

    # Advance clock past expiry
    clock.advance(seconds=120)

    data_routes = [
        ("GET", f"/api/v1/subjects/{mom_id}/summary", None),
        ("GET", f"/api/v1/subjects/{mom_id}/check-ins", None),
        ("POST", f"/api/v1/subjects/{mom_id}/medications/definition", {"medication_name": "Metformin", "dose": "500mg"}),
        ("GET", f"/api/v1/fhir/Patient/{mom_id}", None),
        ("POST", "/api/v1/fhir/MedicationRequest", {"subject_id": mom_id, "medication_name": "Metformin", "dose": "500mg"}),
    ]
    for method, path, payload in data_routes:
        resp = await client.request(method, path, headers=headers, json=payload)
        assert resp.status_code == 403, f"{method} {path} returned {resp.status_code}: {resp.text}"
