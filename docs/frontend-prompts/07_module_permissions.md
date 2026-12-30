# 07 — Module & Permission Management Prompt
Routes: `/modules`, `/admins/:id/access`.
APIs: `GET/POST /api/v1/modules`, `GET/PUT /api/v1/admins/:id/access`, `DELETE /api/v1/admins/:id/access/branches/:branchId`, `DELETE /api/v1/admins/:id/access/branches/:branchId/modules/:moduleId`.
Matrix UI: rows = dynamic ERP modules, columns = accessible branches with `canRead` / `canWrite` checkboxes (`canWrite` requires `canRead`).
