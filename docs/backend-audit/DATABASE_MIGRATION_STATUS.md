# Database Migration Status

- **Historical Migrations (1–23)**: Preserved unchanged.
- **New Migration (24)**: `prisma/migrations/20261230160000_phase24_multi_website_hub/migration.sql` (2,140+ lines, strictly additive: 0 DROP, 0 TRUNCATE, 0 DELETE, plus PostgreSQL CHECK constraints & active primary domain partial unique index).
- **Isolated Test DB (`rajeev_final_erp_backend_test`)**: **24 / 24 applied** cleanly.
- **Development DB (`Rajeev_final_erp_backend`)**: **Untouched** — 9 pending migrations (`phase16` through `phase24`). Run `npx prisma migrate deploy` only after taking a verified backup and obtaining authorization.
