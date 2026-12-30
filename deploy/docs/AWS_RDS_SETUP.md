# AWS RDS PostgreSQL Setup Guide

- **Region**: `ap-south-1` (Mumbai)
- **Engine**: PostgreSQL 16.x (compatible with all existing 23 Prisma migrations and `btree_gist`).
- **Required Extensions**: `btree_gist` (used by Phase 16 doctor schedule/leave exclusion constraints). Ensure the migration database role can run `CREATE EXTENSION IF NOT EXISTS btree_gist;`.
- **Networking**:
  - Place RDS in private subnets ONLY.
  - Set `Publicly accessible = No`.
  - RDS Security Group allows inbound TCP `5432` **only** from the EC2 instance Security Group.
- **TLS Encryption**:
  - Download `global-bundle.pem` to `/etc/ssl/certs/aws-rds-global-bundle.pem`.
  - Use `sslmode=verify-full&sslrootcert=/etc/ssl/certs/aws-rds-global-bundle.pem`.
  - Keep `DATABASE_SSL_REJECT_UNAUTHORIZED=true`.
- **Credentials Separation**:
  - `erp_migrator`: DDL rights for `npx prisma migrate deploy` only.
  - `erp_app_user`: Least-privilege DML (`SELECT, INSERT, UPDATE, DELETE`) for runtime.
- **Backups & Recovery**:
  - Enable automated backups (7–35 days retention, point-in-time recovery).
  - Create manual snapshot before every migration deployment.
  - Enable deletion protection on production RDS.
- **Monitoring**: CloudWatch alarms on CPU > 80%, FreeStorageSpace < 20%, DatabaseConnections > 80% of `max_connections`.

## Deployment Scenarios
### A. Fresh Empty Production RDS Database
1. Verify `current_database()` is `rajeev_erp_prod`.
2. Ensure `btree_gist` extension is enabled.
3. Run `npx prisma migrate deploy` (NEVER `prisma db push`!).
4. Bootstrap Super Admin interactively via `npm run bootstrap:super-admin`.

### B. Migrating Authorized Development Data (Only if explicitly approved)
1. Never copy synthetic/test records blindly to production.
2. Perform sanitized `pg_dump` -> staging restore rehearsal -> verify row counts & constraints -> run `npx prisma migrate deploy`.
