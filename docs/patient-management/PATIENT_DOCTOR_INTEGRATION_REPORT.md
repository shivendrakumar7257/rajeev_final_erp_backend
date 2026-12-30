# Phase 16 ↔ Phase 17 Doctor Integration Report

## Integration Status

`doctorIntegrations.patient` is now **LIVE** and backed by the real `PatientManagementDoctorAdapter` (`src/modules/patient-management/patient-integrations/patient-doctor.adapter.ts`), wired during `createApp()` in `src/app.ts`.

All other future Phase 16 integration ports remain strictly **fail-closed**:
- `appointmentManagement`: `available: false` (`APPOINTMENT_MODULE_UNAVAILABLE`)
- `labManagement`: `available: false` (`LAB_MODULE_UNAVAILABLE`)
- `pharmacyManagement`: `available: false` (`PHARMACY_MODULE_UNAVAILABLE`)
- `billingManagement`: `available: false` (`BILLING_MODULE_UNAVAILABLE`)

## What `PatientManagementDoctorAdapter` Resolves

- Resolves canonical patient ID safely through `Patient.canonicalPatientId` merged aliases.
- Rejects archived/merged/deceased patients for new routine clinical work.
- Validates organization isolation.
- Supplies live patient summary (UHID, displayName, dynamically calculated age, gender, active medical history, active allergies, active consents) to `ClinicalEncountersService`, `PrescriptionsService`, and `patientHistoryRouter`.
- Enforces `verifyCareRelationship(organizationId, doctorId, patientId)` against both explicit active non-expired/non-revoked `patient_care_relationships` and existing `clinical_encounters`.

## Remaining Dependencies Outside Phase 17

- Central Appointment & Receptionist workflow (token generation, appointment check-in, online booking payment flow).
- Lab Management report completion & result delivery.
- Pharmacy / Medicine Master integration.
- Billing & Razorpay payment verification.
