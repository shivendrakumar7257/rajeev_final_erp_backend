export function buildHrmsPhase10OpenApiTags() {
  return [
    { name: 'HR Approval Workflows', description: 'Configurable versioned multi-level approval workflow templates' },
    { name: 'HR Approval Inbox', description: 'Unified approval inbox, history, approve, reject, reassign, escalate' },
    { name: 'Attendance Regularization', description: 'HR attendance correction review, immutable adjustment history, and effective resolution' },
    { name: 'Employee Regularization', description: 'Employee self-service attendance correction requests' },
    { name: 'Overtime Policies', description: 'Versioned dynamic overtime and compensatory off conversion policies' },
    { name: 'Overtime Management', description: 'HR overtime detection, review, partial approval, reports, and export' },
    { name: 'Employee Overtime', description: 'Employee self-service overtime eligibility, requests, and summaries' },
    { name: 'Compensatory Off', description: 'Compensatory off credit balances, approval, expiry, and history' },
    { name: 'Leave Types', description: 'Dynamic organization-scoped leave type master (PAID / UNPAID / PARTIALLY_PAID)' },
    { name: 'Leave Policies', description: 'Versioned leave policies with eligibility, accrual, carry-forward, sandwich & encashment rules' },
    { name: 'Leave Applications', description: 'HR leave approval, rejection, calendar, reports, and exports' },
    { name: 'Leave Balances', description: 'Leave balance accounts and explicit-grant balance adjustments' },
    { name: 'Leave Ledger', description: 'Append-only auditable leave transaction ledger' },
    { name: 'Leave Encashment', description: 'Leave encashment eligibility and payroll-ready unit reservation (no salary calculation)' },
    { name: 'Employee Leave Self-Service', description: 'Leave preview, application, cancellation, attachments, and balances' },
    { name: 'Holiday Calendars', description: 'Organization holiday calendars and optional holiday quotas' },
    { name: 'Holiday Management', description: 'Organization, branch, half-day holidays, publish/cancel, affected rosters, and holiday duty' },
    { name: 'Holiday Imports', description: 'Template download, preview validation, and draft-only confirm import' },
    { name: 'Optional Holidays', description: 'Employee optional holiday selection and quota tracking' },
    { name: 'Attendance Reconciliation', description: 'Effective attendance resolution across raw punches, adjustments, leaves, and holidays' },
    { name: 'Payroll Readiness', description: 'Phase 11 payroll-ready source summary with blocking conflict reporting (no salary calculation)' },
    { name: 'Phase 10 Reports', description: 'Operational dashboards and formula-injection-safe CSV/XLSX exports' },
  ];
}

