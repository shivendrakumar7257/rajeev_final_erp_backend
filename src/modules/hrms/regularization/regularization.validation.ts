import { z } from 'zod';
import { isValidIsoCalendarDate, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDateSchema = z.string().refine((v) => isValidIsoCalendarDate(v), 'Must be a valid YYYY-MM-DD date');
const isoDateTimeSchema = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Must be a valid ISO datetime');

export const correctionTypeSchema = z.enum([
  'MISSED_CHECKIN',
  'MISSED_CHECKOUT',
  'INCORRECT_CHECKIN',
  'INCORRECT_CHECKOUT',
  'MISSING_ATTENDANCE',
  'MISSING_BREAK',
  'INCORRECT_BREAK_TIMING',
  'OFFICIAL_OUTSIDE_DUTY',
  'TECHNICAL_ISSUE',
]);

export const regularizationItemInputSchema = z.object({
  itemType: z.enum(['SESSION', 'BREAK']),
  targetSessionId: uuidSchema.nullable().optional(),
  targetBreakId: uuidSchema.nullable().optional(),
  targetRosterSegId: uuidSchema.nullable().optional(),
  breakTypeId: uuidSchema.nullable().optional(),
  requestedStartAt: isoDateTimeSchema,
  requestedEndAt: isoDateTimeSchema,
  isPaidBreak: z.boolean().nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const createRegularizationBodySchema = z.object({
  branchId: uuidSchema.optional(),
  attendanceDayId: uuidSchema.nullable().optional(),
  attendanceSessionId: uuidSchema.nullable().optional(),
  rosterEntryId: uuidSchema.nullable().optional(),
  dutyDate: isoDateSchema,
  correctionType: correctionTypeSchema,
  requestedCheckInAt: isoDateTimeSchema.nullable().optional(),
  requestedCheckOutAt: isoDateTimeSchema.nullable().optional(),
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(1500),
  exceptionReason: z.string().trim().max(1000).nullable().optional(),
  items: z.array(regularizationItemInputSchema).max(10).optional(),
  submitImmediately: z.coerce.boolean().optional().default(false),
});

export const updateRegularizationBodySchema = z.object({
  requestedCheckInAt: isoDateTimeSchema.nullable().optional(),
  requestedCheckOutAt: isoDateTimeSchema.nullable().optional(),
  reason: z.string().trim().min(5).max(1500).optional(),
  exceptionReason: z.string().trim().max(1000).nullable().optional(),
  items: z.array(regularizationItemInputSchema).max(10).optional(),
});

export const regularizationIdParamsSchema = z.object({ id: uuidSchema });
export const regularizationAttachmentParamsSchema = z.object({ id: uuidSchema, attachmentId: uuidSchema });
export const attendanceIdParamsSchema = z.object({ attendanceId: uuidSchema });

export const listRegularizationsQuerySchema = z.object({
  branchId: uuidSchema.optional(),
  employeeProfileId: uuidSchema.optional(),
  status: z.string().optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
