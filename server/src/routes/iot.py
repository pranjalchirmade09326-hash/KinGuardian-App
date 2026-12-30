"""IoT Device Registration & Smart Pillbox Medication Intake Ingestion Routes."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from src.db.pool import query
from src.middleware.errors import AppError
from src.routes.care import _sweep_expired_consents
from src.services.fhir_gateway import fhir_request, is_fhir_server_configured
from src.services.open_wearables_gateway import (
    fetch_open_wearables_daily_summary,
    trigger_kestra_webhook,
)

logger = logging.getLogger("kinguardian.routes.iot")
iot_router = APIRouter(tags=["IoT Devices"])


class IoTDeviceRegisterRequest(BaseModel):
    subject_id: str = Field(..., min_length=1)
    device_name: str = Field(..., min_length=1, max_length=120)
    device_type: Literal["smart_pillbox", "ble_bp_cuff", "cgm_sensor", "smartwatch", "fall_pendant"]
    mac_or_serial: Optional[str] = Field(default=None, max_length=64)
    protocol: Literal["ble", "wifi_mqtt", "health_connect", "webhook"] = "ble"


class IoTMedicationIntakeEvent(BaseModel):
    device_id: str = Field(..., min_length=1, max_length=120)
    subject_id: str = Field(..., min_length=1)
    medication_name: str = Field(..., min_length=1, max_length=255)
    dose: Optional[str] = Field(default=None, max_length=64)
    compartment: Optional[str] = Field(default="Evening Slot", max_length=64)
    taken_at: Optional[str] = None
    battery_pct: Optional[int] = Field(default=95, ge=0, le=100)


@iot_router.post("/devices/register", status_code=status.HTTP_201_CREATED)
async def register_iot_device(payload: IoTDeviceRegisterRequest) -> dict:
    """Register an IoT health or medication device for a parent."""
    device_id = payload.mac_or_serial or f"iot-{payload.device_type}-{int(datetime.now(timezone.utc).timestamp())}"
    await query(
        """
        INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
        VALUES (%s, %s, %s, %s);
        """,
        [
            "iot.device.registered",
            "iot_device",
            device_id,
            json.dumps(
                {
                    "subject_id": payload.subject_id,
                    "device_name": payload.device_name,
                    "device_type": payload.device_type,
                    "protocol": payload.protocol,
                }
            ),
        ],
    )
    return {
        "success": True,
        "data": {
            "device_id": device_id,
            "subject_id": payload.subject_id,
            "device_name": payload.device_name,
            "device_type": payload.device_type,
            "protocol": payload.protocol,
            "webhook_endpoint": "/api/v1/iot/medication-intake",
            "status": "paired",
        },
    }


@iot_router.post("/medication-intake", status_code=status.HTTP_201_CREATED)
async def ingest_iot_medication_intake(payload: IoTMedicationIntakeEvent) -> dict:
    """Ingest automatic dose confirmation from a Smart Pillbox or IoT dispenser."""
    taken_ts = payload.taken_at or datetime.now(timezone.utc).isoformat()
    await query(
        """
        INSERT INTO outbox_events (event_type, aggregate_type, aggregate_id, payload)
        VALUES (%s, %s, %s, %s);
        """,
        [
            "iot.medication.taken",
            "medication_adherence",
            payload.device_id,
            json.dumps(
                {
                    "subject_id": payload.subject_id,
                    "medication_name": payload.medication_name,
                    "dose": payload.dose,
                    "compartment": payload.compartment,
                    "taken_at": taken_ts,
                    "battery_pct": payload.battery_pct,
                }
            ),
        ],
    )
    return {
        "success": True,
        "data": {
            "recorded": True,
            "device_id": payload.device_id,
            "medication_name": payload.medication_name,
            "compartment": payload.compartment,
            "taken_at": taken_ts,
            "status": "taken",
        },
    }


class OpenWearablesWebhookPayload(BaseModel):
    subject_id: str = Field(..., min_length=1)
    provider: str = Field(default="open_wearables", max_length=64)
    external_user_id: Optional[str] = Field(default=None, max_length=128)
    steps: Optional[int] = Field(default=None, ge=0, le=200000)
    heart_rate: Optional[int] = Field(default=None, ge=25, le=240)
    systolic: Optional[int] = Field(default=None, ge=70, le=250)
    diastolic: Optional[int] = Field(default=None, ge=40, le=150)
    sleep_hours: Optional[float] = Field(default=None, ge=0, le=24)


class PipelineTriggerRequest(BaseModel):
    flow_id: Literal["wearables-to-fhir-sync", "daily-parent-checkin-pipeline"] = "wearables-to-fhir-sync"
    subject_id: Optional[str] = None
    provider: str = Field(default="open_wearables", max_length=64)


_WEBHOOK_TOLERANCE_SECONDS = 300


def _decode_svix_secret() -> bytes:
    """Decode mandatory whsec_<base64> Svix signing secret; fail closed if missing or invalid."""
    raw = (os.getenv("OPEN_WEARABLES_WEBHOOK_SECRET") or "").strip()
    if not raw or not raw.startswith("whsec_"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Webhook secret not configured.")
    try:
        key = base64.b64decode(raw[len("whsec_") :], validate=True)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook secret.") from exc
    if len(key) < 16:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook secret.")
    return key


async def _verify_svix_webhook_request(request: Request) -> str:
    """Verify Svix / Standard Webhooks HMAC-SHA256 signature and timestamp, returning svix-id."""
    key_bytes = _decode_svix_secret()

    svix_id = (request.headers.get("svix-id") or "").strip()
    svix_ts = (request.headers.get("svix-timestamp") or "").strip()
    svix_sig = (request.headers.get("svix-signature") or "").strip()
    if not svix_id or len(svix_id) > 128 or not svix_ts or not svix_sig:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing webhook signature headers.")

    try:
        ts_val = int(svix_ts)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook timestamp.") from exc

    now = int(time.time())
    if abs(now - ts_val) > _WEBHOOK_TOLERANCE_SECONDS:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Expired webhook timestamp.")

    raw_body = await request.body()
    signed_content = f"{svix_id}.{svix_ts}.".encode("utf-8") + raw_body
    expected_digest = base64.b64encode(hmac.new(key_bytes, signed_content, hashlib.sha256).digest()).decode("ascii")

    for token in svix_sig.split():
        if token.startswith("v1,") and hmac.compare_digest(token[3:], expected_digest):
            return svix_id

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook signature.")


async def _claim_webhook_delivery(delivery_id: str) -> Optional[dict[str, Any]]:
    """Claim an exclusive in-progress delivery slot, or return prior processed response JSON."""
    inserted = await query(
        "INSERT INTO webhook_deliveries (delivery_id, status) VALUES (%s, 'in_progress') "
        "ON CONFLICT (delivery_id) DO NOTHING RETURNING delivery_id;",
        [delivery_id],
    )
    if inserted.rows:
        return None

    existing = await query(
        "SELECT status, response_json FROM webhook_deliveries WHERE delivery_id = %s LIMIT 1;",
        [delivery_id],
    )
    if not existing.rows:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Webhook delivery state temporarily unavailable; retry shortly.",
            headers={"Retry-After": "2"},
        )
    row = existing.rows[0]
    if row.get("status") == "processed":
        cached = row.get("response_json")
        if isinstance(cached, str):
            try:
                cached = json.loads(cached)
            except ValueError:
                cached = None
        if isinstance(cached, dict):
            return cached
        return {"success": True, "data": {"duplicate": True}}

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Webhook delivery currently in progress; retry shortly.",
        headers={"Retry-After": "5"},
    )


async def _mark_webhook_delivery_processed(delivery_id: str, response_body: dict[str, Any]) -> None:
    await query(
        "UPDATE webhook_deliveries SET status = 'processed', response_json = %s, processed_at = NOW() "
        "WHERE delivery_id = %s AND status = 'in_progress';",
        [json.dumps(response_body), delivery_id],
    )


async def _release_webhook_delivery(delivery_id: str) -> None:
    try:
        await query(
            "DELETE FROM webhook_deliveries WHERE delivery_id = %s AND status = 'in_progress';",
            [delivery_id],
        )
    except Exception as exc:
        logger.warning("Failed to release in-progress webhook delivery (%s)", type(exc).__name__)


def _consent_grants_wearables(raw_scope: Any) -> bool:
    if isinstance(raw_scope, str) and raw_scope.strip().startswith("{"):
        try:
            raw_scope = json.loads(raw_scope)
        except ValueError:
            raw_scope = str(raw_scope)
    if isinstance(raw_scope, dict):
        return bool(
            raw_scope.get("vitals")
            or raw_scope.get("summary")
            or raw_scope.get("checkins")
            or raw_scope.get("full_care")
            or raw_scope.get("all")
        )
    s = str(raw_scope or "").strip().lower()
    if s in ("full_care", "full_access", "parent_care_circle", "all"):
        return True
    return any(tok in s for tok in ("vital", "summary", "bp", "checkin"))


async def _authorize_webhook_subject(subject_id: str) -> tuple[str, str, str]:
    """Resolve and authorize subject, active wearables consent, org_id, and fhir_patient_id."""
    try:
        subj_uuid = str(uuid.UUID(subject_id.strip()))
    except ValueError as exc:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "SUBJECT_ACCESS_DENIED",
            "Access denied: valid care subject UUID is required.",
        ) from exc

    subj_res = await query(
        "SELECT id, family_id, fhir_patient_id FROM care_subjects WHERE id = %s LIMIT 1;",
        [subj_uuid],
    )
    if not subj_res.rows:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "SUBJECT_ACCESS_DENIED",
            "Access denied: care subject not found.",
        )
    row = subj_res.rows[0]
    org_id = str(row.get("family_id") or "").strip()
    if not org_id:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "SUBJECT_ACCESS_DENIED",
            "Access denied: subject has no organization mapping.",
        )

    await _sweep_expired_consents(subj_uuid)
    c_res = await query(
        "SELECT scope, status, revoked_at, expires_at FROM consents WHERE subject_id = %s ORDER BY granted_at DESC;",
        [subj_uuid],
    )
    now_dt = datetime.now(timezone.utc)
    has_consent = False
    for cr in c_res.rows:
        if cr.get("revoked_at") is not None or cr.get("status") != "active":
            continue
        exp = cr.get("expires_at")
        if exp is not None:
            exp_dt = exp if isinstance(exp, datetime) else datetime.fromisoformat(str(exp))
            if exp_dt.tzinfo is None:
                exp_dt = exp_dt.replace(tzinfo=timezone.utc)
            if exp_dt <= now_dt:
                continue
        if _consent_grants_wearables(cr.get("scope")):
            has_consent = True
            break

    if not has_consent:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "CONSENT_REQUIRED",
            "Access denied: active wearable/vitals consent is required.",
        )

    raw_pat = str(row.get("fhir_patient_id") or "").strip()
    fhir_pat_id = raw_pat[len("Patient/") :] if raw_pat.startswith("Patient/") else raw_pat
    if is_fhir_server_configured() and not fhir_pat_id:
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "FHIR_MAPPING_REQUIRED",
            "Access denied: verified FHIR patient mapping required.",
        )
    return subj_uuid, org_id, fhir_pat_id


@iot_router.post("/open-wearables/webhook", status_code=status.HTTP_201_CREATED)
async def ingest_open_wearables_webhook(
    request: Request,
    payload: OpenWearablesWebhookPayload,
    delivery_id: str = Depends(_verify_svix_webhook_request),
):
    """Ingest HMAC-verified wearable telemetry with idempotent replay and concurrency control."""
    prior_response = await _claim_webhook_delivery(delivery_id)
    if prior_response is not None:
        return JSONResponse(status_code=status.HTTP_200_OK, content=prior_response)

    try:
        authorized_subject_id, org_id, fhir_pat_id = await _authorize_webhook_subject(payload.subject_id)

        bp_str = (
            f"{payload.systolic}/{payload.diastolic}"
            if payload.systolic is not None and payload.diastolic is not None
            else "120/80"
        )
        steps = payload.steps or 0
        hr = payload.heart_rate or 72
        sleep_hrs = payload.sleep_hours or 7.5

        if payload.external_user_id and payload.steps is None and payload.heart_rate is None:
            summary = await fetch_open_wearables_daily_summary(payload.external_user_id)
            if summary:
                steps = int(summary.get("steps") or steps)
                hr = int(summary.get("resting_heart_rate") or summary.get("heart_rate") or hr)
                if summary.get("sleep_seconds"):
                    sleep_hrs = round(float(summary["sleep_seconds"]) / 3600.0, 2)

        snap_res = await query(
            """
            INSERT INTO wearable_snapshots (subject_id, provider, steps, bp, sleep_hours, heart_rate)
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id;
            """,
            [authorized_subject_id, f"open-wearables:{payload.provider}", steps, bp_str, sleep_hrs, hr],
        )
        snap_id = str(snap_res.rows[0]["id"]) if snap_res.rows else f"ow-{int(datetime.now(timezone.utc).timestamp())}"

        fhir_synced = False
        if is_fhir_server_configured():
            fhir_res = await fhir_request(
                "POST",
                "Observation",
                json_body={
                    "resourceType": "Observation",
                    "status": "final",
                    "code": {
                        "coding": [{"system": "http://loinc.org", "code": "85354-9", "display": "Wearable vitals"}],
                        "text": f"Open Wearables ({payload.provider})",
                    },
                    "subject": {"reference": f"Patient/{fhir_pat_id}"},
                    "valueString": f"BP {bp_str} mmHg, HR {hr} bpm, Steps {steps}, Sleep {sleep_hrs}h",
                },
                sub="service:open-wearables-webhook",
                org_id=org_id,
                permissions=["observation:create"],
            )
            fhir_synced = bool(fhir_res and fhir_res[0] < 300)

        is_from_kestra = (request.headers.get("x-pipeline-source") or "").strip().lower() == "kestra"
        kestra_exec = None
        if not is_from_kestra:
            kestra_exec = await trigger_kestra_webhook(
                "wearables-to-fhir-sync",
                {
                    "snapshot_id": snap_id,
                    "subject_id": authorized_subject_id,
                    "provider": payload.provider,
                    "bp": bp_str,
                    "heart_rate": hr,
                    "steps": steps,
                    "sleep_hours": sleep_hrs,
                },
            )
        response_body = {
            "success": True,
            "data": {
                "snapshot_id": snap_id,
                "subject_id": authorized_subject_id,
                "provider": payload.provider,
                "bp": bp_str,
                "heart_rate": hr,
                "steps": steps,
                "sleep_hours": sleep_hrs,
                "fhir_synced": fhir_synced,
                "kestra_triggered": bool(kestra_exec),
            },
        }
        await _mark_webhook_delivery_processed(delivery_id, response_body)
        return response_body
    except BaseException:
        await _release_webhook_delivery(delivery_id)
        raise


@iot_router.post("/pipelines/trigger", status_code=status.HTTP_202_ACCEPTED)
async def trigger_data_pipeline(payload: PipelineTriggerRequest) -> dict:
    """Trigger a Kestra orchestration pipeline for wearable/FHIR or parent check-in workflows."""
    exec_res = await trigger_kestra_webhook(
        payload.flow_id,
        {"subject_id": payload.subject_id, "provider": payload.provider},
    )
    return {
        "success": True,
        "data": {
            "flow_id": payload.flow_id,
            "triggered": bool(exec_res),
            "execution": exec_res,
        },
    }
