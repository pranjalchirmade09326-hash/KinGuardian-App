-- Schema setup for server-stored single-use AI FHIR extraction drafts
CREATE TABLE IF NOT EXISTS ai_fhir_drafts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject_id UUID NOT NULL REFERENCES care_subjects(id) ON DELETE CASCADE,
    family_id UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    resource_type VARCHAR(64) NOT NULL CHECK (resource_type IN ('Observation', 'MedicationStatement')),
    summary_label TEXT NOT NULL,
    payload_json JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'saving', 'committed', 'needs_check', 'discarded')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    committed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_fhir_drafts_user_subject_status
    ON ai_fhir_drafts (user_id, subject_id, status);
