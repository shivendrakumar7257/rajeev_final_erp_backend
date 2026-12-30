# Phase 17 — Patient Import & Export Guide

## Bulk Import
1. Download template: `GET /api/v1/patient-import/template?format=xlsx` (or `csv`).
2. Upload for dry-run validation: `POST /api/v1/patient-import/preview` (multipart `file`).
   - Validates headers, branch codes, DOB/age, normalized phone/email, intra-file duplicates, and database duplicate candidates.
   - Strips leading spreadsheet formula characters (`=`, `+`, `-`, `@`) except E.164 phone `+`.
3. Inspect errors/warnings: `GET /api/v1/patient-import/:id/errors`.
4. Confirm batch: `POST /api/v1/patient-import/:id/confirm` (`skipDuplicates: true` default). Generates atomic UHIDs for valid rows and never overwrites existing patients.

## Export
- `GET /api/v1/patient-export?format=csv|xlsx|json` (requires `PATIENT_EXPORT`).
- Masks mobile/email, excludes sensitive clinical records, neutralizes formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`), and records every export in `patient_report_export_logs` and `audit_logs`.
