# Phase 17 — Patient Merge Workflow

1. Staff identifies duplicate candidates via `POST /api/v1/patients/check-duplicates` or `GET /api/v1/patients/duplicate-candidates`.
2. Requester submits `POST /api/v1/patients/merge-requests` specifying `sourcePatientId`, `targetPatientId`, and `reason`.
3. System generates an `impactPreview` and `conflictFlags` (e.g., `DIFFERENT_DATE_OF_BIRTH`, `DIFFERENT_GENDER`, `DIFFERENT_PORTAL_ACCOUNTS`).
4. A **separate** authorized reviewer with `PATIENT_MERGE_APPROVE` calls `POST /api/v1/patients/merge-requests/:id/approve`. Self-approval is strictly rejected with `403 SELF_APPROVAL_FORBIDDEN`.
5. Inside a transaction with deterministic row locking (`ORDER BY id FOR UPDATE`):
   - Verifies neither record is already merged and no cycle exists.
   - Blocks automatically if distinct portal accounts exist.
   - Relinks documents, medical history, allergies, and non-primary addresses/emergency contacts.
   - **Never** auto-transfers guardian/representative grants, consents, family links, or portal credentials.
   - Marks source record `MERGED` (read-only alias pointing to `canonicalPatientId`) and records an immutable `PatientAlias` so lookups by the old UHID resolve safely.
