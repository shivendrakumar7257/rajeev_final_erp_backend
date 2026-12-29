# Rollback Procedure

## 1. Guiding Principle
All Prisma migrations in Phases 1–15 are **additive** (new tables, columns, enums, and indexes). Never run `prisma migrate reset` or destructive `DROP` statements against staging/production during an application rollback.

## 2. Application Code Rollback (Zero-Data-Loss)
1. Identify the last known-good release directory under `/var/www/rajeev-erp/releases/`.
2. Pause cron jobs temporarily if the broken release introduced job behavior issues (`crontab -l` / comment active lines).
3. Repoint the symlink:
   ```bash
   ln -sfn /var/www/rajeev-erp/releases/<PREVIOUS_RELEASE> /var/www/rajeev-erp/current
   ```
4. Reload PM2 cleanly:
   ```bash
   pm2 reload ecosystem.config.cjs --env production
   ```
5. Verify `/health` returns `200`, check PM2 logs (`pm2 logs rajeev-erp-api --lines 100`), and verify authentication + critical read endpoints.
6. Keep the additive database columns/tables intact so previously written records remain preserved and forward-fix migrations can be deployed cleanly.

## 3. Database Recovery (Only for Data Corruption)
1. Put Nginx in maintenance mode (`503`) and stop PM2 + cron workers.
2. Restore the pre-migration snapshot/PITR to a **new** RDS instance (see [`BACKUP_AND_RECOVERY.md`](./BACKUP_AND_RECOVERY.md)).
3. Validate row counts, `_prisma_migrations`, and application smoke checks against the restored instance.
4. Update `DATABASE_URL` in Secrets Manager / `.env`, reload PM2, verify health, then exit maintenance mode.
5. Preserve the failed DB instance for forensic review before decommissioning.

## 4. Secret / Key Compromise Rollback
- **JWT compromise:** Rotate `JWT_ACCESS_SECRET`, reload PM2, and revoke active sessions (`auth_sessions` -> set `revoked_at`).
- **Encryption key compromise:** Do **not** overwrite keys in place (existing ciphertext would become unreadable). Introduce a new key version (`*_KEY_VERSION`), re-encrypt rows via a controlled job, then retire the old key.
