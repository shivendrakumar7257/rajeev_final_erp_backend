# 01 — Project Setup & Design System Prompt
Build a React + Vite + TypeScript + Tailwind CSS + Shadcn UI application (NO Next.js). Configure:
- Two isolated Axios clients: `staffApi` (attaches Staff JWT, sends `withCredentials: true` + `x-csrf-token` header on `/api/v1/auth/refresh|logout`) and `portalApi` (attaches Patient Portal JWT, separate cookie `/api/v1/patient-portal/auth`).
- TanStack Query client with global 401 refresh interceptor per context.
- Socket.IO client connecting only when staff session is authenticated.
- Standard components: `DataTable` (TanStack Table), `StatusBadge`, `MoneyDisplay`, `BlobDownloadButton`, `ConfirmReasonModal`, `PermissionGate`.
