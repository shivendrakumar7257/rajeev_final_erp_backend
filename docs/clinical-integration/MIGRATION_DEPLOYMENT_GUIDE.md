# Migration & Deployment Safety Guide (Phases 16–21)

## Verified Migration Chain (22 Migrations Total)
All 4 new migrations plus the additive `AuditAction` enum migration are strictly additive (zero `DROP`, `TRUNCATE`, or `DELETE` statements):
1. `20261230100000_phase18_receptionist_management`
2. `20261230110000_phase19_appointment_management`
3. `20261230120000_phase20_billing_payment`
4. `20261230130000_phase21_communication_management`
5. `20261230140000_phase18_21_audit_actions`

## Database Safety Status
- **Test DB (`rajeev_final_erp_backend_test`)**: ALL 22 migrations applied and verified.
- **Development DB (`Rajeev_final_erp_backend`)**: Preserved untouched (Phases 16–21 migrations remain pending authorized deployment).

## Safe Deployment Steps
1. Backup target PostgreSQL database (`pg_dump`).
2. Verify `DATABASE_URL` points to intended database.
3. Run `npx prisma migrate deploy`.
4. Run `npx prisma generate && npm run build`.
5. Restart server via PM2 (`pm2 reload rajeev-erp-backend`).
6. Schedule background worker (`npm run clinical:run-jobs`).
