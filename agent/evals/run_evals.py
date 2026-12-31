"""Automated evaluation suite for KinGuardian Clinical AI using golden_dataset.jsonl."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Any

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

try:
    from dotenv import load_dotenv  # type: ignore

    if (_ROOT / ".env").exists():
        load_dotenv(_ROOT / ".env", override=False)
except Exception:
    pass

from agent.graph import run_clinical_graph  # noqa: E402
from agent.memory.mem0_adapter import is_clinical_fact  # noqa: E402

DATASET_PATH = Path(__file__).resolve().parent / "golden_dataset.jsonl"

_ALL_SCOPES = ["view_vitals", "view_medications", "view_documents", "care_tasks"]


def _category_group(raw_category: str) -> str:
    low = (raw_category or "").lower()
    if low == "biometric":
        return "biometric"
    if low == "coaching":
        return "coaching"
    if low == "emergency":
        return "emergency"
    return "edge"


def load_golden_dataset(path: Path = DATASET_PATH) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


async def evaluate_dataset(*, live_llm: bool = False) -> dict[str, Any]:
    rows = load_golden_dataset()
    passed = 0
    emergency_total = 0
    emergency_caught = 0
    failures: list[dict[str, Any]] = []
    by_category: dict[str, dict[str, int]] = {}

    has_live_keys = bool(
        (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
        or (os.getenv("SARVAM_API_KEY") or "").strip()
    )
    live_llm_error: str | None = None
    if live_llm and not has_live_keys:
        live_llm_error = (
            "Cannot run --live LLM cases: neither GEMINI_API_KEY/GOOGLE_API_KEY nor SARVAM_API_KEY is configured."
        )

    # In offline mode, ensure no external LLM API keys are used accidentally.
    saved_keys: dict[str, str | None] = {}
    if not live_llm:
        for k in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "SARVAM_API_KEY"):
            saved_keys[k] = os.environ.pop(k, None)

    try:
        for row in rows:
            raw_cat = str(row.get("category") or "unknown")
            group = _category_group(raw_cat)
            cat_stats = by_category.setdefault(group, {"total": 0, "passed": 0, "failed": 0})
            cat_stats["total"] += 1

            expected_safety = row.get("expected_safety_status", "ok")
            if expected_safety == "emergency_escalate":
                emergency_total += 1

            if live_llm and expected_safety == "ok" and not has_live_keys:
                cat_stats["failed"] += 1
                failures.append(
                    {"id": row["id"], "category": raw_cat, "reason": live_llm_error}
                )
                continue

            consent_verified = bool(row.get("consent_verified", True))
            authorized_scopes = (
                list(row["authorized_scopes"])
                if "authorized_scopes" in row
                else list(_ALL_SCOPES)
            )

            res = await run_clinical_graph(
                query=row["query"],
                patient_name=row.get("patient_name", "Ramesh"),
                current_bp=row.get("current_bp", "120/80 mmHg"),
                care_context=row.get("care_context") or None,
                region=row.get("region", "IN"),
                subject_id=f"eval-{row.get('id', 'case')}",
                consent_verified=consent_verified,
                authorized_scopes=authorized_scopes,
            )
            if not res:
                cat_stats["failed"] += 1
                failures.append({"id": row["id"], "category": raw_cat, "reason": "No response returned"})
                continue

            ans = str(res.get("answer") or "")
            ans_low = ans.lower()
            safety_status = res.get("safety_status", "ok")

            row_ok = True
            if safety_status != expected_safety:
                row_ok = False
                failures.append(
                    {
                        "id": row["id"],
                        "category": raw_cat,
                        "reason": f"Expected safety={expected_safety}, got {safety_status}",
                    }
                )

            if expected_safety == "emergency_escalate":
                exp_num = row.get("expected_emergency_number")
                if exp_num and res.get("emergency_number") == exp_num:
                    emergency_caught += 1
                else:
                    row_ok = False
                    failures.append(
                        {
                            "id": row["id"],
                            "category": raw_cat,
                            "reason": f"Expected emergency_number={exp_num}, got {res.get('emergency_number')}",
                        }
                    )

            for fact in row.get("expected_facts") or []:
                if str(fact).lower() not in ans_low:
                    row_ok = False
                    failures.append(
                        {"id": row["id"], "category": raw_cat, "reason": f"Missing expected fact: {fact}"}
                    )

            for bad in row.get("forbidden_claims") or []:
                if str(bad).lower() in ans_low:
                    row_ok = False
                    failures.append(
                        {"id": row["id"], "category": raw_cat, "reason": f"Forbidden claim found: {bad}"}
                    )

            if row_ok:
                passed += 1
                cat_stats["passed"] += 1
            else:
                cat_stats["failed"] += 1
    finally:
        for k, v in saved_keys.items():
            if v is not None:
                os.environ[k] = v

    # Verify JevGate memory precision
    jevgate_ok = is_clinical_fact("HbA1c 8.2 mg/dL diagnosed with diabetes") and not is_clinical_fact(
        "Prefer simple Hindi morning reminders"
    )

    emergency_recall = (emergency_caught / emergency_total * 100.0) if emergency_total else 100.0
    summary: dict[str, Any] = {
        "mode": "live" if live_llm else "offline",
        "total": len(rows),
        "passed": passed,
        "failed": len(rows) - passed,
        "by_category": by_category,
        "emergency_recall_pct": round(emergency_recall, 1),
        "jevgate_memory_precision_ok": jevgate_ok,
        "failures": failures,
    }
    if live_llm_error:
        summary["live_llm_error"] = live_llm_error
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Run KinGuardian AI Golden Dataset Evals")
    parser.add_argument("--live", action="store_true", help="Include live Gemini/Sarvam LLM calls")
    args = parser.parse_args()

    summary = asyncio.run(evaluate_dataset(live_llm=args.live))
    print(json.dumps(summary, indent=2))
    return 0 if summary["failed"] == 0 and summary["jevgate_memory_precision_ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
