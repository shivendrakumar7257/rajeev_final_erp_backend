# 20 — Patient Portal Frontend Prompt (Separate Auth Context!)

**Origin / Routes**: `drrajeevclinic.com/patient/*` (strictly SEPARATE from ERP staff login `/login` — use dedicated `portalApi` Axios instance & token store!)

Routes & Exact APIs:
- `/patient/login` — `POST /api/v1/patient-portal/auth/request-otp`, `/resend-otp`, `/verify-otp` (NO staff login fields, NO role selector, generic anti-enumeration messages)
- `/patient/dashboard` — `GET /api/v1/patient-portal/dashboard` (patient summary, profile completion, today's/upcoming appointments, next follow-up, recent Rx, released lab reports, pending balance, unread notifications, family switcher, quick actions)
- `/patient/profile` — `GET/PATCH /api/v1/patient-portal/profile` (safe prefs editable directly; sensitive mobile/email/identity fields submit `requestedSensitiveChange` review request!)
- `/patient/family` — `GET /api/v1/patient-portal/family`, `POST /family/link-request`, `POST /family/switch`, `DELETE /family/:linkId` (show granted scopes & expiry badges)
- `/patient/appointments` — `GET/POST /api/v1/patient-portal/appointments`, `GET /:id`, `POST /:id/reschedule`, `POST /:id/cancel`
- `/patient/queue` — `GET /api/v1/patient-portal/queue` (own token & waiting status ONLY)
- `/patient/prescriptions` — `GET /api/v1/patient-portal/prescriptions`, `GET /:id/pdf` (blob download; finalized `SIGNED`/`AMENDED` only)
- `/patient/lab-reports` — `GET /api/v1/patient-portal/lab-reports`, `GET /:id/pdf` (blob download; strictly `RELEASED` & current version only)
- `/patient/billing` — `GET /invoices`, `GET /invoices/:id/pdf`, `GET /payments`, `GET /payments/:id/receipt`, `POST /payments/order` + Razorpay Checkout + `POST /payments/verify`, `GET /refunds`
- `/patient/follow-ups` — `GET /api/v1/patient-portal/follow-ups`
- `/patient/documents` & `/patient/id-card` — `GET /documents`, `GET /id-card/pdf` (blob download)
- `/patient/consents` — `GET /consents`
- `/patient/notifications` — `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`
- `/patient/security` — `GET /sessions`, `DELETE /sessions/:id`, `GET /login-history`, `POST /auth/logout`, `POST /auth/logout-all`

Never allow frontend amount overrides on Razorpay orders; invalidate active queries when switching family member context (`/family/switch`).
