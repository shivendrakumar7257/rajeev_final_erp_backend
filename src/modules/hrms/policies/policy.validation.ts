import type { HrPayrollCycle, HrShortMonthPaymentRule, HrWeekday } from '@prisma/client';
import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import {
  ALL_WEEKDAYS,
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  normalizeDisplayName,
} from '../hrms.constants.js';

export const hrWeekdaySchema = z.enum(
  ALL_WEEKDAYS as unknown as [
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
    'SUNDAY',
  ],
  { error: 'Invalid weekday value' },
);

export const hrPayrollCycleSchema = z.enum(
  ['MONTHLY', 'BI_WEEKLY', 'WEEKLY', 'SEMI_MONTHLY'],
  { error: 'Invalid payrollCycle value' },
);

export const hrShortMonthPaymentRuleSchema = z.enum(
  [
    'LAST_DAY_OF_MONTH',
    'PREVIOUS_BUSINESS_DAY',
    'NEXT_BUSINESS_DAY',
    'FIXED_DAY_OR_LAST_DAY',
  ],
  { error: 'Invalid shortMonthPaymentRule value' },
);

export const hrPolicyScopeSchema = z.enum(['ORGANIZATION', 'BRANCH'], {
  error: 'policyScope must be ORGANIZATION or BRANCH',
});

const isoDateSchema = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .refine(
      (v) => isValidIsoCalendarDate(v, 1950, 2200),
      `${label} must be a valid YYYY-MM-DD date`,
    );

export interface HrPolicySettingsInput {
  timezone?: string | null;
  financialYearStartMonth?: number | null;
  workingDays?: HrWeekday[] | null;
  weeklyOffDays?: HrWeekday[] | null;
  defaultWorkingMinutes?: number | null;
  defaultBreakMinutes?: number | null;
  gracePeriodMinutes?: number | null;
  minimumHalfDayMinutes?: number | null;
  minimumFullDayMinutes?: number | null;
  earlyCheckoutToleranceMinutes?: number | null;
  attendanceCorrectionWindowDays?: number | null;
  gpsAttendanceEnabled?: boolean | null;
  geofenceEnabled?: boolean | null;
  geofenceRadiusMeters?: number | null;
  selfieAttendanceEnabled?: boolean | null;
  manualAttendanceAllowed?: boolean | null;
  multipleBreaksAllowed?: boolean | null;
  probationPeriodDays?: number | null;
  noticePeriodDays?: number | null;
  retirementAgeYears?: number | null;
  confirmationReminderDays?: number | null;
  payrollCycle?: HrPayrollCycle | null;
  payrollProcessingDay?: number | null;
  salaryPaymentDay?: number | null;
  shortMonthPaymentRule?: HrShortMonthPaymentRule | null;
  overtimeEnabled?: boolean | null;
  overtimeRequiresApproval?: boolean | null;
  minimumOvertimeMinutes?: number | null;
  leaveApprovalRequired?: boolean | null;
  halfDayLeaveAllowed?: boolean | null;
}

export const hrPolicySettingsSchema = z
  .object({
    timezone: z
      .string()
      .trim()
      .refine((v) => isValidIanaTimezone(v), 'Invalid IANA timezone identifier')
      .nullable()
      .optional(),
    financialYearStartMonth: z.number().int().min(1).max(12).nullable().optional(),
    workingDays: z.array(hrWeekdaySchema).nullable().optional(),
    weeklyOffDays: z.array(hrWeekdaySchema).nullable().optional(),
    defaultWorkingMinutes: z.number().int().min(1).max(1440).nullable().optional(),
    defaultBreakMinutes: z.number().int().min(0).max(720).nullable().optional(),
    gracePeriodMinutes: z.number().int().min(0).max(720).nullable().optional(),
    minimumHalfDayMinutes: z.number().int().min(0).max(1440).nullable().optional(),
    minimumFullDayMinutes: z.number().int().min(0).max(1440).nullable().optional(),
    earlyCheckoutToleranceMinutes: z.number().int().min(0).max(720).nullable().optional(),
    attendanceCorrectionWindowDays: z.number().int().min(0).max(365).nullable().optional(),
    gpsAttendanceEnabled: z.boolean().nullable().optional(),
    geofenceEnabled: z.boolean().nullable().optional(),
    geofenceRadiusMeters: z.number().int().min(1).max(100000).nullable().optional(),
    selfieAttendanceEnabled: z.boolean().nullable().optional(),
    manualAttendanceAllowed: z.boolean().nullable().optional(),
    multipleBreaksAllowed: z.boolean().nullable().optional(),
    probationPeriodDays: z.number().int().min(0).max(1825).nullable().optional(),
    noticePeriodDays: z.number().int().min(0).max(365).nullable().optional(),
    retirementAgeYears: z.number().int().min(18).max(100).nullable().optional(),
    confirmationReminderDays: z.number().int().min(0).max(365).nullable().optional(),
    payrollCycle: hrPayrollCycleSchema.nullable().optional(),
    payrollProcessingDay: z.number().int().min(1).max(31).nullable().optional(),
    salaryPaymentDay: z.number().int().min(1).max(31).nullable().optional(),
    shortMonthPaymentRule: hrShortMonthPaymentRuleSchema.nullable().optional(),
    overtimeEnabled: z.boolean().nullable().optional(),
    overtimeRequiresApproval: z.boolean().nullable().optional(),
    minimumOvertimeMinutes: z.number().int().min(0).max(720).nullable().optional(),
    leaveApprovalRequired: z.boolean().nullable().optional(),
    halfDayLeaveAllowed: z.boolean().nullable().optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (
      s.minimumHalfDayMinutes !== null &&
      s.minimumHalfDayMinutes !== undefined &&
      s.minimumFullDayMinutes !== null &&
      s.minimumFullDayMinutes !== undefined &&
      s.minimumHalfDayMinutes > s.minimumFullDayMinutes
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['minimumHalfDayMinutes'],
        message: 'minimumHalfDayMinutes cannot exceed minimumFullDayMinutes',
      });
    }
  });

