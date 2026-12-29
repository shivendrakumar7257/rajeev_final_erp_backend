# HRMS Remaining Issues & External Dependencies

Honest inventory of items that remain unresolved, require external infrastructure/sign-off, or are deliberately not auto-remediated in code.

## 1. Critical / Blocker Before Live Production
1. **Prior Development DB Incident (`Rajeev_final_erp_backend`):** Before this session began, the dev DB already had `0` rows in `organizations`, `users`, `system_bootstrap`, `branches`, `erp_modules`, `employee_profiles`, `payroll_runs`, and `employee_loans` (`scheduled_job_locks: 7`). It was preserved untouched. Restore from an off-host backup if available, or initialize a clean environment via `npm run bootstrap:super-admin`.
2. **Statutory Compliance Rates (`BLOCKED_BY_CONFIGURATION`):** Phase 12 provides the statutory framework, tested with synthetic rules only. Live EPF, ESI, PT, LWF, TDS slabs, Gratuity, and Bonus rates require licensed legal/payroll sign-off before processing real payroll.
3. **Production Cloud Infrastructure Not Provisioned:** AWS EC2, RDS (`sslmode=verify-full`, `btree_gist` extension), private S3 bucket + IAM role, Nginx TLS/HSTS, SMTP (AWS SES), and distinct production secrets are documented as blueprints/templates only and have **not** been deployed or verified live.
4. **No Active Malware / Antivirus Scanner:** Uploads validate MIME/extension/magic bytes (`file-type`, `sharp`) and size limits, but do not run ClamAV or AWS GuardDuty Malware Protection for S3. Add active scanning before accepting untrusted internet resume uploads in production.

## 2. Security, Governance & Tooling Advisories
5. **Test Database Role Privilege:** `scripts/verify-test-database.ts` warns that local `rajeev_final_erp_backend_test` currently connects as PostgreSQL superuser `postgres`. Use a restricted non-superuser `erp_test_runner` role in CI/staging.
6. **`npm audit --omit=dev` (7 findings — 0 critical, 6 high, 1 moderate):**
   - `prisma`, `@prisma/config`, `effect`, `mysql2` (high — fix requires major upgrade `prisma@8.0.1`).
   - `exceljs`, `unzipper` (high) and `uuid` (moderate) — fix reports breaking downgrade `exceljs@1.7.0`.
   - Deliberately did **not** run `npm audit fix --force`; evaluate targeted upstream upgrades in a dedicated dependency maintenance PR.
7. **Non-fatal Runtime/Lint Warnings:**
   - 6 ESLint `no-console` warnings in pre-existing Phase 11 CLI scripts under `src/scripts/`.
   - Deprecation warning from `express-rate-limit` default export (switch to named import `{ rateLimit }`).
   - Deprecation warning from `pg` calling `client.query()` while executing (pg@9.0 notice).

## 3. Verification Boundaries
8. **Generated PDF/XLSX Samples:** 19 sample files generated in `docs/samples/final-hrms/` programmatically via PDFKit/ExcelJS. Visual page rasterization / print inspection and QR/barcode camera scanning were **not** executed in this headless session.
9. **Load Testing:** Recorded timings come from local single-host Vitest execution only — staging k6/Artillery load tests against EC2 + RDS + S3 remain pending.
10. **Base OpenAPI vs Complete OpenAPI:** Base modular OpenAPI covers **672/910** routes (`73.85%`); `docs/api/openapi-complete.json` covers **910/910** (`100%`). Merged Postman collection (`rajeev_erp_complete.postman_collection.json`) combines **296** curated workflow requests from the 15 phase collections.
