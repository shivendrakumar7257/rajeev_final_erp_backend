import type {
  PayrollOvertimeBase,
  PayrollProrationBasis,
  PayrollRoundingMethod,
  Prisma,
  UnpaidLeaveRepresentation,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getMonthDateRange } from '../attendance/timezone.utils.js';
import {
  formatDateOnly,
  isPrismaUniqueError,
  normalizeComparisonKey,
  normalizeDisplayName,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { d, formatMoneyOrNull } from './payroll-decimal.js';

export interface PayrollPolicyVersionInput {
  effectiveFrom: string;
  effectiveTo?: string | null;
  currency: string;
  payrollFrequency: string;
  salaryPeriodStartDay: number;
  salaryPeriodEndDay?: number | null;
  attendanceCutoffDay?: number | null;
  paymentDay?: number | null;
  prorationBasis: PayrollProrationBasis;
  configuredFixedDivisor?: string | null;
  roundingMethod: PayrollRoundingMethod;
  roundingScale: number;
  unpaidLeaveRepresentation: UnpaidLeaveRepresentation;
  overtimeCalculationBase: PayrollOvertimeBase;
  defaultOvertimeHourlyRate?: string | null;
  defaultOvertimeMultiplier?: string | null;
  partialPaidLeaveRatio?: string | null;
  variableInputCutoffDaysBefore?: number | null;
  requireApprovalWorkflow: boolean;
  requireMakerChecker: boolean;
  requireVerifiedBankForExport: boolean;
  requireVerifiedBankForPayment: boolean;
  requireStatutoryInputsVerified: boolean;
  allowLockWithPendingReview: boolean;
  autoLockAfterApproval: boolean;
  notes?: string | null;
}

function serializePolicyVersion(v: {
  id: string;
  payrollPolicyId: string;
  versionNumber: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  status: string;
  currency: string;
  payrollFrequency: string;
  salaryPeriodStartDay: number;
  salaryPeriodEndDay: number | null;
  attendanceCutoffDay: number | null;
  paymentDay: number | null;
  prorationBasis: PayrollProrationBasis;
  configuredFixedDivisor: Prisma.Decimal | null;
  roundingMethod: PayrollRoundingMethod;
  roundingScale: number;
  unpaidLeaveRepresentation: UnpaidLeaveRepresentation;
  overtimeCalculationBase: PayrollOvertimeBase;
  defaultOvertimeHourlyRate: Prisma.Decimal | null;
  defaultOvertimeMultiplier: Prisma.Decimal | null;
  partialPaidLeaveRatio: Prisma.Decimal | null;
  variableInputCutoffDaysBefore: number | null;
  requireApprovalWorkflow: boolean;
  requireMakerChecker: boolean;
  requireVerifiedBankForExport: boolean;
  requireVerifiedBankForPayment: boolean;
  requireStatutoryInputsVerified: boolean;
  allowLockWithPendingReview: boolean;
  autoLockAfterApproval: boolean;
  notes: string | null;
  publishedBy: string | null;
  publishedAt: Date | null;
  createdAt: Date;
}) {
  return {
    ...v,
    effectiveFrom: formatDateOnly(v.effectiveFrom),
    effectiveTo: v.effectiveTo ? formatDateOnly(v.effectiveTo) : null,
    configuredFixedDivisor: formatMoneyOrNull(v.configuredFixedDivisor, 4),
    defaultOvertimeHourlyRate: formatMoneyOrNull(v.defaultOvertimeHourlyRate, 4),
    defaultOvertimeMultiplier: formatMoneyOrNull(v.defaultOvertimeMultiplier, 4),
    partialPaidLeaveRatio: formatMoneyOrNull(v.partialPaidLeaveRatio, 4),
    publishedAt: v.publishedAt ? v.publishedAt.toISOString() : null,
    createdAt: v.createdAt.toISOString(),
  };
}

export class PayrollPolicyService {
  private async requireSettingsAccess(auth: AdminAuthorizationContext, action: 'READ' | 'WRITE', branchId?: string | null) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return;
    if (branchId) {
      await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_PAYROLL_SETTINGS', action, branchId);
      return;
    }
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_PAYROLL_SETTINGS', action);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit HR_PAYROLL_SETTINGS ${action} permission required`, 'FORBIDDEN');
    }
  }

  private validatePolicyVersionInput(input: PayrollPolicyVersionInput) {
    if (input.prorationBasis === 'CONFIGURED_FIXED_DIVISOR') {
      if (!input.configuredFixedDivisor || d(input.configuredFixedDivisor).lte(0)) {
        throw ApiError.validation([
          {
            field: 'configuredFixedDivisor',
            message: 'configuredFixedDivisor must be a positive number when prorationBasis is CONFIGURED_FIXED_DIVISOR',
          },
        ]);
      }
    }
    if (input.partialPaidLeaveRatio !== undefined && input.partialPaidLeaveRatio !== null) {
      const ratio = d(input.partialPaidLeaveRatio);
      if (ratio.lt(0) || ratio.gt(1)) {
        throw ApiError.validation([
          { field: 'partialPaidLeaveRatio', message: 'partialPaidLeaveRatio must be between 0 and 1' },
        ]);
      }
    }
  }

  public async createPolicy(
    auth: AdminAuthorizationContext,
    input: PayrollPolicyVersionInput & {
      branchId?: string | null;
      policyName: string;
      description?: string | null;
      isDefault: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireSettingsAccess(auth, 'WRITE', input.branchId);
    this.validatePolicyVersionInput(input);

    return prisma.$transaction(async (tx) => {
      const policyName = normalizeDisplayName(input.policyName);
      const policy = await tx.payrollPolicy.create({
        data: {
          organizationId: auth.organizationId,
          branchId: input.branchId ?? null,
          policyName,
          normalizedName: normalizeComparisonKey(policyName),
          description: input.description ?? null,
          isDefault: input.isDefault,
          createdBy: auth.userId,
        },
      });

      const version = await tx.payrollPolicyVersion.create({
        data: {
          organizationId: auth.organizationId,
          payrollPolicyId: policy.id,
          versionNumber: 1,
          effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
          status: 'DRAFT',
          currency: input.currency,
          payrollFrequency: input.payrollFrequency,
          salaryPeriodStartDay: input.salaryPeriodStartDay,
          salaryPeriodEndDay: input.salaryPeriodEndDay ?? null,
          attendanceCutoffDay: input.attendanceCutoffDay ?? null,
          paymentDay: input.paymentDay ?? null,
          prorationBasis: input.prorationBasis,
          configuredFixedDivisor:
            input.configuredFixedDivisor !== undefined && input.configuredFixedDivisor !== null
              ? d(input.configuredFixedDivisor)
              : null,
          roundingMethod: input.roundingMethod,
          roundingScale: input.roundingScale,
          unpaidLeaveRepresentation: input.unpaidLeaveRepresentation,
          overtimeCalculationBase: input.overtimeCalculationBase,
          defaultOvertimeHourlyRate:
            input.defaultOvertimeHourlyRate !== undefined && input.defaultOvertimeHourlyRate !== null
              ? d(input.defaultOvertimeHourlyRate)
              : null,
          defaultOvertimeMultiplier:
            input.defaultOvertimeMultiplier !== undefined && input.defaultOvertimeMultiplier !== null
              ? d(input.defaultOvertimeMultiplier)
              : null,
          partialPaidLeaveRatio:
            input.partialPaidLeaveRatio !== undefined && input.partialPaidLeaveRatio !== null
              ? d(input.partialPaidLeaveRatio)
              : null,
          variableInputCutoffDaysBefore: input.variableInputCutoffDaysBefore ?? null,
          requireApprovalWorkflow: input.requireApprovalWorkflow,
          requireMakerChecker: input.requireMakerChecker,
          requireVerifiedBankForExport: input.requireVerifiedBankForExport,
          requireVerifiedBankForPayment: input.requireVerifiedBankForPayment,
          requireStatutoryInputsVerified: input.requireStatutoryInputsVerified,
          allowLockWithPendingReview: input.allowLockWithPendingReview,
          autoLockAfterApproval: input.autoLockAfterApproval,
          notes: input.notes ?? null,
          createdBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_POLICY_CREATED',
          entityType: 'PayrollPolicy',
          entityId: policy.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyName, prorationBasis: input.prorationBasis },
        },
        tx,
      );

      return { ...policy, versions: [serializePolicyVersion(version)] };
    });
  }

  public async listPolicies(auth: AdminAuthorizationContext, branchId?: string) {
    await this.requireSettingsAccess(auth, 'READ', branchId);
    const rows = await prisma.payrollPolicy.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(branchId ? { OR: [{ branchId: null }, { branchId }] } : {}),
      },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((p) => ({
      ...p,
      versions: p.versions.map(serializePolicyVersion),
    }));
  }

  public async getPolicyById(auth: AdminAuthorizationContext, id: string) {
    await this.requireSettingsAccess(auth, 'READ');
    const row = await prisma.payrollPolicy.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
    });
    if (!row) throw ApiError.notFound('Payroll policy not found', 'PAYROLL_POLICY_NOT_FOUND');
    return { ...row, versions: row.versions.map(serializePolicyVersion) };
  }

  public async updatePolicy(
    auth: AdminAuthorizationContext,
    id: string,
    input: { policyName?: string; description?: string | null; isDefault?: boolean },
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.payrollPolicy.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Payroll policy not found', 'PAYROLL_POLICY_NOT_FOUND');
    await this.requireSettingsAccess(auth, 'WRITE', existing.branchId);

    const updated = await prisma.payrollPolicy.update({
      where: { id },
      data: {
        ...(input.policyName
          ? {
              policyName: normalizeDisplayName(input.policyName),
              normalizedName: normalizeComparisonKey(input.policyName),
            }
          : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYROLL_POLICY_UPDATED',
      entityType: 'PayrollPolicy',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async createPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    input: PayrollPolicyVersionInput,
    meta: RequestAuditMeta,
  ) {
    const policy = await prisma.payrollPolicy.findFirst({
      where: { id: policyId, organizationId: auth.organizationId },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
    });
    if (!policy) throw ApiError.notFound('Payroll policy not found', 'PAYROLL_POLICY_NOT_FOUND');
    await this.requireSettingsAccess(auth, 'WRITE', policy.branchId);
    this.validatePolicyVersionInput(input);

    const nextVer = (policy.versions[0]?.versionNumber ?? 0) + 1;
    const version = await prisma.payrollPolicyVersion.create({
      data: {
        organizationId: auth.organizationId,
        payrollPolicyId: policy.id,
        versionNumber: nextVer,
        effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
        effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
        status: 'DRAFT',
        currency: input.currency,
        payrollFrequency: input.payrollFrequency,
        salaryPeriodStartDay: input.salaryPeriodStartDay,
        salaryPeriodEndDay: input.salaryPeriodEndDay ?? null,
        attendanceCutoffDay: input.attendanceCutoffDay ?? null,
        paymentDay: input.paymentDay ?? null,
        prorationBasis: input.prorationBasis,
        configuredFixedDivisor:
          input.configuredFixedDivisor !== undefined && input.configuredFixedDivisor !== null
            ? d(input.configuredFixedDivisor)
            : null,
        roundingMethod: input.roundingMethod,
        roundingScale: input.roundingScale,
        unpaidLeaveRepresentation: input.unpaidLeaveRepresentation,
        overtimeCalculationBase: input.overtimeCalculationBase,
        defaultOvertimeHourlyRate:
          input.defaultOvertimeHourlyRate !== undefined && input.defaultOvertimeHourlyRate !== null
            ? d(input.defaultOvertimeHourlyRate)
            : null,
        defaultOvertimeMultiplier:
          input.defaultOvertimeMultiplier !== undefined && input.defaultOvertimeMultiplier !== null
            ? d(input.defaultOvertimeMultiplier)
            : null,
        partialPaidLeaveRatio:
          input.partialPaidLeaveRatio !== undefined && input.partialPaidLeaveRatio !== null
            ? d(input.partialPaidLeaveRatio)
            : null,
        variableInputCutoffDaysBefore: input.variableInputCutoffDaysBefore ?? null,
        requireApprovalWorkflow: input.requireApprovalWorkflow,
        requireMakerChecker: input.requireMakerChecker,
        requireVerifiedBankForExport: input.requireVerifiedBankForExport,
        requireVerifiedBankForPayment: input.requireVerifiedBankForPayment,
        requireStatutoryInputsVerified: input.requireStatutoryInputsVerified,
        allowLockWithPendingReview: input.allowLockWithPendingReview,
        autoLockAfterApproval: input.autoLockAfterApproval,
        notes: input.notes ?? null,
        createdBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYROLL_POLICY_VERSION_CREATED',
      entityType: 'PayrollPolicyVersion',
      entityId: version.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { policyId, versionNumber: nextVer },
    });
    return serializePolicyVersion(version);
  }

  public async publishPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    const policy = await prisma.payrollPolicy.findFirst({
      where: { id: policyId, organizationId: auth.organizationId },
    });
    if (!policy) throw ApiError.notFound('Payroll policy not found', 'PAYROLL_POLICY_NOT_FOUND');
    await this.requireSettingsAccess(auth, 'WRITE', policy.branchId);

    const version = await prisma.payrollPolicyVersion.findFirst({
      where: { id: versionId, payrollPolicyId: policyId, organizationId: auth.organizationId },
    });
    if (!version) throw ApiError.notFound('Payroll policy version not found', 'POLICY_VERSION_NOT_FOUND');
    if (version.status === 'PUBLISHED') return serializePolicyVersion(version);

    const published = await prisma.payrollPolicyVersion.update({
      where: { id: versionId },
      data: { status: 'PUBLISHED', publishedBy: auth.userId, publishedAt: new Date() },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYROLL_POLICY_PUBLISHED',
      entityType: 'PayrollPolicyVersion',
      entityId: versionId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { policyId, versionNumber: published.versionNumber },
    });
    return serializePolicyVersion(published);
  }

  // ============================================================================
  // Payroll Periods
  // ============================================================================

  public async createPeriod(
    auth: AdminAuthorizationContext,
    input: {
      year: number;
      month: number;
      periodStart?: string;
      periodEnd?: string;
      attendanceCutoff?: string;
      paymentDate?: string;
      currency: string;
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireSettingsAccess(auth, 'WRITE');
    const range = getMonthDateRange(input.year, input.month);
    const periodStartIso = input.periodStart ?? range.startIso;
    const periodEndIso = input.periodEnd ?? range.endIso;
    const cutoffIso = input.attendanceCutoff ?? periodEndIso;
    const paymentIso = input.paymentDate ?? periodEndIso;
    const periodCode = `PRD-${input.year}-${String(input.month).padStart(2, '0')}`;

    if (parseIsoDateOnly(periodEndIso) < parseIsoDateOnly(periodStartIso)) {
      throw ApiError.validation([{ field: 'periodEnd', message: 'periodEnd cannot be before periodStart' }]);
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const period = await tx.payrollPeriod.create({
          data: {
            organizationId: auth.organizationId,
            periodCode,
            year: input.year,
            month: input.month,
            periodStart: parseIsoDateOnly(periodStartIso),
            periodEnd: parseIsoDateOnly(periodEndIso),
            attendanceCutoff: parseIsoDateOnly(cutoffIso),
            paymentDate: parseIsoDateOnly(paymentIso),
            currency: input.currency,
            status: 'OPEN',
            createdBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PAYROLL_PERIOD_CREATED',
            entityType: 'PayrollPeriod',
            entityId: period.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { periodCode, year: input.year, month: input.month },
          },
          tx,
        );
        return {
          ...period,
          periodStart: formatDateOnly(period.periodStart),
          periodEnd: formatDateOnly(period.periodEnd),
          attendanceCutoff: formatDateOnly(period.attendanceCutoff),
          paymentDate: formatDateOnly(period.paymentDate),
        };
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          `Payroll period ${periodCode} or overlapping date range already exists`,
          'DUPLICATE_PAYROLL_PERIOD',
        );
      }
      throw err;
    }
  }

  public async listPeriods(auth: AdminAuthorizationContext, year?: number) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const hasSettings = await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_SETTINGS', 'READ');
      const hasProc = await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_PROCESSING', 'READ');
      const hasRev = await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_REVIEW', 'READ');
      if (!hasSettings && !hasProc && !hasRev) {
        throw ApiError.forbidden('Explicit payroll capability required to view payroll periods', 'FORBIDDEN');
      }
    }
    const rows = await prisma.payrollPeriod.findMany({
      where: { organizationId: auth.organizationId, ...(year ? { year } : {}) },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
    });
    return rows.map((p) => ({
      ...p,
      periodStart: formatDateOnly(p.periodStart),
      periodEnd: formatDateOnly(p.periodEnd),
      attendanceCutoff: formatDateOnly(p.attendanceCutoff),
      paymentDate: formatDateOnly(p.paymentDate),
    }));
  }

  public async getPeriodById(auth: AdminAuthorizationContext, id: string) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const hasAny =
        (await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_SETTINGS', 'READ')) ||
        (await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_PROCESSING', 'READ')) ||
        (await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_REVIEW', 'READ'));
      if (!hasAny) {
        throw ApiError.forbidden('Explicit payroll capability required', 'FORBIDDEN');
      }
    }
    const p = await prisma.payrollPeriod.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!p) throw ApiError.notFound('Payroll period not found', 'PAYROLL_PERIOD_NOT_FOUND');
    return {
      ...p,
      periodStart: formatDateOnly(p.periodStart),
      periodEnd: formatDateOnly(p.periodEnd),
      attendanceCutoff: formatDateOnly(p.attendanceCutoff),
      paymentDate: formatDateOnly(p.paymentDate),
    };
  }
}

export const payrollPolicyService = new PayrollPolicyService();