function validateWeekdayArrays(
  workingDays: HrWeekday[] | null | undefined,
  weeklyOffDays: HrWeekday[] | null | undefined,
  ctx: z.RefinementCtx,
): void {
  if (workingDays) {
    const seen = new Set<string>();
    for (const d of workingDays) {
      if (seen.has(d)) {
        ctx.addIssue({
          code: 'custom',
          path: ['settings', 'workingDays'],
          message: `Duplicate weekday in workingDays: ${d}`,
        });
      }
      seen.add(d);
    }
  }
  if (weeklyOffDays) {
    const seen = new Set<string>();
    for (const d of weeklyOffDays) {
      if (seen.has(d)) {
        ctx.addIssue({
          code: 'custom',
          path: ['settings', 'weeklyOffDays'],
          message: `Duplicate weekday in weeklyOffDays: ${d}`,
        });
      }
      seen.add(d);
    }
  }
  if (workingDays && weeklyOffDays) {
    const offSet = new Set(weeklyOffDays);
    const overlap = workingDays.filter((d) => offSet.has(d));
    if (overlap.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['settings', 'workingDays'],
        message: `Days cannot be both workingDays and weeklyOffDays: ${overlap.join(', ')}`,
      });
    }
  }
}

export const createPolicyBodySchema = z
  .object({
    policyName: z
      .string({ error: 'policyName is required' })
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2, 'policyName must be at least 2 characters')
      .refine((v) => v.length <= 150, 'policyName must not exceed 150 characters'),
    description: z
      .string()
      .trim()
      .max(1000)
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    policyScope: hrPolicyScopeSchema,
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }).nullable().optional(),
    effectiveFrom: isoDateSchema('effectiveFrom'),
    effectiveTo: isoDateSchema('effectiveTo').nullable().optional(),
    settings: hrPolicySettingsSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.policyScope === 'ORGANIZATION' && data.branchId) {
      ctx.addIssue({
        code: 'custom',
        path: ['branchId'],
        message: 'branchId must not be provided for ORGANIZATION policies',
      });
    }
    if (data.policyScope === 'BRANCH' && !data.branchId) {
      ctx.addIssue({
        code: 'custom',
        path: ['branchId'],
        message: 'branchId is required for BRANCH policies',
      });
    }
    if (data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      ctx.addIssue({
        code: 'custom',
        path: ['effectiveTo'],
        message: 'effectiveTo must be on or after effectiveFrom',
      });
    }
    if (data.settings) {
      validateWeekdayArrays(data.settings.workingDays, data.settings.weeklyOffDays, ctx);
    }
  });

export const updatePolicyBodySchema = z
  .object({
    policyName: z
      .string()
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2, 'policyName must be at least 2 characters')
      .refine((v) => v.length <= 150, 'policyName must not exceed 150 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000)
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .optional(),
    versionId: z.uuid({ message: 'versionId must be a valid UUID' }).optional(),
    effectiveFrom: isoDateSchema('effectiveFrom').optional(),
    effectiveTo: isoDateSchema('effectiveTo').nullable().optional(),
    settings: hrPolicySettingsSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.settings) {
      validateWeekdayArrays(data.settings.workingDays, data.settings.weeklyOffDays, ctx);
    }
  });

