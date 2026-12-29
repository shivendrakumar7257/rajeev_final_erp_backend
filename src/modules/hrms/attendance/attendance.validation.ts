import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import { isValidIsoCalendarDate, normalizeDisplayName } from '../hrms.constants.js';
import { isValidCidrOrIp } from './geo-network.utils.js';

const isoDateSchema = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .refine((v) => isValidIsoCalendarDate(v, 1950, 2200), `${label} must be YYYY-MM-DD`);

const finiteCoercedNumber = (label: string) =>
  z
    .union([z.number(), z.string()])
    .transform((v, ctx) => {
      if (typeof v === 'string' && v.trim() === '') {
        ctx.addIssue({ code: 'custom', message: `${label} must be a finite number` });
        return z.NEVER;
      }
      const n = typeof v === 'number' ? v : Number(v.trim());
      if (!Number.isFinite(n)) {
        ctx.addIssue({ code: 'custom', message: `${label} must be a finite number` });
        return z.NEVER;
      }
      return n;
    });

export const updateBranchAttendanceSettingsBodySchema = z
  .object({
    attendanceEnabled: z.boolean().optional(),
    networkValidationMode: z
      .enum(['NONE', 'GPS_ONLY', 'IP_ONLY', 'GPS_AND_IP', 'GPS_OR_IP'])
      .optional(),
    gpsRequired: z.boolean().nullable().optional(),
    geofenceRequired: z.boolean().nullable().optional(),
    maxLocationAccuracyMeters: z.number().int().min(1).max(10000).optional(),
    locationMaxAgeSeconds: z.number().int().min(10).max(3600).optional(),
    selfieRequiredAtCheckIn: z.boolean().nullable().optional(),
    selfieRequiredAtCheckOut: z.boolean().nullable().optional(),
    officeIpRestrictionEnabled: z.boolean().optional(),
    unscheduledAttendancePolicy: z.enum(['DISALLOW', 'ALLOW_FOR_REVIEW']).optional(),
    earlyCheckInWindowMinutes: z.number().int().min(0).max(720).optional(),
    maximumLateCheckInMinutes: z.number().int().min(0).max(1440).optional(),
    maxOpenDurationMinutes: z.number().int().min(60).max(2880).optional(),
    missedCheckoutPolicy: z
      .enum(['MARK_MISSED_FOR_REVIEW', 'CLOSE_WITH_ACTUAL_ONLY'])
      .optional(),
    requireEndBreakBeforeCheckout: z.boolean().optional(),
    maxBreaksPerShift: z.number().int().min(1).max(50).nullable().optional(),
    maxDailyBreakMinutes: z.number().int().min(1).max(720).nullable().optional(),
    evidenceRetentionDays: z.number().int().min(1).max(3650).nullable().optional(),
    officeNetworks: z
      .array(
        z
          .object({
            label: z.string().transform(normalizeDisplayName).refine((v) => v.length >= 2 && v.length <= 100),
            cidrOrIp: z
              .string()
              .trim()
              .refine((v) => isValidCidrOrIp(v), 'Invalid IPv4, IPv6, or CIDR range'),
            isActive: z.boolean().default(true),
          })
          .strict(),
      )
      .max(100)
      .optional(),
  })
  .strict();

export const createAttendanceLocationBodySchema = z
  .object({
    branchId: z.uuid(),
    locationName: z
      .string({ error: 'locationName is required' })
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2 && v.length <= 120),
    latitude: z
      .number({ error: 'latitude is required' })
      .refine((v) => Number.isFinite(v) && v >= -90 && v <= 90, 'latitude must be between -90 and 90'),
    longitude: z
      .number({ error: 'longitude is required' })
      .refine((v) => Number.isFinite(v) && v >= -180 && v <= 180, 'longitude must be between -180 and 180'),
    allowedRadiusMeters: z.number().int().min(1).max(100000),
  })
  .strict();

export const updateAttendanceLocationBodySchema = z
  .object({
    locationName: z
      .string()
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2 && v.length <= 120)
      .optional(),
    latitude: z
      .number()
      .refine((v) => Number.isFinite(v) && v >= -90 && v <= 90, 'latitude must be between -90 and 90')
      .optional(),
    longitude: z
      .number()
      .refine((v) => Number.isFinite(v) && v >= -180 && v <= 180, 'longitude must be between -180 and 180')
      .optional(),
    allowedRadiusMeters: z.number().int().min(1).max(100000).optional(),
  })
  .strict();

