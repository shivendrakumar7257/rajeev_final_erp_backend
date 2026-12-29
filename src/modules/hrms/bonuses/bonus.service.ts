import type { AwardCategory, BonusAwardStatus, PayrollExternalInputCategory, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { formatDateOnly, getTodayIsoDateUtc, isPrismaUniqueError, parseIsoDateOnly } from '../hrms.constants.js';
import { buildCsvBuffer, buildXlsxBuffer, requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { d, dAdd, formatMoney, ZERO } from '../payroll/payroll-decimal.js';
import { phase12NotificationService } from '../phase12/phase12-notification.service.js';
import { phase12PayrollIntegrationService } from '../phase12/phase12-payroll-integration.service.js';
import {
  diffWholeMonths,
  nextBonusAwardCode,
  requirePhase12Scope,
  resolveEmployeePayrollBranch,
} from '../phase12/phase12.helpers.js';
import {
  calculateBonusOrIncentive,
  validateIncentiveSlabs,
  type IncentiveSlabInput,
} from './incentive-calculator.engine.js';

function externalCategoryForAward(cat: AwardCategory): PayrollExternalInputCategory {
  switch (cat) {
    case 'STATUTORY_BONUS':
      return 'STATUTORY_BONUS';
    case 'ADDITIONAL_DUTY_INCENTIVE':
    case 'NIGHT_DUTY_INCENTIVE':
      return 'ADDITIONAL_DUTY_INCENTIVE';
    case 'INCENTIVE':
      return 'INCENTIVE';
    default:
      return 'BONUS';
  }
}

function serializeAward(a: {
  id: string;
  organizationId: string;
  employeeProfileId: string;
  payrollBranchId: string;
  policyVersionId: string;
  awardCode: string;
  awardCategory: AwardCategory;
  earningPeriodStart: Date;
  earningPeriodEnd: Date;
  sourceEventKey: string;
  calculatedAmount: Prisma.Decimal;
  approvedAmount: Prisma.Decimal;
  currency: string;
  reason: string;
  targetPayrollPeriodId: string | null;
  status: BonusAwardStatus;
  settlementStatus: string;
  rejectionReason: string | null;
  cancellationReason: string | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  employeeProfile?: { employeeCode: string; user: { fullName: string } };
  payrollBranch?: { branchCode: string; branchName: string };
}) {
  return {
    id: a.id,
    organizationId: a.organizationId,
    employeeProfileId: a.employeeProfileId,
    ...(a.employeeProfile ? { employeeCode: a.employeeProfile.employeeCode, employeeName: a.employeeProfile.user.fullName } : {}),
    payrollBranchId: a.payrollBranchId,
    payrollBranch: a.payrollBranch ?? null,
    policyVersionId: a.policyVersionId,
    awardCode: a.awardCode,
    awardCategory: a.awardCategory,
    earningPeriodStart: formatDateOnly(a.earningPeriodStart),
    earningPeriodEnd: formatDateOnly(a.earningPeriodEnd),
    sourceEventKey: a.sourceEventKey,
    calculatedAmount: formatMoney(a.calculatedAmount),
    approvedAmount: formatMoney(a.approvedAmount),
    currency: a.currency,
    reason: a.reason,
    targetPayrollPeriodId: a.targetPayrollPeriodId,
    status: a.status,
    settlementStatus: a.settlementStatus,
    rejectionReason: a.rejectionReason,
    cancellationReason: a.cancellationReason,
    approvedBy: a.approvedBy,
    approvedAt: a.approvedAt ? a.approvedAt.toISOString() : null,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export class BonusService {
  // ==========================================================================
  // Award Types
  // ==========================================================================

  public async createBonusType(
    auth: AdminAuthorizationContext,
    input: { awardTypeCode?: string; awardTypeName: string; description?: string | null; category: AwardCategory; isStatutory: boolean; isTaxable: boolean },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, ['HR_BONUS_POLICY', 'HR_BONUS_MANAGEMENT'], 'WRITE');
    const code = (
      input.awardTypeCode ??
      input.awardTypeName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30)
    ).toUpperCase();
    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.compensationAwardType.create({
          data: {
            organizationId: auth.organizationId,
            awardTypeCode: code,
            awardTypeName: input.awardTypeName.trim(),
            description: input.description ?? null,
            category: input.category,
            isStatutory: input.isStatutory,
            isTaxable: input.isTaxable,
            createdBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'BONUS_TYPE_CREATED',
            entityType: 'CompensationAwardType',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { awardTypeCode: code, category: created.category, isStatutory: created.isStatutory },
          },
          tx,
        );
        return created;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(`Award type code "${code}" already exists`, 'DUPLICATE_BONUS_TYPE');
      }
      throw err;
    }
  }

  public async listBonusTypes(auth: AdminAuthorizationContext, includeInactive = false) {
    await requirePhase12Scope(auth, ['HR_BONUS_POLICY', 'HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'READ');
    return prisma.compensationAwardType.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: { awardTypeName: 'asc' },
    });
  }

  public async getBonusTypeById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_BONUS_POLICY', 'HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'READ');
    const row = await prisma.compensationAwardType.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!row) throw ApiError.notFound('Bonus type not found', 'BONUS_TYPE_NOT_FOUND');
    return row;
  }

  public async updateBonusType(
    auth: AdminAuthorizationContext,
    id: string,
    input: { awardTypeName?: string; description?: string | null; isTaxable?: boolean },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_BONUS_POLICY', 'WRITE');
    const row = await prisma.compensationAwardType.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!row) throw ApiError.notFound('Bonus type not found', 'BONUS_TYPE_NOT_FOUND');
    const updated = await prisma.compensationAwardType.update({ where: { id }, data: { ...input, updatedBy: auth.userId } });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BONUS_TYPE_UPDATED',
      entityType: 'CompensationAwardType',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { awardTypeCode: updated.awardTypeCode },
    });
    return updated;
  }

  public async setBonusTypeStatus(auth: AdminAuthorizationContext, id: string, isActive: boolean, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_BONUS_POLICY', 'WRITE');
    const row = await prisma.compensationAwardType.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!row) throw ApiError.notFound('Bonus type not found', 'BONUS_TYPE_NOT_FOUND');
    const updated = await prisma.compensationAwardType.update({ where: { id }, data: { isActive, updatedBy: auth.userId } });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BONUS_TYPE_STATUS_CHANGED',
      entityType: 'CompensationAwardType',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { isActive },
    });
    return updated;
  }

  // ==========================================================================
  // Bonus Policies & Versions
  // ==========================================================================

  public async createBonusPolicy(
    auth: AdminAuthorizationContext,
    input: {
      awardTypeId: string;
      policyCode?: string;
      policyName: string;
      description?: string | null;
      initialVersion?: {
        calculationMethod:
          | 'FIXED'
          | 'PERCENTAGE_OF_COMPONENT'
          | 'PERCENTAGE_OF_ELIGIBLE_EARNINGS'
          | 'PER_ELIGIBLE_SHIFT'
          | 'PER_ELIGIBLE_DAY'
          | 'TARGET_SLAB'
          | 'MANUAL_APPROVED_AMOUNT';
        fixedAmount?: string | null;
        percentageRate?: string | null;
        eligibleComponentCodes: string[];
        perUnitAmount?: string | null;
        minServiceMonths: number;
        minQualifyingAttendance?: string | null;
        maxAwardAmount?: string | null;
        frequency: string;
        preventOverlapWithOt: boolean;
        approvalWorkflowId?: string | null;
        effectiveFrom: string;
        effectiveTo?: string | null;
        applicabilities: Array<{
          applicabilityType: string;
          branchId?: string | null;
          departmentId?: string | null;
          designationId?: string | null;
          employmentType?: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN' | 'CONSULTANT' | 'PROBATION' | null;
        }>;
        slabs: IncentiveSlabInput[];
        metricSource?: string;
      };
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_BONUS_POLICY', 'WRITE');
    const awardType = await prisma.compensationAwardType.findFirst({ where: { id: input.awardTypeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!awardType) throw ApiError.notFound('Award type not found', 'BONUS_TYPE_NOT_FOUND');

    if (input.initialVersion?.slabs.length) {
      validateIncentiveSlabs(input.initialVersion.slabs);
    }

    const code = (input.policyCode ?? `BP_${input.policyName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 24)}`).toUpperCase();
    return prisma.$transaction(async (tx) => {
      const policy = await tx.bonusPolicy.create({
        data: {
          organizationId: auth.organizationId,
          awardTypeId: input.awardTypeId,
          policyCode: code,
          policyName: input.policyName.trim(),
          description: input.description ?? null,
          createdBy: auth.userId,
        },
      });
      let version = null;
      if (input.initialVersion) {
        version = await this.insertPolicyVersionTx(tx, policy.id, 1, input.initialVersion, auth.userId);
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BONUS_POLICY_CREATED',
          entityType: 'BonusPolicy',
          entityId: policy.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyCode: code },
        },
        tx,
      );
      return { ...policy, versions: version ? [version] : [] };
    });
  }

  private async insertPolicyVersionTx(
    tx: Prisma.TransactionClient,
    policyId: string,
    versionNumber: number,
    iv: NonNullable<Parameters<BonusService['createBonusPolicy']>[1]['initialVersion']>,
    actorId: string,
  ) {
    if (iv.slabs.length > 0) {
      validateIncentiveSlabs(iv.slabs);
    }
    const ver = await tx.bonusPolicyVersion.create({
      data: {
        policyId,
        versionNumber,
        status: 'DRAFT',
        calculationMethod: iv.calculationMethod,
        fixedAmount: iv.fixedAmount ? d(iv.fixedAmount) : null,
        percentageRate: iv.percentageRate ? d(iv.percentageRate) : null,
        eligibleComponentCodes: iv.eligibleComponentCodes,
        perUnitAmount: iv.perUnitAmount ? d(iv.perUnitAmount) : null,
        minServiceMonths: iv.minServiceMonths,
        minQualifyingAttendance: iv.minQualifyingAttendance ? d(iv.minQualifyingAttendance) : null,
        maxAwardAmount: iv.maxAwardAmount ? d(iv.maxAwardAmount) : null,
        frequency: iv.frequency,
        preventOverlapWithOt: iv.preventOverlapWithOt,
        approvalWorkflowId: iv.approvalWorkflowId ?? null,
        effectiveFrom: parseIsoDateOnly(iv.effectiveFrom),
        effectiveTo: iv.effectiveTo ? parseIsoDateOnly(iv.effectiveTo) : null,
        createdBy: actorId,
        applicabilities: iv.applicabilities.length
          ? { create: iv.applicabilities }
          : undefined,
      },
    });
    if (iv.slabs.length > 0) {
      const rule = await tx.incentiveRule.create({
        data: {
          policyVersionId: ver.id,
          ruleName: `Slab Rule v${versionNumber}`,
          metricSource: iv.metricSource ?? 'PERFORMANCE_METRIC',
          maxCapAmount: iv.maxAwardAmount ? d(iv.maxAwardAmount) : null,
        },
      });
      await tx.incentiveSlab.createMany({
        data: iv.slabs.map((s) => ({
          ruleId: rule.id,
          minValue: d(s.minValue),
          maxValue: s.maxValue !== null && s.maxValue !== undefined ? d(s.maxValue) : null,
          awardAmount: s.awardAmount !== null && s.awardAmount !== undefined ? d(s.awardAmount) : null,
          awardPercentage: s.awardPercentage !== null && s.awardPercentage !== undefined ? d(s.awardPercentage) : null,
          slabOrder: s.slabOrder,
        })),
      });
    }
    return tx.bonusPolicyVersion.findUniqueOrThrow({
      where: { id: ver.id },
      include: { applicabilities: true, rules: { include: { slabs: { orderBy: { slabOrder: 'asc' } } } } },
    });
  }

  public async listBonusPolicies(auth: AdminAuthorizationContext) {
    await requirePhase12Scope(auth, ['HR_BONUS_POLICY', 'HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'READ');
    return prisma.bonusPolicy.findMany({
      where: { organizationId: auth.organizationId },
      include: {
        awardType: true,
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: { applicabilities: true, rules: { include: { slabs: { orderBy: { slabOrder: 'asc' } } } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getBonusPolicyById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_BONUS_POLICY', 'HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'READ');
    const row = await prisma.bonusPolicy.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        awardType: true,
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: { applicabilities: true, rules: { include: { slabs: { orderBy: { slabOrder: 'asc' } } } } },
        },
      },
    });
    if (!row) throw ApiError.notFound('Bonus policy not found', 'BONUS_POLICY_NOT_FOUND');
    return row;
  }

  public async updateBonusPolicy(
    auth: AdminAuthorizationContext,
    id: string,
    input: { policyName?: string; description?: string | null; isActive?: boolean },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_BONUS_POLICY', 'WRITE');
    const row = await prisma.bonusPolicy.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!row) throw ApiError.notFound('Bonus policy not found', 'BONUS_POLICY_NOT_FOUND');
    const updated = await prisma.bonusPolicy.update({ where: { id }, data: { ...input, updatedBy: auth.userId } });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BONUS_POLICY_UPDATED',
      entityType: 'BonusPolicy',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { policyCode: updated.policyCode },
    });
    return updated;
  }

  public async createBonusPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    iv: NonNullable<Parameters<BonusService['createBonusPolicy']>[1]['initialVersion']>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_BONUS_POLICY', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const pol = await tx.bonusPolicy.findFirst({
        where: { id: policyId, organizationId: auth.organizationId },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!pol) throw ApiError.notFound('Bonus policy not found', 'BONUS_POLICY_NOT_FOUND');
      const nextVer = (pol.versions[0]?.versionNumber ?? 0) + 1;
      const version = await this.insertPolicyVersionTx(tx, policyId, nextVer, iv, auth.userId);
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BONUS_POLICY_VERSION_CREATED',
          entityType: 'BonusPolicyVersion',
          entityId: version.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyId, versionNumber: nextVer },
        },
        tx,
      );
      return version;
    });
  }

  public async publishBonusPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_BONUS_POLICY', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const ver = await tx.bonusPolicyVersion.findFirst({
        where: { id: versionId, policyId, policy: { organizationId: auth.organizationId } },
      });
      if (!ver) throw ApiError.notFound('Bonus policy version not found', 'POLICY_VERSION_NOT_FOUND');
      const todayIso = getTodayIsoDateUtc();
      const targetStatus = formatDateOnly(ver.effectiveFrom) > todayIso ? 'SCHEDULED' : 'PUBLISHED';
      const updated = await tx.bonusPolicyVersion.update({
        where: { id: versionId },
        data: { status: targetStatus, publishedBy: auth.userId, publishedAt: new Date() },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BONUS_POLICY_PUBLISHED',
          entityType: 'BonusPolicyVersion',
          entityId: versionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyId, versionNumber: ver.versionNumber, status: targetStatus },
        },
        tx,
      );
      return updated;
    });
  }

  // ==========================================================================
  // Incentive Metric Inputs
  // ==========================================================================

  public async createMetricInput(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      metricSource: string;
      metricCode: string;
      metricValue: string;
      periodStart: string;
      periodEnd: string;
      sourceReference: string;
      verified: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_INCENTIVE_MANAGEMENT', 'WRITE');
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    try {
      const created = await prisma.incentiveMetricInput.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: input.employeeProfileId,
          metricSource: input.metricSource,
          metricCode: input.metricCode.trim().toUpperCase(),
          metricValue: d(input.metricValue),
          periodStart: parseIsoDateOnly(input.periodStart),
          periodEnd: parseIsoDateOnly(input.periodEnd),
          sourceReference: input.sourceReference,
          status: input.verified ? 'VERIFIED' : 'UNVERIFIED',
          verifiedBy: input.verified ? auth.userId : null,
          verifiedAt: input.verified ? new Date() : null,
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'INCENTIVE_METRIC_CREATED',
        entityType: 'IncentiveMetricInput',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { metricCode: created.metricCode, status: created.status },
      });
      return { ...created, metricValue: created.metricValue.toFixed(4) };
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Duplicate incentive metric source reference', 'DUPLICATE_METRIC');
      }
      throw err;
    }
  }

  public async previewMetricImport(
    auth: AdminAuthorizationContext,
    rows: Array<{ employeeProfileId: string; metricCode: string; sourceReference: string; metricValue: string }>,
  ) {
    await requirePhase12Scope(auth, 'HR_INCENTIVE_MANAGEMENT', 'WRITE');
    const valid: number[] = [];
    const errors: Array<{ row: number; message: string }> = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i]!;
      const emp = await prisma.employeeProfile.findFirst({ where: { id: r.employeeProfileId, organizationId: auth.organizationId }, select: { id: true } });
      if (!emp) {
        errors.push({ row: i + 1, message: 'Employee not found in organization' });
      } else if (d(r.metricValue).lt(ZERO)) {
        errors.push({ row: i + 1, message: 'Metric value cannot be negative' });
      } else {
        valid.push(i + 1);
      }
    }
    return { totalRows: rows.length, validCount: valid.length, errorCount: errors.length, errors };
  }

  public async confirmMetricImport(
    auth: AdminAuthorizationContext,
    rows: Array<Parameters<BonusService['createMetricInput']>[1]>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_INCENTIVE_MANAGEMENT', 'WRITE');
    let imported = 0;
    const errors: Array<{ row: number; message: string }> = [];
    for (let i = 0; i < rows.length; i += 1) {
      try {
        await this.createMetricInput(auth, rows[i]!, meta);
        imported += 1;
      } catch (err) {
        errors.push({ row: i + 1, message: err instanceof Error ? err.message : 'Import failed' });
      }
    }
    return { totalRows: rows.length, imported, failed: errors.length, errors };
  }

  // ==========================================================================
  // Calculation, Creation, Bulk Operations & Approval
  // ==========================================================================

  private async evaluateForEmployee(
    organizationId: string,
    input: {
      employeeProfileId: string;
      policyVersionId: string;
      earningPeriodStart: string;
      earningPeriodEnd: string;
      baseAmount?: string | null;
      unitCount?: string | null;
      metricValue?: string | null;
      manualAmount?: string | null;
      requireVerifiedMetric?: boolean;
    },
  ) {
    const pv = await prisma.bonusPolicyVersion.findFirst({
      where: { id: input.policyVersionId, policy: { organizationId } },
      include: {
        policy: { include: { awardType: true } },
        applicabilities: true,
        rules: { include: { slabs: { orderBy: { slabOrder: 'asc' } } } },
      },
    });
    if (!pv) throw ApiError.notFound('Bonus policy version not found', 'POLICY_VERSION_NOT_FOUND');

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId },
      include: {
        user: { select: { id: true, fullName: true, isActive: true } },
        departmentAssignments: { where: { effectiveTo: null }, orderBy: [{ isPrimary: 'desc' }], take: 1 },
        salaryAssignments: { where: { status: 'ACTIVE' }, orderBy: { effectiveFrom: 'desc' }, take: 1 },
      },
    });
    if (!emp || !emp.user.isActive) {
      return { eligible: false, reasons: ['EMPLOYEE_INACTIVE'], pv, emp: null, calc: null };
    }

    const reasons: string[] = [];
    const periodEnd = parseIsoDateOnly(input.earningPeriodEnd);
    const serviceMonths = diffWholeMonths(emp.joiningDate, periodEnd);
    if (serviceMonths < pv.minServiceMonths) {
      reasons.push(`MIN_SERVICE_MONTHS_NOT_MET:${serviceMonths}<${pv.minServiceMonths}`);
    }
    if (formatDateOnly(emp.joiningDate) > input.earningPeriodEnd) {
      reasons.push('JOINED_AFTER_EARNING_PERIOD');
    }

    const deptId = emp.departmentAssignments[0]?.departmentId ?? null;
    const branchId = emp.salaryAssignments[0]?.payrollBranchId ?? emp.departmentAssignments[0]?.branchId ?? null;
    const desigId = emp.departmentAssignments[0]?.designationId ?? null;

    if (pv.applicabilities.length > 0) {
      const matched = pv.applicabilities.some((app) => {
        if (app.applicabilityType === 'ORGANIZATION') return true;
        if (app.applicabilityType === 'BRANCH' && app.branchId === branchId) return true;
        if (app.applicabilityType === 'DEPARTMENT' && app.departmentId === deptId) return true;
        if (app.applicabilityType === 'DESIGNATION' && app.designationId === desigId) return true;
        if (app.applicabilityType === 'EMPLOYMENT_TYPE' && app.employmentType === emp.employmentType) return true;
        return false;
      });
      if (!matched) reasons.push('APPLICABILITY_NOT_MATCHED');
    }

    // If requireVerifiedMetric, ensure verified metric exists in DB
    let effectiveMetric = input.metricValue;
    if (input.requireVerifiedMetric) {
      const verifiedMetric = await prisma.incentiveMetricInput.findFirst({
        where: {
          organizationId,
          employeeProfileId: emp.id,
          status: 'VERIFIED',
          periodStart: { lte: periodEnd },
          periodEnd: { gte: parseIsoDateOnly(input.earningPeriodStart) },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!verifiedMetric) {
        reasons.push('UNVERIFIED_OR_MISSING_METRIC');
      } else if (effectiveMetric === undefined || effectiveMetric === null) {
        effectiveMetric = verifiedMetric.metricValue.toString();
      }
    }

    const resolvedBase = input.baseAmount ?? emp.salaryAssignments[0]?.monthlyGross?.toString() ?? '0';
    const slabs = pv.rules[0]?.slabs ?? [];

    const calc = calculateBonusOrIncentive({
      method: pv.calculationMethod,
      fixedAmount: pv.fixedAmount,
      percentageRate: pv.percentageRate,
      baseAmount: resolvedBase,
      perUnitAmount: pv.perUnitAmount,
      unitCount: input.unitCount ?? '0',
      metricValue: effectiveMetric ?? '0',
      manualAmount: input.manualAmount ?? '0',
      slabs,
      maxAwardAmount: pv.maxAwardAmount,
    });

    return { eligible: reasons.length === 0, reasons, pv, emp, branchId, calc };
  }

  public async previewAward(auth: AdminAuthorizationContext, input: Parameters<BonusService['evaluateForEmployee']>[1]) {
    await requirePhase12Scope(auth, ['HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'READ');
    const res = await this.evaluateForEmployee(auth.organizationId, input);
    return {
      eligible: res.eligible,
      reasons: res.reasons,
      calculatedAmount: res.calc ? formatMoney(res.calc.finalAmount) : '0.00',
      explanation: res.calc?.explanation ?? null,
    };
  }

  public async calculateAndCreateAward(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      policyVersionId: string;
      earningPeriodStart: string;
      earningPeriodEnd: string;
      targetPayrollPeriodId?: string | null;
      baseAmount?: string | null;
      unitCount?: string | null;
      metricValue?: string | null;
      manualAmount?: string | null;
      sourceEventKey?: string;
      reason: string;
      requireVerifiedMetric?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, ['HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'WRITE');
    const res = await this.evaluateForEmployee(auth.organizationId, input);
    const emp = res.emp;
    const calc = res.calc;
    if (!res.eligible || !emp || !calc) {
      throw ApiError.conflict(`Employee not eligible for award: ${res.reasons.join(', ')}`, 'BONUS_INELIGIBLE');
    }
    const branchId = res.branchId ?? (await resolveEmployeePayrollBranch(auth.organizationId, emp.id));
    const sourceEventKey = input.sourceEventKey ?? `${input.earningPeriodStart}_${input.earningPeriodEnd}`;
    const cat = res.pv.policy.awardType.category;
    const prefix = cat === 'STATUTORY_BONUS' ? 'SBON' : cat.includes('INCENTIVE') ? 'INC' : 'BON';

    try {
      return await prisma.$transaction(async (tx) => {
        const awardCode = await nextBonusAwardCode(tx, auth.organizationId, prefix);
        const created = await tx.employeeBonusAward.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            payrollBranchId: branchId,
            policyVersionId: res.pv.id,
            awardCode,
            awardCategory: cat,
            earningPeriodStart: parseIsoDateOnly(input.earningPeriodStart),
            earningPeriodEnd: parseIsoDateOnly(input.earningPeriodEnd),
            sourceEventKey,
            calculatedAmount: calc.finalAmount,
            approvedAmount: ZERO,
            reason: input.reason,
            targetPayrollPeriodId: input.targetPayrollPeriodId ?? null,
            status: 'DRAFT',
            createdBy: auth.userId,
          },
          include: {
            employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
            payrollBranch: { select: { branchCode: true, branchName: true } },
          },
        });
        await tx.bonusCalculationSnapshot.create({
          data: {
            awardId: created.id,
            inputsJson: {
              baseAmount: input.baseAmount ?? null,
              unitCount: input.unitCount ?? null,
              metricValue: input.metricValue ?? null,
            },
            outputsJson: { explanation: calc.explanation, finalAmount: formatMoney(calc.finalAmount) },
            roundingDelta: calc.roundingDelta,
            finalAmount: calc.finalAmount,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'BONUS_AWARD_CREATED',
            entityType: 'EmployeeBonusAward',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { awardCode, calculatedAmount: formatMoney(calc.finalAmount) },
          },
          tx,
        );
        return serializeAward(created);
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Duplicate bonus award for this employee, policy version, and source event',
          'DUPLICATE_BONUS_AWARD',
        );
      }
      throw err;
    }
  }

  public async bulkPreview(
    auth: AdminAuthorizationContext,
    input: { policyVersionId: string; earningPeriodStart: string; earningPeriodEnd: string; employeeProfileIds: string[] },
  ) {
    await requirePhase12Scope(auth, ['HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'READ');
    const results = [];
    for (const empId of Array.from(new Set(input.employeeProfileIds))) {
      const r = await this.evaluateForEmployee(auth.organizationId, {
        employeeProfileId: empId,
        policyVersionId: input.policyVersionId,
        earningPeriodStart: input.earningPeriodStart,
        earningPeriodEnd: input.earningPeriodEnd,
      });
      results.push({
        employeeProfileId: empId,
        eligible: r.eligible,
        reasons: r.reasons,
        calculatedAmount: r.calc ? formatMoney(r.calc.finalAmount) : '0.00',
      });
    }
    return { total: results.length, eligibleCount: results.filter((x) => x.eligible).length, results };
  }

  public async bulkCreate(
    auth: AdminAuthorizationContext,
    input: {
      policyVersionId: string;
      earningPeriodStart: string;
      earningPeriodEnd: string;
      targetPayrollPeriodId?: string | null;
      employeeProfileIds: string[];
      reason: string;
      sourceEventKey?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, ['HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'WRITE');
    const created = [];
    const failed: Array<{ employeeProfileId: string; error: string }> = [];
    for (const empId of Array.from(new Set(input.employeeProfileIds))) {
      try {
        const award = await this.calculateAndCreateAward(
          auth,
          {
            employeeProfileId: empId,
            policyVersionId: input.policyVersionId,
            earningPeriodStart: input.earningPeriodStart,
            earningPeriodEnd: input.earningPeriodEnd,
            targetPayrollPeriodId: input.targetPayrollPeriodId,
            sourceEventKey: input.sourceEventKey,
            reason: input.reason,
          },
          meta,
        );
        created.push(award);
      } catch (err) {
        failed.push({ employeeProfileId: empId, error: err instanceof Error ? err.message : 'Failed' });
      }
    }
    return { createdCount: created.length, failedCount: failed.length, created, failed };
  }

  public async submitAward(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, ['HR_BONUS_MANAGEMENT', 'HR_INCENTIVE_MANAGEMENT'], 'WRITE');
    const award = await prisma.employeeBonusAward.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!award) throw ApiError.notFound('Bonus award not found', 'BONUS_AWARD_NOT_FOUND');
    if (award.status !== 'DRAFT') {
      throw ApiError.conflict(`Cannot submit award in status ${award.status}`, 'INVALID_STATE_TRANSITION');
    }
    const updated = await prisma.employeeBonusAward.update({ where: { id }, data: { status: 'SUBMITTED' } });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BONUS_AWARD_SUBMITTED',
      entityType: 'EmployeeBonusAward',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { awardCode: award.awardCode },
    });
    return serializeAward(updated);
  }

  public async approveAward(
    auth: AdminAuthorizationContext,
    id: string,
    input: { approvedAmount?: string; targetPayrollPeriodId?: string | null; remarks?: string | null },
    meta: RequestAuditMeta,
  ) {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "employee_bonus_awards" WHERE "id" = ${id}::uuid FOR UPDATE`;

      const award = await tx.employeeBonusAward.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: { employeeProfile: { select: { userId: true } } },
      });
      if (!award) throw ApiError.notFound('Bonus award not found', 'BONUS_AWARD_NOT_FOUND');

      const cap = award.awardCategory.includes('INCENTIVE') ? 'HR_INCENTIVE_APPROVAL' : 'HR_BONUS_APPROVAL';
      await requirePhase12Scope(auth, cap, 'WRITE', award.payrollBranchId);

      // Strict maker-checker: prevent beneficiary self-approval
      if (award.employeeProfile.userId === auth.userId || award.createdBy === auth.userId) {
        throw ApiError.forbidden('You cannot approve a bonus award for yourself or created by yourself', 'SELF_APPROVAL_FORBIDDEN');
      }
      if (!['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'].includes(award.status)) {
        throw ApiError.conflict(`Cannot approve award in status ${award.status}`, 'INVALID_STATE_TRANSITION');
      }

      const approvedAmt = input.approvedAmount ? d(input.approvedAmount) : award.calculatedAmount;
      const targetPeriodId = input.targetPayrollPeriodId ?? award.targetPayrollPeriodId;
      let externalInputRef: string | null = null;
      let settlementStatus: 'PENDING' | 'RESERVED_FOR_PAYROLL' | 'ADJUSTMENT_REQUIRED' = 'PENDING';

      if (targetPeriodId) {
        const lockedRun = await tx.payrollRun.findFirst({
          where: {
            organizationId: auth.organizationId,
            payrollPeriodId: targetPeriodId,
            status: { in: ['LOCKED', 'PARTIALLY_PAID', 'PAID'] },
          },
        });
        if (lockedRun) {
          // NEVER mutate locked payroll — create future adjustment requirement!
          await tx.payrollArrearsRequirement.create({
            data: {
              organizationId: auth.organizationId,
              employeeProfileId: award.employeeProfileId,
              affectedPeriodId: targetPeriodId,
              deltaAmount: approvedAmt,
              currency: award.currency,
              reason: `Approved bonus ${award.awardCode} after payroll lock`,
              status: 'PENDING_REVIEW',
              createdBy: auth.userId,
            },
          });
          settlementStatus = 'ADJUSTMENT_REQUIRED';
        } else {
          externalInputRef = `BONUS_${award.awardCode}`;
          await phase12PayrollIntegrationService.upsertExternalInput(tx, {
            organizationId: auth.organizationId,
            employeeProfileId: award.employeeProfileId,
            payrollPeriodId: targetPeriodId,
            payrollBranchId: award.payrollBranchId,
            category: externalCategoryForAward(award.awardCategory),
            inputCode: externalInputRef,
            inputName: `${award.awardCategory} (${award.awardCode})`,
            affectsNetPay: true,
            isDeduction: false,
            isRequired: false,
            amount: approvedAmt,
            status: 'VERIFIED',
            sourceModule: 'PHASE_12_BONUSES',
            externalRefId: award.id,
            reservationStatus: 'RESERVED_FOR_PAYROLL',
            verifiedBy: auth.userId,
          });
          await tx.bonusSettlementAllocation.create({
            data: {
              awardId: id,
              payrollPeriodId: targetPeriodId,
              allocatedAmount: approvedAmt,
              status: 'RESERVED_FOR_PAYROLL',
              referenceCode: `ALLOC-${award.awardCode}`,
            },
          });
          settlementStatus = 'RESERVED_FOR_PAYROLL';
        }
      }

      const updated = await tx.employeeBonusAward.update({
        where: { id },
        data: {
          approvedAmount: approvedAmt,
          targetPayrollPeriodId: targetPeriodId,
          externalInputRef,
          settlementStatus,
          status: 'APPROVED',
          approvedBy: auth.userId,
          approvedAt: new Date(),
        },
        include: {
          employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
          payrollBranch: { select: { branchCode: true, branchName: true } },
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BONUS_AWARD_APPROVED',
          entityType: 'EmployeeBonusAward',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { awardCode: award.awardCode, approvedAmount: formatMoney(approvedAmt), settlementStatus },
        },
        tx,
      );
      return { updated, employeeUserId: award.employeeProfile.userId };
    });

    await phase12NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: result.employeeUserId,
      eventType: 'BONUS_APPROVED',
      title: 'Bonus / Incentive Approved',
      message: `An award (${result.updated.awardCode}) has been approved. View details in the portal.`,
      entityType: 'EmployeeBonusAward',
      entityId: id,
      referenceCode: result.updated.awardCode,
      idempotencyKey: `bonus-approved:${id}`,
    });

    return serializeAward(result.updated);
  }

  public async rejectOrCancelAward(
    auth: AdminAuthorizationContext,
    id: string,
    mode: 'REJECT' | 'CANCEL',
    reason: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const award = await tx.employeeBonusAward.findFirst({ where: { id, organizationId: auth.organizationId } });
      if (!award) throw ApiError.notFound('Bonus award not found', 'BONUS_AWARD_NOT_FOUND');
      const cap = award.awardCategory.includes('INCENTIVE') ? 'HR_INCENTIVE_APPROVAL' : 'HR_BONUS_APPROVAL';
      await requirePhase12Scope(auth, cap, 'WRITE', award.payrollBranchId);
      if (award.settlementStatus === 'SETTLED' || award.settlementStatus === 'INCLUDED_IN_LOCKED_PAYROLL') {
        throw ApiError.conflict('Cannot cancel a settled or locked payroll bonus award', 'AWARD_ALREADY_SETTLED');
      }
      const nextStatus: BonusAwardStatus = mode === 'REJECT' ? 'REJECTED' : 'CANCELLED';
      const updated = await tx.employeeBonusAward.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(mode === 'REJECT' ? { rejectionReason: reason } : { cancellationReason: reason }),
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: mode === 'REJECT' ? 'BONUS_AWARD_REJECTED' : 'BONUS_AWARD_CANCELLED',
          entityType: 'EmployeeBonusAward',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { awardCode: award.awardCode, reason },
        },
        tx,
      );
      return serializeAward(updated);
    });
  }

  public async listAwards(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; branchId?: string; employeeId?: string; status?: string },
  ) {
    const scope = await requirePhase12Scope(
      auth,
      ['HR_BONUS_MANAGEMENT', 'HR_BONUS_APPROVAL', 'HR_INCENTIVE_MANAGEMENT', 'HR_INCENTIVE_APPROVAL'],
      'READ',
      query.branchId,
    );
    const where: Prisma.EmployeeBonusAwardWhereInput = {
      organizationId: auth.organizationId,
      ...(query.employeeId ? { employeeProfileId: query.employeeId } : {}),
      ...(query.status ? { status: query.status as BonusAwardStatus } : {}),
      ...(query.branchId ? { payrollBranchId: query.branchId } : !scope.isSuperAdmin ? { payrollBranchId: { in: scope.branchIds } } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.employeeBonusAward.count({ where }),
      prisma.employeeBonusAward.findMany({
        where,
        include: {
          employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
          payrollBranch: { select: { branchCode: true, branchName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { total, page: query.page, limit: query.limit, items: items.map(serializeAward) };
  }

  public async getAwardById(auth: AdminAuthorizationContext, id: string) {
    const award = await prisma.employeeBonusAward.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        payrollBranch: { select: { branchCode: true, branchName: true } },
        snapshots: { orderBy: { createdAt: 'desc' } },
        allocations: true,
      },
    });
    if (!award) throw ApiError.notFound('Bonus award not found', 'BONUS_AWARD_NOT_FOUND');
    await requirePhase12Scope(auth, ['HR_BONUS_MANAGEMENT', 'HR_BONUS_APPROVAL', 'HR_INCENTIVE_MANAGEMENT', 'HR_INCENTIVE_APPROVAL'], 'READ', award.payrollBranchId);
    return { ...serializeAward(award), snapshots: award.snapshots, allocations: award.allocations };
  }

  public async getAwardHistory(auth: AdminAuthorizationContext, id: string) {
    const detail = await this.getAwardById(auth, id);
    return { awardId: id, snapshots: detail.snapshots, allocations: detail.allocations };
  }

  public async listMyAwards(auth: AdminAuthorizationContext, incentivesOnly: boolean) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.employeeBonusAward.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        status: 'APPROVED',
        ...(incentivesOnly ? { awardCategory: { in: ['INCENTIVE', 'ADDITIONAL_DUTY_INCENTIVE', 'NIGHT_DUTY_INCENTIVE'] } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(serializeAward);
  }

  public async getMyAwardById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const row = await prisma.employeeBonusAward.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id, status: 'APPROVED' },
    });
    if (!row) throw ApiError.notFound('Bonus award not found', 'BONUS_AWARD_NOT_FOUND');
    return serializeAward(row);
  }

  public async getDashboard(auth: AdminAuthorizationContext, branchId?: string) {
    const scope = await requirePhase12Scope(auth, ['HR_BONUS_MANAGEMENT', 'HR_BONUS_APPROVAL', 'HR_INCENTIVE_MANAGEMENT'], 'READ', branchId);
    const rows = await prisma.employeeBonusAward.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(branchId ? { payrollBranchId: branchId } : !scope.isSuperAdmin ? { payrollBranchId: { in: scope.branchIds } } : {}),
      },
    });
    let approvedTotal = ZERO;
    let pendingIncentives = 0;
    for (const r of rows) {
      if (r.status === 'APPROVED') approvedTotal = dAdd(approvedTotal, r.approvedAmount);
      if (r.awardCategory.includes('INCENTIVE') && ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'].includes(r.status)) pendingIncentives += 1;
    }
    return {
      totalAwards: rows.length,
      approvedBonus: formatMoney(approvedTotal),
      pendingIncentives,
    };
  }

  public async exportAwards(auth: AdminAuthorizationContext, format: 'csv' | 'xlsx', branchId?: string) {
    const list = await this.listAwards(auth, { page: 1, limit: env.HRMS_FINANCIAL_EXPORT_MAX_ROWS, branchId });
    const cols = [
      { key: 'awardCode' as const, header: 'Award Code', width: 16 },
      { key: 'employeeCode' as const, header: 'Employee Code', width: 16 },
      { key: 'employeeName' as const, header: 'Employee Name', width: 24 },
      { key: 'awardCategory' as const, header: 'Category', width: 24 },
      { key: 'calculatedAmount' as const, header: 'Calculated', width: 14 },
      { key: 'approvedAmount' as const, header: 'Approved', width: 14 },
      { key: 'status' as const, header: 'Status', width: 16 },
      { key: 'settlementStatus' as const, header: 'Settlement', width: 22 },
    ];
    if (format === 'csv') {
      return {
        buffer: buildCsvBuffer(cols, list.items as unknown as Array<Record<string, unknown>>),
        filename: 'bonus-incentive-report.csv',
        mimeType: 'text/csv; charset=utf-8',
      };
    }
    return {
      buffer: await buildXlsxBuffer('Bonus & Incentives', cols, list.items as unknown as Array<Record<string, unknown>>),
      filename: 'bonus-incentive-report.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
}

export const bonusService = new BonusService();
