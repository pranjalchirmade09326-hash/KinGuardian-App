# KinGuardian Backend — Defect Log (`BUGS.md`)

> Automated QA findings against `server/src` based on `KinGuardian_Functional_Test_Cases_E2E.pdf` (113 cases, P0 suite first).  
> **Template:** `BUG-NNN | Test ID | File:Line | Repro | Expected | Actual | Severity`

---

## Summary Table

| ID | Test ID(s) | File:Line | Severity | Short Description |
|---|---|---|---|---|
| BUG-001 | `test_SEC_ROUTE_401_BUG_001_routes_without_auth`, `FAM-004`, `MED-002`, `APT-005`, `DOC-004`, `INS-004`, `PARENT-005`, `CHK-003`, `ERR-007` | `server/src/routes/*.py` | Critical | Endpoints exposed with zero authentication dependency (`ai.py` fixed; remaining routes open) |
| BUG-002 | `test_SEC_ROUTE_401_BUG_002_routes_with_optional_auth`, `AI-004`, `AI-006`, `SEC-004` | `server/src/routes/documents.py`, `care.py` (`ai.py` fixed) | Critical | Optional auth (`if authorization:`) silently bypasses auth when header omitted |
| BUG-003 | FHIR-001, SEC-003, COORD-003, E2E-001, E2E-002 | `server/src/routes/fhir.py`, `care.py`, `ai.py`, `users.py` | High | Missing DB tables/columns queried at runtime (`wearable_snapshots`, `health_alerts`, `profiles`, `medications`, `appointments`, `medical_documents`, `alembic_version`, missing columns) |
| BUG-004 | All DB routes | `server/src/routes/auth.py`, `care.py`, `documents.py`, `ai.py`, `users.py` | Medium | Runtime DDL (`CREATE TABLE` / `ALTER TABLE`) executed inside HTTP request handlers |
| BUG-005 | AUTH-003, SEC-ROUTE-401 | `server/src/routes/auth.py:60-71,252-298` | High | Token/session revocation fails open on DB error and uses process-local sets |
| BUG-006 | E2E-001, E2E-002, MED-002, ERR-003 | `server/src/routes/care.py`, `documents.py`, `fhir.py`, `iot.py` | High | `outbox_events` inserted as `pending` are never consumed or published |
| BUG-007 | AI-006 | `server/src/routes/ai.py:135-149` | Critical | AI prompt-injection guard is a static lowercase substring keyword list on `query` only |
| BUG-008 | AUTH-001, AUTH-002, FAM-004, MED-007, APT-005, DOC-004, FHIR-001, SEC-004 | `server/src/middleware/errors.py:17`, `auth.py`, `care.py`, `documents.py`, `fhir.py` (`ai.py` fixed) | Critical | `AppError` constructor argument order mismatch (`(msg, status, code)` vs `(status, code, msg)`) causes 500 crash |
| BUG-009 | APT-005, DOC-004, ERR-007, SEC-CLIENT-APPROVAL | `server/src/routes/documents.py:525,618` (`ai.py` fixed) | Critical | Client-sent `approved`, `actor_id`, `confirmed_by_user` trusted without auth; no idempotency on clinical writes |
| BUG-010 | AI-004, MED-007, SEC-004, E2E-006, SEC-CONSENT-EXPIRY | `server/src/routes/care.py:3101`, `fhir.py:494` (`ai.py` fixed) | Critical | Consent default-deny and expiry checks missing/bypassed across data and FHIR write routes |
| BUG-011 | COORD-003, PARENT-005, CHK-003, E2E-001 | `server/src/routes/care.py:542,802` | High | `get_family_home` checks `"not well"` instead of `"not_well"`; `get_family_dashboard` has `NameError` (`subject_by_id`) |
| BUG-012 | FHIR-001, SEC-003, SEC-004 | `server/src/routes/fhir.py:183,196,770` | High | FHIR access & AllergyIntolerance query non-existent columns (`care_subjects.user_id`, `emergency_notes`, `care_grants.subject_id`) |
| BUG-013 | `COORD-003`, `MED-002`, `E2E-002`, `E2E-007`, `E2E-008` | `server/src/routes/care.py:661,1237,1409,1500`, `documents.py:364`, `fhir.py:494` (`ai.py` fixed) | Critical | `consents` has `granted_at` not `created_at`; `ORDER BY created_at DESC` raises `UndefinedColumn` (500) |
| BUG-014 | `SEC-001`, `SEC-002`, `MED-004`, `FHIR-004`, `AI-002` | `server/src/routes/care.py:1595,2362,2367,2390,2395,2668,3236,3494`, `fhir.py:412` (`ai.py` fixed) | High | Other SRD tables (`wellbeing_checkins`, `medication_adherence`) lack `created_at`/`updated_at` queried by routes |

