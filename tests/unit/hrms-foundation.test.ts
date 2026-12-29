import { describe, expect, it } from 'vitest';
import {
  formatDepartmentCode,
} from '../../src/modules/hrms/departments/department.repository.js';
import {
  createDepartmentBodySchema,
} from '../../src/modules/hrms/departments/department.validation.js';
import {
  formatDesignationCode,
} from '../../src/modules/hrms/designations/designation.repository.js';
import {
  createDesignationBodySchema,
} from '../../src/modules/hrms/designations/designation.validation.js';
import {
  isValidIanaTimezone,
  normalizeComparisonKey,
  normalizeDisplayName,
} from '../../src/modules/hrms/hrms.constants.js';
import {
  createPolicyBodySchema,
  validateCompletePolicyConfiguration,
  type EffectivePolicySettingsMap,
} from '../../src/modules/hrms/policies/policy.validation.js';
import {
  mergePolicySettings,
} from '../../src/modules/hrms/policies/policy-resolver.service.js';
import type { HrPolicyVersion } from '@prisma/client';

function buildFullValidSettings(): EffectivePolicySettingsMap {
  return {
    timezone: 'Asia/Kolkata',
    financialYearStartMonth: 4,
    workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'],
    weeklyOffDays: ['SUNDAY'],
    defaultWorkingMinutes: 480,
    defaultBreakMinutes: 60,
    gracePeriodMinutes: 15,
    minimumHalfDayMinutes: 240,
    minimumFullDayMinutes: 420,
    earlyCheckoutToleranceMinutes: 10,
    attendanceCorrectionWindowDays: 3,
    gpsAttendanceEnabled: true,
    geofenceEnabled: true,
    geofenceRadiusMeters: 200,
    selfieAttendanceEnabled: false,
    manualAttendanceAllowed: true,
    multipleBreaksAllowed: true,
    probationPeriodDays: 90,
    noticePeriodDays: 30,
    retirementAgeYears: 60,
    confirmationReminderDays: 15,
    payrollCycle: 'MONTHLY',
    payrollProcessingDay: 28,
    salaryPaymentDay: 1,
    shortMonthPaymentRule: 'LAST_DAY_OF_MONTH',
    overtimeEnabled: true,
    overtimeRequiresApproval: true,
    minimumOvertimeMinutes: 30,
    leaveApprovalRequired: true,
    halfDayLeaveAllowed: true,
  };
}

