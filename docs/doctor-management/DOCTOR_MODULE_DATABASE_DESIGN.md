# Doctor Management Module — Database Design

All new tables are created via additive migration `prisma/migrations/20261229140000_phase16_doctor_management/migration.sql`. Zero existing tables, columns, or migrations were altered destructively.

## New PostgreSQL Tables (39 models)

### Access & Counters
- `doctor_configurations` (1:1 org binding to dynamic `erp_modules`)
- `doctor_permission_grants` (partial unique active index per `(org, user, branch, capability)` + CHECK `NOT can_write OR can_read OR is_explicit_deny`)
- `doctor_code_counters`, `clinical_encounter_counters`, `prescription_number_counters`, `investigation_request_counters`, `follow_up_number_counters` (all CHECK `last_value >= 0`)

### Core Doctor & Branch
- `doctor_profiles` (unique `employee_id`, unique `(organization_id, doctor_code)`, optimistic `version`)
- `doctor_profile_history`
- `doctor_qualifications`
- `doctor_registrations` (case-insensitive unique index on `(org, council, registration_number)`)
- `doctor_specialisations` (self-referencing hierarchy + case-insensitive active name unique index)
- `doctor_specialisation_assignments`
- `doctor_professional_documents` (version chain, encrypted private `storage_key`)
- `doctor_document_access_logs`
- `doctor_branch_assignments` (partial unique single active primary branch per doctor + date CHECK)
- `doctor_branch_assignment_history`

### Fees, Schedules & Slots
- `consultation_types`, `doctor_consultation_types`
- `doctor_consultation_fees` (Decimal(12,2), non-negative & date-order CHECKs)
- `doctor_follow_up_entitlements` (atomic conditional UPDATE + CHECK `free_consumed_count <= total_free_allowed`)
- `doctor_schedules`, `doctor_schedule_versions`, `doctor_schedule_breaks`, `doctor_schedule_exceptions`
- `doctor_availability_blocks` (range CHECK `end_at > start_at`)
- `doctor_slots` (**PostgreSQL `btree_gist` exclusion constraint** `doctor_slots_no_doctor_overlap_excl` preventing overlapping active/held/booked/blocked slots for the same doctor + CHECK `booked_count + held_count <= capacity`)
- `doctor_slot_holds`, `doctor_slot_history`

### Clinical, Prescriptions, Labs, Follow-ups, Templates & Public
- `doctor_queue_entries`
- `clinical_encounters`, `clinical_encounter_versions`
- `clinical_complaints`, `clinical_case_taking`
- `clinical_vitals` (Decimal BMI + immutable correction chain via `corrected_from_id`)
- `clinical_examinations`, `disease_masters`, `clinical_diagnoses`, `clinical_attachments`
- `doctor_prescriptions`, `doctor_prescription_items`, `doctor_prescription_versions`
- `doctor_investigation_requests`, `doctor_investigation_items`
- `doctor_follow_ups`
- `doctor_clinical_templates`, `doctor_clinical_template_versions`
- `doctor_public_profiles`
- `doctor_domain_events` (durable idempotent outbox)
- `doctor_report_export_logs`
