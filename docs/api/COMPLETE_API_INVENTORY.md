# Complete API Inventory — Rajeev Healthcare ERP Backend (Phases 1–15)

- **Total Implemented Route Operations:** 910
- **Operations in Base Modular OpenAPI (`src/docs/openapi.ts`):** 672 (73.85%)
- **Operations in Complete OpenAPI (`docs/api/openapi-complete.json`):** 910 (100.00%)

## Operations by Phase

| Phase | Operations |
| --- | ---: |
| Phase 10 — Leave, Overtime & Holidays | 129 |
| Phase 11 — Payroll & Payslips | 114 |
| Phase 12 — Loans, Expenses, Bonus & Statutory | 138 |
| Phase 13 — Public Careers | 5 |
| Phase 13 — Recruitment & Growth | 73 |
| Phase 14 — Employee Administration | 73 |
| Phase 15 — Exit, Settlement, Analytics & ESS | 77 |
| Phase 2 — Branches | 11 |
| Phase 3 — ERP Modules | 2 |
| Phase 4/5 — Admins & Access | 12 |
| Phase 6 — Employees | 15 |
| Phase 7 — HRMS Foundation | 109 |
| Phase 8 — Profiles, Docs, ID Cards & Onboarding | 69 |
| Phase 8 — Public ID Verification | 1 |
| Phase 9 — Shifts & Attendance | 82 |

## Complete Route Table

