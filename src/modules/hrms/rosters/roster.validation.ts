import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import { isValidIsoCalendarDate, normalizeDisplayName } from '../hrms.constants.js';

const isoDateSchema = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .refine((v) => isValidIsoCalendarDate(v, 1950, 2200), `${label} must be YYYY-MM-DD`);

export const dutyTypeSchema = z.enum([
  'REGULAR',
  'WEEKLY_OFF',
  'TEMPORARY',
  'REPLACEMENT',
  'ON_CALL',
]);

export const rosterStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'CANCELLED', 'ARCHIVED']);

export const createRosterBodySchema = z
  .object({
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }),
    rosterName: z
      .string({ error: 'rosterName is required' })
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2 && v.length <= 150),
    periodStart: isoDateSchema('periodStart'),
    periodEnd: isoDateSchema('periodEnd'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.periodEnd < data.periodStart) {
      ctx.addIssue({
        code: 'custom',
        path: ['periodEnd'],
        message: 'periodEnd must be on or after periodStart',
      });
    }
  });

export const updateRosterBodySchema = z
  .object({
    rosterName: z
      .string()
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2 && v.length <= 150)
      .optional(),
    periodStart: isoDateSchema('periodStart').optional(),
    periodEnd: isoDateSchema('periodEnd').optional(),
  })
  .strict();

export const createRosterEntryBodySchema = z
  .object({
    employeeProfileId: z.uuid(),
    departmentId: z.uuid().nullable().optional(),
    shiftId: z.uuid().nullable().optional(),
    dutyDate: isoDateSchema('dutyDate'),
    dutyType: dutyTypeSchema.default('REGULAR'),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.dutyType !== 'WEEKLY_OFF' && !data.shiftId) {
      ctx.addIssue({
        code: 'custom',
        path: ['shiftId'],
        message: 'shiftId is required for non-WEEKLY_OFF duty assignments',
      });
    }
  });

export const bulkRosterEntriesBodySchema = z
  .object({
    entries: z.array(createRosterEntryBodySchema).min(1).max(500).optional(),
    // Bulk convenience: assign multiple employees or a rotation pattern over a date range
    employeeProfileIds: z.array(z.uuid()).min(1).max(200).optional(),
    departmentId: z.uuid().optional(),
    shiftId: z.uuid().optional(),
    rotationPatternId: z.uuid().optional(),
    startDate: isoDateSchema('startDate').optional(),
    endDate: isoDateSchema('endDate').optional(),
    dutyType: dutyTypeSchema.default('REGULAR'),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasExplicit = Boolean(data.entries && data.entries.length > 0);
    const hasRange = Boolean(
      data.employeeProfileIds && data.startDate && data.endDate && (data.shiftId || data.rotationPatternId || data.dutyType === 'WEEKLY_OFF'),
    );
    if (!hasExplicit && !hasRange) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message:
          'Provide either explicit entries[] or (employeeProfileIds, startDate, endDate, shiftId/rotationPatternId)',
      });
    }
    if (data.startDate && data.endDate && data.endDate < data.startDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'endDate must be on or after startDate',
      });
    }
  });

export const updateRosterEntryBodySchema = z
  .object({
    shiftId: z.uuid().nullable().optional(),
    dutyType: dutyTypeSchema.optional(),
    departmentId: z.uuid().nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const cancelRosterBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const replaceRosterEntryBodySchema = z
  .object({
    newEmployeeProfileId: z.uuid(),
    reason: z.string().trim().min(3).max(500),
    shiftId: z.uuid().optional(),
  })
  .strict();

export const createShiftSwapBodySchema = z
  .object({
    requesterEntryId: z.uuid(),
    targetEmployeeId: z.uuid(),
    targetEntryId: z.uuid(),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const swapNoteBodySchema = z
  .object({
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .default({});

export const rosterIdParamsSchema = z.object({ id: z.uuid() }).strict();
export const rosterEntryParamsSchema = z.object({ id: z.uuid(), entryId: z.uuid() }).strict();
export const swapIdParamsSchema = z.object({ id: z.uuid() }).strict();

export const listRostersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    branchId: z.uuid().optional(),
    status: rosterStatusSchema.optional(),
    startDate: isoDateSchema('startDate').optional(),
    endDate: isoDateSchema('endDate').optional(),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

export const rosterCalendarQuerySchema = z
  .object({
    startDate: isoDateSchema('startDate'),
    endDate: isoDateSchema('endDate'),
    branchId: z.uuid().optional(),
    departmentId: z.uuid().optional(),
    employeeId: z.uuid().optional(),
    shiftId: z.uuid().optional(),
    status: rosterStatusSchema.optional(),
  })
  .strict();

export const myRosterQuerySchema = z
  .object({
    startDate: isoDateSchema('startDate').optional(),
    endDate: isoDateSchema('endDate').optional(),
  })
  .strict();

export const listShiftSwapsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    branchId: z.uuid().optional(),
    status: z
      .enum([
        'PENDING_EMPLOYEE_RESPONSE',
        'PENDING_APPROVAL',
        'APPROVED',
        'REJECTED',
        'CANCELLED',
        'EXPIRED',
      ])
      .optional(),
    employeeId: z.uuid().optional(),
  })
  .strict();
