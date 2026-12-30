# 05 — Organization & Branch Management Prompt
Routes: `/branches`, `/branches/new`, `/branches/:id`.
APIs: `GET/POST /api/v1/branches`, `GET/PATCH/DELETE /api/v1/branches/:id`, `POST /api/v1/branches/:id/restore`, `GET /api/v1/branches/:id/image`, `POST/GET/DELETE /api/v1/branches/:id/certifications`.
Multipart form-data for branch image & certifications with strict file size/type validation. Include soft-delete & restore modals with confirmation.
