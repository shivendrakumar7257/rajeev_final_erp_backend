import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../../config/security.js';
import {
  ALL_WEEKDAYS,
  isValidIsoCalendarDate,
  normalizeDisplayName,
} from '../hrms.constants.js';
import {
  isValidLocalTime,
  isValidSegmentOrderAndNonOverlapping,
  localTimeToMinutes,
} from '../attendance/timezone.utils.js';

export const shiftTypeSchema = z.enum(['FIXED', 'FLEXIBLE', 'ROTATIONAL', 'SPLIT']);

const weekdaySchema = z.enum(
  ALL_WEEKDAYS as unknown as [
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
    'SUNDAY',
  ],
);

const localTimeSchema = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .refine((v) => isValidLocalTime(v), `${label} must be valid 24-hour HH:MM format`);

const isoDateSchema = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .refine((v) => isValidIsoCalendarDate(v, 1950, 2200), `${label} must be YYYY-MM-DD`);

export const shiftSegmentInputSchema = z
  .object({
    startTime: localTimeSchema('startTime'),
    endTime: localTimeSchema('endTime'),
    endsNextDay: z.boolean().default(false),
    label: z.string().trim().max(80).nullable().optional(),
  })
  .strict()
  .superRefine((seg, ctx) => {
    const startMin = localTimeToMinutes(seg.startTime);
    const endMin = localTimeToMinutes(seg.endTime);
    const dur = seg.endsNextDay ? endMin + 1440 - startMin : endMin - startMin;
    if (dur <= 0 || dur > 1440) {
      ctx.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'Segment duration must be positive and at most 24 hours (set endsNextDay for overnight)',
      });
    }
  });

const shiftConfigFields = {
  startTime: localTimeSchema('startTime').nullable().optional(),
  endTime: localTimeSchema('endTime').nullable().optional(),
  endsNextDay: z.boolean().default(false),
  segments: z.array(shiftSegmentInputSchema).min(1).max(6).optional(),
  effectiveFrom: isoDateSchema('effectiveFrom').optional(),
  effectiveTo: isoDateSchema('effectiveTo').nullable().optional(),
  gracePeriodMinutes: z.number().int().min(0).max(720).nullable().optional(),
  defaultBreakMinutes: z.number().int().min(0).max(720).nullable().optional(),
  minimumFullDayMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  minimumHalfDayMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  earlyExitToleranceMinutes: z.number().int().min(0).max(720).nullable().optional(),
  earlyCheckInWindowMinutes: z.number().int().min(0).max(720).nullable().optional(),
  maximumLateCheckInMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  maximumCheckoutDelayMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  multipleBreaksAllowed: z.boolean().nullable().optional(),
  breakPaid: z.boolean().nullable().optional(),
  overtimeEligible: z.boolean().nullable().optional(),
  flexibleRequiredWorkingMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  workingDays: z.array(weekdaySchema).nullable().optional(),
  weeklyOffDays: z.array(weekdaySchema).nullable().optional(),
};

