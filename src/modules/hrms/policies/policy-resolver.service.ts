import type { HrPolicyVersion } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { formatDateOnly, parseIsoDateOnly } from '../hrms.constants.js';
import type { EffectivePolicySettingsMap } from './policy.validation.js';

export type SettingSource = 'ORGANIZATION_DEFAULT' | 'BRANCH_OVERRIDE' | 'UNSPECIFIED';

export const POLICY_SETTING_KEYS: readonly (keyof EffectivePolicySettingsMap)[] = [
  'timezone',
  'financialYearStartMonth',
  'workingDays',
  'weeklyOffDays',
  'defaultWorkingMinutes',
  'defaultBreakMinutes',
  'gracePeriodMinutes',
  'minimumHalfDayMinutes',
  'minimumFullDayMinutes',
  'earlyCheckoutToleranceMinutes',
  'attendanceCorrectionWindowDays',
  'gpsAttendanceEnabled',
  'geofenceEnabled',
  'geofenceRadiusMeters',
  'selfieAttendanceEnabled',
  'manualAttendanceAllowed',
  'multipleBreaksAllowed',
  'probationPeriodDays',
  'noticePeriodDays',
  'retirementAgeYears',
  'confirmationReminderDays',
  'payrollCycle',
  'payrollProcessingDay',
  'salaryPaymentDay',
  'shortMonthPaymentRule',
  'overtimeEnabled',
  'overtimeRequiresApproval',
  'minimumOvertimeMinutes',
  'leaveApprovalRequired',
  'halfDayLeaveAllowed',
] as const;

export function extractSettingsFromVersion(version: HrPolicyVersion): EffectivePolicySettingsMap {
  return {
    timezone: version.timezone,
    financialYearStartMonth: version.financialYearStartMonth,
    workingDays: version.workingDaysConfigured ? version.workingDays : null,
    weeklyOffDays: version.weeklyOffDaysConfigured ? version.weeklyOffDays : null,
    defaultWorkingMinutes: version.defaultWorkingMinutes,
    defaultBreakMinutes: version.defaultBreakMinutes,
    gracePeriodMinutes: version.gracePeriodMinutes,
    minimumHalfDayMinutes: version.minimumHalfDayMinutes,
    minimumFullDayMinutes: version.minimumFullDayMinutes,
    earlyCheckoutToleranceMinutes: version.earlyCheckoutToleranceMinutes,
    attendanceCorrectionWindowDays: version.attendanceCorrectionWindowDays,
    gpsAttendanceEnabled: version.gpsAttendanceEnabled,
    geofenceEnabled: version.geofenceEnabled,
    geofenceRadiusMeters: version.geofenceRadiusMeters,
    selfieAttendanceEnabled: version.selfieAttendanceEnabled,
    manualAttendanceAllowed: version.manualAttendanceAllowed,
    multipleBreaksAllowed: version.multipleBreaksAllowed,
    probationPeriodDays: version.probationPeriodDays,
    noticePeriodDays: version.noticePeriodDays,
    retirementAgeYears: version.retirementAgeYears,
    confirmationReminderDays: version.confirmationReminderDays,
    payrollCycle: version.payrollCycle,
    payrollProcessingDay: version.payrollProcessingDay,
    salaryPaymentDay: version.salaryPaymentDay,
    shortMonthPaymentRule: version.shortMonthPaymentRule,
    overtimeEnabled: version.overtimeEnabled,
    overtimeRequiresApproval: version.overtimeRequiresApproval,
    minimumOvertimeMinutes: version.minimumOvertimeMinutes,
    leaveApprovalRequired: version.leaveApprovalRequired,
    halfDayLeaveAllowed: version.halfDayLeaveAllowed,
  };
}

