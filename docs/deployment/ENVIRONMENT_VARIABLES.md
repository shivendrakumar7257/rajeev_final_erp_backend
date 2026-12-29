# Environment Variables Reference

All runtime environment variables are validated strictly by Zod in [`src/config/env.ts`](../../src/config/env.ts). Startup fails fast on missing, weak, or unsafe production values.

Templates:
- Development: [`.env.development.example`](../../.env.development.example)
- Test (isolated): [`.env.test.example`](../../.env.test.example)
- Production: [`.env.production.example`](../../.env.production.example)
- Combined baseline: [`.env.example`](../../.env.example)

## 1. Core Application & Database

| Variable | Required | Default | Production Rule |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `development` | Must be `production` on live hosts. |
| `PORT` | No | `5000` | Reverse-proxied internal port (1–65535). |
| `APP_NAME` / `APP_VERSION` / `API_PREFIX` | No | `Rajeev Healthcare ERP` / `1.0.0` / `/api/v1` | `API_PREFIX` must start with `/`. |
| `DATABASE_URL` | **Yes** | — | PostgreSQL URL; append `?sslmode=verify-full&sslrootcert=/etc/ssl/certs/aws-rds-global-bundle.pem` for RDS. |
| `DATABASE_POOL_MAX` | No | `10` | Size appropriately for RDS max_connections across PM2 workers + cron. |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | No | `true` | Never set `false` in production. |
| `TEST_DATABASE_URL` | Test only | — | Must never point to dev/prod; DB name must contain `test`. Never set on prod hosts. |

## 2. Authentication, Cookies, Rate Limiting & Proxy

| Variable | Required | Production Rule |
| --- | --- | --- |
| `JWT_ACCESS_SECRET` | **Yes** | Min 32 chars, high entropy; generate via `npm run generate:secret`. Distinct from all other secrets. |
| `JWT_ACCESS_EXPIRES_IN` / `REFRESH_TOKEN_EXPIRES_IN` | No | Defaults `15m` / `7d`. |
| `JWT_ISSUER` / `JWT_AUDIENCE` | No | Defaults `rajeev-erp` / `rajeev-erp-staff`. |
| `CORS_ORIGINS` | No | Comma-separated exact `https://` origins; no wildcards with credentials. |
| `COOKIE_SECURE` | No | Must be `true` in production over HTTPS. |
| `COOKIE_SAME_SITE` | No | `strict` or `lax` (recommended `strict` when same-site). |
| `RATE_LIMIT_STORE` | No | Must be `postgres` in production (`ALLOW_IN_MEMORY_RATE_LIMIT_IN_PROD=false`). |
| `TRUST_PROXY` | No | Exact hop count behind Nginx (e.g. `1`). Boolean `true` is rejected. |
| `SWAGGER_ENABLED` | No | Set `false` in production. |

## 3. Storage & Email

| Variable | Required | Production Rule |
| --- | --- | --- |
| `STORAGE_PROVIDER` | No (`local`) | **Must be `s3`** when `NODE_ENV=production`. |
| `AWS_S3_BUCKET` / `AWS_REGION` | **Prod** | Private bucket with Block Public Access enabled; `ap-south-1` default. |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | No | Leave blank on EC2 to use IAM Instance Profile credentials. |
| `AWS_SIGNED_URL_EXPIRES_IN` | No | Default `300` seconds. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` | Prod onboarding | TLS SMTP (e.g., AWS SES). |
| `EMAIL_FROM_NAME` / `EMAIL_FROM_ADDRESS` | Prod onboarding | Verified sender identity. |
| `ERP_LOGIN_URL` | No | Must use `https://` in production. |

## 4. Distinct Cryptographic Keys (Mandatory Unique Per Purpose)

Generate each independently using `npm run generate:secret`. Never reuse across categories or rotate without a documented re-encryption migration:

