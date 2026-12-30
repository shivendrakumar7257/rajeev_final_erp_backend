# 19 — Laboratory Management Prompt

Routes (Staff ERP Workspace: `LABORATORY`):
- `/lab/dashboard` — `GET /api/v1/lab/dashboard?branchId=...` (12 KPI cards: today's orders, pending payments, confirmed, pending reports, under review, approved, released, cancelled, external referrals, pending external, today's collections, outstanding balances)
- `/lab/configuration` — `GET/PUT /api/v1/lab/configuration`, `POST /api/v1/lab/permissions/grants`
- `/lab/staff` — `GET/POST /api/v1/lab/staff`, `PATCH /api/v1/lab/staff/:id/status` (links existing ERP employees; `canSignReports` badge)
- `/lab/catalogue` — Categories (`GET/POST/PATCH /api/v1/lab/categories`), Tests (`GET/POST/PATCH /api/v1/lab/tests`, `POST /api/v1/lab/tests/bulk-import`), Prices (`POST /api/v1/lab/prices`, `POST /api/v1/lab/prices/preview`), Packages (`GET/POST /api/v1/lab/packages`)
- `/lab/external-partners` — `GET/POST/PATCH /api/v1/lab/external-partners`
- `/lab/investigation-requests` — `GET /api/v1/lab/investigation-requests` (doctor referrals ready to convert to Lab Order)
- `/lab/orders` & `/lab/orders/:id` — `GET/POST /api/v1/lab/orders`, `GET /api/v1/lab/orders/:id`, `POST /api/v1/lab/orders/:id/status`, `POST /api/v1/lab/orders/:id/cancel`, `GET /api/v1/lab/orders/:id/label-pdf`
- `/lab/reports/:id` — `GET /api/v1/lab/reports/:id`, `POST /api/v1/lab/orders/:id/reports` (multipart PDF upload), `/submit`, `/review`, `/reject`, `/approve` (only visible/enabled for `canSignReports` + `LAB_REPORT_APPROVE`), `/release`, `/correct` (multipart v(N+1) + mandatory `correctionReason`), `/withdraw` (mandatory `reason`), `GET /api/v1/lab/reports/:id/download` (blob download)
- `/lab/analytics` — `GET /api/v1/lab/analytics/:reportType` + `/export?format=csv|xlsx|pdf` (15 reports)
- `/lab/audit-logs` — `GET /api/v1/lab/audit-logs`

Rules: Never compute totals client-side (always call `/prices/preview`); never fabricate clinical values or reference ranges; show clear "Pending Authorized Signing" badge for unapproved reports.
