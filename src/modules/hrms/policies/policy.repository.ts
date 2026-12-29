import type { HrPolicyScope, HrPolicyVersionStatus, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import type { HrPolicySettingsInput } from './policy.validation.js';

export const POLICY_FULL_INCLUDE = {
  branch: {
    select: {
      id: true,
      branchCode: true,
      branchName: true,
      isActive: true,
      deletedAt: true,
    },
  },
  versions: {
    orderBy: [{ versionNumber: 'desc' }],
  },
} satisfies Prisma.HrPolicyInclude;

export type HrPolicyFullRow = Prisma.HrPolicyGetPayload<{
  include: typeof POLICY_FULL_INCLUDE;
}>;

export function buildSettingsPersistenceData(
  settings: HrPolicySettingsInput | undefined,
): Record<string, unknown> {
  if (!settings) return {};
  const data: Record<string, unknown> = {};

  const scalarKeys: Array<keyof HrPolicySettingsInput> = [
    'timezone',
    'financialYearStartMonth',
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
  ];

  for (const key of scalarKeys) {
    if (settings[key] !== undefined) {
      data[key] = settings[key];
    }
  }

  if (settings.workingDays !== undefined) {
    if (settings.workingDays === null) {
      data.workingDaysConfigured = false;
      data.workingDays = [];
    } else {
      data.workingDaysConfigured = true;
      data.workingDays = settings.workingDays;
    }
  }

  if (settings.weeklyOffDays !== undefined) {
    if (settings.weeklyOffDays === null) {
      data.weeklyOffDaysConfigured = false;
      data.weeklyOffDays = [];
    } else {
      data.weeklyOffDaysConfigured = true;
      data.weeklyOffDays = settings.weeklyOffDays;
    }
  }

  return data;
}

export class PolicyRepository {
  public async acquireScopeLock(
    organizationId: string,
    scope: HrPolicyScope,
    branchId: string | null,
    db: PrismaDbClient,
  ): Promise<void> {
    const lockKey = `hr_policy:${organizationId}:${scope}:${branchId ?? 'ORG'}`;
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
  }

  public async findById(
    organizationId: string,
    policyId: string,
    db: PrismaDbClient = prisma,
  ): Promise<HrPolicyFullRow | null> {
    return db.hrPolicy.findFirst({
      where: { id: policyId, organizationId },
      include: POLICY_FULL_INCLUDE,
    });
  }

  public async getNextVersionNumber(policyId: string, db: PrismaDbClient): Promise<number> {
    const agg = await db.hrPolicyVersion.aggregate({
      where: { policyId },
      _max: { versionNumber: true },
    });
    return (agg._max.versionNumber ?? 0) + 1;
  }

  public async findManyScoped(
    organizationId: string,
    filters: {
      page: number;
      limit: number;
      policyScope?: HrPolicyScope;
      branchId?: string;
      status?: HrPolicyVersionStatus;
      search?: string;
    },
    isSuperAdmin: boolean,
    accessibleBranchIds: string[],
    db: PrismaDbClient = prisma,
  ): Promise<{ records: HrPolicyFullRow[]; totalRecords: number }> {
    const andConditions: Prisma.HrPolicyWhereInput[] = [{ organizationId }];

    if (!isSuperAdmin) {
      // Non-Super-Admin can view org default policies and branch policies within their branch scope
      andConditions.push({
        OR: [
          { policyScope: 'ORGANIZATION' },
          ...(accessibleBranchIds.length > 0
            ? [{ policyScope: 'BRANCH' as const, branchId: { in: accessibleBranchIds } }]
            : []),
        ],
      });
    }

    if (filters.policyScope) {
      andConditions.push({ policyScope: filters.policyScope });
    }
    if (filters.branchId) {
      andConditions.push({ branchId: filters.branchId });
    }
    if (filters.status) {
      andConditions.push({ versions: { some: { status: filters.status } } });
    }
    if (filters.search) {
      andConditions.push({
        policyName: { contains: filters.search, mode: 'insensitive' },
      });
    }

    const where: Prisma.HrPolicyWhereInput = { AND: andConditions };
    const skip = (filters.page - 1) * filters.limit;

    const records = await db.hrPolicy.findMany({
      where,
      skip,
      take: filters.limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: POLICY_FULL_INCLUDE,
    });
    const totalRecords = await db.hrPolicy.count({ where });

    return { records, totalRecords };
  }
}

export const policyRepository = new PolicyRepository();
