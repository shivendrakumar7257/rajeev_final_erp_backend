# Wellness Academy — Implementation & Validity Rules

## Architecture
- Separate student authentication realm (`academy-auth.service.ts`) with concurrent session cap (`COURSE_CONCURRENT_SESSION_LIMIT=3`).
- Course hierarchy: `AcademyCourseCategory -> AcademyCourse -> AcademyCourseModule -> AcademyCourseChapter -> AcademyCourseAsset`.
- Private asset storage classes: `PRIVATE_COURSE_VIDEO`, `PRIVATE_COURSE_PDF`. Public `/api/v1/public/media/:assetId` strictly rejects all non-public assets (`404`).
- Large production video upload contract: S3 presigned multipart init/complete endpoints so large video files bypass the Node.js process in production.

## Luxon Course Validity Rules (`academy-validity.ts`)
- Supported units: `DAYS`, `MONTHS`, `YEARS`, `LIFETIME`.
- Activation starts at verified payment timestamp (`activatedAt`).
- Month-end & leap-year clamping (Asia/Kolkata):
  - `2027-01-31` + `1 MONTH` → `2027-02-28`
  - `2024-01-31` + `1 MONTH` → `2024-02-29`
  - `2024-02-29` + `1 YEAR` → `2025-02-28`
- Access is evaluated live against current timestamp on every protected content request (`now < expiresAt`).
- Signed URL TTL is bounded to `min(COURSE_SIGNED_URL_EXPIRES_SECONDS, remainingSeconds)`.
- Course price/validity edits never alter existing `AcademyEnrolment` snapshots.
- Refunds automatically transition enrolment to `REFUNDED` and revoke access immediately.
