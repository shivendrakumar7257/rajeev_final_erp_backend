# Bug Fix Report (Phase 25)

1. **P1 — PM2 Cluster Mode vs Socket.IO**: Changed `ecosystem.config.cjs` & `deploy/ecosystem.config.cjs` to `exec_mode: 'fork', instances: 1`.
2. **P1 — Patient Portal Cancel/Reschedule Auth Gap**: Added `cancelAppointmentForPatient` and `rescheduleAppointmentForPatient` inside `AppointmentsService`.
3. **P1 — Schema/Field Alignment in New Modules**: Corrected `Patient.displayName`, `Patient.photographStorageKey`, `DoctorProfile.employee`, `ReceptionistProfile.employee`, `InAppNotification.eventType`, `PatientVerificationPurpose.PORTAL_LINK`, `AppointmentToken.queueStatus`, `AppointmentQueueEntry.businessDate`/`cabinLabel`/`queueStatus`, `PatientIdCard.verificationHash`, and `DoctorQualification.qualificationName`.
4. **P1 — UTF-8 BOM in Generated Migration SQL**: Stripped BOM from `20261230150000_phase22_23_lab_and_patient_portal/migration.sql`; verified clean deployment on test DB.
5. **P2 — Outdated/Non-Isolated Test Assertions**: Fixed 3 failures in `clinical-phases-e2e.integration.test.ts`.
6. **P2 — Incomplete `.env.production.example`**: Added all missing Phase 17/19/20/21/23 env variables.