function validateShiftTimingAndThresholds(
  shiftType: 'FIXED' | 'FLEXIBLE' | 'ROTATIONAL' | 'SPLIT',
  data: {
    startTime?: string | null;
    endTime?: string | null;
    endsNextDay?: boolean;
    segments?: Array<{ startTime: string; endTime: string; endsNextDay: boolean }>;
    effectiveFrom?: string;
    effectiveTo?: string | null;
    defaultBreakMinutes?: number | null;
    minimumFullDayMinutes?: number | null;
    minimumHalfDayMinutes?: number | null;
    flexibleRequiredWorkingMinutes?: number | null;
    workingDays?: string[] | null;
    weeklyOffDays?: string[] | null;
  },
  ctx: z.RefinementCtx,
): void {
  if (data.effectiveFrom && data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
    ctx.addIssue({
      code: 'custom',
      path: ['effectiveTo'],
      message: 'effectiveTo must be on or after effectiveFrom',
    });
  }

  if (
    data.minimumHalfDayMinutes !== null &&
    data.minimumHalfDayMinutes !== undefined &&
    data.minimumFullDayMinutes !== null &&
    data.minimumFullDayMinutes !== undefined &&
    data.minimumHalfDayMinutes > data.minimumFullDayMinutes
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['minimumHalfDayMinutes'],
      message: 'minimumHalfDayMinutes cannot exceed minimumFullDayMinutes',
    });
  }

  if (data.workingDays && data.weeklyOffDays) {
    const offSet = new Set(data.weeklyOffDays);
    const overlap = data.workingDays.filter((d) => offSet.has(d));
    if (overlap.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['workingDays'],
        message: `Days cannot be both workingDays and weeklyOffDays: ${overlap.join(', ')}`,
      });
    }
  }

  let totalDurationMinutes = 0;

  if (shiftType === 'SPLIT') {
    if (!data.segments || data.segments.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['segments'],
        message: 'SPLIT shifts require at least 2 non-overlapping segments',
      });
      return;
    }
    const segCheck = isValidSegmentOrderAndNonOverlapping(data.segments);
    if (!segCheck.valid) {
      ctx.addIssue({
        code: 'custom',
        path: ['segments'],
        message: segCheck.reason ?? 'Invalid split-shift segments',
      });
      return;
    }
    totalDurationMinutes = segCheck.totalMinutes;
  } else if (shiftType === 'FLEXIBLE') {
    if (!data.flexibleRequiredWorkingMinutes) {
      ctx.addIssue({
        code: 'custom',
        path: ['flexibleRequiredWorkingMinutes'],
        message: 'flexibleRequiredWorkingMinutes is required for FLEXIBLE shifts',
      });
      return;
    }
    totalDurationMinutes = data.flexibleRequiredWorkingMinutes;
    if (data.startTime && data.endTime && isValidLocalTime(data.startTime) && isValidLocalTime(data.endTime)) {
      const s = localTimeToMinutes(data.startTime);
      const e = localTimeToMinutes(data.endTime);
      const windowDur = data.endsNextDay ? e + 1440 - s : e - s;
      if (windowDur <= 0 || windowDur > 1440) {
        ctx.addIssue({
          code: 'custom',
          path: ['endTime'],
          message: 'Flexible arrival window must have positive duration',
        });
      }
    }
  } else if (shiftType === 'FIXED' || shiftType === 'ROTATIONAL') {
    if (!data.startTime || !data.endTime) {
      ctx.addIssue({
        code: 'custom',
        path: ['startTime'],
        message: `startTime and endTime are required for ${shiftType} shifts`,
      });
      return;
    }
    if (!isValidLocalTime(data.startTime) || !isValidLocalTime(data.endTime)) {
      return;
    }
    const s = localTimeToMinutes(data.startTime);
    const e = localTimeToMinutes(data.endTime);
    const dur = data.endsNextDay ? e + 1440 - s : e - s;
    if (dur <= 0 || dur > 1440) {
      ctx.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'Shift duration must be positive (set endsNextDay: true for overnight shifts)',
      });
      return;
    }
    totalDurationMinutes = dur;
  }

  if (
    totalDurationMinutes > 0 &&
    data.defaultBreakMinutes !== null &&
    data.defaultBreakMinutes !== undefined &&
    data.defaultBreakMinutes >= totalDurationMinutes
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['defaultBreakMinutes'],
      message: 'defaultBreakMinutes cannot exceed or equal total shift duration',
    });
  }

  if (
    totalDurationMinutes > 0 &&
    data.minimumFullDayMinutes !== null &&
    data.minimumFullDayMinutes !== undefined &&
    data.minimumFullDayMinutes > totalDurationMinutes
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['minimumFullDayMinutes'],
      message: 'minimumFullDayMinutes cannot exceed total shift duration',
    });
  }
}

export const createShiftBodySchema = z
  .object({
    shiftName: z
      .string({ error: 'shiftName is required' })
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2, 'shiftName must be at least 2 characters')
      .refine((v) => v.length <= 120, 'shiftName must not exceed 120 characters'),
    shiftType: shiftTypeSchema,
    description: z.string().trim().max(1000).nullable().optional(),
    branchIds: z
      .array(z.uuid({ message: 'Each branchId must be a valid UUID' }))
      .min(1, 'At least one branchId is required'),
    ...shiftConfigFields,
  })
  .strict()
  .superRefine((data, ctx) => {
    validateShiftTimingAndThresholds(data.shiftType, data, ctx);
  });

