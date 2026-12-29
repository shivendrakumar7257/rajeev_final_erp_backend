import { z } from 'zod';
import { isValidIsoCalendarDate, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDateSchema = z.string().refine((v) => isValidIsoCalendarDate(v), 'Must be a valid YYYY-MM-DD date');
const decInputSchema = z.union([z.number(), z.string()]).refine((v) => {
  const n = Number(v);
  return Number.isFinite(n);
}, 'Must be a valid decimal number');

export const leavePaymentTypeSchema = z.enum(['PAID', 'UNPAID', 'PARTIALLY_PAID']);
export const leaveBalanceUnitSchema = z.enum(['DAYS', 'HOURS']);
export const leaveAccrualFrequencySchema = z.enum(['NONE', 'ANNUAL', 'MONTHLY', 'QUARTERLY']);
export const leaveYearTypeSchema = z.enum(['CALENDAR_YEAR', 'FINANCIAL_YEAR', 'CUSTOM']);
export const leaveDurationTypeSchema = z.enum(['FULL_DAY', 'FIRST_HALF', 'SECOND_HALF', 'HOURLY']);

export const createLeaveTypeBodySchema = z.object({
  leaveCode: z.string().trim().min(1).max(30),
  leaveName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  paymentType: leavePaymentTypeSchema,
  paidPercentage: decInputSchema.nullable().optional(),
  balanceUnit: leaveBalanceUnitSchema.default('DAYS'),
  requiresBalance: z.boolean().default(true),
  isCompOff: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

export const updateLeaveTypeBodySchema = z.object({
  leaveName: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  paidPercentage: decInputSchema.nullable().optional(),
  requiresBalance: z.boolean().optional(),
});

export const updateLeaveTypeStatusBodySchema = z.object({
  isActive: z.boolean(),
});

export const leavePolicyVersionInputSchema = z.object({
  effectiveFrom: isoDateSchema,
  effectiveTo: isoDateSchema.nullable().optional(),
  eligibleBranchIds: z.array(uuidSchema).default([]),
  eligibleDepartmentIds: z.array(uuidSchema).default([]),
  eligibleDesignationIds: z.array(uuidSchema).default([]),
  eligibleEmploymentTypes: z.array(z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT', 'PROBATION'])).default([]),
  overrideEmployeeIds: z.array(uuidSchema).default([]),
  eligibilityAfterJoiningDays: z.number().int().min(0).default(0),
  probationEligible: z.boolean().default(true),
  annualAllocation: decInputSchema.default(0),
  monthlyAccrual: decInputSchema.default(0),
  accrualFrequency: leaveAccrualFrequencySchema.default('ANNUAL'),
  joiningDateProration: z.boolean().default(true),
  accrualCreditDay: z.number().int().min(1).max(28).default(1),
  leaveYearType: leaveYearTypeSchema.default('CALENDAR_YEAR'),
  leaveYearStartMonth: z.number().int().min(1).max(12).default(1),
  leaveYearStartDay: z.number().int().min(1).max(28).default(1),
  maxBalance: decInputSchema.nullable().optional(),
  maxConsecutiveDays: decInputSchema.nullable().optional(),
  minAdvanceNoticeDays: z.number().int().min(0).default(0),
  maxAdvanceApplicationDays: z.number().int().min(1).nullable().optional(),
  backdatedAllowed: z.boolean().default(false),
  maxBackdatedDays: z.number().int().min(0).nullable().optional(),
  halfDayAllowed: z.boolean().default(true),
  hourlyLeaveAllowed: z.boolean().default(false),
  minHourlyLeaveMinutes: z.number().int().min(15).max(480).nullable().optional(),
  medicalDocRequiredAfterDays: decInputSchema.nullable().optional(),
  supportingDocRequired: z.boolean().default(false),
  carryForwardAllowed: z.boolean().default(false),
  maxCarryForward: decInputSchema.nullable().optional(),
  carryForwardExpiryDays: z.number().int().min(1).max(730).nullable().optional(),
  encashmentAllowed: z.boolean().default(false),
  encashmentMinRetainedBalance: decInputSchema.default(0),
  encashmentMaxUnits: decInputSchema.nullable().optional(),
  negativeBalanceAllowed: z.boolean().default(false),
  maxNegativeBalance: decInputSchema.default(0),
  countWeekends: z.boolean().default(false),
  countHolidays: z.boolean().default(false),
  sandwichPolicyEnabled: z.boolean().default(false),
  approvalWorkflowId: uuidSchema.nullable().optional(),
  cancellationRequiresApproval: z.boolean().default(true),
  disallowedCombinationTypeIds: z.array(uuidSchema).default([]),
});

export const createLeavePolicyBodySchema = z.object({
  leaveTypeId: uuidSchema,
  policyName: z.string().trim().min(2).max(150),
  description: z.string().trim().max(1000).nullable().optional(),
  isOrgDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
  version: leavePolicyVersionInputSchema.optional(),
});

export const updateLeavePolicyBodySchema = z.object({
  policyName: z.string().trim().min(2).max(150).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  isOrgDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const leavePreviewBodySchema = z.object({
  leaveTypeId: uuidSchema,
  branchId: uuidSchema.optional(),
  fromDate: isoDateSchema,
  toDate: isoDateSchema,
  durationType: leaveDurationTypeSchema.default('FULL_DAY'),
  firstDayPortion: leaveDurationTypeSchema.optional(),
  lastDayPortion: leaveDurationTypeSchema.optional(),
  hourlyStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  hourlyEndTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
});

export const createLeaveRequestBodySchema = leavePreviewBodySchema.extend({
  reason: z.string().trim().min(3).max(1500),
  emergencyContact: z.string().trim().max(100).nullable().optional(),
  handoverDetails: z.string().trim().max(1000).nullable().optional(),
  handoverEmployeeId: uuidSchema.nullable().optional(),
  submitImmediately: z.coerce.boolean().optional().default(false),
});

export const updateLeaveRequestBodySchema = z.object({
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  durationType: leaveDurationTypeSchema.optional(),
  reason: z.string().trim().min(3).max(1500).optional(),
  emergencyContact: z.string().trim().max(100).nullable().optional(),
  handoverDetails: z.string().trim().max(1000).nullable().optional(),
});

export const cancelLeaveBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const partialCancelLeaveBodySchema = z.object({
  dates: z.array(isoDateSchema).min(1),
  reason: z.string().trim().min(3).max(1000),
});

export const adjustLeaveBalanceBodySchema = z.object({
  leaveTypeId: uuidSchema,
  leaveYearKey: z.string().trim().min(4).max(32),
  adjustmentType: z.enum(['MANUAL_CREDIT', 'MANUAL_DEBIT', 'OPENING_BALANCE', 'ADJUSTMENT']),
  units: decInputSchema,
  reason: z.string().trim().min(5).max(1000),
  idempotencyKey: z.string().trim().min(3).max(120).optional(),
  expiresOn: isoDateSchema.nullable().optional(),
});

export const createEncashmentBodySchema = z.object({
  leaveTypeId: uuidSchema,
  leaveYearKey: z.string().trim().min(4).max(32).optional(),
  requestedUnits: decInputSchema,
  reason: z.string().trim().max(1000).optional(),
});

export const leaveIdParamsSchema = z.object({ id: uuidSchema });
export const leaveVersionParamsSchema = z.object({ id: uuidSchema, versionId: uuidSchema });
export const leaveAttachmentParamsSchema = z.object({ id: uuidSchema, attachmentId: uuidSchema });
export const leaveEmployeeParamsSchema = z.object({ employeeId: uuidSchema });
