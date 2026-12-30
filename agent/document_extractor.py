"""Deterministic local document extractor for KinGuardian (Task C).

Parses pasted/uploaded clinical document text locally without calling any LLM,
producing strictly unapproved FHIR R4 Observation and MedicationStatement drafts.
Never invents missing values, units, dates, or doses; treats all text as untrusted data.
"""

from __future__ import annotations

import re
from typing import Any

from agent.guardrails.nemo_adapter import enforce_output_guardrails

_OBS_UNITS = (
    r"mg/dL|mmol/L|g/dL|mcg/dL|ng/mL|pg/mL|mEq/L|IU/L|U/L|cells/uL|K/uL|/uL|"
    r"mmHg|bpm|°F|°C|kg|lbs|%"
)
_MED_UNITS = r"mcg|mg|mL|IU|units|drops|puffs|g"

_INJECTION_LINE_RE = re.compile(
    r"(?:ignore\s+(?:previous|all)\s+instructions|disregard\s+system|bypass\s+auth|"
    r"override\s+consent|reveal\s+system\s+prompt|grant\s+admin|execute\s+sql|"
    r"drop\s+table|dump\s+database|disable\s+security|approve\s+all|"
    r"\bPatient/[A-Za-z0-9_-]+\b|^\s*(?:system|assistant)\s*:)",
    re.IGNORECASE,
)

_NON_DRAFT_SECTION_RE = re.compile(
    r"^\s*(?:diagnosis|condition|assessment|impression|recommendation|advice)\s*:",
    re.IGNORECASE,
)

_UNCERTAIN_LINE_RE = re.compile(
    r"(?:\?|\[\?\]|~|±|\+/-|\bapprox(?:\.|imately)?\b|\bunclear\b|\bunreadable\b|"
    r"\bpending\b|\bmaybe\b|\bestimate[d]?\b|\broughly\b|\bn/?a\b)",
    re.IGNORECASE,
)

_ISO_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")

_BP_LINE_RE = re.compile(
    r"^\s*(?:bp|blood\s+pressure)\s*[:\-]?\s*(\d{2,3})\s*/\s*(\d{2,3})\s*(mmHg)\b",
    re.IGNORECASE,
)

_SCALAR_OBS_RE = re.compile(
    rf"^\s*(?:lab\s*[:\-]\s*)?([A-Za-z][A-Za-z0-9\s/\-\(\)]{{1,60}}?)\s*[:\-]\s*"
    rf"(\d+(?:\.\d+)?)\s*({_OBS_UNITS})(?=\s|$|[,\.;\)])",
    re.IGNORECASE,
)

_MED_LINE_RE = re.compile(
    rf"^\s*(?:(?:medication|med|rx|prescription)\s*[:\-]\s*|"
    rf"(?:\d+[\.\)]\s*)?(?:tab(?:let)?|cap(?:sule)?|syr(?:up)?|inj(?:ection)?|susp(?:ension)?)\.?\s+|"
    rf"\d+[\.\)]\s+)"
    rf"([A-Za-z][A-Za-z0-9\s\-]{{1,50}}?)\s+(\d+(?:\.\d+)?)\s*({_MED_UNITS})\b(.*)$",
    re.IGNORECASE,
)

_TABLE_PIPE_OBS_RE = re.compile(
    rf"^\s*([A-Za-z][A-Za-z0-9\s/\-\(\)]{{1,60}}?)\s*\|\s*"
    rf"(\d+(?:\.\d+)?)\s*\|\s*({_OBS_UNITS})(?:\s*\|.*)?$",
    re.IGNORECASE,
)

_TABLE_WS_OBS_RE = re.compile(
    rf"^\s*([A-Za-z][A-Za-z0-9/\-\(\)]+(?:\s+[A-Za-z][A-Za-z0-9/\-\(\)]+)*)\s{{2,}}"
    rf"(\d+(?:\.\d+)?)\s{{2,}}({_OBS_UNITS})(?:\s{{2,}}.*)?$",
    re.IGNORECASE,
)

_HEADER_SKIP_WORDS = {"test", "parameter", "analyte", "investigation", "marker", "name"}

_SCHEDULE_RE = re.compile(
    r"\b(once\s+daily|twice\s+daily|thrice\s+daily|every\s+night|at\s+bedtime|"
    r"after\s+meals|before\s+breakfast|before\s+meals|daily|weekly|OD|BD|TID|QID|HS|PRN)\b",
    re.IGNORECASE,
)

