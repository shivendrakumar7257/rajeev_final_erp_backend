# Doctor Management Module — Workflows

## 1. Doctor Onboarding & Activation Workflow
1. Super Admin binds Doctor Management to an existing dynamic `ErpModule` via `PUT /api/v1/doctors/configuration`.
2. Super Admin / authorized Admin selects an existing active `EmployeeProfile` (never duplicates employee login).
3. Creates `DoctorProfile` (`DOC-0001`, status `DRAFT`).
4. Adds qualifications, assigns specialisations, assigns branches, uploads encrypted professional documents/signature/stamp.
5. Reviewer explicitly verifies documents and doctor registration (`POST /doctors/:id/verify`).
6. Activates doctor (`POST /doctors/:id/activate`).
7. Super Admin grants granular clinical capabilities (`PUT /doctors/access/:userId`).

## 2. Scheduling, HRMS Leave Sync & Slot Reservation Workflow
1. Create recurring/date-specific schedule with breaks (`POST /doctor-schedules`).
2. Publish schedule (`POST /doctor-schedules/:id/publish`) — serializes per doctor, enforces cross-branch travel buffer and optional duty roster check.
3. Generate future slots (`POST /doctor-slots/generate`) — skips breaks, approved HRMS leaves, branch holidays, active blocks, past timestamps, and GiST-overlapping ranges.
4. Hold slot (`POST /doctor-slots/hold`) — `FOR UPDATE` row lock, configurable hold expiry (default 10m).
5. Central Appointment module confirms hold via `doctorSlotsService.confirmHoldForAppointment(...)` or releases via `/release`.
6. Background job `expire-holds` releases expired reservations idempotently.

## 3. Clinical Consultation & Prescription Workflow
1. Verify patient identity via `PatientDirectoryPort`.
2. Create encounter draft (`ENC-YYYY-NNNNNN`).
3. Record homoeopathy case taking, repeatable chief complaints, vitals (auto BMI + immutable correction chain), diagnoses, and encrypted attachments.
4. Finalize encounter with optimistic lock (`expectedVersion`) -> creates immutable `ClinicalEncounterVersion`.
5. Post-finalization edits require `POST /clinical-encounters/:id/amendments` with mandatory reason.
6. Create draft prescription (`RX-YYYY-NNNNNN`), explicitly confirm review, sign (`POST /prescriptions/:id/finalize`), and render multi-page A4 PDF (`GET /prescriptions/:id/pdf`).
