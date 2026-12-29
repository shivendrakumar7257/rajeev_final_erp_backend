# Database Migration Readiness Report

**Strict Policy:** No migrations were applied to `Rajeev_final_erp_backend` (dev) or any production database during this audit.

## 1. Migration Comparison (Dev vs Test)

| # | Migration | SQL Size | Dev (`Rajeev_final_erp_backend`) | Test (`rajeev_final_erp_backend_test`) |
| --- | --- | ---: | :---: | :---: |
| 1 | `20261228000000_init` | 8,353 B | Applied | Applied |
| 2 | `20261229000000_phase2_branches` | 5,697 B | Applied | Applied |
| 3 | `20261229010000_phase3_erp_modules` | 1,460 B | Applied | Applied |
| 4 | `20261229020000_phase4_admin_management` | 7,678 B | Applied | Applied |
| 5 | `20261229030000_phase5_admin_access_permissions` | 7,667 B | Applied | Applied |
| 6 | `20261229040000_phase6_employee_management` | 12,995 B | Applied | Applied |
| 7 | `20261229050000_phase7_hrms_foundation` | 40,645 B | Applied | Applied |
| 8 | `20261229060000_phase8_employee_management` | 48,861 B | Applied | Applied |
| 9 | `20261229070000_phase9_hrms_attendance` | 55,280 B | Applied | Applied |
| 10 | `20261229080000_phase10_hrms_leave_overtime_holiday` | 86,046 B | Applied | Applied |
| 11 | `20261229090000_phase11_salary_bank_payroll_payslip` | 73,421 B | Applied | Applied |
| 12 | `20261229100000_phase12_loans_expenses_bonus_statutory` | 90,450 B | Applied | Applied |
| 13 | `20261229110000_phase13_recruitment_employee_growth` | 40,593 B | **PENDING** | Applied |
| 14 | `20261229120000_phase14_employee_administration` | 35,233 B | **PENDING** | Applied |
| 15 | `20261229130000_phase15_exit_settlement_dashboard_ess` | 18,993 B | **PENDING** | Applied |

## 2. Pending Migrations Explained (All Strictly Additive)
1. **`20261229110000_phase13_recruitment_employee_growth`:** Adds recruitment (`JobOpening`, `JobOpeningBranch`, `JobApplication`, `CandidateProfile`, `CandidateDocument`, `CandidateStageHistory`, `Interview`, `InterviewPanelMember`, `InterviewFeedback`, `RecruitmentOffer`, `CandidateConversion`), probation/confirmation, performance/appraisal/PIP, and promotion/increment/transfer/history tables + 13 `HrmsCapability` enum values.
2. **`20261229120000_phase14_employee_administration`:** Adds asset management, training programs/sessions/enrollments/certificates, announcements/versions/audiences/acknowledgments, grievance & disciplinary tables + 10 `HrmsCapability` enum values.
3. **`20261229130000_phase15_exit_settlement_dashboard_ess`:** Adds resignation/separation/clearance/exit-interview/exit-document and F&F settlement tables + 9 `HrmsCapability` enum values.

*(Combined delta on test DB: 224 → 311 public tables, +87 tables.)*

## 3. PostgreSQL Extensions & Permissions
- **Required Extension:** `btree_gist` — created in Phase 9 (`CREATE EXTENSION IF NOT EXISTS "btree_gist";`) and used by `EXCLUDE USING gist` constraints in Phases 9 & 10.
- **AWS RDS Note:** `btree_gist` is permitted for `rds_superuser`. Verify via `SELECT * FROM pg_extension WHERE extname = 'btree_gist';` before running `prisma migrate deploy` on a fresh RDS instance.
- **Separation of Roles:**
  - `erp_migrator`: DDL privileges only during deployment window.
  - `erp_app_user`: `SELECT, INSERT, UPDATE, DELETE` only (no `CREATE`, `DROP`, `TRUNCATE`, or superuser).

## 4. Backup, Apply, Validation & Recovery Commands
```bash
# 1. Pre-migration backup (outside repo)
pg_dump -Fc --no-owner --no-acl -h "$DB_HOST" -U "$DB_USER" -d "$DB_NAME" \
  -f "/secure/backups/${DB_NAME}_$(date -u +%Y%m%dT%H%M%SZ).dump"

# 2. Apply additive migrations ONLY (never migrate reset / db push)
npm run prisma:deploy

# 3. Post-migration verification
npx prisma migrate status
psql "$DATABASE_URL" -c "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;"
psql "$DATABASE_URL" -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"
```
- **Recovery:** If a migration fails or app code regresses, roll back the app symlink first (additive schema stays compatible). For data corruption, restore the pre-migration snapshot/PITR to a **new** instance, verify, then repoint `DATABASE_URL`.
