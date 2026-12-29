export function buildHrmsPhase9OpenApiTags() {
  return [
    { name: 'HR Shift Management', description: 'Dynamic shift CRUD, versioning, multi-branch assignment, split/night/flexible/rotational shifts' },
    { name: 'HR Duty Roster', description: 'Individual, bulk, weekly, monthly, and rotating hospital duty roster management with conflict prevention' },
    { name: 'HR Shift Swaps', description: 'Employee shift swap requests, peer acceptance, and HR approval workflow' },
    { name: 'HR Attendance Settings', description: 'Branch attendance operational configuration, GPS/geofence/selfie/IP modes, retention settings' },
    { name: 'HR Attendance Locations', description: 'Approved branch office GPS coordinates and geofence radii' },
    { name: 'Employee Attendance', description: 'Employee self-service check-in/out (JSON & multipart selfie), live timer, history, calendar, summary' },
    { name: 'HR Attendance Management', description: 'Operational dashboard, live/absent/late/early-exit/missed-punch views, manual attendance, close incomplete' },
    { name: 'HR Attendance Evidence', description: 'Restricted access to encrypted GPS and selfie evidence (requires HR_ATTENDANCE_EVIDENCE)' },
    { name: 'HR Break Types', description: 'Dynamic organization/branch break category management' },
    { name: 'Employee Break Management', description: 'Employee self-service break start/end, current break, history' },
    { name: 'HR Attendance Reports', description: 'Formula-safe CSV and Excel XLSX attendance exports (requires HR_ATTENDANCE_EXPORT)' },
  ];
}

