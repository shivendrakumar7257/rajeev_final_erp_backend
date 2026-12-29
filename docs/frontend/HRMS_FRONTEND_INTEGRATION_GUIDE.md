# HRMS Frontend Integration Guide (React + Vite + TypeScript)

Target consumers: Admin/HR ERP Web App, Employee Self-Service Portal, and Public Career Pages (6-website architecture).

## 1. Base URL, Auth & Response Envelopes
- **Base prefix:** `/api/v1` (configured via `API_PREFIX`)
- **Health check:** `GET /health`
- **Access token:** Send `Authorization: Bearer <accessToken>` on all protected endpoints.
- **Refresh flow:** HttpOnly cookie (`rajeev_erp_refresh`) + CSRF header (`x-csrf-token` matching `rajeev_erp_csrf` cookie). On `401`, call `POST /api/v1/auth/refresh` once, retry the original request, or redirect to login if refresh fails.
- **Error envelope (top-level):**
  ```json
  {
    "success": false,
    "message": "Human-readable message",
    "code": "VALIDATION_ERROR",
    "errors": [{ "field": "branchIds", "message": "At least one active branch is required" }],
    "requestId": "req-uuid"
  }
  ```
  Note: Zod validation errors return **HTTP `422`** (not `400`).
- **Complete OpenAPI 3.0 Spec:** [`docs/api/openapi-complete.json`](../api/openapi-complete.json) (**910/910** operations documented).
- **CSV/MD API Inventory:** [`docs/api/COMPLETE_API_INVENTORY.md`](../api/COMPLETE_API_INVENTORY.md).

## 2. React Page-to-API Mapping (Phases 13–15)