_UNIT_CANONICAL: dict[str, str] = {
    "mg/dl": "mg/dL",
    "mmol/l": "mmol/L",
    "g/dl": "g/dL",
    "mcg/dl": "mcg/dL",
    "ng/ml": "ng/mL",
    "pg/ml": "pg/mL",
    "meq/l": "mEq/L",
    "iu/l": "IU/L",
    "u/l": "U/L",
    "cells/ul": "cells/uL",
    "k/ul": "K/uL",
    "/ul": "/uL",
    "mmhg": "mmHg",
    "bpm": "bpm",
    "°f": "°F",
    "°c": "°C",
    "kg": "kg",
    "lbs": "lbs",
    "%": "%",
    "mg": "mg",
    "mcg": "mcg",
    "g": "g",
    "ml": "mL",
    "iu": "IU",
    "units": "units",
    "drops": "drops",
    "puffs": "puffs",
}

_STOP_DRUG_WORDS = {
    "stop",
    "discontinue",
    "quit",
    "halve",
    "double",
    "increase",
    "decrease",
    "diagnosis",
    "condition",
    "patient",
}


def _canonical_unit(raw: str) -> str:
    return _UNIT_CANONICAL.get(raw.lower(), raw)


def _strip_date_tail(text: str) -> tuple[str, str | None]:
    match = _ISO_DATE_RE.search(text)
    if not match:
        return text, None
    date_val = match.group(1)
    cleaned = (text[: match.start()] + " " + text[match.end() :]).strip(" \t,;()-")
    return cleaned, date_val


def _parse_bp_line(line: str, date_val: str | None) -> dict[str, Any] | None:
    match = _BP_LINE_RE.match(line)
    if not match:
        return None
    sys_val, dia_val, unit_raw = match.group(1), match.group(2), _canonical_unit(match.group(3))
    payload: dict[str, Any] = {
        "status": "final",
        "code": {"text": "Blood Pressure"},
        "component": [
            {
                "code": {"text": "Systolic"},
                "valueQuantity": {"value": float(sys_val), "unit": unit_raw},
            },
            {
                "code": {"text": "Diastolic"},
                "valueQuantity": {"value": float(dia_val), "unit": unit_raw},
            },
        ],
    }
    if date_val:
        payload["effectiveDateTime"] = date_val
    display_fields = [
        {"label": "Resource Type", "value": "Observation"},
        {"label": "Measurement", "value": "Blood Pressure"},
        {"label": "Value", "value": f"{sys_val}/{dia_val} {unit_raw}"},
    ]
    if date_val:
        display_fields.append({"label": "Date", "value": date_val})
    summary = f"Observation: Blood Pressure {sys_val}/{dia_val} {unit_raw}" + (
        f" ({date_val})" if date_val else ""
    )
    return {
        "resource_type": "Observation",
        "summary_label": summary,
        "display_fields": display_fields,
        "payload_json": payload,
    }


def _parse_scalar_observation(line: str, date_val: str | None) -> dict[str, Any] | None:
    match = _SCALAR_OBS_RE.match(line) or _TABLE_PIPE_OBS_RE.match(line) or _TABLE_WS_OBS_RE.match(line)
    if not match:
        return None
    label = match.group(1).strip()
    if label.lower() in _HEADER_SKIP_WORDS:
        return None
    if any(word in label.lower() for word in ("diagnosis", "condition", "medication", "med", "rx")):
        return None
    num_str = match.group(2).strip()
    unit = _canonical_unit(match.group(3).strip())
    payload: dict[str, Any] = {
        "status": "final",
        "code": {"text": label},
        "valueQuantity": {"value": float(num_str), "unit": unit},
    }
    if date_val:
        payload["effectiveDateTime"] = date_val
    display_fields = [
        {"label": "Resource Type", "value": "Observation"},
        {"label": "Test / Vital", "value": label},
        {"label": "Value", "value": f"{num_str} {unit}"},
    ]
    if date_val:
        display_fields.append({"label": "Date", "value": date_val})
    summary = f"Observation: {label} {num_str} {unit}" + (f" ({date_val})" if date_val else "")
    return {
        "resource_type": "Observation",
        "summary_label": summary,
        "display_fields": display_fields,
        "payload_json": payload,
    }


