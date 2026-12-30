# Phase 17 — Patient Management Workflows

## 1. Registration & Permanent UHID Workflow
1. Receptionist/Admin submits `POST /api/v1/patients` or `POST /api/v1/patients/quick-register`.
2. Optional `idempotencyKey` returns the existing patient safely on network retry.
3. Duplicate detection checks normalized mobile, email, name, DOB, and optional encrypted identifier blind index.
4. Family members sharing one phone number with distinct names are classified as `SHARED_CONTACT` and proceed normally with separate UHIDs.
5. `HIGH_CONFIDENCE_MATCH` / `EXACT_IDENTIFIER_MATCH` raises `409 DUPLICATE_PATIENT_WARNING` unless an authorized `duplicateOverrideReason` is supplied.
6. Inside a PostgreSQL transaction protected by an advisory lock, `allocateNextUhid` assigns the next permanent UHID (`DRW-YYYY-NNNNNN`) from `patient_uhid_counters`.
7. Initial `PatientStatusHistory`, `PatientBranchRelationship`, contacts, address, emergency contact, audit log, and `PatientDomainEvent` outbox entry commit atomically.

## 2. Multi-Branch Patient Workflow
1. Patient registers at Delhi Central (`DRW-2026-000001`).
2. Patient visits Noida Clinic later.
3. Authorized staff calls `GET /api/v1/patients/search?crossBranch=true&uhid=DRW-2026-000001` (masked non-clinical summary).
4. Staff links Noida via `POST /api/v1/patients/:patientId/branches` preserving the exact same UHID.

## 3. Clinical Care Relationship Workflow
1. Patient is never accessible to arbitrary doctors merely by sharing an organization.
2. Explicit `PatientCareRelationship` (or existing `ClinicalEncounter`) is required for clinical history, allergies, and timeline access.
