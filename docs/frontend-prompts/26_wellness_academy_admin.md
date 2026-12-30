# Frontend Prompt 26 — Wellness Academy Admin Panel

## Objective
Build the **Wellness Academy Admin** module inside the ERP Admin Panel (React, Vite, TypeScript, Tailwind, Shadcn UI, React Hook Form, Zod, TanStack Query, TanStack Table, Recharts).

## Routes & APIs
Base: `/api/v1/academy-admin/:websiteId` (requires ERP `Bearer` token with scoped `ACADEMY_*` capabilities)
- `/academy-admin/:websiteId/categories` — `POST /categories`
- `/academy-admin/:websiteId/courses` — `POST/GET /courses`, `PATCH /courses/:courseId`, `PATCH /courses/:courseId/status`
- `/academy-admin/:websiteId/courses/:courseId/curriculum` — `POST /courses/:courseId/modules`, `POST /modules/:moduleId/chapters`, `POST /chapters/:chapterId/assets` (`multipart/form-data`), `POST /chapters/:chapterId/assets/multipart/init` & `POST /assets/:assetId/multipart/complete`
- `/academy-admin/:websiteId/students` — `GET /students`
- `/academy-admin/:websiteId/enrolments` — `GET /enrolments`, `PATCH /enrolments/:enrolmentId/access` (`SUSPEND`, `REVOKE`, `RESTORE`, `EXTEND`)
- `/academy-admin/:websiteId/purchases` — `POST /purchases/:purchaseId/refund` (auto-revokes access)
- `/academy-admin/:websiteId/reports` — `GET /reports`, `GET /reports/enrolments.csv`

## Notes
- Large production videos use S3 presigned multipart init/complete so videos do not traverse the Node.js server.
- Editing course pricing or validity only affects future purchases; existing enrolment snapshots remain unchanged.