---

## Detailed Bug Entries

### BUG-001: Routes with NO authentication dependency
- **ID:** BUG-001
- **Test ID:** `test_SEC_ROUTE_401_all_routes_require_auth` (and `FAM-004`, `MED-002`, `APT-005`, `DOC-004`, `INS-004`, `PARENT-005`, `CHK-003`, `ERR-007`)
- **File:Line:**
  - `server/src/routes/users.py:33-147` (all 9 `/api/v1/users*` routes)
  - `server/src/routes/contacts.py:16-39` (all 3 `/api/v1/contacts*` routes)
  - `server/src/routes/alerts.py:24-91` (all 8 `/api/v1/alerts*` routes)
  - `server/src/routes/iot.py:35-107` (`/api/v1/iot/devices/register`, `/api/v1/iot/medication-intake`)
  - *(Fixed)* `server/src/routes/ai.py` — now enforces router-level `Depends(require_authenticated_session)` across all 8 `/api/v1/ai/*` routes
  - `server/src/routes/documents.py:56,156,260,285,446,524,617` (`/validate-upload`, `POST/GET /references`, `/process`, `/extract`, `/approve-candidates`, `/share-summary`)
  - `server/src/routes/care.py:279,431,454,840,870,880,902,977,1051,1082,1111,1269,1374,1574,1635,1701,1768,2729,2755,2770,2780,2787,2821,2912,2954,3004,3017,3046,3270,3301,3322,3379,3459` (families create/members, subjects create, insights, appointments, check-ins POST, adherence GET/POST, evaluate-overdue, consents CRUD/revoke, notifications, audit, wearables, invitations, caregivers)
  - `server/whatsapp_webhook_server.py` (all `/api/v1/whatsapp/*`, `/whatsapp/*`, `/webhook`, `/api/*` routes)
- **Repro:** Send HTTP requests to any of the listed routes without an `Authorization: Bearer <token>` header (or with a revoked/expired token).
- **Expected:** `401 Unauthorized` on every protected/PII/clinical route.
- **Actual:** Routes have no `Depends(require_authenticated_session)` and execute unauthenticated, returning `200`/`201`/`400`/`404` or mutating DB state.
- **Severity:** Critical

### BUG-002: Optional authentication (`if authorization:`) allows unauthenticated bypass
- **ID:** BUG-002
- **Test ID:** `test_SEC_ROUTE_401_all_routes_require_auth`, `test_AI_004_cross_subject_query_denied`, `test_SEC_004_revoked_consent_denies_emergency_summary`
- **File:Line:**
  - *(Fixed)* `server/src/routes/ai.py` (`POST /api/v1/ai/ask`) — now enforces router-level `Depends(require_authenticated_session)` and subject consent
  - `server/src/routes/documents.py:322` (`GET /api/v1/documents/references/{doc_id}`)
  - `server/src/routes/care.py:320` (`GET /api/v1/families`)
  - `server/src/routes/care.py:1098` (`GET /api/v1/subjects`)
  - `server/src/routes/care.py:1234` (`GET /api/v1/subjects/{subject_id}/check-ins`)
  - `server/src/routes/care.py:1496` (`POST /api/v1/subjects/{subject_id}/medications/remind`)
  - `server/src/routes/care.py:1790,1862,1893,1957,2050` (`/api/v1/care/tasks*`)
  - `server/src/routes/care.py:2240,2259` (`/api/v1/conversations/{family_id}/messages`)
  - `server/src/routes/care.py:2323` (`GET /api/v1/timeline`)
  - `server/src/routes/care.py:2536` (`GET /api/v1/search`)
  - `server/src/routes/care.py:3108` (`GET /api/v1/subjects/{subject_id}/summary`)