export const createPolicyVersionBodySchema = z
  .object({
    effectiveFrom: isoDateSchema('effectiveFrom'),
    effectiveTo: isoDateSchema('effectiveTo').nullable().optional(),
    settings: hrPolicySettingsSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      ctx.addIssue({
        code: 'custom',
        path: ['effectiveTo'],
        message: 'effectiveTo must be on or after effectiveFrom',
      });
    }
    if (data.settings) {
      validateWeekdayArrays(data.settings.workingDays, data.settings.weeklyOffDays, ctx);
    }
  });

export const publishPolicyVersionBodySchema = z
  .object({
    closePrevious: z.boolean().default(false),
  })
  .strict()
  .default({ closePrevious: false });

export const policyIdParamsSchema = z
  .object({
    id: z.uuid({ message: 'Policy ID must be a valid UUID' }),
  })
  .strict();

export const policyVersionParamsSchema = z
  .object({
    id: z.uuid({ message: 'Policy ID must be a valid UUID' }),
    versionId: z.uuid({ message: 'Version ID must be a valid UUID' }),
  })
  .strict();

export const listPoliciesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    policyScope: hrPolicyScopeSchema.optional(),
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }).optional(),
    status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
    search: z
      .string()
      .trim()
      .max(150)
      .transform((v) => (v.length === 0 ? undefined : v))
      .optional(),
  })
  .strict();

export const effectivePolicyQuerySchema = z
  .object({
    branchId: z.uuid({ message: 'branchId must be a valid UUID' }).optional(),
    date: z
      .string()
      .trim()
      .refine((v) => isValidIsoCalendarDate(v, 1950, 2200), 'date must be a valid YYYY-MM-DD date')
      .optional(),
  })
  .strict();

export interface EffectivePolicySettingsMap {
  timezone: string | null;
  financialYearStartMonth: number | null;
  workingDays: HrWeekday[] | null;
  weeklyOffDays: HrWeekday[] | null;
  defaultWorkingMinutes: number | null;
  defaultBreakMinutes: number | null;
  gracePeriodMinutes: number | null;
  minimumHalfDayMinutes: number | null;
  minimumFullDayMinutes: number | null;
  earlyCheckoutToleranceMinutes: number | null;
  attendanceCorrectionWindowDays: number | null;
  gpsAttendanceEnabled: boolean | null;
  geofenceEnabled: boolean | null;
  geofenceRadiusMeters: number | null;
  selfieAttendanceEnabled: boolean | null;
  manualAttendanceAllowed: boolean | null;
  multipleBreaksAllowed: boolean | null;
  probationPeriodDays: number | null;
  noticePeriodDays: number | null;
  retirementAgeYears: number | null;
  confirmationReminderDays: number | null;
  payrollCycle: HrPayrollCycle | null;
  payrollProcessingDay: number | null;
  salaryPaymentDay: number | null;
  shortMonthPaymentRule: HrShortMonthPaymentRule | null;
  overtimeEnabled: boolean | null;
  overtimeRequiresApproval: boolean | null;
  minimumOvertimeMinutes: number | null;
  leaveApprovalRequired: boolean | null;
  halfDayLeaveAllowed: boolean | null;
}

/**
 * Validates a complete merged policy configuration before publishing.
 * Returns structured validation errors (empty array => valid for publish).
 */