export function buildHrmsPhase9OpenApiPaths(apiPrefix: string): Record<string, unknown> {
  const sec = [{ bearerAuth: [] }];
  const ok = (description: string) => ({ description });
  const idempHeader = {
    in: 'header',
    name: 'Idempotency-Key',
    required: false,
    schema: { type: 'string' },
    description: 'Prevents duplicate punch submissions. Reusing with a different payload returns 409.',
  };

  return {
    [`${apiPrefix}/hrms/shifts`]: {
      post: {
        tags: ['HR Shift Management'],
        summary: 'Create dynamic shift (FIXED, FLEXIBLE, ROTATIONAL, SPLIT)',
        security: sec,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              examples: {
                nightShift: {
                  summary: 'Night Shift (crossing midnight)',
                  value: {
                    shiftName: 'Night Duty',
                    shiftType: 'FIXED',
                    branchIds: ['00000000-0000-0000-0000-000000000001'],
                    startTime: '22:00',
                    endTime: '06:00',
                    endsNextDay: true,
                    gracePeriodMinutes: 15,
                    defaultBreakMinutes: 30,
                  },
                },
                splitShift: {
                  summary: 'Split Shift (off-duty gap excluded from credited time)',
                  value: {
                    shiftName: 'OPD Split Shift',
                    shiftType: 'SPLIT',
                    branchIds: ['00000000-0000-0000-0000-000000000001'],
                    segments: [
                      { startTime: '09:00', endTime: '13:00', endsNextDay: false, label: 'Morning' },
                      { startTime: '17:00', endTime: '21:00', endsNextDay: false, label: 'Evening' },
                    ],
                  },
                },
              },
            },
          },
        },
        responses: { '201': ok('Shift created'), '409': ok('Duplicate shift name'), '422': ok('Validation error') },
      },
      get: { tags: ['HR Shift Management'], summary: 'List shifts with filters and pagination', security: sec, responses: { '200': ok('Shift list') } },
    },
    [`${apiPrefix}/hrms/shifts/{id}`]: {
      get: { tags: ['HR Shift Management'], summary: 'Get shift detail with policy inheritance sources', security: sec, responses: { '200': ok('Shift detail') } },
      patch: { tags: ['HR Shift Management'], summary: 'Update shift metadata', security: sec, responses: { '200': ok('Shift updated') } },
      delete: { tags: ['HR Shift Management'], summary: 'Soft delete shift (blocked if referenced by active published duty)', security: sec, responses: { '200': ok('Shift deleted') } },
    },
    [`${apiPrefix}/hrms/shifts/{id}/status`]: {
      patch: { tags: ['HR Shift Management'], summary: 'Activate or deactivate shift', security: sec, responses: { '200': ok('Status updated') } },
    },
    [`${apiPrefix}/hrms/shifts/{id}/restore`]: {
      patch: { tags: ['HR Shift Management'], summary: 'Restore soft-deleted shift', security: sec, responses: { '200': ok('Shift restored') } },
    },
    [`${apiPrefix}/hrms/shifts/{id}/versions`]: {
      post: { tags: ['HR Shift Management'], summary: 'Create new effective-dated shift version', security: sec, responses: { '201': ok('Version created'), '409': ok('Version date overlap') } },
      get: { tags: ['HR Shift Management'], summary: 'List shift version history', security: sec, responses: { '200': ok('Version history') } },
    },
    [`${apiPrefix}/hrms/shifts/{id}/branches`]: {
      post: { tags: ['HR Shift Management'], summary: 'Assign additional branches to shift', security: sec, responses: { '200': ok('Branches assigned') } },
    },
    [`${apiPrefix}/hrms/shifts/{id}/branches/{branchId}`]: {
      delete: { tags: ['HR Shift Management'], summary: 'Unassign branch from shift', security: sec, responses: { '200': ok('Branch removed') } },
    },
    [`${apiPrefix}/hrms/shifts/{id}/rotation-patterns`]: {
      post: { tags: ['HR Shift Management'], summary: 'Create rotation pattern for ROTATIONAL shift', security: sec, responses: { '201': ok('Pattern created') } },
      get: { tags: ['HR Shift Management'], summary: 'List rotation patterns', security: sec, responses: { '200': ok('Patterns list') } },
    },
    [`${apiPrefix}/hrms/rosters`]: {
      post: { tags: ['HR Duty Roster'], summary: 'Create draft duty roster', security: sec, responses: { '201': ok('Roster created') } },
      get: { tags: ['HR Duty Roster'], summary: 'List duty rosters', security: sec, responses: { '200': ok('Rosters list') } },
    },
    [`${apiPrefix}/hrms/rosters/calendar`]: {
      get: { tags: ['HR Duty Roster'], summary: 'Roster calendar view across filters', security: sec, responses: { '200': ok('Calendar entries') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}`]: {
      get: { tags: ['HR Duty Roster'], summary: 'Get roster details with entries', security: sec, responses: { '200': ok('Roster detail') } },
      patch: { tags: ['HR Duty Roster'], summary: 'Update draft roster', security: sec, responses: { '200': ok('Roster updated') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}/entries`]: {
      post: { tags: ['HR Duty Roster'], summary: 'Add single duty roster entry', security: sec, responses: { '201': ok('Entry added'), '409': ok('Conflict or duplicate') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}/entries/bulk`]: {
      post: { tags: ['HR Duty Roster'], summary: 'Bulk or rotating duty assignment', security: sec, responses: { '201': ok('Entries created') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}/entries/{entryId}`]: {
      patch: { tags: ['HR Duty Roster'], summary: 'Update unstarted roster entry', security: sec, responses: { '200': ok('Entry updated') } },
      delete: { tags: ['HR Duty Roster'], summary: 'Delete unstarted roster entry', security: sec, responses: { '200': ok('Entry deleted') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}/entries/{entryId}/replace`]: {
      post: { tags: ['HR Duty Roster'], summary: 'Replace employee duty preserving history', security: sec, responses: { '200': ok('Duty replaced') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}/check-conflicts`]: {
      post: { tags: ['HR Duty Roster'], summary: 'Report intra-roster and cross-branch conflicts', security: sec, responses: { '200': ok('Conflict report') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}/publish`]: {
      post: { tags: ['HR Duty Roster'], summary: 'Publish roster (requires HR_ROSTER_APPROVAL WRITE)', security: sec, responses: { '200': ok('Roster published'), '409': ok('Overlap conflict') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}/cancel`]: {
      post: { tags: ['HR Duty Roster'], summary: 'Cancel roster without started sessions', security: sec, responses: { '200': ok('Roster cancelled') } },
    },
    [`${apiPrefix}/hrms/rosters/{id}/history`]: {
      get: { tags: ['HR Duty Roster'], summary: 'Roster change history', security: sec, responses: { '200': ok('History list') } },
    },
    [`${apiPrefix}/hrms/me/roster`]: {
      get: { tags: ['HR Duty Roster'], summary: 'Employee own published roster', security: sec, responses: { '200': ok('Own roster') } },
    },
    [`${apiPrefix}/hrms/me/roster/today`]: {
      get: { tags: ['HR Duty Roster'], summary: 'Employee duty for today (night-shift aware)', security: sec, responses: { '200': ok('Today duty') } },
    },
    [`${apiPrefix}/hrms/me/shift-swaps`]: {
      post: { tags: ['HR Shift Swaps'], summary: 'Request shift swap', security: sec, responses: { '201': ok('Swap requested') } },
      get: { tags: ['HR Shift Swaps'], summary: 'List my shift swaps', security: sec, responses: { '200': ok('Swap list') } },
    },
    [`${apiPrefix}/hrms/me/shift-swaps/{id}/accept`]: {
      post: { tags: ['HR Shift Swaps'], summary: 'Target employee accepts swap', security: sec, responses: { '200': ok('Swap accepted') } },
    },
    [`${apiPrefix}/hrms/me/shift-swaps/{id}/reject`]: {
      post: { tags: ['HR Shift Swaps'], summary: 'Target employee rejects swap', security: sec, responses: { '200': ok('Swap rejected') } },
    },
    [`${apiPrefix}/hrms/me/shift-swaps/{id}/cancel`]: {
      post: { tags: ['HR Shift Swaps'], summary: 'Requester cancels swap', security: sec, responses: { '200': ok('Swap cancelled') } },
    },
    [`${apiPrefix}/hrms/shift-swaps`]: {
      get: { tags: ['HR Shift Swaps'], summary: 'List shift swap requests for HR approval', security: sec, responses: { '200': ok('Swap requests') } },
    },
    [`${apiPrefix}/hrms/shift-swaps/{id}/approve`]: {
      post: { tags: ['HR Shift Swaps'], summary: 'Atomically approve swap (revalidates conflicts)', security: sec, responses: { '200': ok('Swap approved'), '409': ok('Conflict or double approval') } },
    },
    [`${apiPrefix}/hrms/shift-swaps/{id}/reject`]: {
      post: { tags: ['HR Shift Swaps'], summary: 'Reject shift swap', security: sec, responses: { '200': ok('Swap rejected') } },
    },
    [`${apiPrefix}/hrms/attendance-settings/branches/{branchId}`]: {
      get: { tags: ['HR Attendance Settings'], summary: 'Get resolved branch attendance settings', security: sec, responses: { '200': ok('Settings') } },
      put: { tags: ['HR Attendance Settings'], summary: 'Configure branch attendance settings and office networks', security: sec, responses: { '200': ok('Settings updated') } },
    },
    [`${apiPrefix}/hrms/attendance-locations`]: {
      post: { tags: ['HR Attendance Locations'], summary: 'Create approved office GPS location', security: sec, responses: { '201': ok('Location created') } },
      get: { tags: ['HR Attendance Locations'], summary: 'List office GPS locations', security: sec, responses: { '200': ok('Locations list') } },
    },
    [`${apiPrefix}/hrms/attendance-locations/{id}`]: {
      patch: { tags: ['HR Attendance Locations'], summary: 'Update office GPS location', security: sec, responses: { '200': ok('Location updated') } },
      delete: { tags: ['HR Attendance Locations'], summary: 'Soft delete office GPS location', security: sec, responses: { '200': ok('Location deleted') } },
    },
    [`${apiPrefix}/hrms/attendance-locations/{id}/status`]: {
      patch: { tags: ['HR Attendance Locations'], summary: 'Toggle location active status', security: sec, responses: { '200': ok('Status updated') } },
    },
    [`${apiPrefix}/hrms/me/attendance/check-in`]: {
      post: {
        tags: ['Employee Attendance'],
        summary: 'Employee self-service check-in (JSON or multipart/form-data with optional selfie)',
        description:
          'Resolves employee strictly from authenticated JWT. Rejects employeeId, organizationId, status, or punchTime fields. ' +
          'Example calculation: check-in 09:10, check-out 18:30 => gross 33600s, unpaid break 3600s => net 30000s, extraWorking 1200s (for 8h required).',
        security: sec,
        parameters: [idempHeader],
        requestBody: {
          content: {
            'application/json': {
              example: {
                rosterEntryId: '00000000-0000-0000-0000-000000000001',
                latitude: 23.3441,
                longitude: 85.3096,
                accuracyMeters: 15,
                capturedAt: '2026-12-29T03:30:00.000Z',
              },
            },
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: {
                  rosterEntryId: { type: 'string', format: 'uuid' },
                  latitude: { type: 'number' },
                  longitude: { type: 'number' },
                  accuracyMeters: { type: 'number' },
                  capturedAt: { type: 'string', format: 'date-time' },
                  selfie: { type: 'string', format: 'binary' },
                },
              },
            },
          },
        },
        responses: {
          '201': ok('Checked in successfully'),
          '403': ok('Outside geofence / disallowed IP / no scheduled duty'),
          '409': ok('Duplicate check-in or idempotency payload mismatch'),
          '413': ok('Selfie exceeds size limit'),
          '422': ok('Invalid GPS / MIME / forbidden identity fields'),
        },
      },
    },
    [`${apiPrefix}/hrms/me/attendance/check-out`]: {
      post: { tags: ['Employee Attendance'], summary: 'Employee self-service check-out (night-shift safe)', security: sec, parameters: [idempHeader], responses: { '200': ok('Checked out'), '409': ok('No open session or open break exists') } },
    },
    [`${apiPrefix}/hrms/me/attendance/today`]: { get: { tags: ['Employee Attendance'], summary: 'Today attendance summary', security: sec, responses: { '200': ok('Today attendance') } } },
    [`${apiPrefix}/hrms/me/attendance/live`]: { get: { tags: ['Employee Attendance'], summary: 'Authoritative live working timer state', security: sec, responses: { '200': ok('Live state') } } },
    [`${apiPrefix}/hrms/me/attendance/history`]: { get: { tags: ['Employee Attendance'], summary: 'Own attendance history', security: sec, responses: { '200': ok('History') } } },
    [`${apiPrefix}/hrms/me/attendance/calendar`]: { get: { tags: ['Employee Attendance'], summary: 'Own attendance calendar', security: sec, responses: { '200': ok('Calendar') } } },
    [`${apiPrefix}/hrms/me/attendance/monthly-summary`]: { get: { tags: ['Employee Attendance'], summary: 'Own monthly attendance summary', security: sec, responses: { '200': ok('Monthly summary') } } },
    [`${apiPrefix}/hrms/me/attendance/{attendanceId}`]: { get: { tags: ['Employee Attendance'], summary: 'Own attendance day detail', security: sec, responses: { '200': ok('Detail') } } },
    [`${apiPrefix}/hrms/attendance`]: { get: { tags: ['HR Attendance Management'], summary: 'List scoped attendance records', security: sec, responses: { '200': ok('List') } } },
    [`${apiPrefix}/hrms/attendance/dashboard`]: { get: { tags: ['HR Attendance Management'], summary: 'Aggregated attendance operational dashboard (no GPS/selfies)', security: sec, responses: { '200': ok('Dashboard metrics') } } },
    [`${apiPrefix}/hrms/attendance/live-employees`]: { get: { tags: ['HR Attendance Management'], summary: 'Currently working or on-break employees', security: sec, responses: { '200': ok('Live list') } } },
    [`${apiPrefix}/hrms/attendance/absent-employees`]: { get: { tags: ['HR Attendance Management'], summary: 'Confirmed absent employees', security: sec, responses: { '200': ok('Absent list') } } },
    [`${apiPrefix}/hrms/attendance/late-employees`]: { get: { tags: ['HR Attendance Management'], summary: 'Late arrival employees', security: sec, responses: { '200': ok('Late list') } } },
    [`${apiPrefix}/hrms/attendance/early-exits`]: { get: { tags: ['HR Attendance Management'], summary: 'Early departure employees', security: sec, responses: { '200': ok('Early exits') } } },
    [`${apiPrefix}/hrms/attendance/missed-punches`]: { get: { tags: ['HR Attendance Management'], summary: 'Missed checkout records', security: sec, responses: { '200': ok('Missed punches') } } },
    [`${apiPrefix}/hrms/attendance/calendar`]: { get: { tags: ['HR Attendance Management'], summary: 'HR attendance calendar', security: sec, responses: { '200': ok('Calendar') } } },
    [`${apiPrefix}/hrms/attendance/employees/{employeeId}`]: { get: { tags: ['HR Attendance Management'], summary: 'Employee attendance records', security: sec, responses: { '200': ok('Employee attendance') } } },
    [`${apiPrefix}/hrms/attendance/manual`]: { post: { tags: ['HR Attendance Management'], summary: 'Create manual attendance for missing day (HR_MANUAL_ATTENDANCE WRITE)', security: sec, responses: { '201': ok('Manual attendance created') } } },
    [`${apiPrefix}/hrms/attendance/{attendanceId}`]: { get: { tags: ['HR Attendance Management'], summary: 'Attendance record detail', security: sec, responses: { '200': ok('Detail') } } },
    [`${apiPrefix}/hrms/attendance/{attendanceId}/punches`]: { get: { tags: ['HR Attendance Management'], summary: 'Append-only raw punch log', security: sec, responses: { '200': ok('Punch list') } } },
    [`${apiPrefix}/hrms/attendance/{attendanceId}/close-incomplete`]: { post: { tags: ['HR Attendance Management'], summary: 'Controlled HR closure for incomplete/missed checkout session', security: sec, responses: { '200': ok('Closed') } } },
    [`${apiPrefix}/hrms/attendance/{attendanceId}/evidence`]: { get: { tags: ['HR Attendance Evidence'], summary: 'View decrypted GPS metadata and selfie references (HR_ATTENDANCE_EVIDENCE READ)', security: sec, responses: { '200': ok('Evidence') } } },
    [`${apiPrefix}/hrms/attendance/evidence/{evidenceId}/selfie`]: { get: { tags: ['HR Attendance Evidence'], summary: 'Stream decrypted private selfie image (no public URL)', security: sec, responses: { '200': ok('Selfie WEBP bytes') } } },
    [`${apiPrefix}/hrms/attendance/export`]: { get: { tags: ['HR Attendance Reports'], summary: 'Download CSV or XLSX attendance export (formula-safe, no GPS/selfies)', security: sec, responses: { '200': ok('CSV or XLSX file download') } } },
    [`${apiPrefix}/hrms/break-types`]: {
      post: { tags: ['HR Break Types'], summary: 'Create dynamic break type', security: sec, responses: { '201': ok('Created') } },
      get: { tags: ['HR Break Types'], summary: 'List break types', security: sec, responses: { '200': ok('List') } },
    },
    [`${apiPrefix}/hrms/break-types/{id}`]: {
      get: { tags: ['HR Break Types'], summary: 'Get break type detail', security: sec, responses: { '200': ok('Detail') } },
      patch: { tags: ['HR Break Types'], summary: 'Update break type', security: sec, responses: { '200': ok('Updated') } },
      delete: { tags: ['HR Break Types'], summary: 'Soft delete break type', security: sec, responses: { '200': ok('Deleted') } },
    },
    [`${apiPrefix}/hrms/break-types/{id}/status`]: {
      patch: { tags: ['HR Break Types'], summary: 'Activate or deactivate break type', security: sec, responses: { '200': ok('Status updated') } },
    },
    [`${apiPrefix}/hrms/me/break-types`]: { get: { tags: ['Employee Break Management'], summary: 'List available break types', security: sec, responses: { '200': ok('List') } } },
    [`${apiPrefix}/hrms/me/breaks/start`]: { post: { tags: ['Employee Break Management'], summary: 'Start break', security: sec, parameters: [idempHeader], responses: { '201': ok('Break started'), '409': ok('Simultaneous break or no open session') } } },
    [`${apiPrefix}/hrms/me/breaks/end`]: { post: { tags: ['Employee Break Management'], summary: 'End active break', security: sec, parameters: [idempHeader], responses: { '200': ok('Break ended') } } },
    [`${apiPrefix}/hrms/me/breaks/current`]: { get: { tags: ['Employee Break Management'], summary: 'Get active break', security: sec, responses: { '200': ok('Active break') } } },
    [`${apiPrefix}/hrms/me/breaks/history`]: { get: { tags: ['Employee Break Management'], summary: 'Get break history', security: sec, responses: { '200': ok('History') } } },
    [`${apiPrefix}/hrms/breaks`]: { get: { tags: ['Employee Break Management'], summary: 'HR list all breaks', security: sec, responses: { '200': ok('List') } } },
    [`${apiPrefix}/hrms/breaks/active`]: { get: { tags: ['Employee Break Management'], summary: 'HR list currently active breaks', security: sec, responses: { '200': ok('Active list') } } },
    [`${apiPrefix}/hrms/breaks/excess`]: { get: { tags: ['Employee Break Management'], summary: 'HR list excess breaks', security: sec, responses: { '200': ok('Excess list') } } },
    [`${apiPrefix}/hrms/breaks/employees/{employeeId}`]: { get: { tags: ['Employee Break Management'], summary: 'HR list employee breaks', security: sec, responses: { '200': ok('Employee breaks') } } },
  };
}