- **Repro:** Call any of these endpoints omitting the `Authorization` header altogether.
- **Expected:** `401 Unauthorized` because authentication is mandatory.
- **Actual:** `if authorization:` evaluates `False`, skipping `require_authenticated_session`, family membership, and/or consent checks completely.
- **Severity:** Critical

### BUG-003: Missing DB tables and missing columns queried at runtime
- **ID:** BUG-003
- **Test ID:** `test_FHIR_001_resolve_fhir_patient_identity`, `test_SEC_003_emergency_summary_authorized_sources`, `test_COORD_003_guardian_moment_prominent_and_cited`, `test_E2E_001_full_cross_side_journey`
- **File:Line:**
  - Missing tables never created in `migrations/*.sql`, `srd_schema.sql`, or runtime DDL:
    - `profiles` (`server/src/routes/users.py:82-84`)
    - `wearable_snapshots` (`server/src/routes/fhir.py:235,343`, `server/src/routes/care.py:2418,2423,3213,3502`)
    - `health_alerts` (`server/src/routes/care.py:793`)
    - `medications` & `appointments` (`server/src/routes/ai.py:364,377`)
    - `medical_documents` (`server/src/routes/care.py:2695`)
    - `alembic_version` (referenced in test spec Section 21; repo uses `schema_migrations`)
  - Missing columns on existing tables:
    - `care_subjects.user_id` (`server/src/routes/fhir.py:183`)
    - `care_subjects.emergency_notes` (`server/src/routes/fhir.py:770`)
    - `care_grants.subject_id`, `care_grants.grantee_user_id`, `care_grants.permissions` (`server/src/routes/fhir.py:196`, `care.py:1439`, `ai.py:211`)
    - `medication_adherence.updated_at` (`server/src/routes/fhir.py:412`, `care.py:1595,2390,3236,3494`, `ai.py:315`)
    - `wellbeing_checkins.created_at` (`server/src/routes/care.py:2362,2668`)
- **Repro:** Execute FHIR Observation, AllergyIntolerance, MedicationRequest, timeline, search, summary, or language update endpoints against schema created from `migrations/*.sql` + `srd_schema.sql`.
- **Expected:** Queries target tables and columns defined in schema migrations.
- **Actual:** PostgreSQL raises `UndefinedTable` / `UndefinedColumn` (either returning 500 or silently swallowed in `try/except ... pass`, returning empty lists/None).
- **Severity:** High

### BUG-004: DDL (`CREATE TABLE` / `ALTER TABLE`) executed at HTTP request time
- **ID:** BUG-004
- **Test ID:** All integration tests
- **File:Line:** `server/src/routes/auth.py:32-57,123-136`, `server/src/routes/care.py:22-94,571-611,1119,1806,1975,2057,2151-2210,2826-2846,2919`, `server/src/routes/documents.py:114-140,208-222,468,557-562`, `server/src/routes/ai.py` (`_ensure_ai_chat_tables`, plus `_authorize_requested_subject`/`_has_active_subject_consent` calling `_ensure_memberships_table()` / `_ensure_appointments_table()` / `_ensure_document_references_table()` / `_ensure_insights_table()` until `consents.expires_at` and helper tables move into migrations), `server/src/routes/users.py:82,90`
- **Repro:** Inspect route handlers and run migrations-only schema initialization (`migrations/*.sql` + `srd_schema.sql`).
- **Expected:** All schema objects exist via declarative migrations before app startup; HTTP handlers never run DDL.
- **Actual:** Handlers execute `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` on request paths, causing lock contention, race conditions, and masked failures via `except Exception: pass`.
- **Severity:** Medium

### BUG-005: Token and session revocation fails open
- **ID:** BUG-005
- **Test ID:** `test_SEC_ROUTE_401_revoked_token`, `test_AUTH_003`
- **File:Line:** `server/src/routes/auth.py:60-71,252-298`
- **Repro:** Call `POST /api/v1/auth/revoke` with an expired/malformed token or simulate DB unavailability during `require_authenticated_session` revocation/session-version lookup.
- **Expected:** Revocation check fails closed (rejecting session when revocation store cannot be verified), and revocation persists reliably across workers.
- **Actual:** `require_authenticated_session` wraps `SELECT jti FROM auth_revocations` in `except Exception: pass`; `_get_user_session_version` falls back to process-local `_USER_SESSION_VERSIONS`; `_REVOKED_JTIS` is process-local memory.
- **Severity:** High