export function validateCompletePolicyConfiguration(
  settings: EffectivePolicySettingsMap,
): Array<{ field: string; message: string }> {
  const errors: Array<{ field: string; message: string }> = [];

  const requiredFields: Array<[keyof EffectivePolicySettingsMap, string]> = [
    ['timezone', 'timezone is required to publish a policy'],
    ['financialYearStartMonth', 'financialYearStartMonth is required to publish a policy'],
    ['workingDays', 'workingDays must be configured to publish a policy'],
    ['weeklyOffDays', 'weeklyOffDays must be configured to publish a policy'],
    ['defaultWorkingMinutes', 'defaultWorkingMinutes is required to publish a policy'],
    ['defaultBreakMinutes', 'defaultBreakMinutes is required to publish a policy'],
    ['gracePeriodMinutes', 'gracePeriodMinutes is required to publish a policy'],
    ['minimumHalfDayMinutes', 'minimumHalfDayMinutes is required to publish a policy'],
    ['minimumFullDayMinutes', 'minimumFullDayMinutes is required to publish a policy'],
    ['earlyCheckoutToleranceMinutes', 'earlyCheckoutToleranceMinutes is required to publish a policy'],
    ['attendanceCorrectionWindowDays', 'attendanceCorrectionWindowDays is required to publish a policy'],
    ['gpsAttendanceEnabled', 'gpsAttendanceEnabled is required to publish a policy'],
    ['geofenceEnabled', 'geofenceEnabled is required to publish a policy'],
    ['selfieAttendanceEnabled', 'selfieAttendanceEnabled is required to publish a policy'],
    ['manualAttendanceAllowed', 'manualAttendanceAllowed is required to publish a policy'],
    ['multipleBreaksAllowed', 'multipleBreaksAllowed is required to publish a policy'],
    ['probationPeriodDays', 'probationPeriodDays is required to publish a policy'],
    ['noticePeriodDays', 'noticePeriodDays is required to publish a policy'],
    ['retirementAgeYears', 'retirementAgeYears is required to publish a policy'],
    ['confirmationReminderDays', 'confirmationReminderDays is required to publish a policy'],
    ['payrollCycle', 'payrollCycle is required to publish a policy'],
    ['payrollProcessingDay', 'payrollProcessingDay is required to publish a policy'],
    ['salaryPaymentDay', 'salaryPaymentDay is required to publish a policy'],
    ['shortMonthPaymentRule', 'shortMonthPaymentRule is required to publish a policy'],
    ['overtimeEnabled', 'overtimeEnabled is required to publish a policy'],
    ['leaveApprovalRequired', 'leaveApprovalRequired is required to publish a policy'],
    ['halfDayLeaveAllowed', 'halfDayLeaveAllowed is required to publish a policy'],
  ];

  for (const [key, msg] of requiredFields) {
    if (settings[key] === null || settings[key] === undefined) {
      errors.push({ field: `settings.${key}`, message: msg });
    }
  }

  if (settings.timezone !== null && !isValidIanaTimezone(settings.timezone)) {
    errors.push({ field: 'settings.timezone', message: 'Invalid IANA timezone identifier' });
  }

  if (settings.workingDays !== null) {
    if (settings.workingDays.length === 0) {
      errors.push({
        field: 'settings.workingDays',
        message: 'At least one working day is required',
      });
    }
    const seen = new Set<string>();
    for (const d of settings.workingDays) {
      if (seen.has(d)) {
        errors.push({
          field: 'settings.workingDays',
          message: `Duplicate weekday in workingDays: ${d}`,
        });
      }
      seen.add(d);
    }
  }

  if (settings.weeklyOffDays !== null) {
    const seen = new Set<string>();
    for (const d of settings.weeklyOffDays) {
      if (seen.has(d)) {
        errors.push({
          field: 'settings.weeklyOffDays',
          message: `Duplicate weekday in weeklyOffDays: ${d}`,
        });
      }
      seen.add(d);
    }
  }

  if (settings.workingDays !== null && settings.weeklyOffDays !== null) {
    const offSet = new Set(settings.weeklyOffDays);
    const overlap = settings.workingDays.filter((d) => offSet.has(d));
    if (overlap.length > 0) {
      errors.push({
        field: 'settings.workingDays',
        message: `Contradictory workingDays and weeklyOffDays: ${overlap.join(', ')}`,
      });
    }
  }

  if (
    settings.minimumHalfDayMinutes !== null &&
    settings.minimumFullDayMinutes !== null &&
    settings.minimumHalfDayMinutes > settings.minimumFullDayMinutes
  ) {
    errors.push({
      field: 'settings.minimumHalfDayMinutes',
      message: 'minimumHalfDayMinutes cannot exceed minimumFullDayMinutes',
    });
  }

  if (
    settings.minimumFullDayMinutes !== null &&
    settings.defaultWorkingMinutes !== null &&
    settings.minimumFullDayMinutes > settings.defaultWorkingMinutes
  ) {
    errors.push({
      field: 'settings.minimumFullDayMinutes',
      message: 'minimumFullDayMinutes cannot exceed defaultWorkingMinutes',
    });
  }

  if (settings.geofenceEnabled === true) {
    if (settings.gpsAttendanceEnabled !== true) {
      errors.push({
        field: 'settings.gpsAttendanceEnabled',
        message: 'gpsAttendanceEnabled must be true when geofenceEnabled is true',
      });
    }
    if (settings.geofenceRadiusMeters === null || settings.geofenceRadiusMeters <= 0) {
      errors.push({
        field: 'settings.geofenceRadiusMeters',
        message: 'geofenceRadiusMeters must be a positive integer when geofenceEnabled is true',
      });
    }
  }

  if (settings.overtimeEnabled === true) {
    if (settings.overtimeRequiresApproval === null) {
      errors.push({
        field: 'settings.overtimeRequiresApproval',
        message: 'overtimeRequiresApproval is required when overtimeEnabled is true',
      });
    }
    if (settings.minimumOvertimeMinutes === null || settings.minimumOvertimeMinutes <= 0) {
      errors.push({
        field: 'settings.minimumOvertimeMinutes',
        message: 'minimumOvertimeMinutes must be positive when overtimeEnabled is true',
      });
    }
  }

  return errors;
}
