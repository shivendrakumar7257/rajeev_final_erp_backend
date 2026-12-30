# Doctor Management Module — Manual Setup Guide

## 1. Apply Additive Migration
Run against your target database (after taking a standard PostgreSQL backup):
```bash
npx prisma migrate deploy
npx prisma generate
```
Ensure PostgreSQL has the `btree_gist` extension available (already present on PostgreSQL 19.0 local env).

## 2. Environment Variables
No new mandatory secrets are required. Reuse existing:
- `DATABASE_URL` / `TEST_DATABASE_URL`
- `IDENTITY_DOCUMENT_ENCRYPTION_KEY` (used for AES-256-GCM encryption of doctor documents & clinical attachments)
- `STORAGE_PROVIDER=s3` + `AWS_S3_BUCKET` in production (`local` permitted in dev/test only)
- `HRMS_DOCUMENT_MAX_SIZE_MB`

## 3. Bind Dynamic ERP Module
1. Create an ERP module (e.g., `"Doctor Management"`) via existing `POST /api/v1/modules`.
2. As Super Admin, call `PUT /api/v1/doctors/configuration` with `{ "erpModuleId": "<uuid>", "defaultTimezone": "Asia/Kolkata", "defaultSlotHoldMinutes": 10, "travelBufferMinutes": 30 }`.

## 4. Background Job Commands (Cron / Scheduler)
```bash
npm run doctor:run-jobs -- --job=expire-holds [--dry-run]
npm run doctor:run-jobs -- --job=reg-expiry --orgId=<uuid> --days=30 [--dry-run]
npm run doctor:run-jobs -- --job=doc-expiry --orgId=<uuid> --days=30 [--dry-run]
npm run doctor:run-jobs -- --job=leave-sync --orgId=<uuid> --actorId=<uuid> --days=30 [--dry-run]
```

## 5. Production Readiness Checklist (Unverified Locally)
- Register a real `MalwareScannerAdapter` (ClamAV / AWS GuardDuty) on `malwareScannerService`.
- Configure private AWS S3 bucket with IAM roles (`STORAGE_PROVIDER=s3`).
- Wire external notification dispatcher (Email/WhatsApp/SMS) to consume `doctor_domain_events` outbox rows.
- Implement and attach the 5 pending owning module adapters listed in `DOCTOR_MODULE_INTEGRATION_PENDING.md`.
