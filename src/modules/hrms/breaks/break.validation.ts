import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import { normalizeDisplayName } from '../hrms.constants.js';

export const createBreakTypeBodySchema = z
  .object({
    branchId: z.uuid().nullable().optional(),
    breakName: z
      .string({ error: 'breakName is required' })
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2 && v.length <= 100),
    defaultDurationMinutes: z.number().int().min(1).max(480),
    maximumDurationMinutes: z.number().int().min(1).max(480).nullable().optional(),
    isPaid: z.boolean().default(false),
    requiresReason: z.boolean().default(false),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.maximumDurationMinutes !== null &&
      data.maximumDurationMinutes !== undefined &&
      data.maximumDurationMinutes < data.defaultDurationMinutes
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['maximumDurationMinutes'],
        message: 'maximumDurationMinutes must be >= defaultDurationMinutes',
      });
    }
  });

export const updateBreakTypeBodySchema = z
  .object({
    breakName: z
      .string()
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2 && v.length <= 100)
      .optional(),
    defaultDurationMinutes: z.number().int().min(1).max(480).optional(),
    maximumDurationMinutes: z.number().int().min(1).max(480).nullable().optional(),
    isPaid: z.boolean().optional(),
    requiresReason: z.boolean().optional(),
  })
  .strict();

export const breakTypeStatusBodySchema = z.object({ isActive: z.boolean() }).strict();

export const startBreakBodySchema = z
  .object({
    breakTypeId: z.uuid(),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const endBreakBodySchema = z
  .object({
    breakId: z.uuid().optional(),
  })
  .strict()
  .default({});

export const breakTypeIdParamsSchema = z.object({ id: z.uuid() }).strict();
export const breakEmployeeIdParamsSchema = z.object({ employeeId: z.uuid() }).strict();

export const listBreakTypesQuerySchema = z
  .object({
    branchId: z.uuid().optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();

export const listBreaksQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    branchId: z.uuid().optional(),
    employeeId: z.uuid().optional(),
    isExcess: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();