export const updateShiftBodySchema = z
  .object({
    shiftName: z
      .string()
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2, 'shiftName must be at least 2 characters')
      .refine((v) => v.length <= 120, 'shiftName must not exceed 120 characters')
      .optional(),
    description: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const updateShiftStatusBodySchema = z
  .object({
    isActive: z.boolean({ error: 'isActive is required' }),
  })
  .strict();

export const createShiftVersionBodySchema = z
  .object({
    ...shiftConfigFields,
    effectiveFrom: isoDateSchema('effectiveFrom'),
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
    if (
      data.minimumHalfDayMinutes !== null &&
      data.minimumHalfDayMinutes !== undefined &&
      data.minimumFullDayMinutes !== null &&
      data.minimumFullDayMinutes !== undefined &&
      data.minimumHalfDayMinutes > data.minimumFullDayMinutes
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['minimumHalfDayMinutes'],
        message: 'minimumHalfDayMinutes cannot exceed minimumFullDayMinutes',
      });
    }
  });

export const assignShiftBranchesBodySchema = z
  .object({
    branchIds: z
      .array(z.uuid({ message: 'Each branchId must be a valid UUID' }))
      .min(1, 'At least one branchId is required'),
  })
  .strict();

export const createRotationPatternBodySchema = z
  .object({
    patternName: z
      .string({ error: 'patternName is required' })
      .transform(normalizeDisplayName)
      .refine((v) => v.length >= 2 && v.length <= 120),
    cycleLengthDays: z.number().int().min(1).max(366),
    anchorDate: isoDateSchema('anchorDate'),
    days: z
      .array(
        z
          .object({
            dayIndex: z.number().int().min(0).max(365),
            targetShiftId: z.uuid().nullable().optional(),
            isWeeklyOff: z.boolean().default(false),
          })
          .strict()
          .superRefine((d, ctx) => {
            if (d.isWeeklyOff && d.targetShiftId) {
              ctx.addIssue({
                code: 'custom',
                path: ['targetShiftId'],
                message: 'targetShiftId must be empty when isWeeklyOff is true',
              });
            }
            if (!d.isWeeklyOff && !d.targetShiftId) {
              ctx.addIssue({
                code: 'custom',
                path: ['targetShiftId'],
                message: 'targetShiftId is required when isWeeklyOff is false',
              });
            }
          }),
      )
      .min(1),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seen = new Set<number>();
    for (const d of data.days) {
      if (d.dayIndex >= data.cycleLengthDays) {
        ctx.addIssue({
          code: 'custom',
          path: ['days'],
          message: `dayIndex ${d.dayIndex} must be less than cycleLengthDays (${data.cycleLengthDays})`,
        });
      }
      if (seen.has(d.dayIndex)) {
        ctx.addIssue({
          code: 'custom',
          path: ['days'],
          message: `Duplicate dayIndex ${d.dayIndex} in rotation pattern`,
        });
      }
      seen.add(d.dayIndex);
    }
    if (seen.size !== data.cycleLengthDays) {
      ctx.addIssue({
        code: 'custom',
        path: ['days'],
        message: 'Rotation pattern must define every dayIndex from 0 to cycleLengthDays - 1',
      });
    }
  });

export const shiftIdParamsSchema = z.object({ id: z.uuid() }).strict();
export const shiftBranchParamsSchema = z
  .object({ id: z.uuid(), branchId: z.uuid() })
  .strict();

export const listShiftsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.DEFAULT_PAGE),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION_DEFAULTS.MAX_LIMIT)
      .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
    search: z.string().trim().max(120).optional(),
    branchId: z.uuid().optional(),
    shiftType: shiftTypeSchema.optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    includeDeleted: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    sortBy: z.enum(['shiftName', 'shiftCode', 'createdAt', 'shiftType']).default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();

export { validateShiftTimingAndThresholds };
