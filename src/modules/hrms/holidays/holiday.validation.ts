import { z } from 'zod';
import { isValidIsoCalendarDate, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDateSchema = z.string().refine((v) => isValidIsoCalendarDate(v), 'Must be a valid YYYY-MM-DD date');
const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:MM format');

export const holidayTypeSchema = z.enum([
  'PUBLIC_HOLIDAY',
  'FESTIVAL',
  'OPTIONAL',
  'RESTRICTED',
  'EMERGENCY_CLOSURE',
  'HALF_DAY',
]);

const booleanQuerySchema = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true');

export const createHolidayCalendarBodySchema = z.object({
  calendarName: z.string().trim().min(2).max(150),
  year: z.number().int().min(2000).max(2200),
  description: z.string().trim().max(1000).nullable().optional(),
  maxOptionalHolidays: z.number().int().min(0).max(365).default(0),
  optionalDeadline: isoDateSchema.nullable().optional(),
});

export const updateHolidayCalendarBodySchema = z
  .object({
    calendarName: z.string().trim().min(2).max(150).optional(),
    year: z.number().int().min(2000).max(2200).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    maxOptionalHolidays: z.number().int().min(0).max(365).optional(),
    optionalDeadline: isoDateSchema.nullable().optional(),
    isActive: z.boolean().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) =>
      data.calendarName !== undefined ||
      data.year !== undefined ||
      data.description !== undefined ||
      data.maxOptionalHolidays !== undefined ||
      data.optionalDeadline !== undefined ||
      data.isActive !== undefined,
    { message: 'At least one updatable field must be provided' },
  );

export const archiveHolidayCalendarBodySchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const listHolidayCalendarsQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2200).optional(),
  isActive: booleanQuerySchema.optional(),
  includeInactive: booleanQuerySchema.optional(),
});

export const optionalHolidaysQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2200).optional(),
  calendarId: uuidSchema.optional(),
});

export const createHolidayBodySchema = z.object({
  calendarId: uuidSchema,
  holidayName: z.string().trim().min(2).max(150),
  holidayType: holidayTypeSchema,
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  startTime: hhmmSchema.nullable().optional(),
  endTime: hhmmSchema.nullable().optional(),
  applicableState: z.string().trim().max(100).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  isOrgWide: z.boolean().default(true),
  branchIds: z.array(uuidSchema).default([]),
  isPaid: z.boolean().default(true),
  isOptional: z.boolean().default(false),
  dutyAllowed: z.boolean().default(false),
  compensatoryOffEligible: z.boolean().default(false),
  overtimeEligible: z.boolean().default(false),
});

export const updateHolidayBodySchema = z.object({
  holidayName: z.string().trim().min(2).max(150).optional(),
  startDate: isoDateSchema.optional(),
  endDate: isoDateSchema.optional(),
  startTime: hhmmSchema.nullable().optional(),
  endTime: hhmmSchema.nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  isPaid: z.boolean().optional(),
  dutyAllowed: z.boolean().optional(),
  compensatoryOffEligible: z.boolean().optional(),
  overtimeEligible: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export const cancelHolidayBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const createHolidayDutyBodySchema = z.object({
  employeeProfileId: uuidSchema,
  branchId: uuidSchema,
  rosterEntryId: uuidSchema.nullable().optional(),
  dutyDate: isoDateSchema,
  dutyRole: z.string().trim().max(100).nullable().optional(),
  overtimeEligible: z.boolean().default(false),
  compensatoryOffEligible: z.boolean().default(false),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const confirmHolidayImportBodySchema = z.object({
  batchId: uuidSchema,
});

export const holidayIdParamsSchema = z.object({ id: uuidSchema });
