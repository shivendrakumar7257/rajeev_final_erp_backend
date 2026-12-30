# Phase 17 — Centralized Patient Management Module: Implementation Report

**Organization:** Dr. Rajeev's Abhi Healthcare  
**Project:** `rajeev_final_erp_backend`  
**Scope:** Backend-only modular implementation integrated into existing Phase 1–16 ERP architecture.

## Summary of Delivered Capabilities

- **Centralized Patient Registry** (`src/modules/patient-management/patient-registration/`, `patient-profiles/`): One permanent organization-scoped UHID across all branches (Delhi, Noida, Patna, etc.) decoupled from appointments, billing, and future portal accounts.
- **Atomic UHID Generation** (`patient.helpers.ts` → `allocateNextUhid`): Concurrency-safe PostgreSQL `INSERT ... ON CONFLICT DO UPDATE RETURNING` counter table (`patient_uhid_counters`), configurable prefix/padding/year rollover, never uses `COUNT(*) + 1`.
- **RBAC & Dynamic Module Binding** (`patient-access/`): Bound to existing `ErpModule` table via `PatientConfiguration`. 35 granular `PatientCapability` values with default-deny enforcement. Clinical/PHI capabilities (`PATIENT_MEDICAL_HISTORY_*`, `PATIENT_ALLERGY_*`, `PATIENT_TIMELINE_READ`, `PATIENT_SENSITIVE_DATA_READ`) require explicit grants even for Super Admin and Admins.
- **Contacts, Addresses & Emergency Contacts**: Multi-contact with verification reset on value change, advisory-locked single active primary constraints + PostgreSQL partial unique indexes, country-aware postal code validation.
- **OTP Verification** (`patient-verification/`): Single-use, HMAC-hashed OTPs bound to `(challengeId, purpose, normalizedContact)`, expiry, attempt limit, resend cooldown, row-locked replay prevention, fail-closed messaging provider registry.
- **Duplicate Prevention** (`patient-duplicates/`): Normalized phone/email/name/DOB/identifier matching classified as `EXACT_IDENTIFIER_MATCH`, `HIGH_CONFIDENCE_MATCH`, `POSSIBLE_MATCH`, `SHARED_CONTACT`, or `NO_MATCH`. Family members sharing one phone number receive separate UHIDs without blocking.
- **Family & Guardian Authorization** (`patient-family/`, `patient-guardians/`): Family links strictly separated from medical record access. Scoped representative grants enforced live against PostgreSQL (expiry, revocation, minor-to-adult guard, cycle prevention).
- **Multi-Branch & Care Relationships** (`patient-branches/`): Cross-branch exact lookup with masked summary, branch linking keeping permanent UHID, explicit `PatientCareRelationship` grants for Phase 16 doctors.
- **Private Encrypted Documents** (`patient-documents/`): Reuses existing AES-256-GCM encryption, `sharp` EXIF stripping, malware scanner, and local/S3 storage adapter. Versioned uploads, access logs, stale-version verify rejection.
- **Versioned Medical History & Allergies** (`patient-medical-history/`, `patient-allergies/`): Separated by source (`PATIENT_REPORTED` vs `CLINICIAN_REVIEWED`), append-only version snapshots, clinician-only verification, explicit allergy states.
- **Consent Management** (`patient-consents/`): Versioned publishable templates, immutable exact-wording `consentTextSnapshot`, prospective withdrawal, consent PDF generation.
- **Patient ID Cards** (`patient-id-cards/`): CR80 front/back PDF, A4 print sheet, bulk PDF, Code128 barcode + opaque QR verification token (zero PHI in QR or public verify endpoint), reissue/revoke lifecycle.
- **Unified Clinical Timeline** (`patient-timeline/`): Cursor-paginated chronological projection across registration, status history, medical history, allergies, Phase 16 encounters/prescriptions/investigations/follow-ups, documents, and consents. Confidential doctor notes are NEVER projected.
- **Maker-Checker Patient Merge** (`patient-merge/`): Impact preview, conflict flags, strict no-self-approval, deterministic row locking, cycle prevention, permanent `PatientAlias` traceability. Guardians, consents, family links, and portal credentials are NOT auto-merged.
- **Bulk Import & Formula-Safe Export** (`patient-import/`, `patient-export/`): CSV/XLSX template, dry-run preview with row-level errors & duplicate warnings, idempotent confirm, CSV/XLSX/JSON exports with formula-injection neutralization and contact masking.
- **Dashboard, Reports & Background Jobs** (`patient-reports/`, `patient-jobs/`): KPI dashboard, registration/branch/source/demographic/duplicate/consent/operations reports, `ScheduledJobLock`-backed idempotent jobs (`npm run patient:run-jobs`).
- **Real Phase 16 Doctor Management Adapter** (`patient-integrations/patient-doctor.adapter.ts`): Wired into `doctorIntegrations.patient` inside `createApp()` while keeping `appointment`, `lab`, `pharmacy`, and `billing` fail-closed.
- **Future Contracts** (`patient-integrations/website-portal.contracts.ts`): Typed contracts for `drrajeevclinic.com` booking intents and future Patient Portal identity ownership boundary.

## Database & Migration Safety

- Development database `Rajeev_final_erp_backend` was **NOT modified**. Phase 16 migration (`20261229140000_phase16_doctor_management`) remains pending in development as originally reported.
- Additive Phase 17 migration `20261230000000_phase17_patient_management` was validated and applied **exclusively** to the isolated test database `rajeev_final_erp_backend_test`.
