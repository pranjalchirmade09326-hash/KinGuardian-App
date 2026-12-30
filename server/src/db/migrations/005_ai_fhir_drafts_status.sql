-- Update ai_fhir_drafts status constraint to support in-flight locking and unconfirmed check state
ALTER TABLE ai_fhir_drafts DROP CONSTRAINT IF EXISTS ai_fhir_drafts_status_check;
ALTER TABLE ai_fhir_drafts
    ADD CONSTRAINT ai_fhir_drafts_status_check
    CHECK (status IN ('draft', 'saving', 'committed', 'needs_check', 'discarded'));
