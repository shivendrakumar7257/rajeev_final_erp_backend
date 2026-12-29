# Database Integrity & Safety Audit Report

## 1. Schema & Migration Status
- **ORM:** Prisma v7.10.1 (`@prisma/adapter-pg`), PostgreSQL 19.0 local verification host.
- **Total Migrations:** **15** additive migrations:
  - Phases 1–12: 12 migrations (preserved verbatim; never modified).
  - Phase 13: `20261229110000_phase13_recruitment_employee_growth` (applied to test DB only).
  - Phase 14: `20261229120000_phase14_employee_administration` (applied to test DB only).
  - Phase 15: `20261229130000_phase15_exit_settlement_dashboard_ess` (applied to test DB only).
- **Development DB (`Rajeev_final_erp_backend`):** Preserved completely untouched at 12 migrations during this session. (See [`DATABASE_SAFETY_REPORT.md`](../database/DATABASE_SAFETY_REPORT.md) for the pre-existing incident state.)

## 2. Structural Integrity Controls Verified
- **Primary keys:** UUIDs across HRMS models.
- **Organization scoping:** Every business query filters by `organizationId`.
- **Single Super Admin constraint:** `users_single_super_admin_idx` enforces at most 1 `isSuperAdmin: true` user per DB.
- **Overlap prevention (`btree_gist`):** Phase 9 roster/shift and Phase 10 leave overlap exclusions enforced at PostgreSQL level.
- **Concurrency-safe code counters:** Atomic increments for job (`JOB-000001`), asset (`AST-000001`), grievance (`GRV-000001`), and related sequence codes.
- **Financial precision:** `Prisma.Decimal` columns for salary, payroll, loan, reimbursement, bonus, and F&F settlement amounts.
- **Immutability & auditability:** Immutable attendance punches, leave ledger entries, locked payroll runs, finalized performance reviews, paid settlements, and transactional audit events.
- **Test DB Isolation:** `tests/helpers/test-db-guard.ts`, `tests/setup.ts`, and `src/config/database.ts` fail closed if `TEST_DATABASE_URL` is missing or points to a non-test DB. Static imports of `bank-security.ts`, `logger.ts`, and `statutory-security.ts` in `hrms-payroll.integration.test.ts` and `hrms-phase12.integration.test.ts` were converted to dynamic imports inside `beforeAll`.

## 3. Known Database Risks (Honest Disclosure)
1. **Unresolved Prior Dev DB Incident:** `Rajeev_final_erp_backend` had `0` rows in `organizations`, `users`, `system_bootstrap`, `branches`, `erp_modules`, `employee_profiles`, `payroll_runs`, and `employee_loans` before this session started. No recovery was fabricated or attempted automatically.
2. **Test DB Role Privilege:** Local `verify:test-database` currently connects as PostgreSQL superuser `postgres`. Provision a restricted non-superuser `erp_test_runner` role in CI/staging.
3. **Extension Requirement on AWS RDS:** `btree_gist` must be enabled prior to running Phase 9–10 migrations on any fresh RDS instance.
