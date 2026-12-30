# Complete Clinical ERP Integration, Deployment & Readiness Guide

## End-to-End Architecture
- **Phase 16 (Doctor Management)** ← wired to:
  - `doctorIntegrations.patient` = REAL Phase 17 `PatientManagementDoctorAdapter`
  - `doctorIntegrations.appointment` = REAL Phase 19 `AppointmentManagementDoctorAdapter`
  - `doctorIntegrations.billing` = REAL Phase 20 `BillingManagementDoctorAdapter`
  - `doctorIntegrations.lab` = Fail-closed (Pending Lab module)
  - `doctorIntegrations.pharmacy` = Fail-closed (Pending Pharmacy module)

## Migration Safety & Deployment (Ubuntu EC2 + PM2)
All migrations are strictly additive. Historical migrations (Phases 1–17) were NEVER edited or deleted.
- **Test DB (`rajeev_final_erp_backend_test`)**: All 22 migrations applied and verified.
- **Development DB (`Rajeev_final_erp_backend`)**: Left untouched; Phases 16–21 migrations remain pending authorized deployment.

### Production Migration Command
```bash
npm ci
npx prisma generate
npx prisma migrate deploy
npm run build
pm2 start dist/server.js --name rajeev-erp-backend
```

### Background Jobs (Cron / PM2)
```bash
# Every 2 minutes: expire holds, waitlist offers, detect leave impacts, dispatch outbox
*/2 * * * * cd /srv/rajeev_final_erp_backend && npm run clinical:run-jobs >> /var/log/rajeev-jobs.log 2>&1
```
Supports `--dry-run` and `--org=<UUID>`. Uses `ScheduledJobLock` so multi-worker deployments never double-execute.

## Required Provider Environment Variables (Live Activation)
- **Razorpay (Phase 20)**: `RAZORPAY_ENABLED=true`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- **Meta WhatsApp Cloud API (Phase 21)**: `WHATSAPP_ENABLED=true`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_API_VERSION=v21.0`
- **Email SMTP (Phase 21)**: `EMAIL_ENABLED=true`, existing `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM_ADDRESS`
- **SMS**: Plug in a real `SmsProvider` adapter and set `SMS_ENABLED=true`, `SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID`
- **Public Website Hub Booking**: `PUBLIC_BOOKING_ENABLED=true`, `PUBLIC_BOOKING_WEBSITE_KEY`, `PUBLIC_BOOKING_DEFAULT_WEBSITE_ID=drrajeevclinic.com`

## Pending / Unverified Production Items
- Live Razorpay sandbox/production checkout & webhook verification (tested with isolated mock adapter)
- Live Meta WhatsApp Cloud API delivery & webhook callbacks (tested with isolated mock adapter)
- Live SMTP email delivery & live SMS OTP provider
- Multi-instance Socket.IO Redis adapter (required only if horizontally scaling >1 Node.js instance)
