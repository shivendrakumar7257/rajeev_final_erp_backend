# 04 — Super Admin Dashboard Prompt
Route: `/super-admin/dashboard`.
Aggregate cards calling real backend endpoints:
- `GET /api/v1/branches` (active/inactive count)
- `GET /api/v1/modules` (dynamic module count)
- `GET /api/v1/admins` (admin summary)
- `GET /api/v1/employees` (headcount)
- `GET /api/v1/lab/dashboard` (when lab configured)
- `GET /api/v1/billing/reports` (revenue overview)
- `GET /api/v1/communications/reports` (outbox health)
- `GET /health/ready` (DB health badge)
Show clear empty/not-configured states when optional modules are not yet bound.
