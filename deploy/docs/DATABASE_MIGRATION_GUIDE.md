# Database Migration Guide (Non-Destructive Additive Policy)

Total migrations in `prisma/migrations/`: **23** (Phases 1–21 = 22 migrations + Phase 22/23 combined additive migration `20261230150000_phase22_23_lab_and_patient_portal`).

## Safety Rules
- **NEVER** run `prisma migrate reset` or `prisma db push` in staging or production.
- **ALWAYS** take an RDS manual snapshot before running `npx prisma migrate deploy`.
- **ALWAYS** verify `current_database()` before executing migrations.

## Safe Deployment Order
1. Verify existing backup / snapshot.
2. Confirm `btree_gist` extension is installed.
3. Run `npx prisma migrate status`.
4. Run `npx prisma migrate deploy`.
5. Note: Phase 16–23 migrations (8 migrations) are pending on local development database `Rajeev_final_erp_backend`; all 23/23 are verified on isolated test database `rajeev_final_erp_backend_test`.
