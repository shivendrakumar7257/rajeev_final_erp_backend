# API Coverage Gap Report (Routes vs OpenAPI vs Postman)

**Audit Principle:** Placeholder entries are **NOT** counted as complete schema coverage.

## 1. Real Counts & Discrepancies Found

| Artifact | Count | Notes |
| --- | ---: | --- |
| Static CSV Inventory (`COMPLETE_API_INVENTORY.csv`) | **910** | **Contains 5 template-literal parser artifacts** AND **omits `/api/v1/auth/*` (8 routes) + `/health` (1 route)** (mounted via `createAuthRouter()` / `app.ts` directly). |
| Real Estimated Distinct Endpoints | **~914** | `910 - 5 artifacts + 8 auth + 1 health`. Runtime Express 5 inspection is recommended to lock the exact count. |
| Base Modular OpenAPI (`src/docs/openapi.ts`) | **672** / 910 (73.85%) | Rich schemas; **missing 238 inventory entries**. |
| Complete OpenAPI (`docs/api/openapi-complete.json`) | **924** ops | **691 rich documented ops** + **233 placeholder ops** (generic summary, no `requestBody`/response schemas) + **5 ops missing `security` field**. |
| Merged Postman (`rajeev_erp_complete.postman_collection.json`) | **296** requests | `283` unique normalized ops; **matches 266 / 910 CSV entries** → **644 CSV entries missing from Postman**. |

## 2. Five Template-Literal Artifacts to Clean Up in Static Scanner
- `POST /api/v1/hrms/announcements/:id/${action}`
- `GET /api/v1/hrms/dashboard/${sec}`
- `POST /api/v1/hrms/final-settlements/:id/${action}`
- `POST /api/v1/hrms/final-settlements/:id/${path}`
- `POST /api/v1/hrms/jobs/:id/${action}`

## 3. Gaps by Phase

| Phase | Total (CSV) | Missing from Base OpenAPI | Missing from Postman |
| --- | ---: | ---: | ---: |
| Phase 2 — Branches | 11 | 0 | 0 |
| Phase 3 — ERP Modules | 2 | 0 | 0 |
| Phase 4/5 — Admins & Access | 12 | 0 | 0 |
| Phase 6 — Employees | 15 | 0 | 6 |
| Phase 7 — HRMS Foundation | 109 | 25 | 56 |
| Phase 8 — Profiles, Docs, ID Cards & Onboarding | 69 | 0 | 42 |
| Phase 8 — Public ID Verification | 1 | 0 | 1 |
| Phase 9 — Shifts & Attendance | 82 | 0 | 70 |
| Phase 10 — Leave, Overtime & Holidays | 129 | 0 | 113 |
| Phase 11 — Payroll & Payslips | 114 | 0 | 94 |
| Phase 12 — Loans, Expenses, Bonus & Statutory | 138 | 1 | 122 |
| Phase 13 — Recruitment & Growth | 73 | 73 | 35 |
| Phase 13 — Public Careers | 5 | 5 | 0 |
| Phase 14 — Employee Administration | 73 | 73 | 49 |
| Phase 15 — Exit, Settlement, Analytics & ESS | 77 | 61 | 56 |

## 4. Recommended Remediation
1. Update `scripts/audit-api-coverage.ts` to expand template-literal loops and explicitly include `/health` + `/api/v1/auth/*` (8 routes).
2. Add full Zod-backed OpenAPI request/response schemas for the **233 placeholder operations** (Phases 13, 14, 15, plus 25 Phase 7 entries) inside `src/docs/openapi.ts`.
3. Add the **5 missing `security` metadata fields** (confirming public endpoints explicitly use `security: []`).
4. Expand Postman collections to cover the **644 unrepresented endpoints** if QA relies on Postman for manual regression.
