# Phase 17 — Database Design & Migration Notes

Migration: `prisma/migrations/20261230000000_phase17_patient_management/migration.sql`

## New Models (36 tables)

- **Configuration & RBAC:** `patient_configurations`, `patient_permission_grants`
- **UHID Counter:** `patient_uhid_counters` (PK: `(organization_id, year)`)
- **Core Identity & Lifecycle:** `patients`, `patient_status_history`, `patient_identifiers`
- **Contacts, Addresses & OTP:** `patient_contacts`, `patient_contact_history`, `patient_addresses`, `patient_address_history`, `patient_contact_verifications`, `patient_emergency_contacts`
- **Multi-Branch, Family, Guardians & Care Relationship:** `patient_branch_relationships`, `patient_family_relationships`, `patient_representatives`, `patient_representative_grants`, `patient_care_relationships`
- **Private Documents:** `patient_document_categories`, `patient_documents`, `patient_document_versions`, `patient_document_access_logs`
- **Clinical History & Allergies:** `patient_medical_histories`, `patient_medical_history_versions`, `patient_allergies`, `patient_allergy_versions`
- **Consents:** `patient_consent_templates`, `patient_consent_template_versions`, `patient_consents`
- **ID Cards:** `patient_id_cards`, `patient_id_card_verifications`
- **Duplicates & Merge:** `patient_duplicate_candidates`, `patient_merge_requests`, `patient_merge_executions`, `patient_aliases`
- **Import, Export, Events & Website Contract:** `patient_import_batches`, `patient_import_rows`, `patient_domain_events`, `patient_report_export_logs`, `patient_booking_intents`

## Key PostgreSQL Constraints Added in Migration

- Partial unique index `patient_contacts_one_active_primary_idx` (one active primary per patient + contact type)
- Partial unique index `patient_addresses_one_active_primary_idx` (one active primary address per patient)
- Partial unique index `patient_emergency_contacts_one_primary_idx` (one active primary emergency contact per patient)
- Partial unique index `patient_family_one_active_pair_idx` (prevents duplicate active relationships)
- CHECK constraints preventing self-references on family relationships, duplicate pairs, merge requests, canonical aliases, and self-canonical patients
- CHECK constraints on counter non-negativity, UHID padding (4–12), minor threshold (1–25), OTP expiry/attempts, approximate age (0–150), and date ordering (`end_date >= onset_date`, `expiry_date >= issue_date`, `valid_until >= valid_from`).

## Existing Phase 16 Clinical Patient Foreign Key Assessment

No destructive or hard FK constraints were added to `clinical_encounters.patient_id`, `doctor_prescriptions.patient_id`, `doctor_investigation_requests.patient_id`, `doctor_follow_ups.patient_id`, `clinical_vitals.patient_id`, `clinical_diagnoses.patient_id`, or `clinical_attachments.patient_id`. Before adding hard FKs in a future maintenance window, run an orphan audit in each environment:

```sql
SELECT 'clinical_encounters' AS tbl, count(*) AS orphan_count
FROM clinical_encounters c
LEFT JOIN patients p ON p.id = c.patient_id
WHERE p.id IS NULL;
```

Only after confirming zero orphan rows should optional `NOT VALID` + `VALIDATE CONSTRAINT` foreign keys be introduced.
