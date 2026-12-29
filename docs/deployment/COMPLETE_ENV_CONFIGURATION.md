# Complete Environment Variable Configuration Audit

**Audit Source:** Direct scan of [`src/config/env.ts`](../../src/config/env.ts), all files in `src/` and `scripts/`, and **key names only** from local `.env` (no secret values were printed or copied).  
**Total Declared Variables in `src/config/env.ts`:** **105**  
**Extra Script/Test Variable outside `env.ts`:** **1** (`TEST_DATABASE_URL`)  
**Total Keys in Local `.env`:** **86** (`85` set, `1` empty: `COOKIE_DOMAIN`)  
**Missing from Local `.env` (declared in `env.ts`):** **20** (all have safe dev defaults; `STORAGE_PROVIDER` + `AWS_S3_BUCKET` are mandatory in production).  
**Never modified existing `.env` or encryption/HMAC keys.**

> Note: Code also accesses internally computed properties derived inside `env.ts` (`ACCOUNT_LOCK_DURATION_MS`, `JWT_ACCESS_EXPIRES_MS`, `REFRESH_TOKEN_EXPIRES_MS`, `*_MAX_SIZE_BYTES`, `*_EXPIRY_MS`, `*_COOLDOWN_MS`, `*_DAYS_LIST`). These are **NOT** environment variables and must **NOT** be added to `.env`.

## 1. Complete Variable Inventory (105 Declared + 1 Test Variable)

