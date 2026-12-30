# Phase 22 — Laboratory Management API Reference

Base Path: `/api/v1/lab` (Authenticated via Staff Bearer JWT)

| Method | Path | Capability | Purpose |
|---|---|---|---|
| GET | `/configuration` | Auth | Fetch lab configuration |
| PUT | `/configuration` | `LAB_CONFIGURATION_MANAGE` | Bind ERP module & configure prefixes |
| POST | `/permissions/grants` | `LAB_EMPLOYEE_ASSIGN` | Grant/deny granular capability |
| POST/GET | `/staff` | `LAB_EMPLOYEE_ASSIGN` | Assign existing employee / list staff |
| PATCH | `/staff/:id/status` | `LAB_EMPLOYEE_ASSIGN` | Activate/suspend lab staff |
| POST/GET/PATCH | `/categories`, `/categories/:id` | `LAB_CATEGORY_MANAGE` | Test categories CRUD |
| POST/GET/PATCH | `/tests`, `/tests/:id` | `LAB_TEST_MASTER_MANAGE` | Test master CRUD |
| POST | `/tests/bulk-import` | `LAB_TEST_MASTER_MANAGE` | Bulk administrative catalogue import |
| POST | `/prices` | `LAB_PRICING_MANAGE` | Effective-dated org/branch price |
| POST | `/prices/preview` | Auth | Authoritative price preview (dedups packages) |
| POST/GET | `/packages` | `LAB_PACKAGE_MANAGE` | Package management |
| POST/GET/PATCH | `/external-partners`, `/:id` | `LAB_EXTERNAL_PARTNER_MANAGE` | External partner CRUD |
| GET | `/investigation-requests` | `LAB_ORDER_READ` | View doctor investigation requests |
| POST/GET | `/orders` | `LAB_ORDER_CREATE` / `READ` | Create/list lab orders |
| GET | `/orders/:id` | `LAB_ORDER_READ` | Order details, history & reports |
| POST | `/orders/:id/status` | `LAB_STATUS_UPDATE` | State transition |
| POST | `/orders/:id/cancel` | `LAB_ORDER_CANCEL` | Cancel order with reason |
| GET | `/orders/:id/label-pdf` | `LAB_ORDER_READ` | Order reference slip PDF |
| POST | `/orders/:id/reports` | `LAB_REPORT_UPLOAD` | Upload private report PDF/image |
| GET | `/reports/:id` | `LAB_REPORT_READ` | Report metadata & access log |
| POST | `/reports/:id/submit` | `LAB_REPORT_UPLOAD` | Submit draft for review |
| POST | `/reports/:id/review` | `LAB_REPORT_REVIEW` | Start authorized review |
| POST | `/reports/:id/reject` | `LAB_REPORT_REVIEW` | Reject report with reason |
| POST | `/reports/:id/approve` | `LAB_REPORT_APPROVE` + signer | Approve report (separation of duties) |
| POST | `/reports/:id/release` | `LAB_REPORT_RELEASE` | Release to doctor & Patient Portal |
| POST | `/reports/:id/correct` | `LAB_REPORT_CORRECT` | Upload v(N+1); old becomes `SUPERSEDED` |
| POST | `/reports/:id/withdraw` | `LAB_REPORT_CORRECT` | Withdraw report with reason |
| GET | `/reports/:id/download` | `LAB_REPORT_READ` | Private stream download + audit log |
| GET | `/dashboard` | `LAB_DASHBOARD_READ` | Operational KPI dashboard |
| GET | `/analytics/:reportType` | `LAB_DASHBOARD_READ` | 15 operational/financial reports |
| GET | `/analytics/:reportType/export` | `LAB_REPORT_EXPORT` | CSV / XLSX / PDF export |
| GET | `/audit-logs` | `LAB_AUDIT_READ` | Laboratory audit trail |
