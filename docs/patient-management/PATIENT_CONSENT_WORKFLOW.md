# Phase 17 — Patient Consent Workflow

1. Create and version a consent template via `POST /api/v1/patient-consent-templates` (or `/:id/versions`).
2. Keep separate categories strictly independent: `CLINICAL_TREATMENT`, `DATA_SHARING`, `ONLINE_CONSULTATION`, `FAMILY_REPRESENTATIVE`, `WHATSAPP_COMMUNICATION`, `EMAIL_COMMUNICATION`, `SMS_COMMUNICATION`, `CLINICAL_PHOTOGRAPHY`, `MARKETING_COMMUNICATION`, `PHOTO_PUBLICATION`.
3. Record consent via `POST /api/v1/patients/:patientId/consents`. The exact wording (`consentTextSnapshot`) and template version are immutably persisted.
4. Generate printable consent PDF via `GET /api/v1/patients/:patientId/consents/:id/pdf`.
5. Withdraw consent prospectively via `POST /api/v1/patients/:patientId/consents/:id/withdraw`. Historical clinical and financial records are preserved.
