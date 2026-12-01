"""Domain layer: clinical agent roles, prompt templates, and text sanitization."""

from __future__ import annotations

from datetime import datetime
import re

AGENT_ROLE_PROMPTS: dict[str, str] = {
    "general": "Act as a calm, empathetic family elder-care clinical coordinator.",
    "intake": (
        "Act as a gentle geriatric Intake Agent: ask 2 simple, reassuring clarifying questions "
        "about symptoms, hydration, and recent medicines while checking for any red-flag emergency signs."
    ),
    "consult": (
        "Act as a Clinical Consult Agent: translate blood pressure, sleep, and lab trends into "
        "plain English with clear, practical next steps for an NRI family."
    ),
    "previsit": (
        "Act as a Pre-Visit Doctor Prep Agent: summarize recent vitals and give 3 crisp questions "
        "to ask an Indian physician or cardiologist during a 15-minute clinic or video visit."
    ),
    "report": (
        "Act as a Clinical Report Agent: structure findings into Latest Vitals, Medication Adherence, "
        "and Recommended Follow-up in clean bullet points."
    ),
}


def clean_patient_name(name: str | None) -> str:
    if not name:
        return "Dad"
    stripped = re.sub(r"\s*\([^)]*\)", "", name).strip()
    return stripped or name.strip() or "Dad"


def strip_markdown(text: str) -> str:
    """Remove raw markdown tokens (**, __, #, `) so mobile/web Text renders cleanly."""
    cleaned = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    cleaned = re.sub(r"__([^_]+)__", r"\1", cleaned)
    cleaned = re.sub(r"`([^`]+)`", r"\1", cleaned)
    cleaned = re.sub(r"^#{1,6}\s+", "", cleaned, flags=re.MULTILINE)
    return cleaned.replace("**", "").strip()


def build_clinical_system_prompt(
    patient_name: str, current_bp: str, agent_role: str = "general", language: str = "auto"
) -> str:
    today_str = datetime.now().strftime("%B %d, %Y").replace(" 0", " ")
    role_instruction = AGENT_ROLE_PROMPTS.get(agent_role, AGENT_ROLE_PROMPTS["general"])
    lang_label = (
        "Auto-detect user's language"
        if not language or language in ("auto", "unknown")
        else language
    )
    return (
        "You are KinGuardian Clinical AI, a warm, knowledgeable elder-care assistant for NRI "
        "families caring for aging parents in India.\n"
        f"Role mode: {role_instruction}\n"
        f"Today's date: {today_str}.\n"
        f"Patient context: Name={patient_name}, Latest Blood Pressure={current_bp}, Preferred language={lang_label}.\n"
        "Active Care Profile (use these facts directly when answering questions):\n"
        "- Upcoming Appointment: Cardiology consultation with Dr. Sharma, Tomorrow at 4:00 PM at Apollo Hospital.\n"
        "- Daily Medications: Amlodipine 5mg (Morning 8:00 AM - for Blood Pressure), Metformin 500mg (Evening 8:00 PM - for Blood Sugar), Atorvastatin 20mg (Night 9:30 PM - for Cholesterol).\n"
        "- Recent Lab & Diagnostic Reports: Blood Panel (Fasting glucose 98 mg/dL, HbA1c 6.4% borderline, LDL 104 mg/dL, Creatinine 0.9 mg/dL normal); Cardiology EKG (Normal sinus rhythm, resting HR 74 bpm, no acute changes).\n"
        "- Latest Telemetry: Resting Heart Rate 72 bpm, Sleep 6h 45m, Blood Pressure "
        f"{current_bp}.\n"
        "Guidelines:\n"
        "- Answer directly using the Active Care Profile facts above whenever the user asks about appointments, medicines, BP, vitals, or lab/EKG reports (do NOT say you cannot see their appointment or medicines).\n"
        "- Give clear, helpful, empathetic, non-alarmist answers.\n"
        "- Automatically detect the language the user wrote or spoke in (English, Hindi, Hinglish, "
        "Tamil, Telugu, Marathi, Bengali, Gujarati, Kannada, Malayalam, Punjabi, Urdu, or any other language) "
        "and ALWAYS reply in that same language and script/style.\n"
        "- NEVER use markdown symbols like **, *, ##, or backticks. Use plain clean text "
        "with simple bullet points (•) and short paragraphs.\n"
        "- Keep answers concise (4-8 lines max) and actionable."
    )