export function buildHrmsPhase10OpenApiPaths(apiPrefix: string): Record<string, unknown> {
  const sec = [{ bearerAuth: [] }];
  const ok = (desc: string) => ({
    '200': { description: desc },
    '401': { description: 'Unauthorized' },
    '403': { description: 'Forbidden' },
  });
  const created = (desc: string) => ({
    '201': { description: desc },
    '401': { description: 'Unauthorized' },
    '403': { description: 'Forbidden' },
    '409': { description: 'Conflict' },
    '422': { description: 'Validation error' },
  });
  const op = (tag: string, summary: string, responses: Record<string, unknown>, description?: string) => ({
    tags: [tag],
    summary,
    ...(description ? { description } : {}),
    security: sec,
    responses,
  });

  const p = `${apiPrefix}/hrms`;

  return {
    // Approval Workflows & Inbox
    [`${p}/approval-workflows`]: {
      post: op('HR Approval Workflows', 'Create approval workflow', created('Created'), 'Requires HR_APPROVAL_WORKFLOW_SETTINGS WRITE.'),
      get: op('HR Approval Workflows', 'List approval workflows', ok('Paginated workflows')),
    },
    [`${p}/approval-workflows/{id}`]: {
      get: op('HR Approval Workflows', 'Get workflow by ID', ok('Workflow detail')),
      patch: op('HR Approval Workflows', 'Update workflow metadata', ok('Updated')),
    },
    [`${p}/approval-workflows/{id}/versions`]: {
      post: op('HR Approval Workflows', 'Create workflow version', created('Version created')),
    },
    [`${p}/approval-workflows/{id}/versions/{versionId}/publish`]: {
      post: op('HR Approval Workflows', 'Publish workflow version', ok('Published')),
    },
    [`${p}/approval-workflows/{id}/status`]: {
      patch: op('HR Approval Workflows', 'Update workflow status', ok('Status updated')),
    },
    [`${p}/approvals/inbox`]: { get: op('HR Approval Inbox', 'Get my pending approvals inbox', ok('Inbox items')) },
    [`${p}/approvals/summary`]: { get: op('HR Approval Inbox', 'Get approval counts summary', ok('Summary counts')) },
    [`${p}/approvals/{id}`]: { get: op('HR Approval Inbox', 'Get approval request detail', ok('Detail')) },
    [`${p}/approvals/{id}/history`]: { get: op('HR Approval Inbox', 'Get approval action history', ok('History')) },
    [`${p}/approvals/{id}/approve`]: { post: op('HR Approval Inbox', 'Approve current workflow step', ok('Approved')) },
    [`${p}/approvals/{id}/reject`]: { post: op('HR Approval Inbox', 'Reject request (reason mandatory)', ok('Rejected')) },
    [`${p}/approvals/{id}/request-changes`]: { post: op('HR Approval Inbox', 'Request changes from requester', ok('Changes requested')) },
    [`${p}/approvals/{id}/reassign`]: { post: op('HR Approval Inbox', 'Reassign approval step', ok('Reassigned')) },
    [`${p}/approvals/{id}/escalate`]: { post: op('HR Approval Inbox', 'Escalate approval step', ok('Escalated')) },
    [`${p}/me/requests`]: { get: op('HR Approval Inbox', 'List my submitted workflow requests', ok('Requests')) },

    // Regularization
    [`${p}/me/regularizations`]: {
      post: op('Employee Regularization', 'Submit/draft attendance regularization (supports multipart attachment)', created('Created')),
      get: op('Employee Regularization', 'List my regularization requests', ok('List')),
    },
    [`${p}/me/regularizations/{id}`]: {
      get: op('Employee Regularization', 'Get my regularization request', ok('Detail')),
      patch: op('Employee Regularization', 'Update draft/changes-requested regularization', ok('Updated')),
    },
    [`${p}/me/regularizations/{id}/submit`]: { post: op('Employee Regularization', 'Submit regularization for approval', ok('Submitted')) },
    [`${p}/me/regularizations/{id}/withdraw`]: { post: op('Employee Regularization', 'Withdraw pending regularization', ok('Withdrawn')) },
    [`${p}/me/regularizations/{id}/resubmit`]: { post: op('Employee Regularization', 'Resubmit after changes requested', ok('Resubmitted')) },
    [`${p}/regularizations/dashboard`]: { get: op('Phase 10 Reports', 'Regularization operational dashboard', ok('Dashboard')) },
    [`${p}/regularizations`]: { get: op('Attendance Regularization', 'List branch-scoped regularization requests', ok('List')) },
    [`${p}/regularizations/{id}`]: { get: op('Attendance Regularization', 'Get regularization detail', ok('Detail')) },
    [`${p}/regularizations/{id}/approve`]: { post: op('Attendance Regularization', 'Approve regularization via workflow engine', ok('Approved')) },
    [`${p}/regularizations/{id}/reject`]: { post: op('Attendance Regularization', 'Reject regularization', ok('Rejected')) },
    [`${p}/regularizations/{id}/request-changes`]: { post: op('Attendance Regularization', 'Request changes', ok('Changes requested')) },
    [`${p}/regularizations/{id}/history`]: { get: op('Attendance Regularization', 'Get regularization approval history', ok('History')) },
    [`${p}/regularizations/{id}/attachments/{attachmentId}`]: { get: op('Attendance Regularization', 'Download private regularization attachment', ok('File stream')) },
    [`${p}/attendance/{attendanceId}/adjustments`]: { get: op('Attendance Reconciliation', 'Get append-only attendance adjustments', ok('Adjustments')) },
    [`${p}/attendance/{attendanceId}/effective`]: { get: op('Attendance Reconciliation', 'Get raw vs effective resolved attendance', ok('Effective attendance')) },

    // Overtime & Comp-off
    [`${p}/overtime-policies`]: {
      post: op('Overtime Policies', 'Create overtime policy', created('Created')),
      get: op('Overtime Policies', 'List overtime policies', ok('List')),
    },
    [`${p}/overtime-policies/{id}`]: {
      get: op('Overtime Policies', 'Get overtime policy', ok('Detail')),
      patch: op('Overtime Policies', 'Update overtime policy', ok('Updated')),
    },
    [`${p}/overtime-policies/{id}/versions`]: { post: op('Overtime Policies', 'Create overtime policy version', created('Created')) },
    [`${p}/overtime-policies/{id}/versions/{versionId}/publish`]: { post: op('Overtime Policies', 'Publish overtime policy version', ok('Published')) },
    [`${p}/me/overtime`]: { get: op('Employee Overtime', 'List my overtime records', ok('Records')) },
    [`${p}/me/overtime/eligible`]: { get: op('Employee Overtime', 'List my eligible overtime records', ok('Eligible records')) },
    [`${p}/me/overtime/requests`]: {
      post: op('Employee Overtime', 'Submit overtime request', created('Created')),
      get: op('Employee Overtime', 'List my overtime requests', ok('Requests')),
    },
    [`${p}/me/overtime/requests/{id}/withdraw`]: { post: op('Employee Overtime', 'Withdraw pending overtime request', ok('Withdrawn')) },
    [`${p}/me/overtime/monthly-summary`]: { get: op('Employee Overtime', 'Get my monthly overtime summary', ok('Summary')) },
    [`${p}/me/comp-off/balance`]: { get: op('Compensatory Off', 'Get my compensatory off balance', ok('Balance')) },
    [`${p}/me/comp-off/history`]: { get: op('Compensatory Off', 'Get my compensatory off credit history', ok('History')) },
    [`${p}/overtime/dashboard`]: { get: op('Phase 10 Reports', 'Overtime operational dashboard', ok('Dashboard')) },
    [`${p}/overtime/reports`]: { get: op('Phase 10 Reports', 'Overtime report listing', ok('Report')) },
    [`${p}/overtime/export`]: { get: op('Phase 10 Reports', 'Export overtime CSV/XLSX', ok('Binary download')) },
    [`${p}/overtime`]: { get: op('Overtime Management', 'List branch-scoped overtime records', ok('List')) },
    [`${p}/overtime/{id}`]: { get: op('Overtime Management', 'Get overtime record detail', ok('Detail')) },
    [`${p}/overtime/requests`]: { post: op('Overtime Management', 'Create HR overtime request', created('Created')) },
    [`${p}/overtime/requests/{id}/approve`]: { post: op('Overtime Management', 'Approve / partially approve overtime', ok('Approved')) },
    [`${p}/overtime/requests/{id}/reject`]: { post: op('Overtime Management', 'Reject overtime request', ok('Rejected')) },
    [`${p}/comp-off`]: { get: op('Compensatory Off', 'List compensatory off credits', ok('List')) },
    [`${p}/comp-off/expiring`]: { get: op('Compensatory Off', 'List expiring compensatory off credits', ok('Expiring')) },
    [`${p}/comp-off/{id}/approve`]: { post: op('Compensatory Off', 'Approve comp-off credit', ok('Approved')) },
    [`${p}/comp-off/{id}/reject`]: { post: op('Compensatory Off', 'Reject comp-off credit', ok('Rejected')) },

    // Leave Management
    [`${p}/leave-types`]: {
      post: op('Leave Types', 'Create dynamic leave type', created('Created')),
      get: op('Leave Types', 'List leave types', ok('List')),
    },
    [`${p}/leave-types/{id}`]: {
      get: op('Leave Types', 'Get leave type', ok('Detail')),
      patch: op('Leave Types', 'Update leave type', ok('Updated')),
      delete: op('Leave Types', 'Soft-delete unused leave type', ok('Deleted')),
    },
    [`${p}/leave-types/{id}/status`]: { patch: op('Leave Types', 'Activate/deactivate leave type', ok('Updated')) },
    [`${p}/leave-types/{id}/restore`]: { patch: op('Leave Types', 'Restore soft-deleted leave type', ok('Restored')) },
    [`${p}/leave-policies/effective`]: { get: op('Leave Policies', 'Resolve effective leave policy', ok('Resolved policy')) },
    [`${p}/leave-policies`]: {
      post: op('Leave Policies', 'Create leave policy', created('Created')),
      get: op('Leave Policies', 'List leave policies', ok('List')),
    },
    [`${p}/leave-policies/{id}`]: {
      get: op('Leave Policies', 'Get leave policy', ok('Detail')),
      patch: op('Leave Policies', 'Update leave policy', ok('Updated')),
    },
    [`${p}/leave-policies/{id}/versions`]: {
      post: op('Leave Policies', 'Create leave policy version', created('Created')),
      get: op('Leave Policies', 'List policy versions', ok('Versions')),
    },
    [`${p}/leave-policies/{id}/versions/{versionId}/publish`]: { post: op('Leave Policies', 'Publish leave policy version', ok('Published')) },
    [`${p}/me/leave-types`]: { get: op('Employee Leave Self-Service', 'List active leave types', ok('List')) },
    [`${p}/me/leave-balances`]: { get: op('Leave Balances', 'Get my leave balances', ok('Balances')) },
    [`${p}/me/leave-ledger`]: { get: op('Leave Ledger', 'Get my append-only leave ledger', ok('Ledger')) },
    [`${p}/me/leaves/preview`]: { post: op('Employee Leave Self-Service', 'Preview leave calculation (non-mutating)', ok('Preview')) },
    [`${p}/me/leaves`]: {
      post: op('Employee Leave Self-Service', 'Apply for leave (supports multipart medical/supporting doc)', created('Created')),
      get: op('Employee Leave Self-Service', 'List my leave requests', ok('List')),
    },
    [`${p}/me/leaves/{id}`]: {
      get: op('Employee Leave Self-Service', 'Get my leave request', ok('Detail')),
      patch: op('Employee Leave Self-Service', 'Update draft leave request', ok('Updated')),
    },
    [`${p}/me/leaves/{id}/submit`]: { post: op('Employee Leave Self-Service', 'Submit draft leave request', ok('Submitted')) },
    [`${p}/me/leaves/{id}/withdraw`]: { post: op('Employee Leave Self-Service', 'Withdraw pending leave request', ok('Withdrawn')) },
    [`${p}/me/leaves/{id}/resubmit`]: { post: op('Employee Leave Self-Service', 'Resubmit leave after changes requested', ok('Resubmitted')) },
    [`${p}/me/leaves/{id}/cancel`]: { post: op('Employee Leave Self-Service', 'Cancel approved leave & restore balance', ok('Cancelled')) },
    [`${p}/me/leaves/{id}/partial-cancel`]: { post: op('Employee Leave Self-Service', 'Partially cancel approved leave dates', ok('Partially cancelled')) },
    [`${p}/me/leaves/{id}/attachments`]: { post: op('Employee Leave Self-Service', 'Upload supporting/medical attachment', created('Uploaded')) },
    [`${p}/me/leaves/{id}/attachments/{attachmentId}`]: { get: op('Employee Leave Self-Service', 'Download own leave attachment', ok('File stream')) },
    [`${p}/leaves/dashboard`]: { get: op('Phase 10 Reports', 'Leave operational dashboard', ok('Dashboard')) },
    [`${p}/leaves/calendar`]: { get: op('Leave Applications', 'Approved leave calendar', ok('Calendar')) },
    [`${p}/leaves/team-calendar`]: { get: op('Leave Applications', 'Manager team leave calendar', ok('Team calendar')) },
    [`${p}/leaves/reports`]: { get: op('Phase 10 Reports', 'Leave report listing', ok('Report')) },
    [`${p}/leaves/export`]: { get: op('Phase 10 Reports', 'Export leave CSV/XLSX (no medical data)', ok('Binary download')) },
    [`${p}/leaves`]: { get: op('Leave Applications', 'List branch-scoped leave requests', ok('List')) },
    [`${p}/leaves/{id}`]: { get: op('Leave Applications', 'Get leave request detail', ok('Detail')) },
    [`${p}/leaves/{id}/approve`]: { post: op('Leave Applications', 'Approve leave request via workflow engine', ok('Approved')) },
    [`${p}/leaves/{id}/reject`]: { post: op('Leave Applications', 'Reject leave request', ok('Rejected')) },
    [`${p}/leaves/{id}/request-changes`]: { post: op('Leave Applications', 'Request changes', ok('Changes requested')) },
    [`${p}/leaves/{id}/history`]: { get: op('Leave Applications', 'Get leave approval history', ok('History')) },
    [`${p}/leaves/{id}/attachments/{attachmentId}`]: { get: op('Leave Applications', 'Download leave attachment (medical gated by HR_LEAVE_SENSITIVE_DOCUMENTS)', ok('File stream')) },
    [`${p}/leave-balances`]: { get: op('Leave Balances', 'List leave balance accounts', ok('Balances')) },
    [`${p}/leave-balances/{employeeId}`]: { get: op('Leave Balances', 'Get employee leave balances', ok('Balances')) },
    [`${p}/leave-balances/{employeeId}/ledger`]: { get: op('Leave Ledger', 'Get employee leave ledger', ok('Ledger')) },
    [`${p}/leave-balances/{employeeId}/adjust`]: { post: op('Leave Balances', 'Manual leave balance adjustment (HR_LEAVE_BALANCE_ADJUSTMENT)', ok('Adjusted')) },
    [`${p}/me/leave-encashment/eligibility`]: { get: op('Leave Encashment', 'Check encashment eligibility', ok('Eligibility')) },
    [`${p}/me/leave-encashment`]: {
      post: op('Leave Encashment', 'Request leave encashment (unit reservation only)', created('Created')),
      get: op('Leave Encashment', 'List my encashment requests', ok('List')),
    },
    [`${p}/leave-encashment`]: { get: op('Leave Encashment', 'List HR encashment requests', ok('List')) },
    [`${p}/leave-encashment/{id}/approve`]: { post: op('Leave Encashment', 'Approve leave encashment', ok('Approved')) },
    [`${p}/leave-encashment/{id}/reject`]: { post: op('Leave Encashment', 'Reject leave encashment', ok('Rejected')) },
    [`${p}/leave-encashment/{id}/cancel`]: { post: op('Leave Encashment', 'Cancel leave encashment', ok('Cancelled')) },

    // Holidays
    [`${p}/holiday-calendars`]: {
      post: {
        ...op(
          'Holiday Calendars',
          'Create holiday calendar',
          created('Holiday calendar created'),
          'Requires HR_HOLIDAY_MANAGEMENT WRITE. Rejects duplicate case-insensitive (calendarName, year) within the organization with 409 DUPLICATE_HOLIDAY_CALENDAR. No new database migration required.',
        ),
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['calendarName', 'year'],
                properties: {
                  calendarName: { type: 'string', minLength: 2, maxLength: 150, example: '2027 Main Hospital Calendar' },
                  year: { type: 'integer', minimum: 2000, maximum: 2200, example: 2027 },
                  description: { type: 'string', nullable: true, maxLength: 1000, example: 'Primary holiday calendar for all hospital branches' },
                  maxOptionalHolidays: { type: 'integer', minimum: 0, maximum: 365, default: 0, description: '0 means unlimited optional holiday allowance', example: 2 },
                  optionalDeadline: { type: 'string', format: 'date', nullable: true, example: '2027-11-30' },
                },
              },
            },
          },
        },
      },
      get: {
        ...op(
          'Holiday Calendars',
          'List holiday calendars',
          ok('Holiday calendars fetched'),
          'Requires HR_HOLIDAY_MANAGEMENT READ. Supports optional query filters year, isActive, and includeInactive.',
        ),
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2000, maximum: 2200 } },
          { name: 'isActive', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
          { name: 'includeInactive', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
        ],
      },
    },
    [`${p}/holiday-calendars/{id}`]: {
      get: {
        ...op('Holiday Calendars', 'Get holiday calendar', ok('Holiday calendar fetched'), 'Requires HR_HOLIDAY_MANAGEMENT READ.'),
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      },
      patch: {
        ...op(
          'Holiday Calendars',
          'Update holiday calendar',
          {
            '200': { description: 'Holiday calendar updated' },
            '401': { description: 'Unauthorized' },
            '403': { description: 'Forbidden (missing HR_HOLIDAY_MANAGEMENT WRITE or CALENDAR_BRANCH_SCOPE_DENIED)' },
            '404': { description: 'HOLIDAY_CALENDAR_NOT_FOUND' },
            '409': { description: 'DUPLICATE_HOLIDAY_CALENDAR | HOLIDAY_CALENDAR_YEAR_CONFLICT | OPTIONAL_HOLIDAY_QUOTA_CONFLICT' },
            '422': { description: 'Validation error' },
          },
          'Requires HR_HOLIDAY_MANAGEMENT WRITE. Row-locks the calendar, checks branch scope for non-Super-Admin users, prevents duplicate (calendarName, year), prevents changing year when holidays exist outside that year, and prevents lowering maxOptionalHolidays below active employee selections.',
        ),
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                minProperties: 1,
                properties: {
                  calendarName: { type: 'string', minLength: 2, maxLength: 150, example: '2027 Main Hospital Calendar (Revised)' },
                  year: { type: 'integer', minimum: 2000, maximum: 2200, example: 2027 },
                  description: { type: 'string', nullable: true, maxLength: 1000 },
                  maxOptionalHolidays: { type: 'integer', minimum: 0, maximum: 365, example: 3 },
                  optionalDeadline: { type: 'string', format: 'date', nullable: true, example: '2027-12-15' },
                  isActive: { type: 'boolean', example: true },
                  reason: { type: 'string', maxLength: 500, example: 'Annual HR quota adjustment' },
                },
              },
            },
          },
        },
      },
      delete: {
        ...op(
          'Holiday Calendars',
          'Delete unreferenced holiday calendar',
          {
            '200': {
              description: 'Holiday calendar deleted',
              content: {
                'application/json': {
                  example: {
                    success: true,
                    message: 'Holiday calendar deleted',
                    data: { id: 'uuid', calendarName: '2028 Draft Calendar', year: 2028, deleted: true },
                    requestId: 'req-id',
                  },
                },
              },
            },
            '401': { description: 'Unauthorized' },
            '403': { description: 'Forbidden (missing HR_HOLIDAY_MANAGEMENT WRITE or CALENDAR_BRANCH_SCOPE_DENIED)' },
            '404': { description: 'HOLIDAY_CALENDAR_NOT_FOUND' },
            '409': {
              description: 'HOLIDAY_CALENDAR_HAS_DEPENDENCIES — returns structured blocker counts in errors[] without cascading deletes',
              content: {
                'application/json': {
                  example: {
                    success: false,
                    message: 'Holiday calendar cannot be deleted because dependent historical records exist. Archive it instead to preserve history.',
                    code: 'HOLIDAY_CALENDAR_HAS_DEPENDENCIES',
                    errors: [
                      { field: 'holidays', message: '3 holiday record(s) exist (3 active, 0 deleted)' },
                      { field: 'optionalHolidaySelections', message: '1 employee optional holiday selection record(s) exist (1 active)' },
                    ],
                    requestId: 'req-id',
                  },
                },
              },
            },
          },
          'Requires HR_HOLIDAY_MANAGEMENT WRITE. Row-locks the calendar and blocks deletion if any holidays (active or deleted), optional holiday selections, holiday duty assignments, import batches, leave days, attendance reconciliations, payroll records, doctor schedule/availability blocks, or appointment impacts exist.',
        ),
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      },
    },
    [`${p}/holiday-calendars/{id}/archive`]: {
      post: {
        ...op(
          'Holiday Calendars',
          'Archive holiday calendar (isActive = false)',
          {
            '200': { description: 'Holiday calendar archived' },
            '401': { description: 'Unauthorized' },
            '403': { description: 'Forbidden' },
            '404': { description: 'HOLIDAY_CALENDAR_NOT_FOUND' },
          },
          'Requires HR_HOLIDAY_MANAGEMENT WRITE. Soft-archives a calendar so historical holidays and selections are preserved while blocking new optional holiday selections (409 HOLIDAY_CALENDAR_ARCHIVED).',
        ),
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  reason: { type: 'string', maxLength: 500, example: 'Year closed and archived for historical audit' },
                },
              },
            },
          },
        },
      },
    },
    [`${p}/holiday-calendars/{id}/restore`]: {
      post: {
        ...op(
          'Holiday Calendars',
          'Restore archived holiday calendar (isActive = true)',
          {
            '200': { description: 'Holiday calendar restored' },
            '401': { description: 'Unauthorized' },
            '403': { description: 'Forbidden' },
            '404': { description: 'HOLIDAY_CALENDAR_NOT_FOUND' },
          },
          'Requires HR_HOLIDAY_MANAGEMENT WRITE. Reactivates an archived holiday calendar.',
        ),
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      },
    },
    [`${p}/holidays/dashboard`]: { get: op('Phase 10 Reports', 'Holiday dashboard', ok('Dashboard')) },
    [`${p}/holidays/calendar`]: { get: op('Holiday Management', 'Published holiday calendar', ok('Calendar')) },
    [`${p}/holidays/import/template`]: { get: op('Holiday Imports', 'Download XLSX holiday import template', ok('XLSX template')) },
    [`${p}/holidays/import/preview`]: { post: op('Holiday Imports', 'Validate and preview bulk holiday import', ok('Preview')) },
    [`${p}/holidays/import/confirm`]: { post: op('Holiday Imports', 'Confirm holiday import as DRAFT records', ok('Imported')) },
    [`${p}/holidays/export`]: { get: op('Phase 10 Reports', 'Export holidays CSV/XLSX', ok('Binary download')) },
    [`${p}/holidays`]: {
      post: op('Holiday Management', 'Create holiday (draft)', created('Created')),
      get: op('Holiday Management', 'List holidays', ok('List')),
    },
    [`${p}/holidays/{id}`]: {
      get: op('Holiday Management', 'Get holiday detail & revisions', ok('Detail')),
      patch: op('Holiday Management', 'Update holiday', ok('Updated')),
      delete: op('Holiday Management', 'Soft-delete holiday', ok('Deleted')),
    },
    [`${p}/holidays/{id}/publish`]: { post: op('Holiday Management', 'Publish holiday & detect roster conflicts', ok('Published')) },
    [`${p}/holidays/{id}/cancel`]: { post: op('Holiday Management', 'Cancel holiday', ok('Cancelled')) },
    [`${p}/holidays/{id}/restore`]: { post: op('Holiday Management', 'Restore soft-deleted holiday', ok('Restored')) },
    [`${p}/holidays/{id}/affected-rosters`]: { get: op('Holiday Management', 'Report rosters overlapping holiday', ok('Affected rosters')) },
    [`${p}/holidays/{id}/duty-assignments`]: {
      post: op('Holiday Management', 'Assign hospital holiday duty', created('Assigned')),
      get: op('Holiday Management', 'List holiday duty assignments', ok('List')),
    },
    [`${p}/me/holidays`]: { get: op('Holiday Management', 'List applicable published holidays', ok('List')) },
    [`${p}/me/holidays/upcoming`]: { get: op('Holiday Management', 'List upcoming holidays', ok('List')) },
    [`${p}/me/holidays/optional/quota`]: {
      get: {
        ...op(
          'Optional Holidays',
          'Get authenticated employee optional holiday quota summary',
          {
            '200': {
              description: 'Optional holiday quota fetched',
              content: {
                'application/json': {
                  example: {
                    success: true,
                    message: 'Optional holiday quota fetched',
                    data: {
                      calendarId: 'uuid',
                      calendarName: '2027 Main Hospital Calendar',
                      year: 2027,
                      calendarIsActive: true,
                      maxOptionalHolidays: 2,
                      totalAllowed: 2,
                      isUnlimited: false,
                      selectedCount: 1,
                      pendingCount: 0,
                      usedCount: 0,
                      upcomingSelectedCount: 1,
                      remainingAllowance: 1,
                      optionalDeadline: '2027-11-30',
                      isDeadlinePassed: false,
                      canSelectMore: true,
                      quotas: [],
                    },
                    requestId: 'req-id',
                  },
                },
              },
            },
            '401': { description: 'Unauthorized' },
            '403': { description: 'EMPLOYEE_PROFILE_REQUIRED' },
            '404': { description: 'HOLIDAY_CALENDAR_NOT_FOUND (when calendarId is unknown or belongs to another organization)' },
          },
          'Authenticated employee self-service. Authoritatively calculates totalAllowed (null when unlimited / maxOptionalHolidays=0), selectedCount, pendingCount, usedCount (past SELECTED holidays), upcomingSelectedCount, remainingAllowance, calendarId, year, deadline status, and canSelectMore.',
        ),
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2000, maximum: 2200 } },
          { name: 'calendarId', in: 'query', schema: { type: 'string', format: 'uuid' } },
        ],
      },
    },
    [`${p}/me/holidays/optional`]: {
      get: {
        ...op(
          'Optional Holidays',
          'List optional holidays, selection status, and backend-computed quota',
          {
            '200': {
              description: 'Backward-compatible array of optional holidays with per-item quota and meta.quota / meta.quotas summary',
            },
            '401': { description: 'Unauthorized' },
            '403': { description: 'EMPLOYEE_PROFILE_REQUIRED' },
            '404': { description: 'HOLIDAY_CALENDAR_NOT_FOUND' },
          },
          'Backward-compatible: data remains an array of published optional holidays visible to the authenticated employee (with existing fields + isSelected). Extended with selectionStatus and quota per item plus meta.quota (primary calendar quota) and meta.quotas (all applicable calendars).',
        ),
        parameters: [
          { name: 'year', in: 'query', schema: { type: 'integer', minimum: 2000, maximum: 2200 } },
          { name: 'calendarId', in: 'query', schema: { type: 'string', format: 'uuid' } },
        ],
      },
    },
    [`${p}/me/holidays/optional/{id}/select`]: {
      post: {
        ...op(
          'Optional Holidays',
          'Select optional holiday (concurrency-safe quota enforced)',
          {
            '201': { description: 'Optional holiday selected' },
            '400': { description: 'NOT_OPTIONAL_HOLIDAY | OPTIONAL_DEADLINE_PASSED' },
            '401': { description: 'Unauthorized' },
            '403': { description: 'EMPLOYEE_PROFILE_REQUIRED | HOLIDAY_BRANCH_NOT_ELIGIBLE' },
            '404': { description: 'HOLIDAY_NOT_FOUND' },
            '409': { description: 'DUPLICATE_OPTIONAL_SELECTION | OPTIONAL_HOLIDAY_QUOTA_EXCEEDED | OPTIONAL_HOLIDAY_LEAVE_CONFLICT | HOLIDAY_CALENDAR_ARCHIVED' },
          },
          'Serializes concurrent selections per employee (FOR UPDATE on employee_profiles + FOR SHARE on holiday_calendars) and enforces calendar active state, branch eligibility, deadline, leave conflict, and quota.',
        ),
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      },
    },
    [`${p}/me/holidays/optional/{id}/cancel`]: { post: op('Optional Holidays', 'Cancel optional holiday selection', ok('Cancelled')) },

    // Payroll readiness & self summary
    [`${p}/attendance/payroll-summary`]: { get: op('Payroll Readiness', 'Get reconciled payroll-ready summary (no salary calculation)', ok('Summary')) },
    [`${p}/me/time-off-summary`]: { get: op('Phase 10 Reports', 'Get employee time-off summary', ok('Summary')) },
  };
}
