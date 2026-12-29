# Application Security Review

> **Scope:** Static code review + automated authorization/security test checks executed locally. This is **not** a third-party penetration test or formal compliance certification.

## 1. Authentication & Session Controls
- Argon2id password hashing, JWT access tokens (15m default), rotating refresh tokens in HttpOnly cookies, CSRF double-submit header validation, account lockout after failed attempts, and mandatory first-login password change.
- **Immediate revocation:** On employee exit completion (`POST /api/v1/hrms/exits/:id/complete`), active sessions, refresh tokens, permissions, and ID cards are invalidated immediately (verified by `WF-F04` in E2E suite).
- **Candidate offer tokens:** Expiring, single-use hashed tokens (`responseTokenHash`) cleared on acceptance/expiry.

## 2. Authorization & Privacy Controls
- **Explicit-grant-only capabilities:** All 32 capabilities added in Phases 13–15 require explicit grants (not auto-inherited by Branch Admins).
- **Grievance confidentiality:** Accused user is blocked unconditionally (`accusedUserId`), NULL-handling bug fixed (`P14X-30`), internal notes separated from employee messages.
- **Public career API hardening:** Returns only published, open, `PUBLIC` jobs; hides internal notes and confidential salary bands; applies rate limiting and resume signature validation; never exposes unauthenticated candidate search.
- **E2E Security Checks:** All 40 `SEC-UNAUTH-*` endpoints returned `401`; all 30 `SEC-SA-*` endpoints returned `200` for Super Admin.

## 3. Data & File Protection
- AES-256-GCM encryption + separate HMAC fingerprints for identity docs, bank accounts, and statutory identifiers (PAN/UAN/ESIC).
- Private file storage abstraction (local dev/test; mandatory private S3 in production).
- Log sanitization (`sanitizeForLog`) redacts bank numbers and secrets.
- Zod validation rejects malformed input with `422` and strict schemas prevent mass assignment.

## 4. Open Security Gaps (Pre-Production Actions Required)
1. **No active malware/antivirus scanner integrated:** Uploads rely on MIME/extension/magic-byte validation (`file-type`, `sharp`) and size limits. Integrate GuardDuty Malware Protection for S3 or ClamAV before accepting untrusted internet resume uploads in production.
2. **Default export deprecation warning:** `express-rate-limit` logs a non-fatal deprecation warning recommending named import `{ rateLimit }`. Upgrade cleanly before moving to the next major version of `express-rate-limit`.
3. **Production secrets & TLS:** Live AWS RDS TLS (`verify-full`), S3 IAM role, secret rotation, and Nginx HSTS have not been verified in a live cloud environment.
4. **Dependency Audit:** See `PHASE16_FINAL_AUDIT_REPORT.md` for live `npm audit` findings.