export function mergePolicySettings(
  orgVersion: HrPolicyVersion | null,
  branchVersion: HrPolicyVersion | null,
): {
  merged: EffectivePolicySettingsMap;
  sources: Record<keyof EffectivePolicySettingsMap, SettingSource>;
} {
  const orgSettings = orgVersion ? extractSettingsFromVersion(orgVersion) : null;
  const branchSettings = branchVersion ? extractSettingsFromVersion(branchVersion) : null;

  const merged = {} as Record<keyof EffectivePolicySettingsMap, unknown>;
  const sources = {} as Record<keyof EffectivePolicySettingsMap, SettingSource>;

  for (const key of POLICY_SETTING_KEYS) {
    const branchVal = branchSettings ? branchSettings[key] : null;
    const orgVal = orgSettings ? orgSettings[key] : null;

    if (branchVal !== null && branchVal !== undefined) {
      merged[key] = branchVal;
      sources[key] = 'BRANCH_OVERRIDE';
    } else if (orgVal !== null && orgVal !== undefined) {
      merged[key] = orgVal;
      sources[key] = 'ORGANIZATION_DEFAULT';
    } else {
      merged[key] = null;
      sources[key] = 'UNSPECIFIED';
    }
  }

  return {
    merged: merged as unknown as EffectivePolicySettingsMap,
    sources,
  };
}

export class PolicyResolverService {
  public async findPublishedOrganizationVersion(
    organizationId: string,
    targetDateIso: string,
    db: PrismaDbClient = prisma,
  ) {
    const targetDate = parseIsoDateOnly(targetDateIso);
    return db.hrPolicyVersion.findFirst({
      where: {
        organizationId,
        status: 'PUBLISHED',
        effectiveFrom: { lte: targetDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }],
        policy: {
          organizationId,
          policyScope: 'ORGANIZATION',
          branchId: null,
        },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
      include: {
        policy: {
          select: { id: true, policyName: true, policyScope: true, branchId: true },
        },
      },
    });
  }

  public async findPublishedBranchVersion(
    organizationId: string,
    branchId: string,
    targetDateIso: string,
    db: PrismaDbClient = prisma,
  ) {
    const targetDate = parseIsoDateOnly(targetDateIso);
    return db.hrPolicyVersion.findFirst({
      where: {
        organizationId,
        status: 'PUBLISHED',
        effectiveFrom: { lte: targetDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: targetDate } }],
        policy: {
          organizationId,
          policyScope: 'BRANCH',
          branchId,
        },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
      include: {
        policy: {
          select: { id: true, policyName: true, policyScope: true, branchId: true },
        },
      },
    });
  }

  public async resolveEffectivePolicy(
    organizationId: string,
    branchId: string | undefined,
    targetDateIso: string,
    db: PrismaDbClient = prisma,
  ) {
    const orgVersion = await this.findPublishedOrganizationVersion(
      organizationId,
      targetDateIso,
      db,
    );
    const branchVersion = branchId
      ? await this.findPublishedBranchVersion(organizationId, branchId, targetDateIso, db)
      : null;

    if (!orgVersion && !branchVersion) {
      return {
        configured: false,
        status: 'NO_EFFECTIVE_POLICY' as const,
        date: targetDateIso,
        branchId: branchId ?? null,
        organizationPolicy: null,
        branchPolicy: null,
        effectiveSettings: null,
        settingSources: null,
      };
    }

    const { merged, sources } = mergePolicySettings(orgVersion, branchVersion);

    return {
      configured: true,
      status: 'EFFECTIVE' as const,
      date: targetDateIso,
      branchId: branchId ?? null,
      organizationPolicy: orgVersion
        ? {
            policyId: orgVersion.policy.id,
            policyName: orgVersion.policy.policyName,
            versionId: orgVersion.id,
            versionNumber: orgVersion.versionNumber,
            effectiveFrom: formatDateOnly(orgVersion.effectiveFrom),
            effectiveTo: orgVersion.effectiveTo ? formatDateOnly(orgVersion.effectiveTo) : null,
          }
        : null,
      branchPolicy: branchVersion
        ? {
            policyId: branchVersion.policy.id,
            policyName: branchVersion.policy.policyName,
            versionId: branchVersion.id,
            versionNumber: branchVersion.versionNumber,
            effectiveFrom: formatDateOnly(branchVersion.effectiveFrom),
            effectiveTo: branchVersion.effectiveTo
              ? formatDateOnly(branchVersion.effectiveTo)
              : null,
          }
        : null,
      effectiveSettings: merged,
      settingSources: sources,
    };
  }
}

export const policyResolverService = new PolicyResolverService();
