# Phase 17 — Manual Setup & Deployment Guide

## Environment Variables (`.env.example`)
- `PATIENT_DOCUMENT_MAX_SIZE_MB=10`
- `PATIENT_ID_CARD_PUBLIC_VERIFICATION_ENABLED=false`
- `PATIENT_ID_CARD_VERIFICATION_BASE_URL=https://api.yourdomain.com/api/v1/public/patient-cards/verify`
- `PATIENT_OTP_EXPIRY_SECONDS=300`
- `PATIENT_OTP_MAX_ATTEMPTS=5`
- `PATIENT_OTP_COOLDOWN_SECONDS=60`
- `PATIENT_OTP_HMAC_SECRET=<separate 32+ char secret from npm run generate:secret>`
- `PATIENT_IMPORT_MAX_ROWS=2000`
- `PATIENT_EXPORT_MAX_ROWS=10000`
- `PATIENT_JOB_BATCH_SIZE=100`
- `PATIENT_MINOR_AGE_THRESHOLD=18`
- `PATIENT_DOCUMENT_REMINDER_DAYS=30,15,7,1,0`

## Safe Migration Deployment Order
> **WARNING:** Do NOT run `prisma migrate reset` or `--accept-data-loss`.

1. Verify database backup exists.
2. Check migration status: `npx prisma migrate status`.
3. Note: Development currently has `20261229140000_phase16_doctor_management` pending, followed by `20261230000000_phase17_patient_management`.
4. Deploy explicitly when approved: `npx prisma migrate deploy && npx prisma generate`.
5. Bind Patient Management to an existing ERP module via `PUT /api/v1/patients/configuration`.
6. Assign granular capabilities via `PUT /api/v1/patients/access/:userId`.

## Background Jobs
Run via cron/scheduler using existing `ScheduledJobLock`:
```bash
npm run patient:run-jobs -- --dry-run
npm run patient:run-jobs
```