| Variable | Req/Opt | Default | Dev | Prod | Secret Gen | Phase / Feature | Consequence if Missing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `NODE_ENV` | Opt | `development` | `development` | `production` | — | P1 Core | Defaults to dev rules (unsafe on prod) |
| `PORT` | Opt | `5000` | `5000` | `5000` | — | P1 Core | Defaults to `5000` |
| `APP_NAME` | Opt | `Rajeev Healthcare ERP` | same | same | — | P1 Core | Uses default label |
| `APP_VERSION` | Opt | `1.0.0` | same | release tag | — | P1 Core | Uses `1.0.0` |
| `API_PREFIX` | Opt | `/api/v1` | `/api/v1` | `/api/v1` | — | P1 Core | Uses `/api/v1` |
| `DATABASE_URL` | **Req** | — | local dev DB | RDS `sslmode=verify-full` | — | P1 DB | Startup fails fast |
| `DATABASE_POOL_MAX` | Opt | `10` | `10` | `20` | — | P1 DB | Defaults to `10` |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | Opt | `true` | `true` | `true` (enforced) | — | P1 DB | Prod refuses `false` |
| `DATABASE_SSL_CA_PATH` | Opt | — | empty | `/etc/ssl/certs/aws-rds-global-bundle.pem` | — | P1 DB | Falls back to URL `sslrootcert` or system CAs |
| `TEST_DATABASE_URL` | Test-only | — | dedicated test DB | **DO NOT SET** | — | Step 0 Tests | Tests fail closed (unit uses unroutable dummy) |
| `JWT_ACCESS_SECRET` | **Req** | — | unique 96-hex | unique 96-hex | `npm run generate:secret` | P1 Auth | Startup fails fast |
| `JWT_ACCESS_EXPIRES_IN` | Opt | `15m` | `15m` | `15m` | — | P1 Auth | Defaults to `15m` |
| `JWT_ISSUER` | Opt | `rajeev-erp` | `rajeev-erp` | `rajeev-erp` | — | P1 Auth | Defaults to `rajeev-erp` |
| `JWT_AUDIENCE` | Opt | `rajeev-erp-staff` | `rajeev-erp-staff` | `rajeev-erp-staff` | — | P1 Auth | Defaults to `rajeev-erp-staff` |
| `REFRESH_TOKEN_EXPIRES_IN` | Opt | `7d` | `7d` | `7d` | — | P1 Auth | Defaults to `7d` |
| `CORS_ORIGINS` | Opt (Prod strict) | `http://localhost:5173` | localhost origins | exact `https://` origins | — | P1 CORS | Prod rejects wildcards/http |
| `COOKIE_NAME` | Opt | `rajeev_erp_refresh` | default | default | — | P1 Cookies | Uses default name |
| `COOKIE_SECURE` | Opt (**Prod `true`**) | `false` | `false` | **`true`** | — | P1 Cookies | Prod refuses `false` |
| `COOKIE_SAME_SITE` | Opt | `lax` | `lax` | `strict` / `lax` | — | P1 Cookies | Uses `lax` |
| `COOKIE_DOMAIN` | Opt | `""` | empty | `.example.com` or empty | — | P1 Cookies | Host-only cookie |
| `COOKIE_PATH` | Opt | `/api/v1/auth` | default | default | — | P1 Cookies | Uses `/api/v1/auth` |
| `CSRF_COOKIE_NAME` | Opt | `rajeev_erp_csrf` | default | default | — | P1 CSRF | Uses default |
| `CSRF_HEADER_NAME` | Opt | `x-csrf-token` | default | default | — | P1 CSRF | Uses default |
| `RATE_LIMIT_STORE` | Opt (**Prod `postgres`**) | `memory` | `memory` | **`postgres`** | — | P1 Rate Limit | Prod refuses `memory` unless overridden |
| `ALLOW_IN_MEMORY_RATE_LIMIT_IN_PROD` | Opt | `false` | `false` | **`false`** | — | P1 Rate Limit | Keeps prod multi-worker safe |
| `GLOBAL_RATE_LIMIT_WINDOW_MS` / `_MAX` | Opt | `900000` / `300` | default | tune | — | P1 Rate Limit | Uses defaults |
| `LOGIN_RATE_LIMIT_WINDOW_MS` / `_MAX` | Opt | `900000` / `10` | default | `900000` / `10` | — | P1 Rate Limit | Uses defaults |
| `REFRESH_RATE_LIMIT_WINDOW_MS` / `_MAX` | Opt | `900000` / `30` | default | default | — | P1 Rate Limit | Uses defaults |
| `CHANGE_PASSWORD_RATE_LIMIT_WINDOW_MS` / `_MAX` | Opt | `900000` / `5` | default | default | — | P1 Rate Limit | Uses defaults |
| `MAX_FAILED_LOGIN_ATTEMPTS` | Opt | `5` | `5` | `5` | — | P1 Lockout | Defaults to `5` |
| `ACCOUNT_LOCK_DURATION_MINUTES` | Opt | `15` | `15` | `15` | — | P1 Lockout | Defaults to `15` |
| `TRUST_PROXY` | Opt | `false` | `false` | `1` (exact hop count) | — | P1 Proxy | `true` rejected; wrong IP rate limits if misconfigured behind Nginx |
| `LOG_LEVEL` | Opt | `info` | `debug`/`info` | `info` | — | P1 Logging | Defaults to `info` |
| `SWAGGER_ENABLED` | Opt (**Prod `false`**) | `true` | `true` | **`false`** | — | P1 Docs | Prod refuses `true` |
| `STORAGE_PROVIDER` | Opt (**Prod `s3`**) | `local` | `local` | **`s3`** | — | P2 Storage | **Prod fails startup if `local`** |
| `UPLOAD_DIR` | Opt | `uploads` | `uploads` | unused with `s3` | — | P2 Storage | Defaults to `uploads` |
| `BRANCH_IMAGE_MAX_SIZE_MB` | Opt | `10` | `10` | `10` | — | P2 Branches | Defaults to `10` MB |
| `BRANCH_CERTIFICATION_MAX_SIZE_MB` | Opt | `10` | `10` | `10` | — | P2 Branches | Defaults to `10` MB |
| `BRANCH_CERTIFICATION_MAX_COUNT` | Opt | `10` | `10` | `10` | — | P2 Branches | Defaults to `10` |
| `AWS_REGION` | Opt | `ap-south-1` | `ap-south-1` | `ap-south-1` | — | P2 S3 | Defaults to `ap-south-1` |
| `AWS_S3_BUCKET` | **Prod Req** | `""` | empty | private bucket name | — | P2 S3 | **Prod fails startup if empty** |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | Opt | `""` | empty | **empty (IAM role)** | AWS IAM | P2 S3 | Partial pair rejected; IAM role recommended |
| `AWS_SIGNED_URL_EXPIRES_IN` | Opt | `300` | `300` | `300` | — | P2 S3 | Defaults to `300`s |
| `SMTP_HOST` / `_USER` / `_PASS` / `EMAIL_FROM_ADDRESS` | **Prod Req** | `""` | configured | SES / SMTP TLS | SMTP | P4 Email | **Prod fails startup if missing** |
| `SMTP_PORT` / `SMTP_SECURE` / `EMAIL_FROM_NAME` | Opt | `587` / `false` / `Dr Rajeev Healthcare ERP` | configured | `587` / `false` | — | P4 Email | Uses defaults |
| `ERP_LOGIN_URL` | Opt (**Prod HTTPS**) | `http://localhost:5173/login` | localhost | `https://...` | — | P4 Onboarding | Prod rejects `http://` |
| `ADMIN_TEMP_PASSWORD_EXPIRY_HOURS` | Opt | `24` | `24` | `24` | — | P4 Admins | Defaults to `24`h |
| `ADMIN_PASSWORD_CHANGE_TOKEN_EXPIRY_MINUTES` | Opt | `10` | `10` | `10` | — | P4 Admins | Defaults to `10`m |
| `ADMIN_INVITATION_COOLDOWN_SECONDS` / `_MAX_PER_HOUR` | Opt | `60` / `5` | `60` / `5` | `60` / `5` | — | P4 Admins | Uses defaults |
| `ADMIN_PHOTO_MAX_SIZE_MB` / `ADMIN_DOCUMENT_MAX_SIZE_MB` | Opt | `5` / `10` | `5` / `10` | `5` / `10` | — | P4 Admins | Uses defaults |
| `AADHAAR_HMAC_SECRET` | **Prod Req** | `""` | **SET** | unique 96-hex | `npm run generate:secret` | P4 Identity | **Prod fails startup / reuse rejected** |
| `IDENTITY_DOCUMENT_ENCRYPTION_KEY` | **Prod Req** | `""` | **SET** | unique 96-hex | `npm run generate:secret` | P4 Identity | **Prod fails startup / reuse rejected** |
| `HRMS_DOCUMENT_MAX_SIZE_MB` | Opt | `10` | `10` | `10` | — | P8 Docs | Defaults to `10` MB |
| `HRMS_DOCUMENT_REMINDER_DAYS` | Opt | `30,15,7,1,0` | default | default | — | P8 Docs | Uses defaults |
| `ID_CARD_PUBLIC_VERIFICATION_ENABLED` | Opt | `false` | `false` | `false` (explicit opt-in) | — | P8 ID Cards | Disabled by default |
| `ID_CARD_VERIFICATION_BASE_URL` | Opt (**Prod HTTPS**) | `http://localhost:5000/...` | localhost | `https://...` | — | P8 ID Cards | Prod rejects `http://` |
| `ID_CARD_BULK_MAX_EMPLOYEES` | Opt | `100` | `100` | `100` | — | P8 ID Cards | Defaults to `100` |
| `HRMS_REMINDER_TIMEZONE` | Opt | `Asia/Kolkata` | `Asia/Kolkata` | `Asia/Kolkata` | — | P8–15 Jobs | Defaults to `Asia/Kolkata` |
| `ATTENDANCE_SELFIE_MAX_SIZE_MB` | Opt | `5` | `5` | `5` | — | P9 Attendance | Defaults to `5` MB |
| `ATTENDANCE_LOCATION_MAX_AGE_SECONDS` | Opt | `120` | `120` | `120` | — | P9 Attendance | Defaults to `120`s |
| `ATTENDANCE_FINALIZATION_BATCH_SIZE` | Opt | `100` | `100` | `100` | — | P9 Attendance | Defaults to `100` |
| `ATTENDANCE_EXPORT_MAX_DAYS` | Opt | `93` | `93` | `93` | — | P9 Attendance | Defaults to `93` |
| `ATTENDANCE_IDEMPOTENCY_TTL_HOURS` | Opt | `24` | `24` | `24` | — | P9 Attendance | Defaults to `24`h |
| `ATTENDANCE_EVIDENCE_RETENTION_DAYS` | Opt (**policy**) | empty | set e.g. `90` | set per legal policy | — | P9 Attendance | Required in prod before persisting GPS/selfie evidence |
| `HRMS_LEAVE_ATTACHMENT_MAX_SIZE_MB` | Opt | `10` | `10` | `10` | — | P10 Leaves | Defaults to `10` MB |
| `HRMS_REGULARIZATION_ATTACHMENT_MAX_SIZE_MB` | Opt | `10` | `10` | `10` | — | P10 Regularization | Defaults to `10` MB |
| `HRMS_LEAVE_IMPORT_MAX_ROWS` / `HRMS_HOLIDAY_IMPORT_MAX_ROWS` | Opt | `1000` / `1000` | default | default | — | P10 Imports | Uses defaults |
| `HRMS_LEAVE_JOB_BATCH_SIZE` / `HRMS_APPROVAL_REMINDER_BATCH_SIZE` | Opt | `100` / `100` | default | default | — | P10 Jobs | Uses defaults |
| `HRMS_PHASE10_EXPORT_MAX_DAYS` / `HRMS_RECONCILIATION_BATCH_SIZE` | Opt | `366` / `100` | default | default | — | P10 Reports | Uses defaults |
| `PAYROLL_DEFAULT_CURRENCY` | Opt | `INR` | `INR` | `INR` | — | P11 Payroll | Defaults to `INR` |
| `PAYROLL_CALCULATION_BATCH_SIZE` | Opt | `100` | `100` | `100` | — | P11 Payroll | Defaults to `100` |
| `PAYROLL_EXPORT_MAX_EMPLOYEES` | Opt | `1000` | `1000` | `1000` | — | P11 Payroll | Defaults to `1000` |
| `PAYROLL_BANK_PROOF_MAX_SIZE_MB` | Opt | `10` | `10` | `10` | — | P11 Payroll | Defaults to `10` MB |
| `PAYROLL_PAYMENT_IMPORT_MAX_ROWS` | Opt | `1000` | `1000` | `1000` | — | P11 Payroll | Defaults to `1000` |
| `PAYROLL_JOB_BATCH_SIZE` | Opt | `100` | `100` | `100` | — | P11 Payroll | Defaults to `100` |
| `PAYROLL_EXPORT_EXPIRY_MINUTES` | Opt | `15` | `15` | `15` | — | P11 Payroll | Defaults to `15`m |
| `PAYSLIP_BULK_BATCH_SIZE` / `PAYSLIP_NOTIFICATION_BATCH_SIZE` | Opt | `50` / `100` | default | default | — | P11 Payslips | Uses defaults |
| `BANK_ACCOUNT_ENCRYPTION_KEY` | **Prod Req** | `""` | **SET** | unique 96-hex | `npm run generate:secret` | P11 Bank | **Prod fails startup / reuse rejected** |
| `BANK_ACCOUNT_HMAC_SECRET` | **Prod Req** | `""` | **SET** | unique 96-hex | `npm run generate:secret` | P11 Bank | **Prod fails startup / reuse rejected** |
| `BANK_ACCOUNT_KEY_VERSION` | Opt | `1` | `1` | `1` | — | P11 Bank | Defaults to `1` |
| `HRMS_LOAN_ATTACHMENT_MAX_SIZE_MB` | Opt | `10` | `10` | `10` | — | P12 Loans | Defaults to `10` MB |
| `HRMS_EXPENSE_ATTACHMENT_MAX_SIZE_MB` / `_MAX_ATTACHMENTS` | Opt | `10` / `10` | default | default | — | P12 Expenses | Uses defaults |
| `HRMS_TAX_PROOF_MAX_SIZE_MB` | Opt | `10` | `10` | `10` | — | P12 Statutory | Defaults to `10` MB |
| `HRMS_FINANCIAL_JOB_BATCH_SIZE` / `HRMS_FINANCIAL_EXPORT_MAX_ROWS` | Opt | `100` / `10000` | default | default | — | P12 Jobs/Exports | Uses defaults |
| `HRMS_COMPLIANCE_REMINDER_DAYS` | Opt | `30,15,7,3,1,0` | default | default | — | P12 Compliance | Uses defaults |
| `STATUTORY_IDENTIFIER_ENCRYPTION_KEY` | **Prod Req** | `""` | **SET** | unique 96-hex | `npm run generate:secret` | P12 Statutory | **Prod fails startup / reuse rejected** |
| `STATUTORY_IDENTIFIER_HMAC_SECRET` | **Prod Req** | `""` | **SET** | unique 96-hex | `npm run generate:secret` | P12 Statutory | **Prod fails startup / reuse rejected** |
| `STATUTORY_IDENTIFIER_KEY_VERSION` | Opt | `1` | `1` | `1` | — | P12 Statutory | Defaults to `1` |