1. `JWT_ACCESS_SECRET` — Access token signing.
2. `AADHAAR_HMAC_SECRET` — Aadhaar deduplication HMAC fingerprint.
3. `IDENTITY_DOCUMENT_ENCRYPTION_KEY` — AES-256-GCM encryption for employee/admin identity documents.
4. `BANK_ACCOUNT_ENCRYPTION_KEY` + `BANK_ACCOUNT_HMAC_SECRET` (+ `BANK_ACCOUNT_KEY_VERSION`) — Employee bank accounts.
5. `STATUTORY_IDENTIFIER_ENCRYPTION_KEY` + `STATUTORY_IDENTIFIER_HMAC_SECRET` (+ `STATUTORY_IDENTIFIER_KEY_VERSION`) — PAN/UAN/ESIC identifiers.

## 5. HRMS Phase 8–15 Operational Controls

- **Documents & ID Cards (Phase 8):** `HRMS_DOCUMENT_MAX_SIZE_MB`, `HRMS_DOCUMENT_REMINDER_DAYS`, `ID_CARD_PUBLIC_VERIFICATION_ENABLED` (default `false`), `ID_CARD_VERIFICATION_BASE_URL` (HTTPS in prod), `ID_CARD_BULK_MAX_EMPLOYEES`, `HRMS_REMINDER_TIMEZONE` (`Asia/Kolkata`).
- **Attendance (Phase 9):** `ATTENDANCE_SELFIE_MAX_SIZE_MB`, `ATTENDANCE_LOCATION_MAX_AGE_SECONDS`, `ATTENDANCE_FINALIZATION_BATCH_SIZE`, `ATTENDANCE_EXPORT_MAX_DAYS`, `ATTENDANCE_IDEMPOTENCY_TTL_HOURS`, `ATTENDANCE_EVIDENCE_RETENTION_DAYS` (required in prod before saving GPS/selfie evidence).
- **Leaves & Approvals (Phase 10):** `HRMS_LEAVE_ATTACHMENT_MAX_SIZE_MB`, `HRMS_REGULARIZATION_ATTACHMENT_MAX_SIZE_MB`, `HRMS_LEAVE_IMPORT_MAX_ROWS`, `HRMS_HOLIDAY_IMPORT_MAX_ROWS`, `HRMS_LEAVE_JOB_BATCH_SIZE`, `HRMS_APPROVAL_REMINDER_BATCH_SIZE`, `HRMS_PHASE10_EXPORT_MAX_DAYS`, `HRMS_RECONCILIATION_BATCH_SIZE`.
- **Payroll (Phase 11):** `PAYROLL_DEFAULT_CURRENCY`, `PAYROLL_CALCULATION_BATCH_SIZE`, `PAYROLL_EXPORT_MAX_EMPLOYEES`, `PAYROLL_BANK_PROOF_MAX_SIZE_MB`, `PAYROLL_PAYMENT_IMPORT_MAX_ROWS`, `PAYROLL_JOB_BATCH_SIZE`, `PAYROLL_EXPORT_EXPIRY_MINUTES`, `PAYSLIP_BULK_BATCH_SIZE`, `PAYSLIP_NOTIFICATION_BATCH_SIZE`.
- **Loans, Expenses, Statutory (Phase 12):** `HRMS_LOAN_ATTACHMENT_MAX_SIZE_MB`, `HRMS_EXPENSE_ATTACHMENT_MAX_SIZE_MB`, `HRMS_EXPENSE_MAX_ATTACHMENTS`, `HRMS_TAX_PROOF_MAX_SIZE_MB`, `HRMS_FINANCIAL_JOB_BATCH_SIZE`, `HRMS_FINANCIAL_EXPORT_MAX_ROWS`, `HRMS_COMPLIANCE_REMINDER_DAYS`.
- **Phases 13–15:** Reuse the existing storage, encryption, SMTP, timezone, and `scheduled_job_locks` infrastructure; no additional secret variables are required.

> **Status:** Templates and validation rules are implemented and audited. Production values have **not** been provisioned.