export const updateStatusBodySchema = z.object({ isActive: z.boolean() }).strict();

// Self-service punch schemas STRICTLY forbid client-provided employeeId, organizationId, status, or punchTime!
export const checkInBodySchema = z
  .object({
    rosterEntryId: z.uuid().optional(),
    branchId: z.uuid().optional(),
    latitude: finiteCoercedNumber('latitude')
      .refine((v) => v >= -90 && v <= 90, 'latitude must be between -90 and 90')
      .optional(),
    longitude: finiteCoercedNumber('longitude')
      .refine((v) => v >= -180 && v <= 180, 'longitude must be between -180 and 180')
      .optional(),
    accuracyMeters: finiteCoercedNumber('accuracyMeters')
      .refine((v) => v >= 0 && v <= 100000, 'accuracyMeters must be non-negative')
      .optional(),
    capturedAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), 'capturedAt must be a valid ISO-8601 timestamp')
      .optional(),
    source: z.enum(['WEB', 'MOBILE']).default('WEB'),
  })
  .strict();

export const checkOutBodySchema = z
  .object({
    latitude: finiteCoercedNumber('latitude')
      .refine((v) => v >= -90 && v <= 90, 'latitude must be between -90 and 90')
      .optional(),
    longitude: finiteCoercedNumber('longitude')
      .refine((v) => v >= -180 && v <= 180, 'longitude must be between -180 and 180')
      .optional(),
    accuracyMeters: finiteCoercedNumber('accuracyMeters')
      .refine((v) => v >= 0 && v <= 100000, 'accuracyMeters must be non-negative')
      .optional(),
    capturedAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), 'capturedAt must be a valid ISO-8601 timestamp')
      .optional(),
    source: z.enum(['WEB', 'MOBILE']).default('WEB'),
  })
  .strict()
  .default({ source: 'WEB' });

export const manualAttendanceBodySchema = z
  .object({
    employeeProfileId: z.uuid(),
    branchId: z.uuid(),
    dutyDate: isoDateSchema('dutyDate'),
    rosterEntryId: z.uuid().optional(),
    checkInAt: z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid checkInAt timestamp'),
    checkOutAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid checkOutAt timestamp')
      .nullable()
      .optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const closeIncompleteAttendanceBodySchema = z
  .object({
    checkOutAt: z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid checkOutAt timestamp'),
    reason: z.string().trim().min(5).max(500),
    closeOpenBreaks: z.boolean().default(true),
  })
  .strict();

export const attendanceBranchParamsSchema = z.object({ branchId: z.uuid() }).strict();
export const locationIdParamsSchema = z.object({ id: z.uuid() }).strict();
export const attendanceIdParamsSchema = z.object({ attendanceId: z.uuid() }).strict();
export const evidenceIdParamsSchema = z.object({ evidenceId: z.uuid() }).strict();
export const employeeIdParamsSchema = z.object({ employeeId: z.uuid() }).strict();

export const attendanceListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    branchId: z.uuid().optional(),
    departmentId: z.uuid().optional(),
    designationId: z.uuid().optional(),
    employeeId: z.uuid().optional(),
    shiftId: z.uuid().optional(),
    date: isoDateSchema('date').optional(),
    startDate: isoDateSchema('startDate').optional(),
    endDate: isoDateSchema('endDate').optional(),
    status: z
      .enum(['PENDING', 'PRESENT', 'HALF_DAY', 'ABSENT', 'WEEKLY_OFF', 'INCOMPLETE'])
      .optional(),
    operationalState: z
      .enum([
        'NOT_CHECKED_IN',
        'WORKING',
        'ON_BREAK',
        'CHECKED_OUT',
        'MISSED_CHECKOUT',
        'PENDING_REVIEW',
        'FINALIZED',
      ])
      .optional(),
  })
  .strict();

export const monthlySummaryQuerySchema = z
  .object({
    year: z.coerce.number().int().min(2000).max(2200),
    month: z.coerce.number().int().min(1).max(12),
  })
  .strict();

export const attendanceExportQuerySchema = z
  .object({
    format: z.enum(['csv', 'xlsx']).default('csv'),
    startDate: isoDateSchema('startDate'),
    endDate: isoDateSchema('endDate'),
    branchId: z.uuid().optional(),
    departmentId: z.uuid().optional(),
    employeeId: z.uuid().optional(),
  })
  .strict();

export const listLocationsQuerySchema = z
  .object({
    branchId: z.uuid().optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();
