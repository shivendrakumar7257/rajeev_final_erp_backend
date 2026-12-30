# 03 — Dynamic Sidebar & Permissions Prompt
Fetch `GET /api/v1/auth/workspaces` and `GET /api/v1/auth/my-access` on app shell load.
- Render workspace switcher from `availableWorkspaces`: `SUPER_ADMIN`, `ADMIN`, `DOCTOR`, `RECEPTIONIST`, `LABORATORY`, `EMPLOYEE_SELF_SERVICE`.
- Render branch selector from `accessibleBranches`.
- Hide sidebar items unless user holds matching module permission (`canRead` / `canWrite`). Never trust frontend-only hiding for security.
- Invalidate workspace & access queries on logout or branch change.
