import { z } from 'zod';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';

const uuidSchema = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const dateSchema = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const moneySchema = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine(
  (s) => /^\d+(\.\d{1,2})?$/.test(s),
  'Must be a non-negative decimal with up to 2 decimal places',
);
const rateSchema = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine(
  (s) => /^\d+(\.\d{1,4})?$/.test(s),
  'Rate must be a non-negative decimal with up to 4 decimal places',
);

export const bonusIdParamSchema = z.object({ id: uuidSchema });
export const bonusPolicyVersionParamSchema = z.object({ id: uuidSchema, versionId: uuidSchema });

export const createBonusTypeBodySchema = z.object({
  awardTypeCode: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i).optional(),
  awardTypeName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  category: z.enum([
    'DISCRETIONARY_BONUS',
    'INCENTIVE',
    'STATUTORY_BONUS',
    'ADDITIONAL_DUTY_INCENTIVE',
    'NIGHT_DUTY_INCENTIVE',
    'MANUAL_AWARD',
  ]).default('DISCRETIONARY_BONUS'),
  isStatutory: z.boolean().default(false),
  isTaxable: z.boolean().default(true),
}).strict();

export const updateBonusTypeBodySchema = z.object({
  awardTypeName: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  isTaxable: z.boolean().optional(),
}).strict();

export const bonusStatusToggleSchema = z.object({ isActive: z.boolean() }).strict();

export const incentiveSlabSchema = z.object({
  minValue: rateSchema,
  maxValue: rateSchema.optional().nullable(),
  awardAmount: moneySchema.optional().nullable(),
  awardPercentage: rateSchema.optional().nullable(),
  slabOrder: z.number().int().min(1),
}).strict();

export const bonusPolicyVersionFieldsSchema = z.object({
  calculationMethod: z.enum([
    'FIXED',
    'PERCENTAGE_OF_COMPONENT',
    'PERCENTAGE_OF_ELIGIBLE_EARNINGS',
    'PER_ELIGIBLE_SHIFT',
    'PER_ELIGIBLE_DAY',
    'TARGET_SLAB',
    'MANUAL_APPROVED_AMOUNT',
  ]),
  fixedAmount: moneySchema.optional().nullable(),
  percentageRate: rateSchema.optional().nullable(),
  eligibleComponentCodes: z.array(z.string().trim().min(1)).default([]),
  perUnitAmount: moneySchema.optional().nullable(),
  minServiceMonths: z.number().int().min(0).max(600).default(0),
  minQualifyingAttendance: rateSchema.optional().nullable(),
  maxAwardAmount: moneySchema.optional().nullable(),
  frequency: z.enum(['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'ONE_TIME']).default('ANNUAL'),
  preventOverlapWithOt: z.boolean().default(true),
  approvalWorkflowId: uuidSchema.optional().nullable(),
  effectiveFrom: dateSchema,
  effectiveTo: dateSchema.optional().nullable(),
  applicabilities: z.array(
    z.object({
      applicabilityType: z.enum(['ORGANIZATION', 'BRANCH', 'DEPARTMENT', 'DESIGNATION', 'EMPLOYMENT_TYPE']),
      branchId: uuidSchema.optional().nullable(),
      departmentId: uuidSchema.optional().nullable(),
      designationId: uuidSchema.optional().nullable(),
      employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'CONSULTANT', 'PROBATION']).optional().nullable(),
    }).strict(),
  ).default([]),
  slabs: z.array(incentiveSlabSchema).default([]),
  metricSource: z.string().trim().optional(),
}).strict();

export const createBonusPolicyBodySchema = z.object({
  awardTypeId: uuidSchema,
  policyCode: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_-]+$/i).optional(),
  policyName: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  initialVersion: bonusPolicyVersionFieldsSchema.optional(),
}).strict();

export const updateBonusPolicyBodySchema = z.object({
  policyName: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional().nullable(),
  isActive: z.boolean().optional(),
}).strict();

export const incentiveMetricInputSchema = z.object({
  employeeProfileId: uuidSchema,
  metricSource: z.enum(['ATTENDANCE', 'ADDITIONAL_DUTY', 'NIGHT_DUTY', 'ELIGIBLE_SHIFTS', 'PERFORMANCE_METRIC', 'NON_CLINICAL_SALES', 'MANUAL']),
  metricCode: z.string().trim().min(2).max(60),
  metricValue: rateSchema,
  periodStart: dateSchema,
  periodEnd: dateSchema,
  sourceReference: z.string().trim().min(2).max(120),
  verified: z.boolean().default(false),
}).strict();

export const incentiveMetricImportBodySchema = z.object({
  rows: z.array(incentiveMetricInputSchema).min(1).max(1000),
}).strict();

export const bonusCalcBodySchema = z.object({
  employeeProfileId: uuidSchema,
  policyVersionId: uuidSchema,
  earningPeriodStart: dateSchema,
  earningPeriodEnd: dateSchema,
  targetPayrollPeriodId: uuidSchema.optional().nullable(),
  baseAmount: moneySchema.optional().nullable(),
  unitCount: rateSchema.optional().nullable(),
  metricValue: rateSchema.optional().nullable(),
  manualAmount: moneySchema.optional().nullable(),
  sourceEventKey: z.string().trim().min(2).max(120).optional(),
  reason: z.string().trim().min(2).max(1000).default('Policy-based compensation award'),
  requireVerifiedMetric: z.boolean().optional().default(false),
}).strict();

export const bulkBonusBodySchema = z.object({
  policyVersionId: uuidSchema,
  earningPeriodStart: dateSchema,
  earningPeriodEnd: dateSchema,
  targetPayrollPeriodId: uuidSchema.optional().nullable(),
  employeeProfileIds: z.array(uuidSchema).min(1).max(500),
  reason: z.string().trim().min(2).max(1000).default('Bulk bonus award'),
  sourceEventKey: z.string().trim().min(2).max(120).optional(),
}).strict();

export const bonusApproveBodySchema = z.object({
  approvedAmount: moneySchema.optional(),
  targetPayrollPeriodId: uuidSchema.optional().nullable(),
  remarks: z.string().trim().max(1000).optional().nullable(),
}).strict();

export const bonusReasonBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
}).strict();

export const bonusListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  branchId: uuidSchema.optional(),
  employeeId: uuidSchema.optional(),
  status: z.string().trim().optional(),
  format: z.enum(['csv', 'xlsx']).optional(),
});
