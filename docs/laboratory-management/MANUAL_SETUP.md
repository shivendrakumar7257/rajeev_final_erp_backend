# Phase 22 — Laboratory Manual Setup Guide

1. Create an ERP module named `"Laboratory Management"` via `POST /api/v1/modules`.
2. Call `PUT /api/v1/lab/configuration` with `erpModuleId`, `orderPrefix: "LAB"`, `reportPrefix: "LREP"`.
3. Assign existing ERP employees using `POST /api/v1/lab/staff`. Only assign `canSignReports: true` to credentialed Pathologists / Authorized Reviewers.
4. Create categories (`POST /api/v1/lab/categories`), tests (`POST /api/v1/lab/tests` or `/tests/bulk-import`), prices (`POST /api/v1/lab/prices`), and packages (`POST /api/v1/lab/packages`).
5. Production: verify `STORAGE_PROVIDER=s3` with private bucket encryption and IAM role.
