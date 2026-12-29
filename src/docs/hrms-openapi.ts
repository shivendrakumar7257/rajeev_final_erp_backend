export function buildHrmsOpenApiTags() {
  return [
    {
      name: 'HRMS Configuration',
      description: 'Explicit organization-scoped binding between a dynamic ERP module and HRMS (Super Admin only for binding)',
    },
    {
      name: 'HRMS Access Management',
      description: 'Granular Phase 7 HRMS capability grants, explicit denies, revocations, and effective access introspection',
    },
    {
      name: 'HR Employee Directory',
      description: 'Centralized cross-module HR employee directory with branch-scoped authorization and sensitive field redaction',
    },
    {
      name: 'HR Departments',
      description: 'Dynamic department CRUD, branch associations, Department Head assignment with history, soft delete/restore, and shared-department protection',
    },
    {
      name: 'HR Designations',
      description: 'Dynamic department-scoped designation CRUD, status control, soft delete/restore, and employee listings',
    },
    {
      name: 'HR Employee Assignments',
      description: 'Normalized employee branch/department/designation assignments with effective dating and history',
    },
    {
      name: 'HR Policies',
      description: 'Versioned organization default and branch override HR policies with draft/publish workflow and effective policy resolution',
    },
  ];
}

export function buildHrmsOpenApiPaths(apiPrefix: string) {
  const bearer = [{ bearerAuth: [] }];
  const ok = (description: string) => ({
    description,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties: {
            success: { type: 'boolean', enum: [true] },
            message: { type: 'string' },
            data: { type: 'object' },
            requestId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
  });
  const errRef = (description: string) => ({
    description,
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
      },
    },
  });
  const commonErrors = {
    '401': errRef('Unauthorized — missing or invalid access token'),
    '403': errRef('Forbidden — insufficient role or HRMS capability permission'),
    '409': errRef('Conflict — HRMS_NOT_CONFIGURED or domain state conflict'),
    '422': errRef('Validation failed'),
  };
  const uuidParam = (name: string) => ({
    in: 'path',
    name,
    required: true,
    schema: { type: 'string', format: 'uuid' },
  });
  const paginationParams = [
    { in: 'query', name: 'page', schema: { type: 'integer', default: 1, minimum: 1 } },
    { in: 'query', name: 'limit', schema: { type: 'integer', default: 20, minimum: 1, maximum: 100 } },
    { in: 'query', name: 'search', schema: { type: 'string' } },
  ];

  return {
    [`${apiPrefix}/hrms/configuration`]: {
      post: {
        tags: ['HRMS Configuration'],
        summary: 'Bind an existing dynamic ERP module to HRMS (Super Admin only)',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['erpModuleId'],
                properties: {
                  erpModuleId: { type: 'string', format: 'uuid' },
                  confirmRebind: { type: 'boolean', description: 'Required to rebind when no active grants or module assignments exist' },
                },
              },
              example: { erpModuleId: '00000000-0000-4000-8000-000000000001' },
            },
          },
        },
        responses: { '200': ok('HRMS configuration updated'), '201': ok('HRMS module configured'), ...commonErrors },
      },
      get: {
        tags: ['HRMS Configuration'],
        summary: 'Get current organization HRMS module binding configuration',
        security: bearer,
        responses: { '200': ok('HRMS configuration fetched'), '401': commonErrors['401'] },
      },
    },
    [`${apiPrefix}/hrms/my-access`]: {
      get: {
        tags: ['HRMS Access Management'],
        summary: 'Return effective HRMS permissions for the authenticated user',
        security: bearer,
        responses: { '200': ok('Effective HRMS access fetched'), '401': commonErrors['401'] },
      },
    },
    [`${apiPrefix}/hrms/access/users/{userId}`]: {
      get: {
        tags: ['HRMS Access Management'],
        summary: 'Get HRMS parent access, explicit overrides, and effective capabilities for a user (Super Admin only)',
        security: bearer,
        parameters: [uuidParam('userId')],
        responses: { '200': ok('User HRMS access fetched'), ...commonErrors },
      },
      put: {
        tags: ['HRMS Access Management'],
        summary: 'Transactionally replace HRMS capability grants/overrides for a user (Super Admin only)',
        security: bearer,
        parameters: [uuidParam('userId')],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                branches: [
                  {
                    branchId: '00000000-0000-4000-8000-000000000002',
                    permissions: [
                      { capability: 'HR_EMPLOYEE_DIRECTORY', canRead: true, canWrite: false },
                      { capability: 'HR_DEPARTMENTS', canRead: true, canWrite: true },
                      { capability: 'HR_POLICIES', canRead: false, canWrite: false, isExplicitDeny: true },
                    ],
                  },
                ],
              },
            },
          },
        },
        responses: { '200': ok('User HRMS permissions updated'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/access/users/{userId}/branches/{branchId}`]: {
      delete: {
        tags: ['HRMS Access Management'],
        summary: 'Revoke HRMS branch access without restoring broader inherited Admin permissions (Super Admin only)',
        security: bearer,
        parameters: [uuidParam('userId'), uuidParam('branchId')],
        responses: { '200': ok('User HRMS branch access revoked'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/employees`]: {
      get: {
        tags: ['HR Employee Directory'],
        summary: 'Centralized cross-module HR employee directory (deduplicated, confidential fields redacted)',
        security: bearer,
        parameters: [
          ...paginationParams,
          { in: 'query', name: 'branchId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'departmentId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'designationId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'moduleId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'employmentStatus', schema: { type: 'string', enum: ['all', 'active', 'inactive'] } },
          { in: 'query', name: 'unassigned', schema: { type: 'boolean', description: 'Super Admin only filter for employees with no active branch assignment' } },
          { in: 'query', name: 'awaitingDepartmentAssignment', schema: { type: 'boolean' } },
        ],
        responses: { '200': ok('HR employee directory fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}`]: {
      get: {
        tags: ['HR Employee Directory'],
        summary: 'Get permitted HR directory details for a single employee',
        security: bearer,
        parameters: [uuidParam('employeeId')],
        responses: { '200': ok('HR employee details fetched'), '404': errRef('Employee not found'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/departments`]: {
      post: {
        tags: ['HR Departments'],
        summary: 'Create a dynamic department across one or more authorized active branches',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                departmentName: 'Clinical Operations',
                description: 'Branch-level clinical team',
                branchIds: ['00000000-0000-4000-8000-000000000002'],
              },
            },
          },
        },
        responses: { '201': ok('Department created'), ...commonErrors },
      },
      get: {
        tags: ['HR Departments'],
        summary: 'List authorized departments with branch/employee counts and head details',
        security: bearer,
        parameters: [
          ...paginationParams,
          { in: 'query', name: 'branchId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'status', schema: { type: 'string', enum: ['all', 'active', 'inactive'] } },
          { in: 'query', name: 'includeDeleted', schema: { type: 'boolean' } },
        ],
        responses: { '200': ok('Departments fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/departments/{id}`]: {
      get: {
        tags: ['HR Departments'],
        summary: 'Get department details with authorized branch associations and head history',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Department fetched'), '404': errRef('Not found'), ...commonErrors },
      },
      patch: {
        tags: ['HR Departments'],
        summary: 'Update department name or description (protected for shared departments)',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Department updated'), ...commonErrors },
      },
      delete: {
        tags: ['HR Departments'],
        summary: 'Soft-delete a department (blocked when active dependencies exist)',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Department deleted'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/departments/{id}/status`]: {
      patch: {
        tags: ['HR Departments'],
        summary: 'Activate or deactivate a department',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Department status updated'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/departments/{id}/restore`]: {
      patch: {
        tags: ['HR Departments'],
        summary: 'Restore a soft-deleted department',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Department restored'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/departments/{id}/branches`]: {
      post: {
        tags: ['HR Departments'],
        summary: 'Assign additional authorized branches to a department',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Branches assigned'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/departments/{id}/branches/{branchId}`]: {
      delete: {
        tags: ['HR Departments'],
        summary: 'Remove a branch from a department (blocked if active employees exist in that branch)',
        security: bearer,
        parameters: [uuidParam('id'), uuidParam('branchId')],
        responses: { '200': ok('Branch removed from department'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/departments/{id}/branches/{branchId}/head`]: {
      put: {
        tags: ['HR Departments'],
        summary: 'Assign or replace a branch-specific Department Head (preserves history, grants no ERP module privileges)',
        security: bearer,
        parameters: [uuidParam('id'), uuidParam('branchId')],
        responses: { '200': ok('Department Head assigned'), ...commonErrors },
      },
      delete: {
        tags: ['HR Departments'],
        summary: 'Remove the active branch-specific Department Head (preserves history)',
        security: bearer,
        parameters: [uuidParam('id'), uuidParam('branchId')],
        responses: { '200': ok('Department Head removed'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/departments/{id}/employees`]: {
      get: {
        tags: ['HR Departments'],
        summary: 'List authorized employees currently assigned to a department',
        security: bearer,
        parameters: [uuidParam('id'), ...paginationParams],
        responses: { '200': ok('Department employees fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/designations`]: {
      post: {
        tags: ['HR Designations'],
        summary: 'Create a dynamic designation belonging to an active department',
        security: bearer,
        responses: { '201': ok('Designation created'), ...commonErrors },
      },
      get: {
        tags: ['HR Designations'],
        summary: 'List authorized designations with employee counts',
        security: bearer,
        parameters: [
          ...paginationParams,
          { in: 'query', name: 'departmentId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'branchId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'status', schema: { type: 'string', enum: ['all', 'active', 'inactive'] } },
        ],
        responses: { '200': ok('Designations fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/designations/{id}`]: {
      get: {
        tags: ['HR Designations'],
        summary: 'Get designation details',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Designation fetched'), '404': errRef('Not found'), ...commonErrors },
      },
      patch: {
        tags: ['HR Designations'],
        summary: 'Update designation name or description',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Designation updated'), ...commonErrors },
      },
      delete: {
        tags: ['HR Designations'],
        summary: 'Soft-delete a designation (blocked when active employee assignments exist)',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Designation deleted'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/designations/{id}/status`]: {
      patch: {
        tags: ['HR Designations'],
        summary: 'Activate or deactivate a designation',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Designation status updated'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/designations/{id}/restore`]: {
      patch: {
        tags: ['HR Designations'],
        summary: 'Restore a soft-deleted designation',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('Designation restored'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/designations/{id}/employees`]: {
      get: {
        tags: ['HR Designations'],
        summary: 'List authorized employees currently holding a designation',
        security: bearer,
        parameters: [uuidParam('id'), ...paginationParams],
        responses: { '200': ok('Designation employees fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/department-assignments`]: {
      post: {
        tags: ['HR Employee Assignments'],
        summary: 'Create a normalized department and designation assignment for an employee',
        security: bearer,
        parameters: [uuidParam('employeeId')],
        responses: { '201': ok('Employee department assignment created'), ...commonErrors },
      },
      get: {
        tags: ['HR Employee Assignments'],
        summary: 'List department and designation assignments (with optional history) for an employee',
        security: bearer,
        parameters: [
          uuidParam('employeeId'),
          { in: 'query', name: 'includeHistory', schema: { type: 'boolean', default: true } },
        ],
        responses: { '200': ok('Employee department assignments fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/department-assignments/{assignmentId}`]: {
      patch: {
        tags: ['HR Employee Assignments'],
        summary: 'Update an employee department assignment',
        security: bearer,
        parameters: [uuidParam('employeeId'), uuidParam('assignmentId')],
        responses: { '200': ok('Employee department assignment updated'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/employees/{employeeId}/department-assignments/{assignmentId}/end`]: {
      post: {
        tags: ['HR Employee Assignments'],
        summary: 'End an active employee department assignment while preserving history',
        security: bearer,
        parameters: [uuidParam('employeeId'), uuidParam('assignmentId')],
        responses: { '200': ok('Employee department assignment ended'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/policies/effective`]: {
      get: {
        tags: ['HR Policies'],
        summary: 'Resolve effective HR policy (organization default merged with branch override) for a date and optional branch',
        security: bearer,
        parameters: [
          { in: 'query', name: 'branchId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'date', schema: { type: 'string', format: 'date' } },
        ],
        responses: { '200': ok('Effective HR policy resolved'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/policies`]: {
      post: {
        tags: ['HR Policies'],
        summary: 'Create a draft organization or branch HR policy with initial version v1',
        security: bearer,
        responses: { '201': ok('HR policy draft created'), ...commonErrors },
      },
      get: {
        tags: ['HR Policies'],
        summary: 'List authorized HR policies',
        security: bearer,
        parameters: [
          ...paginationParams,
          { in: 'query', name: 'policyScope', schema: { type: 'string', enum: ['ORGANIZATION', 'BRANCH'] } },
          { in: 'query', name: 'branchId', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'status', schema: { type: 'string', enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'] } },
        ],
        responses: { '200': ok('HR policies fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/policies/{id}`]: {
      get: {
        tags: ['HR Policies'],
        summary: 'Get HR policy details and current version',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('HR policy fetched'), ...commonErrors },
      },
      patch: {
        tags: ['HR Policies'],
        summary: 'Update policy metadata or editable DRAFT version settings (published versions are immutable)',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('HR policy updated'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/policies/{id}/versions`]: {
      post: {
        tags: ['HR Policies'],
        summary: 'Create a new DRAFT policy version (transaction-safe version numbering)',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '201': ok('HR policy version created'), ...commonErrors },
      },
      get: {
        tags: ['HR Policies'],
        summary: 'List full version history for an HR policy',
        security: bearer,
        parameters: [uuidParam('id')],
        responses: { '200': ok('HR policy versions fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/policies/{id}/versions/{versionId}`]: {
      get: {
        tags: ['HR Policies'],
        summary: 'Get a specific HR policy version',
        security: bearer,
        parameters: [uuidParam('id'), uuidParam('versionId')],
        responses: { '200': ok('HR policy version fetched'), ...commonErrors },
      },
    },
    [`${apiPrefix}/hrms/policies/{id}/versions/{versionId}/publish`]: {
      post: {
        tags: ['HR Policies'],
        summary: 'Publish immediately or schedule an HR policy version (validates complete merged effective config & prevents overlap)',
        security: bearer,
        parameters: [uuidParam('id'), uuidParam('versionId')],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  closePrevious: { type: 'boolean', default: false },
                },
              },
            },
          },
        },
        responses: { '200': ok('HR policy version published'), ...commonErrors },
      },
    },
  };
}
