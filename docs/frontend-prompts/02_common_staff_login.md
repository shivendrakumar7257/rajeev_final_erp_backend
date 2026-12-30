# 02 — Common Staff Login Prompt
Route: `/login`, `/first-login/change-password`.
NO role selector dropdown.
- `POST /api/v1/auth/login` body `{ identifier, password }`.
  - If `data.mustChangePassword === true`: store `passwordChangeToken` in memory ONLY and redirect to `/first-login/change-password` -> `POST /api/v1/auth/first-login/change-password` (`Authorization: Bearer <passwordChangeToken>`, body `{ password, confirmPassword }`).
  - Otherwise store `accessToken` in memory, call `GET /api/v1/auth/workspaces`, and route to `defaultWorkspace` dashboard.
- `POST /api/v1/auth/refresh` (CSRF header + HttpOnly cookie).
- `POST /api/v1/auth/logout`, `POST /api/v1/auth/logout-all`, `GET /api/v1/auth/login-history`.
