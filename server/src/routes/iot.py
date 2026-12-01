"""IoT Device Registration & Smart Pillbox Medication Intake Ingestion Routes."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from typing import Literal, Optional

from fastapi import APIRouter, status
from pydantic import BaseModel, Field

from src.db.pool import query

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