| Method | Path | Phase | Auth | In Base OpenAPI |
| --- | --- | --- | :---: | :---: |
| `GET` | `/api/v1/admins` | Phase 4/5 — Admins & Access | Yes | Yes |
| `POST` | `/api/v1/admins` | Phase 4/5 — Admins & Access | Yes | Yes |
| `GET` | `/api/v1/admins/:id` | Phase 4/5 — Admins & Access | Yes | Yes |
| `PATCH` | `/api/v1/admins/:id` | Phase 4/5 — Admins & Access | Yes | Yes |
| `GET` | `/api/v1/admins/:id/aadhaar` | Phase 4/5 — Admins & Access | Yes | Yes |
| `GET` | `/api/v1/admins/:id/access` | Phase 4/5 — Admins & Access | Yes | Yes |
| `PUT` | `/api/v1/admins/:id/access` | Phase 4/5 — Admins & Access | Yes | Yes |
| `DELETE` | `/api/v1/admins/:id/access/branches/:branchId` | Phase 4/5 — Admins & Access | Yes | Yes |
| `DELETE` | `/api/v1/admins/:id/access/branches/:branchId/modules/:moduleId` | Phase 4/5 — Admins & Access | Yes | Yes |
| `GET` | `/api/v1/admins/:id/photo` | Phase 4/5 — Admins & Access | Yes | Yes |
| `POST` | `/api/v1/admins/:id/resend-invitation` | Phase 4/5 — Admins & Access | Yes | Yes |
| `PATCH` | `/api/v1/admins/:id/status` | Phase 4/5 — Admins & Access | Yes | Yes |
| `GET` | `/api/v1/branches` | Phase 2 — Branches | Yes | Yes |
| `POST` | `/api/v1/branches` | Phase 2 — Branches | Yes | Yes |
| `GET` | `/api/v1/branches/:branchId/modules/:moduleId/employees` | Phase 2 — Branches | Yes | Yes |
| `DELETE` | `/api/v1/branches/:id` | Phase 2 — Branches | Yes | Yes |
| `GET` | `/api/v1/branches/:id` | Phase 2 — Branches | Yes | Yes |
| `PATCH` | `/api/v1/branches/:id` | Phase 2 — Branches | Yes | Yes |
| `DELETE` | `/api/v1/branches/:id/certifications/:certificationId` | Phase 2 — Branches | Yes | Yes |
| `GET` | `/api/v1/branches/:id/certifications/:certificationId/download` | Phase 2 — Branches | Yes | Yes |
| `GET` | `/api/v1/branches/:id/image` | Phase 2 — Branches | Yes | Yes |
| `PATCH` | `/api/v1/branches/:id/restore` | Phase 2 — Branches | Yes | Yes |
| `PATCH` | `/api/v1/branches/:id/status` | Phase 2 — Branches | Yes | Yes |
| `GET` | `/api/v1/employees` | Phase 6 — Employees | Yes | Yes |
| `POST` | `/api/v1/employees` | Phase 6 — Employees | Yes | Yes |
| `GET` | `/api/v1/employees/:id` | Phase 6 — Employees | Yes | Yes |
| `PATCH` | `/api/v1/employees/:id` | Phase 6 — Employees | Yes | Yes |
| `GET` | `/api/v1/employees/:id/assignments` | Phase 6 — Employees | Yes | Yes |
| `POST` | `/api/v1/employees/:id/assignments` | Phase 6 — Employees | Yes | Yes |
| `DELETE` | `/api/v1/employees/:id/assignments/:assignmentId` | Phase 6 — Employees | Yes | Yes |
| `PATCH` | `/api/v1/employees/:id/assignments/:assignmentId` | Phase 6 — Employees | Yes | Yes |
| `GET` | `/api/v1/employees/:id/documents/:documentId` | Phase 6 — Employees | Yes | Yes |
| `GET` | `/api/v1/employees/:id/photo` | Phase 6 — Employees | Yes | Yes |
| `POST` | `/api/v1/employees/:id/resend-invitation` | Phase 6 — Employees | Yes | Yes |
| `PATCH` | `/api/v1/employees/:id/status` | Phase 6 — Employees | Yes | Yes |
| `GET` | `/api/v1/employees/assignment-options` | Phase 6 — Employees | Yes | Yes |
| `GET` | `/api/v1/employees/me` | Phase 6 — Employees | Yes | Yes |
| `GET` | `/api/v1/employees/me/assignments` | Phase 6 — Employees | Yes | Yes |
| `GET` | `/api/v1/hrms/access/users/:userId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PUT` | `/api/v1/hrms/access/users/:userId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/access/users/:userId/branches/:branchId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/announcements` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/announcements` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/announcements/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/announcements/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/announcements/:id/${action}` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/announcements/:id/approve` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/announcements/:id/archive` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/announcements/:id/history` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/announcements/:id/publish` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/announcements/:id/read-status` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/announcements/:id/submit` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/approval-workflows` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/approval-workflows` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/approval-workflows/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/approval-workflows/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/approval-workflows/:id/status` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/approval-workflows/:id/versions` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/approval-workflows/:id/versions/:versionId/publish` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/approvals/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/approvals/:id/approve` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/approvals/:id/escalate` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/approvals/:id/history` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/approvals/:id/reassign` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/approvals/:id/reject` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/approvals/:id/request-changes` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/approvals/inbox` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/approvals/summary` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/asset-categories` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/asset-categories` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/assets` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/assets` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/assets/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/assets/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/assets/:id/assign` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/assets/:id/history` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/assets/:id/maintenance` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/assets/:id/replace` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/assets/:id/report-damage` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/assets/:id/report-loss` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/assets/:id/return` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/assets/expiring-warranties` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/assets/export` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/attendance` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance-locations` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/attendance-locations` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `DELETE` | `/api/v1/hrms/attendance-locations/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/attendance-locations/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/attendance-locations/:id/status` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance-settings/branches/:branchId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PUT` | `/api/v1/hrms/attendance-settings/branches/:branchId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/:attendanceId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/:attendanceId/adjustments` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/attendance/:attendanceId/close-incomplete` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/:attendanceId/effective` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/:attendanceId/evidence` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/:attendanceId/punches` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/absent-employees` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/calendar` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/early-exits` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/employees/:employeeId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/evidence/:evidenceId/selfie` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/export` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/late-employees` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/live-employees` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/attendance/manual` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/missed-punches` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/attendance/payroll-summary` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/bank-accounts` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/bank-accounts/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/bank-accounts/:id/deactivate` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/bank-accounts/:id/proof` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/bank-accounts/:id/reject` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/bank-accounts/:id/set-primary` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/bank-accounts/:id/verify` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/bank-accounts/pending-verification` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/bonus-policies` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonus-policies` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/bonus-policies/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/bonus-policies/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonus-policies/:id/versions` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonus-policies/:id/versions/:versionId/publish` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/bonus-types` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonus-types` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/bonus-types/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/bonus-types/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/bonus-types/:id/status` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/bonuses` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/bonuses/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonuses/:id/approve` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonuses/:id/cancel` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/bonuses/:id/history` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonuses/:id/reject` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonuses/:id/submit` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonuses/bulk-create` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonuses/bulk-preview` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonuses/calculate` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/bonuses/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/bonuses/export` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/bonuses/preview` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/break-types` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/break-types` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `DELETE` | `/api/v1/hrms/break-types/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/break-types/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/break-types/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/break-types/:id/status` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/breaks` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/breaks/active` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/breaks/employees/:employeeId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/breaks/excess` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/candidates` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/candidates` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/candidates/:id` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/candidates/:id` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/candidates/:id/convert-to-employee` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/candidates/:id/documents` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/candidates/:id/history` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/candidates/:id/offers` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/candidates/:id/resume` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/candidates/:id/stage` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/comp-off` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/comp-off/:id/approve` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/comp-off/:id/reject` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/comp-off/expiring` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/compliance/calendar` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/compliance/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/compliance/export` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/compliance/obligations` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/compliance/obligations/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/compliance/obligations/:id/filing-record` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/compliance/obligations/:id/payments` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/compliance/obligations/:id/reconcile` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/compliance/reports` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/configuration` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/configuration` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/${sec}` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/assets` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/attendance` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/attrition` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/compliance` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/employee-growth` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/headcount` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/leaves` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/overview` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/payroll` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/pending-approvals` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/performance` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/recruitment` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/dashboard/upcoming-events` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/departments` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/departments` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/departments/:id` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/departments/:id` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/departments/:id` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/departments/:id/branches` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/departments/:id/branches/:branchId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/departments/:id/branches/:branchId/head` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PUT` | `/api/v1/hrms/departments/:id/branches/:branchId/head` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/departments/:id/employees` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/departments/:id/restore` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/departments/:id/status` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/designations` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/designations` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/designations/:id` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/designations/:id` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/designations/:id` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/designations/:id/employees` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/designations/:id/restore` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/designations/:id/status` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/disciplinary-cases` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/disciplinary-cases` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/disciplinary-cases/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/disciplinary-cases/:id/close` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/disciplinary-cases/:id/decision` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/disciplinary-cases/:id/hearings` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/disciplinary-cases/:id/notices` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/document-categories` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/document-categories` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `DELETE` | `/api/v1/hrms/document-categories/:id` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/document-categories/:id` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `PATCH` | `/api/v1/hrms/document-categories/:id` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `PATCH` | `/api/v1/hrms/document-categories/:id/restore` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `PATCH` | `/api/v1/hrms/document-categories/:id/status` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `DELETE` | `/api/v1/hrms/documents/:documentId` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/documents/:documentId` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/documents/:documentId/download` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `PATCH` | `/api/v1/hrms/documents/:documentId/restore` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/documents/:documentId/versions` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/documents/:documentId/versions` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/documents/:documentId/versions/:versionId/download` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/documents/:documentId/versions/:versionId/reject` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/documents/:documentId/versions/:versionId/request-reupload` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/documents/:documentId/versions/:versionId/verify` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/documents/expired` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/documents/expiring` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/employee-management/summary` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/employees` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/bank-account-history` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/bank-accounts` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/bank-accounts` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/department-assignments` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/department-assignments` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/employees/:employeeId/department-assignments/:assignmentId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/department-assignments/:assignmentId/end` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/dependents` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/dependents` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/employees/:employeeId/dependents/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/employees/:employeeId/dependents/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/documents` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/documents` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/emergency-contacts` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/emergency-contacts` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/employees/:employeeId/emergency-contacts/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/employees/:employeeId/emergency-contacts/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/id-cards` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/id-cards` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/letters` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/letters/issue` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/letters/preview` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/onboarding` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/onboarding/start` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/professional-registrations` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/professional-registrations` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/employees/:employeeId/professional-registrations/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/employees/:employeeId/professional-registrations/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/professional-registrations/:itemId/verify` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/profile` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/employees/:employeeId/profile` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/profile/completion` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/qualifications` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/qualifications` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/employees/:employeeId/qualifications/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/employees/:employeeId/qualifications/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/salary` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/salary` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/salary/history` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/salary/preview` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/salary/revisions` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/statutory-profile` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PUT` | `/api/v1/hrms/employees/:employeeId/statutory-profile` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:employeeId/work-experiences` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/employees/:employeeId/work-experiences` | Phase 7 — HRMS Foundation | Yes | Yes |
| `DELETE` | `/api/v1/hrms/employees/:employeeId/work-experiences/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/employees/:employeeId/work-experiences/:itemId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/employees/:id/employment-history` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/employees/:id/goals` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/employees/:id/goals` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/employees/:id/probation` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/employees/:id/probation` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/exits/:id/clearance` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/exits/:id/clearance/:itemId/approve` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/exits/:id/clearance/:itemId/reject` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/exits/:id/complete` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/exits/:id/experience-letter` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/exits/:id/history` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/exits/:id/interview` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/exits/:id/relieving-letter` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/exits/:id/start-clearance` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/expense-categories` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/expense-categories` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expense-categories/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/expense-categories/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/expense-categories/:id/status` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expense-policies` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/expense-policies` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expense-policies/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/expense-policies/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/expense-policies/:id/versions` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/expense-policies/:id/versions/:versionId/publish` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expenses` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expenses/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/expenses/:id/approve` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expenses/:id/attachments/:attachmentId` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expenses/:id/history` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/expenses/:id/reimburse` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/expenses/:id/reject` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/expenses/:id/request-changes` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expenses/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/expenses/export` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/expenses/reports` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `POST` | `/api/v1/hrms/final-settlement-payments/:id/reverse` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/final-settlements` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/final-settlements/:id` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/${action}` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/${path}` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/approve` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/calculate` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/final-settlements/:id/download` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/final-settlements/:id/history` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/lock` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/payments` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/recalculate` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/reject` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/:id/submit` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/final-settlements/preview` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/financial-summary` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/grievances` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/grievances/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/grievances/:id/assign` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/grievances/:id/close` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/grievances/:id/escalate` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/grievances/:id/resolve` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/grievances/:id/respond` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/holiday-calendars` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/holiday-calendars` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/holiday-calendars/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/holidays` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/holidays` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `DELETE` | `/api/v1/hrms/holidays/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/holidays/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/holidays/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/holidays/:id/affected-rosters` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/holidays/:id/cancel` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/holidays/:id/duty-assignments` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/holidays/:id/duty-assignments` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/holidays/:id/publish` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/holidays/:id/restore` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/holidays/calendar` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/holidays/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/holidays/export` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/holidays/import/confirm` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/holidays/import/preview` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/holidays/import/template` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/id-card-settings` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `PUT` | `/api/v1/hrms/id-card-settings` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/id-card-settings/logo` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/id-card-settings/signature` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/id-cards/:cardId` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/id-cards/:cardId/download` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/id-cards/:cardId/mark-lost` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/id-cards/:cardId/regenerate` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/id-cards/:cardId/replace` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/id-cards/:cardId/revoke` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/id-cards/bulk-generate` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/id-cards/bulk-jobs/:jobId` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/id-cards/bulk-jobs/:jobId/download` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/incentive-metrics` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/incentive-metrics/import/confirm` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/incentive-metrics/import/preview` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/increments` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/increments` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/increments/:id/approve` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/increments/:id/reject` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/increments/preview` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/interviews` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/interviews` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/interviews/:id` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/interviews/:id/cancel` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/interviews/:id/feedback` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/interviews/:id/feedback` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/interviews/:id/reschedule` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/jobs` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/jobs` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/jobs/:id` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/jobs/:id` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/jobs/:id/${action}` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/jobs/:id/approve` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/jobs/:id/close` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/jobs/:id/hold` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/jobs/:id/publish` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/jobs/:id/submit` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/leave-balances` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-balances/:employeeId` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leave-balances/:employeeId/adjust` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-balances/:employeeId/ledger` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-encashment` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leave-encashment/:id/approve` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leave-encashment/:id/cancel` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leave-encashment/:id/reject` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-policies` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leave-policies` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-policies/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/leave-policies/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-policies/:id/versions` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leave-policies/:id/versions` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leave-policies/:id/versions/:versionId/publish` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-policies/effective` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-types` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leave-types` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `DELETE` | `/api/v1/hrms/leave-types/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leave-types/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/leave-types/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/leave-types/:id/restore` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/leave-types/:id/status` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leaves/:id/approve` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves/:id/attachments/:attachmentId` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves/:id/history` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leaves/:id/reject` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/leaves/:id/request-changes` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves/calendar` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves/export` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves/reports` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/leaves/team-calendar` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/letter-templates` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/letter-templates` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/letter-templates/:id` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `PATCH` | `/api/v1/hrms/letter-templates/:id` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/letters/:id/download` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/letters/:id/revoke` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/loan-policies` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loan-policies` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/loan-policies/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/loan-policies/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loan-policies/:id/versions` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loan-policies/:id/versions/:versionId/publish` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/loan-types` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loan-types` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/loan-types/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/loan-types/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/loan-types/:id/status` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/loans` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/loans/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loans/:id/approve` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loans/:id/close` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loans/:id/disburse` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/loans/:id/ledger` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loans/:id/reject` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loans/:id/repay` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loans/:id/repayments/:paymentId/reverse` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/loans/:id/restructure` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/loans/:id/statement` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/loans/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/loans/export` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/announcements` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/announcements/:id/acknowledge` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/announcements/:id/read` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/announcements/unread-count` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/annual-tax-summary` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/assets` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/assets/:id/acknowledge` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/assets/:id/report-issue` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/attendance/:attendanceId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/attendance/calendar` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/me/attendance/check-in` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/me/attendance/check-out` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/attendance/history` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/attendance/live` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/attendance/monthly-summary` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/attendance/today` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/bank-accounts` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/me/bank-accounts` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/bank-accounts/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/me/bank-accounts/:id/change-request` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/bank-accounts/:id/proof` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/me/bank-accounts/:id/request-primary` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/bonuses` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/bonuses/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/break-types` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/breaks/current` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/me/breaks/end` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/breaks/history` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/me/breaks/start` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/comp-off/balance` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/comp-off/history` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/dependents` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/dependents` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `DELETE` | `/api/v1/hrms/me/dependents/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/me/dependents/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/disciplinary-cases/:id/appeal` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/disciplinary-notices` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/disciplinary-notices/:id/respond` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/documents` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/me/documents` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/me/documents/:documentId/download` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/me/emergency-contacts` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/emergency-contacts` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `DELETE` | `/api/v1/hrms/me/emergency-contacts/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/me/emergency-contacts/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/employment-history` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/expense-categories` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/expenses` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/expenses` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/expenses/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/me/expenses/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/expenses/:id/attachments` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/expenses/:id/items` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `DELETE` | `/api/v1/hrms/me/expenses/:id/items/:itemId` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/me/expenses/:id/items/:itemId` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/expenses/:id/resubmit` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/expenses/:id/submit` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/expenses/:id/withdraw` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/final-settlement` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/goals` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/grievances` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/grievances` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/grievances/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/grievances/:id/messages` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/grievances/:id/reopen` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/holidays` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/holidays/optional` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/holidays/optional/:id/cancel` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/holidays/optional/:id/select` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/holidays/upcoming` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/id-card` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/me/id-card/download` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/me/incentives` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/leave-balances` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/leave-encashment` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leave-encashment` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/leave-encashment/eligibility` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/leave-ledger` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/leave-types` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/leaves` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leaves` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/leaves/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/me/leaves/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leaves/:id/attachments` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/leaves/:id/attachments/:attachmentId` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leaves/:id/cancel` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leaves/:id/partial-cancel` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leaves/:id/resubmit` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leaves/:id/submit` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leaves/:id/withdraw` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/leaves/preview` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/letters` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/me/letters/:id/download` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/me/loan-eligibility` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/loan-types` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/loans` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/loans` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/loans/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/loans/:id/attachments` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/loans/:id/repayments` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/loans/:id/schedule` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/loans/:id/statement` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/loans/:id/withdraw` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/loans/preview` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/navigation` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/notifications` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/notifications/:id/read` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/notifications/read-all` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/notifications/unread-count` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/onboarding` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/me/overtime` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/overtime/eligible` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/overtime/monthly-summary` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/overtime/requests` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/overtime/requests` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/overtime/requests/:id/withdraw` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/payslips` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/payslips/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/payslips/:id/download` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/performance` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/performance/:id/acknowledge` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/performance/:id/self-review` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/policies` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/me/policies/:versionId/acknowledge` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/probation` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/professional-registrations` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/professional-registrations` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `DELETE` | `/api/v1/hrms/me/professional-registrations/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/me/professional-registrations/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/profile` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/me/profile` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/profile/completion` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/qualifications` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/qualifications` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `DELETE` | `/api/v1/hrms/me/qualifications/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/me/qualifications/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/regularizations` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/regularizations` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/regularizations/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/me/regularizations/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/regularizations/:id/resubmit` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/regularizations/:id/submit` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/me/regularizations/:id/withdraw` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/me/reimbursements` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/request-summary` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/requests` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/resignations` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/resignations` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/resignations/:id` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/resignations/:id/submit` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/resignations/:id/withdraw` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/roster` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/roster/today` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/salary` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/salary-advances` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/me/salary-advances` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/salary-payments` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/salary-payments/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/me/salary/history` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/shift-swaps` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/me/shift-swaps` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/me/shift-swaps/:id/accept` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/me/shift-swaps/:id/cancel` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/me/shift-swaps/:id/reject` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/me/statutory-contributions` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/statutory-profile` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/tax-computation` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/tax-declarations` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/tax-declarations` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/tax-declarations/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/me/tax-declarations/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/tax-declarations/:id/proofs` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/tax-declarations/:id/resubmit` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/me/tax-declarations/:id/submit` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/me/time-off-summary` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/me/trainings` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/trainings/:id/certificate` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/trainings/:id/enroll` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/trainings/:id/feedback` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/me/work-experiences` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/me/work-experiences` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `DELETE` | `/api/v1/hrms/me/work-experiences/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/me/work-experiences/:itemId` | Phase 7 — HRMS Foundation | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/my-access` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/offers/:id/approve` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/offers/:id/issue` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/offers/:id/withdraw` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/onboarding` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/onboarding-templates` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/onboarding-templates` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/onboarding-templates/:id` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `PATCH` | `/api/v1/hrms/onboarding-templates/:id` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `PATCH` | `/api/v1/hrms/onboarding-templates/:id/status` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/onboarding/:id` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/onboarding/:id/approve` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/onboarding/:id/complete` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/onboarding/:id/request-changes` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/onboarding/:id/submit` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/onboarding/:id/tasks/:taskId/complete` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `POST` | `/api/v1/hrms/onboarding/:id/tasks/:taskId/review` | Phase 8 — Profiles, Docs, ID Cards & Onboarding | Yes | Yes |
| `GET` | `/api/v1/hrms/overtime` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/overtime-policies` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/overtime-policies` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/overtime-policies/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `PATCH` | `/api/v1/hrms/overtime-policies/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/overtime-policies/:id/versions` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/overtime-policies/:id/versions/:versionId/publish` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/overtime/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/overtime/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/overtime/export` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/overtime/reports` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `POST` | `/api/v1/hrms/overtime/requests` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/overtime/requests/:id/approve` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/overtime/requests/:id/reject` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-adjustments` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-adjustments` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-adjustments/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-adjustments/:id/approve` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-adjustments/:id/reject` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-bank-exports/:id/cancel` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-bank-exports/:id/download` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-bank-exports/history` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-employees/:id/hold` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-employees/:id/hold-history` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-employees/:id/payslip/generate` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-employees/:id/payslip/preview` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-employees/:id/release` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-payments` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-payments` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-payments/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-payments/:id/reverse` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-payments/import/confirm` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-payments/import/preview` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-periods` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-periods` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-periods/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-periods/:id/validate` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-policies` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-policies` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-policies/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `PATCH` | `/api/v1/hrms/payroll-policies/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-policies/:id/versions` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-policies/:id/versions/:versionId/publish` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/approve` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/bank-export` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/bank-export/preview` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs/:id/blockers` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/calculate` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs/:id/calculation-history` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/cancel` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/corrections` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs/:id/employees` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs/:id/employees/:employeeId` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/lock` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs/:id/payment-summary` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs/:id/payslips` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/payslips/bulk-download` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/payslips/generate` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/payslips/publish` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/preview` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/recalculate` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/reject` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/request-changes` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll-runs/:id/revisions` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/submit` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payroll-runs/:id/validate` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/branch-summary` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/deduction-summary` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/department-summary` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/outstanding-payments` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/overtime-summary` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/reports` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/reports/export` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/salary-register` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payroll/salary-register/export` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payslips` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payslips/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/payslips/:id/download` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payslips/:id/publish` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payslips/:id/reissue` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payslips/:id/resend-notification` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/payslips/:id/revoke` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/performance-cycles` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/performance-cycles` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/performance-cycles/:id` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/performance-cycles/:id` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/performance-improvement-plans` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/performance-improvement-plans` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/performance-reviews` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/performance-reviews` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/performance-reviews/:id` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/performance-reviews/:id/finalize` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/performance-reviews/:id/hr-review` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/performance-reviews/:id/manager-review` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/performance-templates` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/performance-templates` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/policies` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/policies` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/policies/:id` | Phase 7 — HRMS Foundation | Yes | Yes |
| `PATCH` | `/api/v1/hrms/policies/:id` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/policies/:id/versions` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/policies/:id/versions` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/policies/:id/versions/:versionId` | Phase 7 — HRMS Foundation | Yes | Yes |
| `POST` | `/api/v1/hrms/policies/:id/versions/:versionId/publish` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/policies/effective` | Phase 7 — HRMS Foundation | Yes | Yes |
| `GET` | `/api/v1/hrms/probations` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/probations/:id/confirm` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/probations/:id/extend` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/probations/:id/history` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/probations/:id/not-confirm` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/probations/:id/review` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/probations/overdue` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/probations/upcoming` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/promotions` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/promotions` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/promotions/:id/approve` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/promotions/:id/reject` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/regularizations` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/regularizations/:id` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/regularizations/:id/approve` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/regularizations/:id/attachments/:attachmentId` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/regularizations/:id/history` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/regularizations/:id/reject` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `POST` | `/api/v1/hrms/regularizations/:id/request-changes` | Phase 10 — Leave, Overtime & Holidays | Yes | Yes |
| `GET` | `/api/v1/hrms/regularizations/dashboard` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Yes |
| `POST` | `/api/v1/hrms/reimbursements/:id/reverse` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/reports/:reportCode` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/reports/:reportCode/export` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/reports/catalog` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/resignations` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/resignations/:id` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/resignations/:id/adjust-notice` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/resignations/:id/approve` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/resignations/:id/reject` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/resignations/:id/waive-notice` | Phase 15 — Exit, Settlement, Analytics & ESS | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/rosters` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/rosters` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/rosters/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/rosters/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/rosters/:id/cancel` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/rosters/:id/check-conflicts` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/rosters/:id/entries` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `DELETE` | `/api/v1/hrms/rosters/:id/entries/:entryId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/rosters/:id/entries/:entryId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/rosters/:id/entries/:entryId/replace` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/rosters/:id/entries/bulk` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/rosters/:id/history` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/rosters/:id/publish` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/rosters/calendar` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/salaries/bulk-assign` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salaries/bulk-preview` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/salary-components` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salary-components` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `DELETE` | `/api/v1/hrms/salary-components/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/salary-components/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `PATCH` | `/api/v1/hrms/salary-components/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `PATCH` | `/api/v1/hrms/salary-components/:id/restore` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `PATCH` | `/api/v1/hrms/salary-components/:id/status` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salary-revisions/:id/approve` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salary-revisions/:id/reject` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/salary-structures` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salary-structures` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/salary-structures/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `PATCH` | `/api/v1/hrms/salary-structures/:id` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salary-structures/:id/duplicate` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salary-structures/:id/preview` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `PATCH` | `/api/v1/hrms/salary-structures/:id/status` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/salary-structures/:id/versions` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salary-structures/:id/versions` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `POST` | `/api/v1/hrms/salary-structures/:id/versions/:versionId/publish` | Phase 11 — Payroll & Payslips | Yes | Yes |
| `GET` | `/api/v1/hrms/shift-swaps` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/shift-swaps/:id/approve` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/shift-swaps/:id/reject` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/shifts` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/shifts` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `DELETE` | `/api/v1/hrms/shifts/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/shifts/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/shifts/:id` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/shifts/:id/branches` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `DELETE` | `/api/v1/hrms/shifts/:id/branches/:branchId` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/shifts/:id/restore` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/shifts/:id/rotation-patterns` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/shifts/:id/rotation-patterns` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `PATCH` | `/api/v1/hrms/shifts/:id/status` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/shifts/:id/versions` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `POST` | `/api/v1/hrms/shifts/:id/versions` | Phase 9 — Shifts & Attendance | Yes | Yes |
| `GET` | `/api/v1/hrms/statutory/calculations/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/statutory/calculations/preview` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/statutory/calculations/process` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/statutory/employees/:employeeId/contributions` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/statutory/employees/:employeeId/tax-computation` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/statutory/registrations` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/statutory/registrations` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/statutory/registrations/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/statutory/rules` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/statutory/rules` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/statutory/rules/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `PATCH` | `/api/v1/hrms/statutory/rules/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/statutory/rules/:id/approve` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/statutory/rules/:id/publish` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/statutory/rules/:id/verify` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/statutory/schemes` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/statutory/schemes` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/statutory/schemes/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/tax-declarations` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/tax-declarations/:id` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/tax-declarations/:id/approve` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/tax-declarations/:id/reject` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `POST` | `/api/v1/hrms/tax-declarations/:id/request-changes` | Phase 12 — Loans, Expenses, Bonus & Statutory | Yes | Yes |
| `GET` | `/api/v1/hrms/training-categories` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/training-categories` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/trainings` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/trainings` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/trainings/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `PATCH` | `/api/v1/hrms/trainings/:id` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/trainings/:id/attendance` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/trainings/:id/bulk-enroll` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/trainings/:id/certificates` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/trainings/:id/enroll` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/trainings/:id/results` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/trainings/calendar` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/trainings/reports` | Phase 14 — Employee Administration | Yes | Added in complete spec |
| `GET` | `/api/v1/hrms/transfers` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/transfers` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/transfers/:id/approve` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/transfers/:id/cancel` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `POST` | `/api/v1/hrms/transfers/:id/reject` | Phase 13 — Recruitment & Growth | Yes | Added in complete spec |
| `GET` | `/api/v1/modules` | Phase 3 — ERP Modules | Yes | Yes |
| `POST` | `/api/v1/modules` | Phase 3 — ERP Modules | Yes | Yes |
| `GET` | `/api/v1/public/careers/jobs` | Phase 13 — Public Careers | No | Added in complete spec |
| `GET` | `/api/v1/public/careers/jobs/:id` | Phase 13 — Public Careers | No | Added in complete spec |
| `POST` | `/api/v1/public/careers/jobs/:id/apply` | Phase 13 — Public Careers | No | Added in complete spec |
| `POST` | `/api/v1/public/careers/offers/accept` | Phase 13 — Public Careers | No | Added in complete spec |
| `POST` | `/api/v1/public/careers/offers/reject` | Phase 13 — Public Careers | No | Added in complete spec |
| `GET` | `/api/v1/public/employee-cards/verify/:token` | Phase 8 — Public ID Verification | No | Yes |