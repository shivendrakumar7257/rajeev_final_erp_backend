# Phase 23 — Patient Portal Implementation Report

**Module Path**: `src/modules/patient-portal/`  
**Base API Path**: `/api/v1/patient-portal`  
**Security Architecture**: Strictly separate authentication context (`PatientPortalAccount`, `PatientPortalSession`, `PatientPortalRefreshToken`, `PORTAL_JWT_AUDIENCE='rajeev-erp-patient-portal'`, domain-separated HMAC signing key, `req.portalAuth` NEVER sets `req.auth`).

## Implemented Components
- `portal-security/portal-token.ts` — Domain-separated JWT & opaque refresh token rotation (`ppl_...` hashed via SHA-256).
- `portal-security/portal-auth.middleware.ts` — Live DB session validation (`authenticatePortal`).
- `portal-auth/portal-auth.service.ts` — Reuses Phase 17 `PatientVerificationService` OTP engine (HMAC-hashed OTP, row-locked replay protection, cooldown, attempt limits, anti-enumeration generic responses).
- `portal-accounts/portal-access.service.ts` — Explicit link & scope enforcement (`VIEW_APPOINTMENT`, `BOOK_APPOINTMENT`, `CANCEL_APPOINTMENT`, `VIEW_INVOICE`, `MAKE_PAYMENT`, `VIEW_PRESCRIPTION`, `VIEW_LAB_REPORT`, `VIEW_DOCUMENTS`). Never auto-links multiple patients sharing one mobile number. Live real-time `PatientRepresentative` expiry verification.
- `portal.routes.ts` — Dashboard, profile preferences + sensitive change request workflow, family linking/switching/revocation, appointments (book/reschedule/cancel reusing Phase 19), own queue status, finalized prescriptions + PDF, released current lab reports + PDF, invoices/payments/receipts/Razorpay order & verify (reusing Phase 20), refunds, follow-ups, documents, Patient ID card PDF (non-PHI QR), consents, and separate `PatientPortalNotification` center.