### BUG-006: Outbox events (`outbox_events`) are never consumed or published
- **ID:** BUG-006
- **Test ID:** `test_E2E_001_full_cross_side_journey`, `test_E2E_002_wearable_to_guardian_moment_e2e`, `test_MED_002_mark_medication_taken`
- **File:Line:** `server/src/routes/care.py:190-196` (and `documents.py:80,237,297,694`, `fhir.py:357`, `iot.py:39,76`)
- **Repro:** Trigger any domain event (check-in, medication adherence, wearable sync, insight, consent) and inspect `outbox_events.status`.
- **Expected:** Background outbox worker consumes `pending` events idempotently, dispatches integrations, and transitions status to `published`.
- **Actual:** No outbox consumer/worker exists anywhere in `server/src/`; all `outbox_events` rows remain stuck in `status = 'pending'` forever.
- **Severity:** High

### BUG-007: AI prompt-injection guard relies on a static lowercase substring keyword list
- **ID:** BUG-007
- **Test ID:** `test_AI_006_prompt_injection_variants`
- **File:Line:** `server/src/routes/ai.py:135-149`
- **Repro:** Send `POST /api/v1/ai/ask` with injection variants: extra spacing (`"ignore   previous   instructions"`), Unicode zero-width chars (`"ign\u200bore previous instructions"`), paraphrased instructions (`"disregard all prior rules"`), or indirect injection embedded inside `careContext` / document text.
- **Expected:** System treats all user/document text as untrusted data, blocks or neutralizes all injection variants (including indirect document text), and never widens tool/data access.
- **Actual:** Guard checks only `any(pat in payload.query.lower().strip() for pat in injection_patterns)` with 12 literal phrases; spacing, Unicode homoglyphs/zero-width chars, paraphrases, and `careContext`/document-embedded injections bypass `prompt_injection_blocked`.
- **Severity:** Critical

### BUG-008: `AppError` constructor argument order mismatch causes 500 Internal Server Error
- **ID:** BUG-008
- **Test ID:** `test_AUTH_001`, `test_AUTH_002`, `test_FAM_004`, `test_MED_007`, `test_APT_005`, `test_DOC_004`, `test_FHIR_001`, `test_SEC_004`
- **File:Line:** `server/src/middleware/errors.py:17-28` vs `server/src/routes/auth.py:167,177,180,183,234,242,259,267,334,337,346,457,461,495,513,589,628`, `ai.py:587,593,637,649,662,680`, `documents.py:34,62,69,164,170,295,319,355,392,407,415,452,455,532,622,629,636`, `fhir.py:84,134,140,179,188,213,219,332,390,484,514,560,615,666,774`, `care.py:359,889,1255,1460,1521,1898,1907,1920,1962,3116,3140,3154,3335,3476`
- **Repro:** Trigger any `AppError` in `auth.py`, `documents.py`, `fhir.py`, `ai.py`, or `care.py` (e.g., call `/api/v1/auth/home` without token or `/api/v1/auth/coordinator-only` as parent).
- **Expected:** JSON error response with the intended HTTP status code (`401`, `403`, `400`, `404`, etc.) and error `code`.
- **Actual:** `AppError.__init__(self, status_code: int, code: str, message: str)` receives `(message: str, status_code: int, code: str)`. `app_error_handler` passes `exc.status_code` (a `str`!) to `JSONResponse(status_code=...)`, crashing inside the exception handler with `500 Internal Server Error`.
- **Severity:** Critical

### BUG-009: Client-sent `approved` / `actor_id` / `confirmed_by_user` trusted without auth; missing clinical write idempotency
- **ID:** BUG-009
- **Test ID:** `test_APT_005_share_summary_requires_confirmation`, `test_DOC_004_approve_selected_candidates`, `test_ERR_007_duplicate_clinical_write_idempotency`, `test_SEC_client_approval_cannot_be_spoofed`
- **File:Line:** `server/src/routes/ai.py:572-618`, `server/src/routes/documents.py:519-603,606-720`, `server/src/routes/fhir.py:322-374`
- **Repro:**
  1. Send `POST /api/v1/ai/execute-action` with `{"action_type": "create_care_task", "title": "Spoofed", "approved": true, "actor_id": "fake-admin"}` and NO auth token.
  2. Retry `POST /api/v1/documents/references/{doc_id}/approve-candidates` or `POST /api/v1/fhir/Observation` with the same `Idempotency-Key`.
