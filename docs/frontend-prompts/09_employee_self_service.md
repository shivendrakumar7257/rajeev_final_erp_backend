# 09 — Employee Self-Service (ESS) Prompt
Routes: `/ess/dashboard`, `/ess/profile`, `/ess/id-card`, `/ess/attendance`, `/ess/leave`, `/ess/payslips`, `/ess/loans`, `/ess/expenses`, `/ess/notifications`.
Available to every user where `GET /api/v1/auth/workspaces` returns `employeeSelfServiceEligible: true` (Doctors, Receptionists, Lab Staff, HR, Admins who are employees).
Connect to existing `/api/v1/hrms/*` self-service endpoints + `/api/v1/notifications`.
Separate visually from administrative menus via Workspace Switcher.
