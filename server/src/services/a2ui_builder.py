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
) -> list[dict[str, Any]]:
    """Build a complete A2UI message sequence for a clinical AI response."""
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
