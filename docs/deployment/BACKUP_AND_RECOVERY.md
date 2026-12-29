# Backup and Recovery Procedure

## 1. Automated Backups
- **AWS RDS:** Automated daily snapshots (minimum 30-day retention) with point-in-time recovery (PITR) enabled; copy encrypted snapshots cross-region if DR policy requires.
- **S3 Versioning:** Keeps historical versions of all payslips, offer letters, identity docs, and attachments.
- **Secrets Backup:** Maintain versioned backups of encryption keys (`IDENTITY_DOCUMENT_ENCRYPTION_KEY`, `BANK_ACCOUNT_ENCRYPTION_KEY`, `STATUTORY_IDENTIFIER_ENCRYPTION_KEY`, HMAC secrets) in AWS Secrets Manager with strict IAM access. **Loss of encryption keys renders encrypted DB fields permanently unreadable.**

## 2. Pre-Migration Backup (Mandatory)
Store outside the repository with restricted permissions (`0600`):
```bash
TS=$(date -u +"%Y%m%dT%H%M%SZ")
pg_dump -Fc --no-owner --no-acl -h "$DB_HOST" -U "$DB_USER" -d "$DB_NAME" \
  -f "/secure/backups/${DB_NAME}_${TS}.dump"
pg_restore --list "/secure/backups/${DB_NAME}_${TS}.dump" | head -n 40
```
**Never commit `.dump`, `.sql`, or `.bak` database backups to git.**

## 3. Session Backups Already Verified Locally
Two read-only `pg_dump -Fc` backups were created outside the repo in `C:\Users\DELL\rajeev_erp_backups\` and verified readable with `pg_restore --list` (1,857 archive entries each) before any Phase 13–15 work began:
- `Rajeev_final_erp_backend_2026-12-29T14-07-44-222Z.dump` (954,775 bytes)
- `rajeev_final_erp_backend_test_2026-12-29T14-07-44-222Z.dump` (954,965 bytes)

## 4. Restoration Drill (Always Into Isolated Disposable DB First)
```bash
createdb -h "$RESTORE_HOST" -U "$RESTORE_USER" "${DB_NAME}_restore_check"
pg_restore --no-owner --no-acl --clean --if-exists \
  -h "$RESTORE_HOST" -U "$RESTORE_USER" -d "${DB_NAME}_restore_check" \
  "/secure/backups/${DB_NAME}_${TS}.dump"
psql -h "$RESTORE_HOST" -U "$RESTORE_USER" -d "${DB_NAME}_restore_check" \
  -c "SELECT current_database(); SELECT count(*) FROM _prisma_migrations;"
```
Verify row counts, critical foreign keys, and sample decryption before switching traffic or promoting a restored RDS instance.
