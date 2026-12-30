# Employee Self-Service (ESS) Audit

- **Unified Login**: All staff authenticate through `POST /api/v1/auth/login` with zero role selector required.
- **Workspace Resolution**: `GET /api/v1/auth/workspaces` resolves:
  - `employeeIdentity` (`EmployeeProfile.id`, `employeeCode`, `onboardingCompletedAt`)
  - `professionalProfiles` (`doctor`, `receptionist`, `laboratory`)
  - `accessibleBranches` & dynamic module permissions
  - `availableWorkspaces` array + `employeeSelfServiceEligible` flag + `defaultWorkspace`
- **ESS Separation**: Laboratory staff, doctors, and receptionists receive both their professional workspace AND `EMPLOYEE_SELF_SERVICE` (HRMS profile, ID card, attendance, breaks, leaves, overtime, payslips, loans, expenses, bonuses, notifications).
- **Verified**: Integration test confirms Pathologist receives `['LABORATORY', 'EMPLOYEE_SELF_SERVICE']` with `employeeSelfServiceEligible: true`.
