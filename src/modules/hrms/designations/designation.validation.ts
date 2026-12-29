import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import { normalizeDisplayName } from '../hrms.constants.js';

const designationNameSchema = z
  .string({ error: 'Designation name is required' })
  .transform(normalizeDisplayName)
  .refine((v) => v.length >= 2, 'Designation name must be at least 2 characters long')
  .refine((v) => v.length <= 150, 'Designation name must not exceed 150 characters');

const descriptionSchema = z
  .string()
  .trim()
  .max(1000, 'Description must not exceed 1000 characters')
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

export const createDesignationBodySchema = z
  .object({
    designationName: designationNameSchema,
    departmentId: z.uuid({ message: 'departmentId must be a valid UUID' }),
    description: descriptionSchema,
  })
  .strict();

export const updateDesignationBodySchema = z
  .object({
    designationName: designationNameSchema.optional(),
    description: descriptionSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.designationName === undefined && data.description === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'At least one field (designationName or description) must be provided',
      });
    }
  });

export const updateDesignationStatusBodySchema = z
  .object({
    isActive: z.boolean({ error: 'isActive must be a boolean' }),
  })
  .strict();

export const designationIdParamsSchema = z
  .object({
    id: z.uuid({ message: 'Designation ID must be a valid UUID' }),
  })
  .strict();

export const listDesignationsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    departmentId: z.uuid({ message: 'departmentId must be a valid UUID' }).optional(),
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }).optional(),
    search: z
      .string()
      .trim()
      .max(150)
      .transform((v) => (v.length === 0 ? undefined : v))
      .optional(),
    status: z.enum(['all', 'active', 'inactive']).default('all'),
    includeDeleted: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .transform((v) => v === true || v === 'true')
      .default(false),
    sortBy: z
      .enum(['createdAt', 'updatedAt', 'designationName', 'designationCode', 'isActive'])
      .default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();

export const listDesignationEmployeesQuerySchema = z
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
