# 06 — Admin Management Prompt
Routes: `/admins`, `/admins/new`, `/admins/:id`.
APIs: `GET/POST /api/v1/admins`, `GET/PATCH /api/v1/admins/:id`, status toggle, resend onboarding invitation, private photo/Aadhaar document streaming (`responseType: 'blob'`, masked Aadhaar `XXXX XXXX 1234`).
Show onboarding status (`PENDING`/`COMPLETED`) and email delivery status (`PENDING`/`ACCEPTED`/`FAILED`).
