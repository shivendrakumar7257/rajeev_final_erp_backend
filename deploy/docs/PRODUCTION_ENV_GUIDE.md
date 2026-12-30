# Production Environment Variables Guide

Reference template: `.env.production.example` (validated by `src/config/env.ts` on startup).

## Mandatory Production Variables (startup fails closed if missing/weak)
- `NODE_ENV=production`, `PORT=5000`, `API_PREFIX=/api/v1`
- `DATABASE_URL` (RDS PostgreSQL with `sslmode=verify-full&sslrootcert=/etc/ssl/certs/aws-rds-global-bundle.pem`)
- `JWT_ACCESS_SECRET` (96-hex strong secret)
- `STORAGE_PROVIDER=s3`, `AWS_REGION=ap-south-1`, `AWS_S3_BUCKET`
- `COOKIE_SECURE=true`, `SWAGGER_ENABLED=false`, `RATE_LIMIT_STORE=postgres`
- `AADHAAR_HMAC_SECRET`, `IDENTITY_DOCUMENT_ENCRYPTION_KEY`, `BANK_ACCOUNT_ENCRYPTION_KEY`, `BANK_ACCOUNT_HMAC_SECRET`, `STATUTORY_IDENTIFIER_ENCRYPTION_KEY`, `STATUTORY_IDENTIFIER_HMAC_SECRET` (ALL distinct!)
- `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM_ADDRESS`
- `ERP_LOGIN_URL` (`https://`), `ID_CARD_VERIFICATION_BASE_URL` (`https://`)

## Optional Integrations (default safely disabled `false`)
- `RAZORPAY_ENABLED` + `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `WHATSAPP_ENABLED` + `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
- `SMS_ENABLED` + `SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID`
- `PUBLIC_BOOKING_ENABLED` + `PUBLIC_BOOKING_WEBSITE_KEY`
- `PORTAL_JWT_ACCESS_SECRET` (strongly recommended distinct secret in production; falls back to HMAC domain-derived key if omitted)
