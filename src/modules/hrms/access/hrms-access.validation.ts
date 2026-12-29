import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import { ALL_HRMS_CAPABILITIES } from '../hrms.constants.js';

export const hrmsCapabilitySchema = z.enum(
  ALL_HRMS_CAPABILITIES as unknown as [
    'HR_EMPLOYEE_DIRECTORY',
    'HR_EMPLOYEE_ASSIGNMENTS',
    'HR_DEPARTMENTS',
    'HR_DESIGNATIONS',
    'HR_POLICIES',
    'HR_EMPLOYEE_PROFILE',
    'HR_EMPLOYEE_DOCUMENTS',
    'HR_DOCUMENT_CATEGORIES',
    'HR_DOCUMENT_VERIFICATION',
    'HR_SENSITIVE_DOCUMENTS',
    'HR_EMPLOYEE_ID_CARDS',
    'HR_ONBOARDING',
    'HR_ONBOARDING_APPROVAL',
    'HR_LETTER_MANAGEMENT',
    'HR_ID_CARD_SETTINGS',
  ],
  { error: 'Invalid HRMS capability identifier' },
);

export const configureHrmsBodySchema = z
  .object({
    erpModuleId: z.uuid({ message: 'erpModuleId must be a valid UUID' }),
    confirmRebind: z.boolean().optional(),
  })
  .strict();

export const hrmsUserIdParamsSchema = z
  .object({
    userId: z.uuid({ message: 'userId must be a valid UUID' }),
  })
  .strict();

export const hrmsUserBranchParamsSchema = z
  .object({
    userId: z.uuid({ message: 'userId must be a valid UUID' }),
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }),
  })
  .strict();

export const hrmsEmployeeIdParamsSchema = z
  .object({
    employeeId: z.uuid({ message: 'employeeId must be a valid UUID' }),
  })
  .strict();

const permissionItemSchema = z
  .object({
    capability: hrmsCapabilitySchema,
    canRead: z.boolean({ error: 'canRead must be a boolean' }),
    canWrite: z.boolean({ error: 'canWrite must be a boolean' }),
    isExplicitDeny: z.boolean().optional(),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.canWrite && !item.canRead) {
      ctx.addIssue({
        code: 'custom',
        path: ['canRead'],
        message: 'canWrite requires canRead to be true',
      });
    }
    if (item.isExplicitDeny && (item.canRead || item.canWrite)) {
      ctx.addIssue({
        code: 'custom',
        path: ['isExplicitDeny'],
        message: 'isExplicitDeny cannot be true when canRead or canWrite is true',
      });
    }
  });

export const replaceUserHrmsAccessBodySchema = z
  .object({
    branches: z
      .array(
        z
          .object({
            branchId: z.uuid({ message: 'branchId must be a valid UUID' }),
            permissions: z
              .array(permissionItemSchema, { error: 'permissions must be an array' })
              .superRefine((perms, ctx) => {
                const seen = new Set<string>();
                perms.forEach((p, idx) => {
                  if (seen.has(p.capability)) {
                    ctx.addIssue({
                      code: 'custom',
                      path: [idx, 'capability'],
                      message: `Duplicate capability entry: ${p.capability}`,
                    });
                  } else {
                    seen.add(p.capability);
                  }
                });
              }),
          })
          .strict(),
        { error: 'branches must be an array' },
      )
      .superRefine((branches, ctx) => {
        const seen = new Set<string>();
        branches.forEach((b, idx) => {
          const key = b.branchId.toLowerCase();
          if (seen.has(key)) {
            ctx.addIssue({
              code: 'custom',
              path: [idx, 'branchId'],
              message: `Duplicate branchId entry: ${b.branchId}`,
            });
          } else {
            seen.add(key);
          }
        });
      }),
  })
  .strict();

const booleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((v) => v === true || v === 'true')
  .default(false);

export const listHrEmployeesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    search: z
      .string()
      .trim()
      .max(150)
      .transform((v) => (v.length === 0 ? undefined : v))
      .optional(),
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }).optional(),
    departmentId: z.uuid({ message: 'departmentId must be a valid UUID' }).optional(),
    designationId: z.uuid({ message: 'designationId must be a valid UUID' }).optional(),
    moduleId: z.uuid({ message: 'moduleId must be a valid UUID' }).optional(),
    employmentStatus: z.enum(['all', 'active', 'inactive']).default('all'),
    unassigned: booleanQuerySchema,
    awaitingDepartmentAssignment: booleanQuerySchema,
    sortBy: z
      .enum(['createdAt', 'updatedAt', 'fullName', 'employeeCode', 'joiningDate', 'isActive'])
      .default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();
