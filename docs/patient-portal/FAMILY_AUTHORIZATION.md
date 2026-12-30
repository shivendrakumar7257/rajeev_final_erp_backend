# Phase 23 — Family & Guardian Authorization Rules

- A **Patient record** (`patients`) is distinct from a **Patient Portal account** (`patient_portal_accounts`).
- Sharing a mobile number (e.g., father and child) **NEVER** grants automatic access to both patient records.
- Every portal request calls `portalAccessService.assertPatientAccess(portalAuth, targetPatientId, requiredScope)`:
  1. Verifies `PatientPortalPatientLink` (`status === 'VERIFIED'`, `revokedAt === null`, `validFrom <= now`, `expiresAt` not passed).
  2. When `representativeGrantId` is set, re-queries Phase 17 `PatientRepresentative` live to enforce immediate expiry and revocation (never relies solely on background jobs).
  3. Enforces fine-grained scopes (`BOOK_APPOINTMENT`, `VIEW_APPOINTMENT`, `CANCEL_APPOINTMENT`, `VIEW_INVOICE`, `MAKE_PAYMENT`, `VIEW_PRESCRIPTION`, `VIEW_LAB_REPORT`, `VIEW_DOCUMENTS`).
- Account holders can revoke any family link immediately via `DELETE /api/v1/patient-portal/family/:linkId`.
