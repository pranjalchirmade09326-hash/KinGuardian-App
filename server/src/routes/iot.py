"""IoT Device Registration & Smart Pillbox Medication Intake Ingestion Routes."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, status
from pydantic import BaseModel, Field

from src.db.pool import query
from src.services.fhir_gateway import fhir_request, is_fhir_server_configured
from src.services.open_wearables_gateway import (
    fetch_open_wearables_daily_summary,
    trigger_kestra_webhook,
)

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


@iot_router.post("/open-wearables/webhook", status_code=status.HTTP_201_CREATED)
async def ingest_open_wearables_webhook(payload: OpenWearablesWebhookPayload) -> dict:
    """Ingest normalized wearable telemetry from the-momentum/open-wearables, sync to FHIR, and trigger Kestra."""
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
        [payload.subject_id, f"open-wearables:{payload.provider}", steps, bp_str, sleep_hrs, hr],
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
                "subject": {"reference": f"Patient/{payload.subject_id}"},
                "valueString": f"BP {bp_str} mmHg, HR {hr} bpm, Steps {steps}, Sleep {sleep_hrs}h",
            },
        )
        fhir_synced = bool(fhir_res and fhir_res[0] < 300)

    kestra_exec = await trigger_kestra_webhook(
        "wearables-to-fhir-sync",
        {
            "snapshot_id": snap_id,
            "subject_id": payload.subject_id,
            "provider": payload.provider,
            "bp": bp_str,
            "heart_rate": hr,
            "steps": steps,
            "sleep_hours": sleep_hrs,
        },
    )
    return {
        "success": True,
        "data": {
            "snapshot_id": snap_id,
            "subject_id": payload.subject_id,
            "provider": payload.provider,
            "bp": bp_str,
            "heart_rate": hr,
            "steps": steps,
            "sleep_hours": sleep_hrs,
            "fhir_synced": fhir_synced,
            "kestra_triggered": bool(kestra_exec),
        },
    }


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
