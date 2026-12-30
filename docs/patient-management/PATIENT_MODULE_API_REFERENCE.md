# Phase 17 — Patient Management API Reference

Base Prefix: `/api/v1` (Bearer JWT required except public opaque QR verification).

| Area | Method | Endpoint | Permission |
|---|---|---|---|
| Config | GET | `/patients/configuration` | Authenticated |
| Config | PUT | `/patients/configuration` | Super Admin |
| Config | GET | `/patients/my-access` | Authenticated |
| Config | GET | `/patients/integrations/status` | Configured Org |
| RBAC | PUT / DELETE | `/patients/access/:userId` | Super Admin |
| Registration | POST | `/patients` | `PATIENT_REGISTER` |
| Registration | POST | `/patients/quick-register` | `PATIENT_REGISTER` |
| Directory | GET | `/patients`, `/patients/search` | `PATIENT_SEARCH` |
| Lookup | GET | `/patients/by-uhid/:uhid` | `PATIENT_SEARCH` |
| Profile | GET | `/patients/:patientId` | `PATIENT_READ` |
| Profile | PATCH | `/patients/:patientId` | `PATIENT_UPDATE` |
| Lifecycle | POST | `/patients/:patientId/complete-registration` | `PATIENT_UPDATE` |
| Lifecycle | POST | `/patients/:patientId/archive` | `PATIENT_ARCHIVE` |
| Lifecycle | POST | `/patients/:patientId/restore` | `PATIENT_RESTORE` |
| Lifecycle | POST | `/patients/:patientId/status` | `PATIENT_UPDATE` / `PATIENT_ARCHIVE` |
| Photo | POST / GET | `/patients/:patientId/photo` | `PATIENT_UPDATE` / `PATIENT_READ` |
| Identifiers | POST | `/patients/:patientId/identifiers` | `PATIENT_UPDATE` |
| Identifiers | POST | `/patients/:patientId/identifiers/:identifierId/verify` | `PATIENT_IDENTITY_VERIFY` |
| Contacts | GET / POST / PATCH | `/patients/:patientId/contacts[/:id]` | `PATIENT_READ` / `PATIENT_CONTACT_UPDATE` |
| Addresses | GET / POST / PATCH | `/patients/:patientId/addresses[/:id]` | `PATIENT_READ` / `PATIENT_UPDATE` |
| Emergency | GET / POST / PATCH | `/patients/:patientId/emergency-contacts[/:id]` | `PATIENT_READ` / `PATIENT_UPDATE` |
| Verification | POST | `/patient-verification/send-otp` | `PATIENT_CONTACT_VERIFY` |
| Verification | POST | `/patient-verification/verify-otp` | Authenticated |
| Verification | POST | `/patient-verification/resend-otp` | `PATIENT_CONTACT_VERIFY` |
| Branches | GET / POST | `/patients/:patientId/branches` | `PATIENT_READ` / `PATIENT_BRANCH_ACCESS` |
| Care Rel | GET / POST | `/patients/:patientId/care-relationships` | `PATIENT_READ` / `PATIENT_BRANCH_ACCESS` |
| Care Rel | POST | `/patients/:patientId/care-relationships/:id/revoke` | `PATIENT_BRANCH_ACCESS` |
| Family | GET / POST / PATCH | `/patients/:patientId/family[/:id]` | `PATIENT_READ` / `PATIENT_FAMILY_MANAGE` |
| Guardians | GET / POST | `/patients/:patientId/representatives` | `PATIENT_READ` / `PATIENT_GUARDIAN_MANAGE` |
| Guardians | POST | `/patients/:patientId/representatives/:id/check-scope` | `PATIENT_READ` |
| Guardians | POST | `/patients/:patientId/representatives/:id/revoke` | `PATIENT_GUARDIAN_MANAGE` |
| Documents | GET / POST | `/patient-document-categories` | Configured / `PATIENT_DOCUMENT_UPLOAD` |
| Documents | GET / POST | `/patients/:patientId/documents` | `PATIENT_DOCUMENT_READ` / `UPLOAD` |
| Documents | GET | `/patients/:patientId/documents/:id/download` | `PATIENT_DOCUMENT_READ` |
| Documents | POST | `/patients/:patientId/documents/:id/verify` | `PATIENT_DOCUMENT_VERIFY` |
| Documents | POST | `/patients/:patientId/documents/:id/reject` | `PATIENT_DOCUMENT_VERIFY` |
| Documents | POST | `/patients/:patientId/documents/:id/archive` | `PATIENT_DOCUMENT_ARCHIVE` |
| History | GET / POST / PATCH | `/patients/:patientId/medical-history[/:id]` | `PATIENT_MEDICAL_HISTORY_READ/WRITE` |
| Allergies | GET / POST / PATCH | `/patients/:patientId/allergies[/:id]` | `PATIENT_ALLERGY_READ/WRITE` |
| Consent | GET / POST | `/patient-consent-templates`, `/:id/versions` | `PATIENT_CONSENT_CREATE` |
| Consent | GET / POST | `/patients/:patientId/consents` | `PATIENT_CONSENT_READ/CREATE` |
| Consent | POST | `/patients/:patientId/consents/:id/withdraw` | `PATIENT_CONSENT_REVOKE` |
| Consent | GET | `/patients/:patientId/consents/:id/pdf` | `PATIENT_CONSENT_READ` |
| ID Cards | POST / GET | `/patients/:patientId/id-card`, `/pdf` | `PATIENT_ID_CARD_GENERATE` |
| ID Cards | POST | `/patients/:patientId/id-card/reissue`, `/revoke` | `PATIENT_ID_CARD_REISSUE` |
| ID Cards | POST | `/patients/id-cards/bulk-pdf` | `PATIENT_ID_CARD_GENERATE` |
| Public QR | GET | `/public/patient-cards/verify/:token` | Public (rate-limited, zero PHI) |
| Timeline | GET | `/patients/:patientId/timeline` | `PATIENT_TIMELINE_READ` + Care Rel |
| Duplicates | POST | `/patients/check-duplicates` | `PATIENT_SEARCH` |
| Duplicates | GET / POST | `/patients/duplicate-candidates[/:id/review]` | `PATIENT_DUPLICATE_REVIEW` |
| Merge | GET / POST | `/patients/merge-requests[/:id]` | `PATIENT_MERGE_REQUEST` |
| Merge | POST | `/patients/merge-requests/:id/approve`, `/reject` | `PATIENT_MERGE_APPROVE` (no self-approval) |
| Import | GET / POST | `/patient-import/template`, `/preview`, `/:id/confirm`, `/:id/status`, `/:id/errors` | `PATIENT_IMPORT` |
| Export | GET | `/patient-export?format=csv\|xlsx\|json` | `PATIENT_EXPORT` |
| Dashboard | GET | `/patient-dashboard` | `PATIENT_REPORT_VIEW` |
| Reports | GET | `/patient-reports/registrations\|branches\|sources\|demographics\|duplicates\|consents\|operations` | `PATIENT_REPORT_VIEW` |

Interactive OpenAPI/Swagger documentation is mounted at `/api-docs` and `/api-docs.json` when `SWAGGER_ENABLED=true`.
