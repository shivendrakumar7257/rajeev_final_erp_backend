# Doctor Management Module — Permission Matrix

Default rule: **Default Deny**. Every check hits PostgreSQL live (never cached in JWT).

| Capability | Super Admin (no doc profile) | Admin (module write, no explicit grant) | Module HEAD (no explicit grant) | Active Doctor (explicit grant) | HR / Receptionist |
|---|---|---|---|---|---|
| `DOCTOR_PROFILE_CREATE/READ/UPDATE/ARCHIVE/RESTORE` | ALLOW | INHERITED | DENY | Explicit grant only | DENY |
| `DOCTOR_DOCUMENT_MANAGE` | ALLOW | INHERITED | DENY | Explicit grant only | DENY |
| `DOCTOR_SPECIALISATION_MANAGE` | ALLOW | INHERITED | DENY | DENY | DENY |
| `DOCTOR_BRANCH_ASSIGN` | ALLOW | INHERITED | DENY | DENY | DENY |
| `DOCTOR_CONSULTATION_TYPE_MANAGE` | ALLOW | INHERITED | DENY | DENY | DENY |
| `DOCTOR_FEE_MANAGE` | ALLOW | INHERITED | DENY | DENY | DENY |
| `DOCTOR_SCHEDULE_MANAGE` / `AVAILABILITY_MANAGE` / `SLOT_MANAGE` | ALLOW | INHERITED | DENY | Explicit grant only | DENY |
| `DOCTOR_PROFILE_VERIFY` / `DOCTOR_DOCUMENT_VERIFY` | ALLOW | Explicit grant only | DENY | DENY | DENY |
| `DOCTOR_REVENUE_VIEW` / `DOCTOR_REPORT_EXPORT` / `DOCTOR_PUBLIC_PROFILE_MANAGE` | ALLOW | Explicit grant only | DENY | Explicit grant only | DENY |
| `DOCTOR_PATIENT_HISTORY_READ` | READ (gated) | DENY | DENY | ALLOW (care relationship required) | DENY |
| `DOCTOR_CONSULTATION_CREATE/UPDATE/FINALIZE/AMEND` | **DENY (Write)** | DENY | DENY | ALLOW (authoring active doctor only) | DENY |
| `DOCTOR_PRESCRIPTION_CREATE/SIGN` | **DENY (Write)** | DENY | DENY | ALLOW (authoring active doctor only) | DENY |
| `DOCTOR_INVESTIGATION_REQUEST` / `DOCTOR_LAB_REPORT_REVIEW` | **DENY (Write)** | DENY | DENY | ALLOW (authoring active doctor only) | DENY |
| `DOCTOR_FOLLOWUP_MANAGE` | ALLOW | DENY | DENY | ALLOW (active doctor) | DENY |
| `DOCTOR_SIGNATURE_MANAGE` | ALLOW | DENY | DENY | Explicit grant only | DENY |