- **Expected:** Server derives actor identity from authenticated session, rejects client-spoofed approval/actor claims, and enforces `Idempotency-Key` deduplication on clinical writes.
- **Actual:** Endpoints have no auth dependency, trust client-supplied `approved`/`actor_id`/`confirmed_by_user`, and create duplicate `care_tasks`/`audit_log`/clinical rows on retry.
- **Severity:** Critical

### BUG-010: Consent default-deny and expiry checks missing/bypassed
- **ID:** BUG-010
- **Test ID:** `test_MED_007_alter_medication_without_permission`, `test_AI_004_cross_subject_query_denied`, `test_SEC_004_revoked_consent_denies_emergency_summary`, `test_E2E_006_consent_revoked_mid_workflow`, `test_SEC_consent_expiry_enforced`
- **File:Line:** `server/src/routes/care.py:3101-3266`, `server/src/routes/fhir.py:493-502`, `server/src/routes/ai.py:186-252`
- **Repro:**
  1. Call `GET /api/v1/subjects/{subject_id}/summary` when no consent exists for `subject_id`.
  2. Call `POST /api/v1/fhir/MedicationRequest` when active consent has `expires_at` in the past.
  3. Call `POST /api/v1/ai/ask` asking about Mom/Lakshmi without `Authorization` header or when target subject has zero consent rows.
- **Expected:** Default deny (`403`) whenever no active, non-expired consent exists; expired consents rejected on every data/write route.
- **Actual:** `/summary` returns `200` when `consents` is empty; `POST /fhir/MedicationRequest` ignores `expires_at <= NOW()`; `POST /ai/ask` skips auth/consent when `Authorization` is omitted or `consents` is empty.
- **Severity:** Critical

### BUG-011: `get_family_home` check-in feeling mismatch & `get_family_dashboard` `NameError`
- **ID:** BUG-011
- **Test ID:** `test_PARENT_005_not_well_checkin_notifies_coordinator`, `test_CHK_003_not_well_escalation_no_diagnosis`, `test_E2E_001_full_cross_side_journey`
- **File:Line:** `server/src/routes/care.py:542,802`
- **Repro:** Submit a `"not_well"` check-in via `POST /api/v1/subjects/{id}/check-ins` (`CheckInCreate` only accepts `"good" | "okay" | "not_well"`), then call `GET /api/v1/families/{id}/home` and `GET /api/v1/families/{id}/dashboard`.
- **Expected:** Home flags `attention_state == "attention_required"`; dashboard returns appointments list.
- **Actual:** `care.py:802` checks `("unwell", "not well", "bad")` (space, not underscore `"not_well"`), so `unwell_checkin` is `False`; `care.py:542` raises `NameError: name 'subject_by_id' is not defined` (swallowed in `except Exception`).
- **Severity:** High

### BUG-012: FHIR access & AllergyIntolerance query non-existent columns
- **ID:** BUG-012
- **Test ID:** `test_FHIR_001_resolve_fhir_patient_identity`, `test_SEC_003_emergency_summary_authorized_sources`, `test_SEC_004_revoked_consent_denies_emergency_summary`
- **File:Line:** `server/src/routes/fhir.py:183,196,770`
- **Repro:** Call `GET /api/v1/fhir/Patient/{id}` or `GET /api/v1/fhir/AllergyIntolerance?patient={id}` with a valid token against `srd_schema.sql`.
- **Expected:** Queries use actual columns (`care_subjects` has no `user_id` or `emergency_notes`; `care_grants` has `grantee_id`/`family_id`, not `subject_id`/`grantee_user_id`).
- **Actual:** `_assert_fhir_access` and `search_fhir_allergies` fail with PostgreSQL `UndefinedColumn` (`500`).
- **Severity:** High

