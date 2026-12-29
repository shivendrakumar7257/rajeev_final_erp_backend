import { z } from 'zod';
import { isValidIsoCalendarDate, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDateSchema = z.string().refine((v) => isValidIsoCalendarDate(v), 'Must be a valid YYYY-MM-DD date');

export const overtimeRoundingModeSchema = z.enum(['NONE', 'NEAREST', 'FLOOR', 'CEIL']);
export const overtimeSettlementMethodSchema = z.enum(['PAID_OVERTIME', 'COMPENSATORY_OFF']);
export const overtimeCategorySchema = z.enum(['REGULAR_DAY', 'WEEKLY_OFF', 'PUBLIC_HOLIDAY', 'NIGHT_DUTY']);

export const eligibilityRuleSchema = z.object({
  branchId: uuidSchema.nullable().optional(),
  departmentId: uuidSchema.nullable().optional(),
  designationId: uuidSchema.nullable().optional(),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT', 'PROBATION']).nullable().optional(),
  shiftId: uuidSchema.nullable().optional(),
  employeeProfileId: uuidSchema.nullable().optional(),
  isEligible: z.boolean().default(true),
  priority: z.number().int().min(0).max(1000).default(0),
});

export const overtimeVersionInputSchema = z.object({
  effectiveFrom: isoDateSchema,
  effectiveTo: isoDateSchema.nullable().optional(),
  minimumOvertimeMinutes: z.number().int().min(0).max(1440).default(0),
  maximumDailyOvertimeMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  maximumWeeklyOvertimeMinutes: z.number().int().min(1).max(10080).nullable().optional(),
  maximumMonthlyOvertimeMinutes: z.number().int().min(1).max(44640).nullable().optional(),
  approvalRequired: z.boolean().default(true),
  roundingMode: overtimeRoundingModeSchema.default('NONE'),
  roundingIntervalMinutes: z.number().int().min(1).max(120).default(1),
  settlementMethod: overtimeSettlementMethodSchema.default('PAID_OVERTIME'),
  weekdayMultiplier: z.union([z.string(), z.number()]).nullable().optional(),
  weeklyOffMultiplier: z.union([z.string(), z.number()]).nullable().optional(),
  holidayMultiplier: z.union([z.string(), z.number()]).nullable().optional(),
  nightDutyMultiplier: z.union([z.string(), z.number()]).nullable().optional(),
  categoryPrecedence: z.array(overtimeCategorySchema).min(1).optional(),
  compOffConversionRules: z.record(z.string(), z.unknown()).nullable().optional(),
  compOffExpiryDays: z.number().int().min(1).max(730).nullable().optional(),
});

export const createOvertimePolicyBodySchema = z.object({
  branchId: uuidSchema.nullable().optional(),
  policyName: z.string().trim().min(2).max(150),
  description: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().optional().default(true),
  eligibilityRules: z.array(eligibilityRuleSchema).optional(),
  version: overtimeVersionInputSchema.optional(),
});

export const updateOvertimePolicyBodySchema = z.object({
  policyName: z.string().trim().min(2).max(150).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().optional(),
  eligibilityRules: z.array(eligibilityRuleSchema).optional(),
});

export const createOvertimeRequestBodySchema = z.object({
  overtimeRecordId: uuidSchema.optional(),
  attendanceDayId: uuidSchema.optional(),
  employeeProfileId: uuidSchema.optional(), // HR endpoint only; ignored on self-service
  requestedSeconds: z.number().int().min(1).max(86400),
  settlementMethod: overtimeSettlementMethodSchema.optional(),
  reason: z.string().trim().min(5).max(1000),
});

export const approveOvertimeBodySchema = z.object({
  approvedSeconds: z.number().int().min(0).max(86400).optional(),
  reason: z.string().trim().max(1000).optional(),
  settlementMethod: overtimeSettlementMethodSchema.optional(),
  allowExceedEligibleException: z.boolean().optional().default(false),
});

export const rejectOvertimeBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const overtimeIdParamsSchema = z.object({ id: uuidSchema });
export const overtimeVersionParamsSchema = z.object({ id: uuidSchema, versionId: uuidSchema });

export const overtimeListQuerySchema = z.object({
  branchId: uuidSchema.optional(),
  employeeProfileId: uuidSchema.optional(),
  status: z.string().optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
