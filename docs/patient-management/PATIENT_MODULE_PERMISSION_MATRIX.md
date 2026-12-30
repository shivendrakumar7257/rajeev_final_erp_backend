# Phase 17 — Permission Matrix & RBAC Model

Authorization is strictly **default-deny**, evaluated live against PostgreSQL on every request, scoped by `organizationId` and `branchId`, and supports explicit deny overrides.

| Role | Default Access | Notes |
|---|---|---|
| Super Admin | Org-wide administrative capabilities | Clinical/PHI capabilities (`PATIENT_MEDICAL_HISTORY_*`, `PATIENT_ALLERGY_*`, `PATIENT_TIMELINE_READ`, `PATIENT_SENSITIVE_DATA_READ`) require **explicit** grant |
| Admin | Inherited non-sensitive capabilities on assigned branches | Cannot inherit clinical, verify, archive, import/export, audit, or merge-approve capabilities |
| Receptionist | Explicit front-desk grants (`REGISTER`, `READ`, `SEARCH`, `UPDATE`, `CONTACT_UPDATE`, `ID_CARD_GENERATE`, `CONSENT_CREATE/READ`) | Contacts masked without `PATIENT_SENSITIVE_DATA_READ`; **denied** medical history, allergies, timeline, and private doctor notes |
| Doctor | Explicit clinical grants + active `DoctorProfile` | Also requires active `PatientCareRelationship` or existing `ClinicalEncounter` |
| HR Employee | **Denied** (zero grants by default) | HRMS access grants zero patient access |
| Accountant / Lab / Normal Employee | **Denied** (zero grants by default) | Future Lab/Billing modules will request scoped read contracts |
| Patient Portal User | Contract ready — not implemented | Future portal auth keeps credentials separate from `Patient` identity |
