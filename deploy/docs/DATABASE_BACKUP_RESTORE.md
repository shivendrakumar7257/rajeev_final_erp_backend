# Database Backup & Restore Testing Guide

## Automated Backups
- AWS RDS automated daily backups: 14–35 day retention recommended.
- Point-In-Time Recovery (PITR): Enabled via transaction logs.
- Pre-deployment manual snapshot naming: `rajeev-erp-prod-pre-mig-YYYYMMDD-HHMM`.

## Restore Drill (Quarterly on isolated staging DB)
1. Restore latest RDS snapshot to temporary isolated instance (`rajeev-erp-restore-drill`).
2. Run read-only integrity checks:
   - `SELECT current_database();`
   - `SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;`
   - Verify core row counts (`organizations`, `branches`, `users`, `patients`, `billing_invoices`, `lab_orders`, `lab_report_documents`).
3. Verify private S3 object accessibility for sampled `lab_report_documents.storage_key`.
4. Delete temporary restore-drill instance after verification.
