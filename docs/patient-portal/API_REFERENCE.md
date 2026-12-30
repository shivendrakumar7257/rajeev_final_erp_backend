# Phase 23 — Patient Portal API Reference

Base Path: `/api/v1/patient-portal` (Patient Portal Bearer JWT only — Staff JWTs rejected with `401`).

- Auth: `POST /auth/request-otp`, `POST /auth/resend-otp`, `POST /auth/verify-otp`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `GET /sessions`, `DELETE /sessions/:id`, `GET /login-history`
- Dashboard & Profile: `GET /dashboard`, `GET /profile`, `PATCH /profile`
- Family: `GET /family`, `POST /family/link-request`, `POST /family/switch`, `DELETE /family/:linkId`
- Appointments & Queue: `GET /appointments`, `GET /appointments/:id`, `POST /appointments`, `POST /appointments/:id/reschedule`, `POST /appointments/:id/cancel`, `GET /queue`
- Clinical Records: `GET /prescriptions`, `GET /prescriptions/:id/pdf`, `GET /lab-reports`, `GET /lab-reports/:id/pdf`, `GET /follow-ups`, `GET /documents`, `GET /id-card/pdf`, `GET /consents`
- Billing: `GET /invoices`, `GET /invoices/:id/pdf`, `GET /payments`, `GET /payments/:id/receipt`, `POST /payments/order`, `POST /payments/verify`, `GET /refunds`
- Notifications: `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`
