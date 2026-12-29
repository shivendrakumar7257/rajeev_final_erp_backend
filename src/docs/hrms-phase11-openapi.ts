export function buildHrmsPhase11OpenApiTags() {
  return [
    { name: 'Salary Components', description: 'Dynamic salary components (earning, deduction, employer cost, informational)' },
    { name: 'Salary Structures', description: 'Versioned salary templates, formula validation, preview, publish, and duplicate' },
    { name: 'Employee Salary Assignment', description: 'Effective-dated salary assignments, overrides, bulk assign, and self-service' },
    { name: 'Salary Revisions', description: 'Salary revision workflow, maker-checker approval, and retroactive arrears handling' },
    { name: 'Employee Bank Accounts', description: 'Encrypted employee bank account submission, masked reads, and proof storage' },
    { name: 'Bank Verification', description: 'Manual HR bank account verification, rejection, primary selection, and deactivation' },
    { name: 'Payroll Policies', description: 'Versioned payroll proration, rounding, overtime, and verification policies' },
    { name: 'Payroll Periods', description: 'Monthly payroll period creation, validation, and lifecycle management' },
    { name: 'Payroll Processing', description: 'Monthly payroll runs, previews, calculations, blockers, and snapshots' },
    { name: 'Payroll Approval', description: 'Maker-checker approval, rejection, change requests, locking, and corrections' },
    { name: 'Payroll Adjustments', description: 'Authorized additional earnings, deductions, arrears, and rounding adjustments' },
    { name: 'Payroll Hold and Release', description: 'Individual salary hold/release tracking and history' },
    { name: 'Salary Payments', description: 'Idempotent salary payment recording, bulk import, reversals, and reconciliation' },
    { name: 'Bank Transfer Export', description: 'Controlled CSV/XLSX payment instruction exports with masked previews' },
    { name: 'Payslip Management', description: 'Professional A4 PDF payslip generation, publication, reissue, revocation, and ZIP downloads' },
    { name: 'Employee Payslip Self-Service', description: 'Published payslip viewing/downloading and payment history for employees' },
    { name: 'Payroll Reports', description: 'Dashboard KPIs, salary register, branch/department/overtime/deduction summaries, and exports' },
  ];
}

function op(tag: string, summary: string, method = 'get', extra: Record<string, unknown> = {}) {
  return {
    [method]: {
      tags: [tag],
      summary,
      security: [{ bearerAuth: [] }],
      responses: {
        '200': { description: 'Success' },
        '401': { description: 'Unauthorized' },
        '403': { description: 'Forbidden — explicit Phase 11 capability required' },
      },
      ...extra,
    },
  };
}

