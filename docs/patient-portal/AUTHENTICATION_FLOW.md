# Phase 23 — Patient Portal Authentication Flow

1. Client calls `POST /api/v1/patient-portal/auth/request-otp` with `{ mobile, channel }`.
2. Backend delegates to Phase 17 `PatientVerificationService.sendOtp()` (`purpose: 'PORTAL_LINK'`).
3. Plaintext OTP is **never** stored, logged, or returned in API responses.
4. Client calls `POST /api/v1/patient-portal/auth/verify-otp` with `{ challengeId, otp }`.
5. Backend verifies atomically under `FOR UPDATE` row lock (prevents OTP replay), sets HttpOnly refresh cookie (`rajeev_portal_refresh`), and returns short-lived Patient Portal JWT (`audience: rajeev-erp-patient-portal`, `typ: 'patient_portal'`).
6. Refresh rotation (`POST /auth/refresh`) detects token reuse and immediately revokes the entire session.
7. Cross-context isolation: Staff tokens fail `authenticatePortal` (`401`); Portal tokens fail staff `authenticate` (`401`).
