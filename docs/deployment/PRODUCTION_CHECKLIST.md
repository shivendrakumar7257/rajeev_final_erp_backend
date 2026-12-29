# Production Readiness Checklist

Check every item before cutting over staging or production. **Items marked PENDING require external infrastructure or legal/business sign-off and are NOT completed by code alone.**

## A. Database & Safety
- [x] Fail-closed test database guard implemented (`tests/helpers/test-db-guard.ts`, `tests/setup.ts`, `src/config/database.ts`).
- [x] Verified `pg_dump` backups created outside repo for current dev and test databases.
- [ ] **PENDING (Critical):** Resolve prior dev DB incident (`Rajeev_final_erp_backend` had 0 business rows prior to this session — restore from verified off-host backup if available, or initialize clean production DB via `npm run bootstrap:super-admin`).
- [ ] **PENDING:** Provision dedicated non-superuser PostgreSQL roles (`erp_migrator`, `erp_app_user`, and isolated `erp_test_runner`).
- [ ] **PENDING:** Confirm `btree_gist` extension exists on target AWS RDS instance before applying migrations.
- [ ] **PENDING:** Apply Phase 13, 14, and 15 migrations to staging/production only after verified backup.

## B. Secrets, Security & Infrastructure
- [ ] **PENDING:** Generate unique production secrets via `npm run generate:secret` for JWT, Aadhaar HMAC, Identity Doc AES, Bank Account AES/HMAC, and Statutory AES/HMAC.
- [ ] **PENDING:** Provision AWS RDS PostgreSQL with `rds.force_ssl=1` and `sslmode=verify-full`.
- [ ] **PENDING:** Provision private AWS S3 bucket with Block Public Access, versioning, SSE-KMS/SSE-S3, and EC2 IAM role.
- [ ] **PENDING:** Configure active malware scanning (e.g. GuardDuty Malware Protection for S3 or ClamAV) for public resume uploads and attachments.
- [ ] **PENDING:** Configure SMTP (e.g. AWS SES) with SPF/DKIM/DMARC verified sender domain.
- [ ] **PENDING:** Configure Nginx TLS 1.2/1.3, HSTS, `TRUST_PROXY=1`, `COOKIE_SECURE=true`, `RATE_LIMIT_STORE=postgres`, `SWAGGER_ENABLED=false`.
- [ ] **PENDING:** Configure `ATTENDANCE_EVIDENCE_RETENTION_DAYS` based on legal retention policy.

## C. Legal, Payroll & Compliance Sign-Off
- [ ] **PENDING (BLOCKED_BY_CONFIGURATION):** Configure and legally sign off live statutory rates (EPF, ESI, Professional Tax, LWF, TDS slabs, Gratuity, Bonus) before live payroll processing.
- [ ] **PENDING:** Verify exact salary component formulas, rounding policy, and bank transfer export formats with Finance/Payroll team.
- [ ] **PENDING:** Legal review of HR policies, notice period rules, F&F recovery caps, privacy notice (public career page & GPS/selfie attendance), and grievance/disciplinary procedures.

## D. Automated Verification Evidence
- [x] `npm run prisma:validate` & `npm run prisma:generate`
- [x] `npm run typecheck`, `npm run lint`, `npm run build`
- [x] Dedicated Phase 13 (`146`), Phase 14 (`143`), Phase 15 (`162`), and Phase 16 E2E (`100`) suites passing on isolated `rajeev_final_erp_backend_test`.
- [ ] **PENDING:** Load/soak test against staging EC2 + RDS sizing before production launch.
- [ ] **PENDING:** End-to-end smoke test with live frontend, live SMTP, and live private S3 in staging.