export function buildHrmsPhase11OpenApiPaths(apiPrefix: string): Record<string, Record<string, unknown>> {
  const p = `${apiPrefix}/hrms`;
  return {
    // Salary Components
    [`${p}/salary-components`]: {
      ...op('Salary Components', 'Create dynamic salary component', 'post', { responses: { '201': { description: 'Created' }, '409': { description: 'Duplicate name/code' }, '422': { description: 'Validation error' } } }),
      ...op('Salary Components', 'List salary components (paginated/filtered)', 'get'),
    },
    [`${p}/salary-components/{id}`]: {
      ...op('Salary Components', 'Get salary component by ID', 'get'),
      ...op('Salary Components', 'Update salary component', 'patch'),
      ...op('Salary Components', 'Soft-delete salary component', 'delete'),
    },
    [`${p}/salary-components/{id}/status`]: op('Salary Components', 'Activate/deactivate salary component', 'patch'),
    [`${p}/salary-components/{id}/restore`]: op('Salary Components', 'Restore soft-deleted salary component', 'patch'),

    // Salary Structures
    [`${p}/salary-structures`]: {
      ...op('Salary Structures', 'Create salary structure template (v1 draft)', 'post'),
      ...op('Salary Structures', 'List salary structures', 'get'),
    },
    [`${p}/salary-structures/{id}`]: {
      ...op('Salary Structures', 'Get salary structure with versions and components', 'get'),
      ...op('Salary Structures', 'Update draft salary structure', 'patch'),
    },
    [`${p}/salary-structures/{id}/duplicate`]: op('Salary Structures', 'Duplicate structure into a new draft', 'post'),
    [`${p}/salary-structures/{id}/preview`]: op('Salary Structures', 'Preview calculated salary breakdown (decimal strings)', 'post'),
    [`${p}/salary-structures/{id}/versions`]: {
      ...op('Salary Structures', 'Create new salary structure version', 'post'),
      ...op('Salary Structures', 'List versions of a salary structure', 'get'),
    },
    [`${p}/salary-structures/{id}/versions/{versionId}/publish`]: op('Salary Structures', 'Publish immutable salary structure version', 'post'),
    [`${p}/salary-structures/{id}/status`]: op('Salary Structures', 'Update salary structure status', 'patch'),

    // Employee Salary Assignment & Revisions
    [`${p}/employees/{employeeId}/salary`]: {
      ...op('Employee Salary Assignment', 'Assign salary to employee (prevents overlaps)', 'post'),
      ...op('Employee Salary Assignment', 'Get active employee salary (payroll branch scoped)', 'get'),
    },
    [`${p}/employees/{employeeId}/salary/history`]: op('Employee Salary Assignment', 'Get employee salary history', 'get'),
    [`${p}/employees/{employeeId}/salary/preview`]: op('Employee Salary Assignment', 'Preview employee salary with overrides', 'post'),
    [`${p}/employees/{employeeId}/salary/revisions`]: op('Salary Revisions', 'Submit salary revision request', 'post'),
    [`${p}/salary-revisions/{id}/approve`]: op('Salary Revisions', 'Approve salary revision (prevents self-approval)', 'post'),
    [`${p}/salary-revisions/{id}/reject`]: op('Salary Revisions', 'Reject salary revision with reason', 'post'),
    [`${p}/salaries/bulk-preview`]: op('Employee Salary Assignment', 'Bulk preview employee salary assignments', 'post'),
    [`${p}/salaries/bulk-assign`]: op('Employee Salary Assignment', 'Bulk assign employee salaries', 'post'),
    [`${p}/me/salary`]: op('Employee Salary Assignment', 'Get authenticated employee current salary', 'get'),
    [`${p}/me/salary/history`]: op('Employee Salary Assignment', 'Get authenticated employee salary history', 'get'),

    // Employee Bank Accounts & Verification
    [`${p}/me/bank-accounts`]: {
      ...op('Employee Bank Accounts', 'Submit own bank account with encrypted proof (multipart)', 'post'),
      ...op('Employee Bank Accounts', 'List own bank accounts (masked)', 'get'),
    },
    [`${p}/me/bank-accounts/{id}`]: op('Employee Bank Accounts', 'Get own bank account (masked)', 'get'),
    [`${p}/me/bank-accounts/{id}/change-request`]: op('Employee Bank Accounts', 'Submit pending bank account change request', 'post'),
    [`${p}/me/bank-accounts/{id}/request-primary`]: op('Employee Bank Accounts', 'Request primary designation for own bank account', 'post'),
    [`${p}/me/bank-accounts/{id}/proof`]: op('Employee Bank Accounts', 'Download own bank proof (private, no-store)', 'get'),
    [`${p}/employees/{employeeId}/bank-accounts`]: {
      ...op('Employee Bank Accounts', 'Submit bank account for employee (HR)', 'post'),
      ...op('Employee Bank Accounts', 'List employee bank accounts (masked)', 'get'),
    },
    [`${p}/employees/{employeeId}/bank-account-history`]: op('Employee Bank Accounts', 'Get employee bank account audit history', 'get'),
    [`${p}/bank-accounts`]: op('Bank Verification', 'List all accessible bank accounts (masked)', 'get'),
    [`${p}/bank-accounts/pending-verification`]: op('Bank Verification', 'List bank accounts pending verification', 'get'),
    [`${p}/bank-accounts/{id}`]: op('Bank Verification', 'Get bank account detail (masked)', 'get'),
    [`${p}/bank-accounts/{id}/proof`]: op('Bank Verification', 'Download employee bank proof (HR_BANK_SENSITIVE_VIEW)', 'get'),
    [`${p}/bank-accounts/{id}/verify`]: op('Bank Verification', 'Verify bank account (prevents self-verification)', 'post'),
    [`${p}/bank-accounts/{id}/reject`]: op('Bank Verification', 'Reject bank account with reason', 'post'),
    [`${p}/bank-accounts/{id}/set-primary`]: op('Bank Verification', 'Set verified account as sole primary', 'post'),
    [`${p}/bank-accounts/{id}/deactivate`]: op('Bank Verification', 'Deactivate bank account', 'post'),

    // Payroll Policies & Periods
    [`${p}/payroll-policies`]: {
      ...op('Payroll Policies', 'Create versioned payroll calculation policy', 'post'),
      ...op('Payroll Policies', 'List payroll policies', 'get'),
    },
    [`${p}/payroll-policies/{id}`]: {
      ...op('Payroll Policies', 'Get payroll policy by ID', 'get'),
      ...op('Payroll Policies', 'Update payroll policy metadata', 'patch'),
    },
    [`${p}/payroll-policies/{id}/versions`]: op('Payroll Policies', 'Create new payroll policy version', 'post'),
    [`${p}/payroll-policies/{id}/versions/{versionId}/publish`]: op('Payroll Policies', 'Publish payroll policy version', 'post'),
    [`${p}/payroll-periods`]: {
      ...op('Payroll Periods', 'Create monthly payroll period', 'post'),
      ...op('Payroll Periods', 'List payroll periods', 'get'),
    },
    [`${p}/payroll-periods/{id}`]: op('Payroll Periods', 'Get payroll period by ID', 'get'),
    [`${p}/payroll-periods/{id}/validate`]: op('Payroll Periods', 'Validate payroll period', 'post'),

    // Payroll Runs & Approval
    [`${p}/payroll-runs`]: {
      ...op('Payroll Processing', 'Create draft payroll run', 'post'),
      ...op('Payroll Processing', 'List payroll runs', 'get'),
    },
    [`${p}/payroll-runs/{id}`]: op('Payroll Processing', 'Get payroll run summary', 'get'),
    [`${p}/payroll-runs/{id}/preview`]: op('Payroll Processing', 'Preview payroll run calculation without mutating', 'post'),
    [`${p}/payroll-runs/{id}/validate`]: op('Payroll Processing', 'Validate payroll run blockers', 'post'),
    [`${p}/payroll-runs/{id}/calculate`]: op('Payroll Processing', 'Calculate draft payroll run', 'post'),
    [`${p}/payroll-runs/{id}/recalculate`]: op('Payroll Processing', 'Recalculate draft payroll run', 'post'),
    [`${p}/payroll-runs/{id}/blockers`]: op('Payroll Processing', 'List employee-level payroll blockers', 'get'),
    [`${p}/payroll-runs/{id}/employees`]: op('Payroll Processing', 'List calculated employees in payroll run', 'get'),
    [`${p}/payroll-runs/{id}/employees/{employeeId}`]: op('Payroll Processing', 'Get full component breakdown and snapshot', 'get'),
    [`${p}/payroll-runs/{id}/calculation-history`]: op('Payroll Processing', 'Get payroll calculation version history', 'get'),
    [`${p}/payroll-runs/{id}/submit`]: op('Payroll Approval', 'Submit payroll run for review', 'post'),
    [`${p}/payroll-runs/{id}/approve`]: op('Payroll Approval', 'Approve payroll run (maker-checker enforced)', 'post'),
    [`${p}/payroll-runs/{id}/reject`]: op('Payroll Approval', 'Reject payroll run with reason', 'post'),
    [`${p}/payroll-runs/{id}/request-changes`]: op('Payroll Approval', 'Request changes on payroll run', 'post'),
    [`${p}/payroll-runs/{id}/lock`]: op('Payroll Approval', 'Lock approved payroll run (immutable snapshots)', 'post'),
    [`${p}/payroll-runs/{id}/cancel`]: op('Payroll Approval', 'Cancel unlocked payroll run (releases draft OT reservations)', 'post'),
    [`${p}/payroll-runs/{id}/corrections`]: op('Payroll Approval', 'Create linked payroll correction run', 'post'),
    [`${p}/payroll-runs/{id}/revisions`]: op('Payroll Approval', 'Get payroll revision history', 'get'),

    // Adjustments & Holds
    [`${p}/payroll-adjustments`]: {
      ...op('Payroll Adjustments', 'Create authorized payroll adjustment', 'post'),
      ...op('Payroll Adjustments', 'List payroll adjustments', 'get'),
    },
    [`${p}/payroll-adjustments/{id}`]: op('Payroll Adjustments', 'Get payroll adjustment by ID', 'get'),
    [`${p}/payroll-adjustments/{id}/approve`]: op('Payroll Adjustments', 'Approve payroll adjustment (prevents self-approval)', 'post'),
    [`${p}/payroll-adjustments/{id}/reject`]: op('Payroll Adjustments', 'Reject payroll adjustment with reason', 'post'),
    [`${p}/payroll-employees/{id}/hold`]: op('Payroll Hold and Release', 'Hold employee salary allocation', 'post'),
    [`${p}/payroll-employees/{id}/release`]: op('Payroll Hold and Release', 'Release held employee salary', 'post'),
    [`${p}/payroll-employees/{id}/hold-history`]: op('Payroll Hold and Release', 'Get hold/release history for employee payroll record', 'get'),

    // Payments & Bank Export
    [`${p}/payroll-payments`]: {
      ...op('Salary Payments', 'Record salary payment (idempotent, prevents overpayment)', 'post'),
      ...op('Salary Payments', 'List recorded salary payments', 'get'),
    },
    [`${p}/payroll-payments/{id}`]: op('Salary Payments', 'Get payment record detail', 'get'),
    [`${p}/payroll-payments/{id}/reverse`]: op('Salary Payments', 'Reverse recorded payment (prevents double reversal)', 'post'),
    [`${p}/payroll-payments/import/preview`]: op('Salary Payments', 'Preview bulk payment confirmation import', 'post'),
    [`${p}/payroll-payments/import/confirm`]: op('Salary Payments', 'Confirm bulk payment import', 'post'),
    [`${p}/payroll-runs/{id}/payment-summary`]: op('Salary Payments', 'Reconciled payment summary for payroll run', 'get'),
    [`${p}/payroll-runs/{id}/bank-export/preview`]: op('Bank Transfer Export', 'Preview masked bank transfer instructions', 'post'),
    [`${p}/payroll-runs/{id}/bank-export`]: op('Bank Transfer Export', 'Generate encrypted CSV/XLSX bank transfer batch', 'post'),
    [`${p}/payroll-bank-exports/{id}/download`]: op('Bank Transfer Export', 'Download bank transfer file (private, audited)', 'get'),
    [`${p}/payroll-bank-exports/{id}/cancel`]: op('Bank Transfer Export', 'Cancel bank transfer export batch', 'post'),
    [`${p}/payroll-bank-exports/history`]: op('Bank Transfer Export', 'List bank transfer export batch history', 'get'),

    // Payslips
    [`${p}/payroll-runs/{id}/payslips/generate`]: op('Payslip Management', 'Bulk generate payslips for locked payroll run', 'post'),
    [`${p}/payroll-runs/{id}/payslips`]: op('Payslip Management', 'List payslips for payroll run', 'get'),
    [`${p}/payroll-runs/{id}/payslips/publish`]: op('Payslip Management', 'Publish all generated payslips in run', 'post'),
    [`${p}/payroll-runs/{id}/payslips/bulk-download`]: op('Payslip Management', 'Download all run payslips as ZIP archive', 'post'),
    [`${p}/payroll-employees/{id}/payslip/preview`]: op('Payslip Management', 'Generate watermarked draft payslip PDF preview', 'post'),
    [`${p}/payroll-employees/{id}/payslip/generate`]: op('Payslip Management', 'Generate official payslip PDF for employee', 'post'),
    [`${p}/payslips`]: op('Payslip Management', 'List payslips', 'get'),
    [`${p}/payslips/{id}`]: op('Payslip Management', 'Get payslip metadata', 'get'),
    [`${p}/payslips/{id}/download`]: op('Payslip Management', 'Download payslip PDF (private, no-store)', 'get'),
    [`${p}/payslips/{id}/publish`]: op('Payslip Management', 'Publish payslip and notify employee', 'post'),
    [`${p}/payslips/{id}/reissue`]: op('Payslip Management', 'Reissue payslip (preserves prior version)', 'post'),
    [`${p}/payslips/{id}/revoke`]: op('Payslip Management', 'Revoke payslip with reason', 'post'),
    [`${p}/payslips/{id}/resend-notification`]: op('Payslip Management', 'Resend payslip availability notification', 'post'),

    // Employee Payslip Self-Service
    [`${p}/me/payslips`]: op('Employee Payslip Self-Service', 'List own published payslips', 'get'),
    [`${p}/me/payslips/{id}`]: op('Employee Payslip Self-Service', 'Get own published payslip detail', 'get'),
    [`${p}/me/payslips/{id}/download`]: op('Employee Payslip Self-Service', 'Download own published payslip PDF', 'get'),
    [`${p}/me/salary-payments`]: op('Employee Payslip Self-Service', 'List own salary payment history', 'get'),
    [`${p}/me/salary-payments/{id}`]: op('Employee Payslip Self-Service', 'Get own salary payment detail', 'get'),

    // Reports & Dashboard
    [`${p}/payroll/dashboard`]: op('Payroll Reports', 'Payroll dashboard KPIs', 'get'),
    [`${p}/payroll/reports`]: op('Payroll Reports', 'Filtered payroll report', 'get'),
    [`${p}/payroll/reports/export`]: op('Payroll Reports', 'Export payroll report (CSV/XLSX/PDF)', 'get'),
    [`${p}/payroll/salary-register`]: op('Payroll Reports', 'Salary register report', 'get'),
    [`${p}/payroll/salary-register/export`]: op('Payroll Reports', 'Export salary register (CSV/XLSX/PDF)', 'get'),
    [`${p}/payroll/deduction-summary`]: op('Payroll Reports', 'Deduction component summary', 'get'),
    [`${p}/payroll/overtime-summary`]: op('Payroll Reports', 'Approved overtime payout summary', 'get'),
    [`${p}/payroll/branch-summary`]: op('Payroll Reports', 'Branch-wise payroll summary', 'get'),
    [`${p}/payroll/department-summary`]: op('Payroll Reports', 'Department-wise payroll summary', 'get'),
    [`${p}/payroll/outstanding-payments`]: op('Payroll Reports', 'Outstanding unpaid/held salary records', 'get'),
  };
}
