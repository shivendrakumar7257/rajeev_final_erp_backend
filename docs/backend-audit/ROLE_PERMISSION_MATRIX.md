# Role & Workspace Access Matrix

| Role / Actor | Login Context | Available Workspaces | Self-Service (ESS) | Clinical Lab Signing |
|---|---|---|---|---|
| Super Admin | Staff ERP (`/auth/login`) | `SUPER_ADMIN`, (optional `EMPLOYEE_SELF_SERVICE`) | If linked employee | **Denied** unless explicit `canSignReports` + grant |
| Admin | Staff ERP | `ADMIN`, (optional `EMPLOYEE_SELF_SERVICE`) | If linked employee | **Denied** |
| Doctor | Staff ERP | `DOCTOR`, `EMPLOYEE_SELF_SERVICE` | Yes | **Denied** unless Pathologist/Reviewer |
| Receptionist | Staff ERP | `RECEPTIONIST`, `EMPLOYEE_SELF_SERVICE` | Yes | **Denied** |
| Lab Technician | Staff ERP | `LABORATORY`, `EMPLOYEE_SELF_SERVICE` | Yes | **Denied** |
| Pathologist / Reviewer | Staff ERP | `LABORATORY`, `EMPLOYEE_SELF_SERVICE` | Yes | **Allowed** (`canSignReports=true` + `LAB_REPORT_APPROVE`) |
| Patient / Guardian | Patient Portal (`/patient-portal/auth/*`) | Patient Portal ONLY | N/A | **Denied** (401 on staff routes) |