| UI Module / Page | Primary Endpoints |
| --- | --- |
| **Public Career Board (Website)** | `GET /api/v1/public/careers/jobs`, `GET /api/v1/public/careers/jobs/:id`, `POST /api/v1/public/careers/jobs/:id/apply` (`multipart/form-data` with `resume`) |
| **Candidate Offer Response Page** | `POST /api/v1/public/careers/offers/accept`, `POST /api/v1/public/careers/offers/reject` (token from email link) |
| **Job Openings** | `GET/POST /api/v1/hrms/jobs`, `GET/PATCH /api/v1/hrms/jobs/:id`, `POST .../submit`, `.../approve`, `.../publish`, `.../hold`, `.../close` |
| **Candidates & Interviews** | `GET/POST /api/v1/hrms/candidates`, `PATCH .../:id`, `POST .../:id/stage`, `GET .../:id/history`, `GET .../:id/resume`, `POST .../:id/documents`, `GET/POST /api/v1/hrms/interviews`, `POST .../:id/reschedule`, `.../cancel`, `GET/POST .../:id/feedback` |
| **Offers & Onboarding Conversion** | `POST /api/v1/hrms/candidates/:id/offers`, `POST /api/v1/hrms/offers/:id/approve`, `.../issue`, `.../withdraw`, `POST /api/v1/hrms/candidates/:id/convert-to-employee` |
| **Probation & Confirmation** | `GET /api/v1/hrms/probations`, `.../upcoming`, `.../overdue`, `GET/POST /api/v1/hrms/employees/:id/probation`, `POST .../:id/review`, `.../extend`, `.../confirm`, `.../not-confirm`, `GET .../:id/history` |
| **Performance & Appraisals** | `GET/POST /api/v1/hrms/performance-cycles`, `GET/POST /api/v1/hrms/performance-templates`, `GET/POST /api/v1/hrms/employees/:id/goals`, `GET/POST /api/v1/hrms/performance-reviews`, `POST .../:id/manager-review`, `.../hr-review`, `.../finalize`, `GET/POST /api/v1/hrms/performance-improvement-plans` |
| **Promotions, Increments, Transfers** | `GET/POST /api/v1/hrms/promotions`, `POST .../:id/approve`, `.../reject`; `POST /api/v1/hrms/increments/preview`, `GET/POST /api/v1/hrms/increments`, `.../approve`, `.../reject`; `GET/POST /api/v1/hrms/transfers`, `.../approve`, `.../reject`, `.../cancel`; `GET /api/v1/hrms/employees/:id/employment-history` |
| **Asset Management** | `GET/POST /api/v1/hrms/asset-categories`, `GET/POST /api/v1/hrms/assets`, `GET/PATCH .../:id`, `POST .../:id/assign`, `.../return`, `.../replace`, `.../maintenance`, `.../report-damage`, `.../report-loss`, `GET .../:id/history`, `GET .../expiring-warranties`, `GET .../export` |
| **Training Management** | `GET/POST /api/v1/hrms/training-categories`, `GET/POST /api/v1/hrms/trainings`, `GET/PATCH .../:id`, `POST .../:id/enroll`, `.../bulk-enroll`, `.../attendance`, `.../results`, `.../certificates`, `GET .../calendar`, `GET .../reports` |
| **Announcements & Circulars** | `GET/POST /api/v1/hrms/announcements`, `GET/PATCH .../:id`, `POST .../:id/submit`, `.../approve`, `.../publish`, `.../archive`, `GET .../:id/read-status`, `GET .../:id/history` |
| **Grievances & Disciplinary** | `GET /api/v1/hrms/grievances`, `GET .../:id`, `POST .../:id/assign`, `.../respond`, `.../escalate`, `.../resolve`, `.../close`; `GET/POST /api/v1/hrms/disciplinary-cases`, `POST .../:id/notices`, `.../hearings`, `.../decision`, `.../close` |
| **Resignations & Exit Clearance** | `GET /api/v1/hrms/resignations`, `POST .../:id/approve`, `.../reject`, `POST /api/v1/hrms/exits/:id/start-clearance`, `.../experience-letter`, `.../relieving-letter`, `.../complete` |
| **Full & Final Settlement** | `GET/POST /api/v1/hrms/final-settlements`, `POST .../:id/submit`, `.../approve`, `.../lock`, `.../payments` (requires `idempotencyKey`) |
| **HR Dashboard & Analytics** | `GET /api/v1/hrms/dashboard`, `.../overview`, `.../headcount`, `.../attendance`, `.../leaves`, `.../payroll`, `.../recruitment`, `.../performance`, `.../assets`, `.../compliance`, `.../upcoming-events`, `.../pending-approvals`, `.../employee-growth`, `.../attrition`, `GET /api/v1/hrms/reports/catalog` |
| **Employee Self-Service (ESS)** | `GET /api/v1/hrms/me/dashboard`, `.../probation`, `.../goals`, `.../performance`, `POST .../performance/:id/self-review`, `.../acknowledge`, `GET .../employment-history`, `GET .../assets`, `POST .../assets/:id/acknowledge`, `.../report-issue`, `GET .../trainings`, `POST .../trainings/:id/enroll`, `.../feedback`, `GET .../certificate`, `GET .../announcements`, `.../unread-count`, `POST .../read`, `.../acknowledge`, `GET/POST .../grievances`, `GET .../disciplinary-notices`, `POST .../disciplinary-cases/:id/appeal`, `GET/POST .../resignations` |

## 3. Frontend Engineering Conventions
- **Money & Decimals:** Treat all monetary strings (e.g. `"540000.00"`) as opaque decimal strings — do not compute payroll/settlement math in JS floating point.
- **Dates:** Calendar dates use `YYYY-MM-DD`; timestamps use ISO-8601 UTC (`...Z`). Render in `Asia/Kolkata` (or org timezone).
- **Private Files:** Never construct direct S3/disk URLs. Fetch PDFs/resumes/certificates with `Authorization: Bearer ...` as `Blob` (or consume short-lived presigned URLs).
- **Idempotency:** Generate a UUID `idempotencyKey` per user payment/conversion click and reuse it on network retries.
- **Handling `403` / `401`:** Immediately hide restricted views on `403` (grants can be revoked dynamically mid-session); refresh or log out on `401`.