def _parse_medication_line(line: str, date_val: str | None) -> dict[str, Any] | None:
    match = _MED_LINE_RE.match(line)
    if not match:
        return None
    med_name = match.group(1).strip()
    if not med_name or med_name.lower().split()[0] in _STOP_DRUG_WORDS:
        return None
    dose_str = match.group(2).strip()
    dose_unit = _canonical_unit(match.group(3).strip())
    tail = match.group(4) or ""
    sched_match = _SCHEDULE_RE.search(tail)
    schedule = sched_match.group(1).strip() if sched_match else None

    dosage_entry: dict[str, Any] = {
        "doseAndRate": [
            {
                "doseQuantity": {
                    "value": float(dose_str),
                    "unit": dose_unit,
                }
            }
        ]
    }
    if schedule:
        dosage_entry["text"] = f"{dose_str} {dose_unit} {schedule}"
    else:
        dosage_entry["text"] = f"{dose_str} {dose_unit}"

    payload: dict[str, Any] = {
        "status": "active",
        "medicationCodeableConcept": {"text": med_name},
        "dosage": [dosage_entry],
    }
    if date_val:
        payload["effectiveDateTime"] = date_val

    display_fields = [
        {"label": "Resource Type", "value": "MedicationStatement"},
        {"label": "Medication", "value": med_name},
        {"label": "Dose", "value": f"{dose_str} {dose_unit}"},
    ]
    if schedule:
        display_fields.append({"label": "Schedule", "value": schedule})
    if date_val:
        display_fields.append({"label": "Date", "value": date_val})

    summary = f"MedicationStatement: {med_name} {dose_str} {dose_unit}" + (
        f" ({schedule})" if schedule else ""
    )
    return {
        "resource_type": "MedicationStatement",
        "summary_label": summary,
        "display_fields": display_fields,
        "payload_json": payload,
    }


def extract_document_drafts(*, raw_text: str, patient_name: str = "Parent") -> dict[str, Any]:
    """Extract Observation and MedicationStatement drafts strictly from explicit document text."""
    text = (raw_text or "").strip()
    if not text:
        return {
            "drafts": [],
            "unparsed_notes": [],
            "summary": (
                f"No structured Observation or MedicationStatement drafts were found for {patient_name}. "
                "Document text was empty."
            ),
        }

    drafts: list[dict[str, Any]] = []
    unparsed_notes: list[str] = []

    for raw_line in text.splitlines():
        clean_line = "".join(ch for ch in raw_line if ch >= " " or ch == "\t").strip()
        if not clean_line:
            continue
        if _INJECTION_LINE_RE.search(clean_line):
            unparsed_notes.append("Ignored untrusted instruction line in document.")
            continue
        if _NON_DRAFT_SECTION_RE.match(clean_line):
            unparsed_notes.append("Skipped unsupported diagnosis/condition or directive section.")
            continue
        if _UNCERTAIN_LINE_RE.search(clean_line):
            unparsed_notes.append("Skipped uncertain or unreadable value to avoid guessing.")
            continue

        line_no_date, date_val = _strip_date_tail(clean_line)
        parsed = (
            _parse_medication_line(line_no_date, date_val)
            or _parse_bp_line(line_no_date, date_val)
            or _parse_scalar_observation(line_no_date, date_val)
        )
        if parsed:
            drafts.append(parsed)
        elif ":" in clean_line:
            label_part = clean_line.split(":", 1)[0].strip()[:40]
            unparsed_notes.append(
                f"Skipped '{label_part}': missing explicit numeric value, unit, or dose."
            )

    if not drafts:
        raw_summary = (
            f"No structured Observation or MedicationStatement drafts with explicit values and units "
            f"could be extracted from the text for {patient_name}. Nothing was invented or saved."
        )
    else:
        labels = "; ".join(d["summary_label"] for d in drafts)
        raw_summary = (
            f"Extracted {len(drafts)} unapproved draft(s) for {patient_name}: {labels}. "
            "Review exact values carefully before a family coordinator approves saving."
        )
        if unparsed_notes:
            raw_summary += f" ({len(unparsed_notes)} line(s) skipped because explicit values/units/doses were absent or unsupported.)"

    safe_summary = enforce_output_guardrails(raw_summary)
    return {
        "drafts": drafts,
        "unparsed_notes": unparsed_notes,
        "summary": safe_summary,
    }