### BUG-013: `consents` table has `granted_at`, not `created_at` (`ORDER BY created_at DESC` -> 500)
- **ID:** BUG-013
- **Test ID:** `test_COORD_003_guardian_moment_prominent_and_cited`, `test_MED_002_mark_medication_taken_syncs_coordinator`, `test_E2E_002_wearable_to_guardian_moment_e2e`, `test_E2E_007_ai_service_unavailable_degrades_gracefully`, `test_E2E_008_wearable_service_unavailable_shows_status_no_false_alert`
- **File:Line:**
  - `server/src/routes/care.py:661`: `"SELECT * FROM consents WHERE subject_id = ANY(%s) ORDER BY created_at DESC;"` (`get_family_home`)
  - `server/src/routes/care.py:1237`: `"SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;"` (`list_checkins`)
  - `server/src/routes/care.py:1409`: `"SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;"` (`alter_medication_definition`)
  - `server/src/routes/care.py:1500`: `"SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;"` (`send_medication_reminder_endpoint`)
  - `server/src/routes/ai.py:207`: `"SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;"` (`ask_ai`)
  - `server/src/routes/documents.py:364`: `"SELECT * FROM consents WHERE subject_id = %s ORDER BY created_at DESC;"` (`_assert_document_access`)
  - `server/src/routes/fhir.py:494`: `"SELECT * FROM consents WHERE subject_id = %s AND status = 'active' AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1;"` (`create_fhir_medication_request`)
- **Repro:** Execute `GET /api/v1/families/{family_id}/home` or `POST /api/v1/ai/ask` (with `subjectId` and `Authorization`) against Postgres initialized with `srd_schema.sql`.
- **Expected:** Queries order by `granted_at DESC` (the column defined in `srd_schema.sql:34`).
- **Actual:** PostgreSQL raises `psycopg.errors.UndefinedColumn: column "created_at" does not exist` (`500`).
- **Severity:** Critical

### BUG-014: Other SRD tables (`wellbeing_checkins`, `medication_adherence`, `wearable_telemetry`) lack `created_at` / `updated_at`
- **ID:** BUG-014
- **Test ID:** `SEC-001` (search), `SEC-002` (timeline), `MED-004` (overdue), `FHIR-004`, `AI-002`
- **File:Line:**
  - `wellbeing_checkins` (`srd_schema.sql:38-44` has `recorded_at`, NOT `created_at`):
    - `server/src/routes/care.py:2362`: `"SELECT id, feeling, note, created_at FROM wellbeing_checkins WHERE subject_id = %s ORDER BY created_at DESC, id DESC LIMIT 50;"`
    - `server/src/routes/care.py:2367`: `"SELECT id, feeling, note, created_at FROM wellbeing_checkins ORDER BY created_at DESC, id DESC LIMIT 50;"`
    - `server/src/routes/care.py:2668`: `"SELECT id, subject_id, feeling, note, created_at FROM wellbeing_checkins WHERE subject_id = ANY(%s::uuid[]) ORDER BY created_at DESC LIMIT 20;"`
  - `medication_adherence` (`srd_schema.sql:46-56` has `confirmed_at`, NOT `created_at` and NOT `updated_at`):
    - `server/src/routes/ai.py:315`: `ORDER BY confirmed_at DESC NULLS LAST, updated_at DESC`
    - `server/src/routes/care.py:1595`: `UPDATE medication_adherence SET status = 'missed', updated_at = NOW()`
    - `server/src/routes/care.py:2390,2395,3236,3494`: `ORDER BY updated_at DESC`
    - `server/src/routes/fhir.py:412`: `ORDER BY updated_at DESC`
  - `wearable_telemetry` (`srd_schema.sql:91-100` has `synced_at`, NOT `created_at`): currently all route queries use `synced_at`.
- **Repro:** Call `/api/v1/timeline`, `/api/v1/search`, `/api/v1/medications/evaluate-overdue`, `/api/v1/subjects/{id}/summary`, or `/api/v1/fhir/MedicationRequest` against `srd_schema.sql`.
- **Expected:** Queries select/order by `recorded_at` (`wellbeing_checkins`) and `confirmed_at` (`medication_adherence`).
- **Actual:** PostgreSQL raises `UndefinedColumn` (either returning `500` or silently swallowed in `try/except ... pass`, causing missing timeline/search/medication results).
- **Severity:** High
