# AWS RDS PostgreSQL Configuration Guide

> **Status:** Prepared configuration blueprint only. No live RDS instance exists or was modified in this session.

## 1. Engine & Extensions
- **Engine:** PostgreSQL 16+ (or matching tested major version; local verification ran on PostgreSQL 19.0).
- **Mandatory Extension:** `btree_gist` — required by Phase 9 and Phase 10 `EXCLUDE USING gist` overlap constraints:
  - `20261229070000_phase9_hrms_attendance/migration.sql` runs `CREATE EXTENSION IF NOT EXISTS "btree_gist";` and defines GiST exclusion constraints.
  - `20261229080000_phase10_hrms_leave_overtime_holiday/migration.sql` defines a GiST exclusion constraint.
  - On AWS RDS, `btree_gist` is allowed by default for the master user (`rds_superuser`). Verify `CREATE EXTENSION IF NOT EXISTS "btree_gist";` succeeds **before** running `prisma migrate deploy` using a migration role with extension creation privilege.

## 2. TLS & Connection String
- Enforce `rds.force_ssl = 1` in the RDS DB parameter group.
- Use `sslmode=verify-full` with the AWS RDS global CA bundle:
  ```
  DATABASE_URL="postgresql://erp_app_user:<URL_ENCODED_PASSWORD>@<rds-endpoint>:5432/rajeev_erp_prod?schema=public&sslmode=verify-full&sslrootcert=/etc/ssl/certs/aws-rds-global-bundle.pem"
  ```
- Keep `DATABASE_SSL_REJECT_UNAUTHORIZED=true`.

## 3. Least-Privilege Database Roles
1. **`erp_migrator`**: Used exclusively during controlled deployments (`prisma migrate deploy`) with DDL privileges on schema `public`.
2. **`erp_app_user`**: Used by PM2 app workers and cron scripts — `SELECT, INSERT, UPDATE, DELETE` only (no `DROP`, `TRUNCATE`, `CREATE`, or superuser rights).
3. **`erp_readonly`**: Optional BI/audit role with `SELECT` only (consider masking/excluding encrypted columns).
4. **Test role (`erp_test_runner`)**: Must live on a **separate disposable PostgreSQL instance/container** — never grant access to staging or production RDS.

## 4. Network, Sizing & Backups
- **Accessibility:** `Publicly accessible = No`. Restrict Security Group ingress on TCP `5432` to the EC2 app security group only.
- **High Availability:** Enable Multi-AZ for production.
- **Backups:** Automated backups retention >= 30 days, PITR enabled, deletion protection enabled, plus encrypted manual snapshots before every migration.
- **Connection Pooling:** With `DATABASE_POOL_MAX=20` across N PM2 workers plus cron jobs, ensure `(N * DATABASE_POOL_MAX) + cron_reserve < max_connections`. Use RDS Proxy if scaling horizontally.
- **Note on Existing Schema:** The app runs 15 additive Prisma migrations (12 original + Phases 13, 14, 15). Ensure all 15 are applied in order on a clean staging/production DB.