describe('Phase 7 HRMS Foundation Unit Tests', () => {
  it('normalizes display names and comparison keys accurately', () => {
    expect(normalizeDisplayName('  Clinical   Operations \t Unit ')).toBe('Clinical Operations Unit');
    expect(normalizeComparisonKey('  Clinical   Operations ')).toBe('clinical operations');
  });

  it('formats department and designation codes with zero padding', () => {
    expect(formatDepartmentCode(1)).toBe('DEP-0001');
    expect(formatDepartmentCode(42)).toBe('DEP-0042');
    expect(formatDesignationCode(7)).toBe('DES-0007');
    expect(formatDesignationCode(1234)).toBe('DES-1234');
  });

  it('validates IANA timezone identifiers', () => {
    expect(isValidIanaTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidIanaTimezone('UTC')).toBe(true);
    expect(isValidIanaTimezone('Mars/Olympus_Mons')).toBe(false);
  });

  it('rejects duplicate branchIds in createDepartmentBodySchema', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const res = createDepartmentBodySchema.safeParse({
      departmentName: 'Unit A',
      branchIds: [id, id],
    });
    expect(res.success).toBe(false);
  });

  it('validates createDesignationBodySchema whitespace normalization', () => {
    const res = createDesignationBodySchema.safeParse({
      designationName: '  Lead   Specialist ',
      departmentId: '11111111-1111-4111-8111-111111111111',
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.designationName).toBe('Lead Specialist');
    }
  });

  it('accepts complete valid policy configuration', () => {
    const errs = validateCompletePolicyConfiguration(buildFullValidSettings());
    expect(errs).toHaveLength(0);
  });

  it('rejects minimumHalfDayMinutes exceeding minimumFullDayMinutes', () => {
    const s = buildFullValidSettings();
    s.minimumHalfDayMinutes = 450;
    s.minimumFullDayMinutes = 400;
    const errs = validateCompletePolicyConfiguration(s);
    expect(errs.some((e) => e.field === 'settings.minimumHalfDayMinutes')).toBe(true);
  });

  it('rejects geofence enabled without GPS or radius', () => {
    const s = buildFullValidSettings();
    s.gpsAttendanceEnabled = false;
    s.geofenceRadiusMeters = null;
    const errs = validateCompletePolicyConfiguration(s);
    expect(errs.some((e) => e.field === 'settings.gpsAttendanceEnabled')).toBe(true);
    expect(errs.some((e) => e.field === 'settings.geofenceRadiusMeters')).toBe(true);
  });

  it('rejects contradictory workingDays and weeklyOffDays in schema', () => {
    const res = createPolicyBodySchema.safeParse({
      policyName: 'Default Policy',
      policyScope: 'ORGANIZATION',
      effectiveFrom: '2027-01-01',
      settings: {
        workingDays: ['MONDAY', 'SUNDAY'],
        weeklyOffDays: ['SUNDAY'],
      },
    });
    expect(res.success).toBe(false);
  });

  it('merges branch overrides over organization defaults with accurate sources', () => {
    const org = {
      timezone: 'Asia/Kolkata',
      financialYearStartMonth: 4,
      workingDaysConfigured: true,
      workingDays: ['MONDAY', 'TUESDAY'],
      weeklyOffDaysConfigured: true,
      weeklyOffDays: ['SUNDAY'],
      defaultWorkingMinutes: 480,
      defaultBreakMinutes: 60,
      gracePeriodMinutes: 15,
      minimumHalfDayMinutes: 240,
      minimumFullDayMinutes: 420,
      earlyCheckoutToleranceMinutes: 10,
      attendanceCorrectionWindowDays: 3,
      gpsAttendanceEnabled: true,
      geofenceEnabled: false,
      geofenceRadiusMeters: null,
      selfieAttendanceEnabled: false,
      manualAttendanceAllowed: true,
      multipleBreaksAllowed: false,
      probationPeriodDays: 90,
      noticePeriodDays: 30,
      retirementAgeYears: 60,
      confirmationReminderDays: 15,
      payrollCycle: 'MONTHLY',
      payrollProcessingDay: 28,
      salaryPaymentDay: 1,
      shortMonthPaymentRule: 'LAST_DAY_OF_MONTH',
      overtimeEnabled: false,
      overtimeRequiresApproval: null,
      minimumOvertimeMinutes: null,
      leaveApprovalRequired: true,
      halfDayLeaveAllowed: true,
    } as unknown as HrPolicyVersion;

    const branch = {
      ...org,
      timezone: null,
      financialYearStartMonth: null,
      workingDaysConfigured: false,
      workingDays: [],
      weeklyOffDaysConfigured: false,
      weeklyOffDays: [],
      defaultWorkingMinutes: null,
      defaultBreakMinutes: null,
      gracePeriodMinutes: 30,
      minimumHalfDayMinutes: null,
      minimumFullDayMinutes: null,
      earlyCheckoutToleranceMinutes: null,
      attendanceCorrectionWindowDays: null,
      gpsAttendanceEnabled: null,
      geofenceEnabled: null,
      geofenceRadiusMeters: null,
      selfieAttendanceEnabled: null,
      manualAttendanceAllowed: null,
      multipleBreaksAllowed: null,
      probationPeriodDays: null,
      noticePeriodDays: null,
      retirementAgeYears: null,
      confirmationReminderDays: null,
      payrollCycle: null,
      payrollProcessingDay: null,
      salaryPaymentDay: null,
      shortMonthPaymentRule: null,
      overtimeEnabled: null,
      overtimeRequiresApproval: null,
      minimumOvertimeMinutes: null,
      leaveApprovalRequired: null,
      halfDayLeaveAllowed: null,
    } as unknown as HrPolicyVersion;

    const { merged, sources } = mergePolicySettings(org, branch);
    expect(merged.gracePeriodMinutes).toBe(30);
    expect(sources.gracePeriodMinutes).toBe('BRANCH_OVERRIDE');
    expect(merged.defaultWorkingMinutes).toBe(480);
    expect(sources.defaultWorkingMinutes).toBe('ORGANIZATION_DEFAULT');
    expect(merged.workingDays).toEqual(['MONDAY', 'TUESDAY']);
    expect(sources.workingDays).toBe('ORGANIZATION_DEFAULT');
  });
});
