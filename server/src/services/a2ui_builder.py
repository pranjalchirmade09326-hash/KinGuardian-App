"""A2UI (Agent-to-User Interface) v1 protocol generator for KinGuardian Clinical AI.

Produces coherent sequences of A2UI messages:
  1. surfaceUpdate   — declarative component tree from trusted host catalog
  2. dataModelUpdate — decoupled reactive JSON state bound via JSON pointers
  3. beginRendering  — explicit render signal once surface + data are coherent
"""

from __future__ import annotations

from typing import Any, Optional


def build_clinical_a2ui_messages(
    *,
    surface_id: str,
    patient_name: str,
    current_bp: str,
    answer: str,
    citations: list[str],
    suggested_follow_ups: list[str],
    proposed_action: Optional[dict[str, Any]] = None,
    proposed_fhir_drafts: Optional[list[dict[str, Any]]] = None,
) -> list[dict[str, Any]]:
    """Build a complete A2UI message sequence for a clinical AI response."""
    draft_items = list(proposed_fhir_drafts or [])
    draft_card_ids = [f"fhir-draft-card-{idx}" for idx in range(len(draft_items))]
    components: list[dict[str, Any]] = [
        {
            "id": "root",
            "component": {
                "Card": {
                    "child": "main-col",
                    "variant": "elevated",
                }
            },
        },
        {
            "id": "main-col",
            "component": {
                "Column": {
                    "children": [
                        "header-row",
                        "vitals-row",
                        "answer-text",
                        *(["action-btn"] if proposed_action and proposed_action.get("policy_permitted") else []),
                        *draft_card_ids,
                    ],
                    "gap": 10,
                }
            },
        },
        {
            "id": "header-row",
            "component": {
                "Row": {
                    "children": ["patient-badge", "status-badge"],
                    "justify": "space-between",
                }
            },
        },
        {
            "id": "patient-badge",
            "component": {
                "Badge": {
                    "text": {"path": "/patient/name"},
                    "tone": "info",
                }
            },
        },
        {
            "id": "status-badge",
            "component": {
                "Badge": {
                    "text": {"literalString": "FHIR + Telemetry Grounded"},
                    "tone": "success",
                }
            },
        },
        {
            "id": "vitals-row",
            "component": {
                "Row": {
                    "children": ["bp-metric", "sources-metric"],
                    "gap": 10,
                }
            },
        },
        {
            "id": "bp-metric",
            "component": {
                "Metric": {
                    "label": {"literalString": "Latest BP"},
                    "value": {"path": "/vitals/bp"},
                }
            },
        },
        {
            "id": "sources-metric",
            "component": {
                "Metric": {
                    "label": {"literalString": "Grounded Sources"},
                    "value": {"path": "/meta/sourceCount"},
                }
            },
        },
        {
            "id": "answer-text",
            "component": {
                "Text": {
                    "text": {"path": "/ai/answer"},
                    "usageHint": "body",
                }
            },
        },
    ]

    if proposed_action and proposed_action.get("policy_permitted"):
        components.append(
            {
                "id": "action-btn",
                "component": {
                    "Button": {
                        "label": {"path": "/action/title"},
                        "action": {
                            "name": "approve_care_task",
                            "context": {
                                "action_type": proposed_action.get("action_type"),
                                "title": proposed_action.get("title"),
                            },
                        },
                    }
                },
            }
        )

    fhir_draft_data: list[dict[str, Any]] = []
    for idx, draft in enumerate(draft_items):
        fields = list(draft.get("display_fields") or [])
        field_ids: list[str] = [f"fhir-draft-badge-{idx}"]
        components.append(
            {
                "id": f"fhir-draft-badge-{idx}",
                "component": {
                    "Badge": {
                        "text": {"path": f"/fhirDrafts/{idx}/resource_type"},
                        "tone": "info",
                    }
                },
            }
        )
        field_entries: dict[str, str] = {}
        for f_idx, field in enumerate(fields):
            fid = f"fhir-draft-{idx}-field-{f_idx}"
            key_name = f"field_{f_idx}"
            field_entries[key_name] = f"{field.get('label', '')}: {field.get('value', '')}"
            field_ids.append(fid)
            components.append(
                {
                    "id": fid,
                    "component": {
                        "Text": {
                            "text": {"path": f"/fhirDrafts/{idx}/fields/{key_name}"},
                            "usageHint": "body",
                        }
                    },
                }
            )

        if draft.get("can_approve") and draft.get("draft_id"):
            btn_id = f"fhir-draft-approve-btn-{idx}"
            field_ids.append(btn_id)
            components.append(
                {
                    "id": btn_id,
                    "component": {
                        "Button": {
                            "label": {"literalString": "Save to Health Record"},
                            "action": {
                                "name": "approve_fhir_write",
                                "context": {
                                    "draft_id": draft.get("draft_id"),
                                    "resource_type": draft.get("resource_type"),
                                    "subject_id": draft.get("subject_id"),
                                },
                            },
                        }
                    },
                }
            )
        else:
            note_id = f"fhir-draft-readonly-{idx}"
            field_ids.append(note_id)
            components.append(
                {
                    "id": note_id,
                    "component": {
                        "Text": {
                            "text": {"literalString": "Read-only preview: only a family coordinator can save drafts."},
                            "usageHint": "caption",
                        }
                    },
                }
            )

        col_id = f"fhir-draft-col-{idx}"
        components.append(
            {
                "id": col_id,
                "component": {
                    "Column": {
                        "children": field_ids,
                        "gap": 6,
                    }
                },
            }
        )
        components.append(
            {
                "id": f"fhir-draft-card-{idx}",
                "component": {
                    "Card": {
                        "child": col_id,
                        "variant": "outlined",
                    }
                },
            }
        )
        fhir_draft_data.append(
            {
                "draft_id": draft.get("draft_id"),
                "resource_type": draft.get("resource_type"),
                "summary_label": draft.get("summary_label"),
                "fields": field_entries,
            }
        )

    data_contents: dict[str, Any] = {
        "patient": {"name": patient_name},
        "vitals": {"bp": current_bp},
        "ai": {"answer": answer},
        "meta": {"sourceCount": f"{len(citations)} verified"},
        "citations": citations,
        "followUps": suggested_follow_ups,
    }
    if proposed_action:
        data_contents["action"] = {
            "title": f"Approve: {proposed_action.get('title', 'Care Task')}",
            "type": proposed_action.get("action_type"),
        }
    if fhir_draft_data:
        data_contents["fhirDrafts"] = fhir_draft_data

    return [
        {
            "surfaceUpdate": {
                "surfaceId": surface_id,
                "components": components,
            }
        },
        {
            "dataModelUpdate": {
                "surfaceId": surface_id,
                "contents": data_contents,
            }
        },
        {
            "beginRendering": {
                "surfaceId": surface_id,
                "root": "root",
            }
        },
    ]
