import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import { isValidIsoCalendarDate, normalizeDisplayName } from '../hrms.constants.js';

const departmentNameSchema = z
  .string({ error: 'Department name is required' })
  .transform(normalizeDisplayName)
  .refine((v) => v.length >= 2, 'Department name must be at least 2 characters long')
  .refine((v) => v.length <= 150, 'Department name must not exceed 150 characters');

const descriptionSchema = z
  .string()
  .trim()
  .max(1000, 'Description must not exceed 1000 characters')
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

const effectiveFromSchema = z
  .string()
  .trim()
  .refine(
    (v) => isValidIsoCalendarDate(v, 1950, 2200),
    'effectiveFrom must be a valid YYYY-MM-DD date',
  )
  .optional();

const headAssignmentInputSchema = z
  .object({
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }),
    employeeProfileId: z.uuid({ message: 'employeeProfileId must be a valid UUID' }),
    effectiveFrom: effectiveFromSchema,
  })
  .strict();

export const createDepartmentBodySchema = z
  .object({
    departmentName: departmentNameSchema,
    description: descriptionSchema,
    branchIds: z
      .array(z.uuid({ message: 'Each branchId must be a valid UUID' }), {
        error: 'branchIds must be an array of branch UUIDs',
      })
      .min(1, 'At least one active branch is required')
      .superRefine((ids, ctx) => {
        const seen = new Set<string>();
        ids.forEach((id, idx) => {
          const k = id.toLowerCase();
          if (seen.has(k)) {
            ctx.addIssue({
              code: 'custom',
              path: [idx],
              message: `Duplicate branchId is not allowed: ${id}`,
            });
          } else {
            seen.add(k);
          }
        });
      }),
    heads: z.array(headAssignmentInputSchema).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!data.heads) return;
    const branchSet = new Set(data.branchIds.map((b) => b.toLowerCase()));
    const seenHeadBranch = new Set<string>();
    data.heads.forEach((h, idx) => {
      const k = h.branchId.toLowerCase();
      if (!branchSet.has(k)) {
        ctx.addIssue({
          code: 'custom',
          path: ['heads', idx, 'branchId'],
          message: 'Department Head branchId must be included in branchIds',
        });
      }
      if (seenHeadBranch.has(k)) {
        ctx.addIssue({
          code: 'custom',
          path: ['heads', idx, 'branchId'],
          message: 'Duplicate Department Head assignment for the same branch',
        });
      } else {
        seenHeadBranch.add(k);
      }
    });
  });

export const updateDepartmentBodySchema = z
  .object({
    departmentName: departmentNameSchema.optional(),
    description: descriptionSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.departmentName === undefined && data.description === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one field (departmentName or description) must be provided',
      });
    }
  });

export const updateDepartmentStatusBodySchema = z
  .object({
    isActive: z.boolean({ error: 'isActive must be a boolean' }),
  })
  .strict();

export const assignDepartmentBranchesBodySchema = z
  .object({
    branchIds: z
      .array(z.uuid({ message: 'Each branchId must be a valid UUID' }))
      .min(1, 'At least one branchId is required')
      .superRefine((ids, ctx) => {
        const seen = new Set<string>();
        ids.forEach((id, idx) => {
          const k = id.toLowerCase();
          if (seen.has(k)) {
            ctx.addIssue({
              code: 'custom',
              path: [idx],
              message: `Duplicate branchId is not allowed: ${id}`,
            });
          } else {
            seen.add(k);
          }
        });
      }),
  })
  .strict();

export const setDepartmentHeadBodySchema = z
  .object({
    employeeProfileId: z.uuid({ message: 'employeeProfileId must be a valid UUID' }),
    effectiveFrom: effectiveFromSchema,
  })
  .strict();

export const departmentIdParamsSchema = z
  .object({
    id: z.uuid({ message: 'Department ID must be a valid UUID' }),
  })
  .strict();

export const departmentBranchParamsSchema = z
  .object({
    id: z.uuid({ message: 'Department ID must be a valid UUID' }),
    branchId: z.uuid({ message: 'Branch ID must be a valid UUID' }),
  })
  .strict();

export const listDepartmentsQuerySchema = z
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
    status: z.enum(['all', 'active', 'inactive']).default('all'),
    includeDeleted: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .transform((v) => v === true || v === 'true')
      .default(false),
    sortBy: z
      .enum(['createdAt', 'updatedAt', 'departmentName', 'departmentCode', 'isActive'])
      .default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();

export const listDepartmentEmployeesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }).optional(),
    search: z
      .string()
      .trim()
      .max(150)
      .transform((v) => (v.length === 0 ? undefined : v))
      .optional(),
  })
  .strict();