*Phases 13, 14, 15, and 16 add zero new secret env vars; they reuse the existing storage, encryption, SMTP, timezone, and `scheduled_job_locks` configuration.*

## 2. Local `.env` Comparison Summary (No Secret Values Inspected)
- **Already SET (85 keys):** Core app/DB/auth/CORS/rate-limit/SMTP/all 7 crypto & HMAC keys + Phase 8–10 + Phase 12 variables.
- **Present but EMPTY (1 key):** `COOKIE_DOMAIN` (intentionally empty for localhost).
- **Extra (1 key outside `env.ts`):** `TEST_DATABASE_URL` (used by `scripts/verify-test-database.ts` and `tests/setup.ts`).
- **Missing (20 keys — all have safe dev defaults; copy-paste block below):**

```env
# --- Missing keys from local .env (safe development placeholders; do NOT overwrite existing keys) ---
DATABASE_SSL_CA_PATH=
STORAGE_PROVIDER=local
UPLOAD_DIR=uploads
BRANCH_IMAGE_MAX_SIZE_MB=10
BRANCH_CERTIFICATION_MAX_SIZE_MB=10
BRANCH_CERTIFICATION_MAX_COUNT=10
AWS_REGION=ap-south-1
AWS_S3_BUCKET=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_SIGNED_URL_EXPIRES_IN=300
PAYROLL_DEFAULT_CURRENCY=INR
PAYROLL_CALCULATION_BATCH_SIZE=100
PAYROLL_EXPORT_MAX_EMPLOYEES=1000
PAYROLL_BANK_PROOF_MAX_SIZE_MB=10
PAYROLL_PAYMENT_IMPORT_MAX_ROWS=1000
PAYROLL_JOB_BATCH_SIZE=100
PAYROLL_EXPORT_EXPIRY_MINUTES=15
PAYSLIP_BULK_BATCH_SIZE=50
PAYSLIP_NOTIFICATION_BATCH_SIZE=100
```

## 3. Production `superRefine` Enforced Keys (20 Checks in `src/config/env.ts`)
`AADHAAR_HMAC_SECRET`, `AWS_ACCESS_KEY_ID` (pair check), `AWS_S3_BUCKET`, `BANK_ACCOUNT_ENCRYPTION_KEY`, `BANK_ACCOUNT_HMAC_SECRET`, `COOKIE_SECURE`, `CORS_ORIGINS`, `DATABASE_SSL_REJECT_UNAUTHORIZED`, `EMAIL_FROM_ADDRESS`, `ERP_LOGIN_URL`, `IDENTITY_DOCUMENT_ENCRYPTION_KEY`, `ID_CARD_VERIFICATION_BASE_URL`, `RATE_LIMIT_STORE`, `SMTP_HOST`, `SMTP_PASS`, `SMTP_USER`, `STATUTORY_IDENTIFIER_ENCRYPTION_KEY`, `STATUTORY_IDENTIFIER_HMAC_SECRET`, `STORAGE_PROVIDER`, `SWAGGER_ENABLED`.
