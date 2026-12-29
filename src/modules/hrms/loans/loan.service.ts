import type { LoanCategory, LoanStatus, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import { computeContentSha256, encryptPhase12Document } from '../../../utils/statutory-security.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import {
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { buildCsvBuffer, buildXlsxBuffer, requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { d, dAdd, dDiv, dMax, dMin, dMul, dSub, formatMoney, ZERO } from '../payroll/payroll-decimal.js';
import { phase12NotificationService } from '../phase12/phase12-notification.service.js';
import { phase12PayrollIntegrationService } from '../phase12/phase12-payroll-integration.service.js';
import {
  diffWholeMonths,
  nextLoanCode,
  requirePhase12Scope,
  resolveEmployeePayrollBranch,
} from '../phase12/phase12.helpers.js';
import { calculateLoanEmiSchedule, serializeEmiResult } from './emi-calculator.engine.js';
import { generateLoanStatementPdf } from './loan.pdf.js';

function serializeLoanType(row: {
  id: string;
  organizationId: string;
  loanTypeCode: string;
  loanTypeName: string;
  description: string | null;
  category: LoanCategory;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    loanTypeCode: row.loanTypeCode,
    loanTypeName: row.loanTypeName,
    description: row.description,
    category: row.category,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeLoanPolicyVersion(v: {
  id: string;
  policyId: string;
  versionNumber: number;
  status: string;
  applicableBranchIds: Prisma.JsonValue;
  applicableDepartmentIds: Prisma.JsonValue;
  applicableEmploymentTypes: Prisma.JsonValue;
  minServiceMonths: number;
  allowDuringProbation: boolean;
  minLoanAmount: Prisma.Decimal;
  maxLoanAmount: Prisma.Decimal;
  maxSalaryMultiple: Prisma.Decimal | null;
  minRepaymentMonths: number;
  maxRepaymentMonths: number;
  interestMethod: string;
  annualInterestRate: Prisma.Decimal;
  allowInterestFree: boolean;
  maxConcurrentLoans: number;
  maxSalaryRecoveryPercent: Prisma.Decimal;
  minRemainingSalary: Prisma.Decimal;
  requiredDocuments: Prisma.JsonValue;
  allowEarlyRepayment: boolean;
  approvalWorkflowId: string | null;
  repaymentStartRule: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
}) {
  return {
    ...v,
    minLoanAmount: formatMoney(v.minLoanAmount),
    maxLoanAmount: formatMoney(v.maxLoanAmount),
    maxSalaryMultiple: v.maxSalaryMultiple ? v.maxSalaryMultiple.toFixed(4) : null,
    annualInterestRate: v.annualInterestRate.toFixed(4),
    maxSalaryRecoveryPercent: v.maxSalaryRecoveryPercent.toFixed(2),
    minRemainingSalary: formatMoney(v.minRemainingSalary),
    effectiveFrom: formatDateOnly(v.effectiveFrom),
    effectiveTo: v.effectiveTo ? formatDateOnly(v.effectiveTo) : null,
    publishedAt: v.publishedAt ? v.publishedAt.toISOString() : null,
    createdAt: v.createdAt.toISOString(),
  };
}

function serializeLoan(l: {
  id: string;
  organizationId: string;
  employeeProfileId: string;
  payrollBranchId: string;
  applicationId: string | null;
  loanNumber: string;
  loanTypeId: string;
  policyVersionId: string;
  category: LoanCategory;
  approvedPrincipal: Prisma.Decimal;
  disbursedAmount: Prisma.Decimal;
  interestMethod: string;
  annualInterestRate: Prisma.Decimal;
  repaymentMonths: number;
  monthlyEmi: Prisma.Decimal;
  totalInterest: Prisma.Decimal;
  totalRepayable: Prisma.Decimal;
  outstandingPrincipal: Prisma.Decimal;
  outstandingInterest: Prisma.Decimal;
  outstandingAmount: Prisma.Decimal;
  currency: string;
  repaymentStartDate: Date | null;
  scheduleRevision: number;
  status: LoanStatus;
  approvedBy: string | null;
  approvedAt: Date | null;
  closedAt: Date | null;
  closureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  loanType?: { loanTypeCode: string; loanTypeName: string; category: LoanCategory };
  employeeProfile?: { employeeCode: string; user: { fullName: string } };
  payrollBranch?: { branchCode: string; branchName: string };
}) {
  return {
    id: l.id,
    organizationId: l.organizationId,
    employeeProfileId: l.employeeProfileId,
    ...(l.employeeProfile
      ? {
          employeeCode: l.employeeProfile.employeeCode,
          employeeName: l.employeeProfile.user.fullName,
        }
      : {}),
    payrollBranchId: l.payrollBranchId,
    payrollBranch: l.payrollBranch ?? null,
    applicationId: l.applicationId,
    loanNumber: l.loanNumber,
    loanTypeId: l.loanTypeId,
    loanType: l.loanType ?? null,
    policyVersionId: l.policyVersionId,
    category: l.category,
    approvedPrincipal: formatMoney(l.approvedPrincipal),
    disbursedAmount: formatMoney(l.disbursedAmount),
    interestMethod: l.interestMethod,
    annualInterestRate: l.annualInterestRate.toFixed(4),
    repaymentMonths: l.repaymentMonths,
    monthlyEmi: formatMoney(l.monthlyEmi),
    totalInterest: formatMoney(l.totalInterest),
    totalRepayable: formatMoney(l.totalRepayable),
    outstandingPrincipal: formatMoney(l.outstandingPrincipal),
    outstandingInterest: formatMoney(l.outstandingInterest),
    outstandingAmount: formatMoney(l.outstandingAmount),
    currency: l.currency,
    repaymentStartDate: l.repaymentStartDate ? formatDateOnly(l.repaymentStartDate) : null,
    scheduleRevision: l.scheduleRevision,
    status: l.status,
    approvedBy: l.approvedBy,
    approvedAt: l.approvedAt ? l.approvedAt.toISOString() : null,
    closedAt: l.closedAt ? l.closedAt.toISOString() : null,
    closureReason: l.closureReason,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

export class LoanService {
  // ==========================================================================
  // Loan Types
  // ==========================================================================

  public async createLoanType(
    auth: AdminAuthorizationContext,
    input: { loanTypeCode?: string; loanTypeName: string; description?: string | null; category: LoanCategory },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_LOAN_POLICY', 'WRITE');
    const code = (
      input.loanTypeCode ??
      input.loanTypeName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30)
    ).toUpperCase();

    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.loanType.create({
          data: {
            organizationId: auth.organizationId,
            loanTypeCode: code,
            loanTypeName: input.loanTypeName.trim(),
            description: input.description ?? null,
            category: input.category,
            createdBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LOAN_TYPE_CREATED',
            entityType: 'LoanType',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { loanTypeCode: created.loanTypeCode, category: created.category },
          },
          tx,
        );
        return serializeLoanType(created);
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(`Loan type code "${code}" already exists`, 'DUPLICATE_LOAN_TYPE');
      }
      throw err;
    }
  }

  public async listLoanTypes(auth: AdminAuthorizationContext, includeInactive = false) {
    await requirePhase12Scope(auth, ['HR_LOAN_POLICY', 'HR_LOAN_MANAGEMENT', 'HR_LOAN_APPROVAL'], 'READ');
    const rows = await prisma.loanType.findMany({
      where: {
        organizationId: auth.organizationId,
        deletedAt: null,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: { loanTypeName: 'asc' },
    });
    return rows.map(serializeLoanType);
  }

  public async getLoanTypeById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_LOAN_POLICY', 'HR_LOAN_MANAGEMENT', 'HR_LOAN_APPROVAL'], 'READ');
    const row = await prisma.loanType.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!row) throw ApiError.notFound('Loan type not found', 'LOAN_TYPE_NOT_FOUND');
    return serializeLoanType(row);
  }

  public async updateLoanType(
    auth: AdminAuthorizationContext,
    id: string,
    input: { loanTypeName?: string; description?: string | null; category?: LoanCategory },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_LOAN_POLICY', 'WRITE');
    const updated = await prisma.loanType.updateMany({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
      data: {
        ...(input.loanTypeName !== undefined ? { loanTypeName: input.loanTypeName.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        updatedBy: auth.userId,
      },
    });
    if (updated.count === 0) throw ApiError.notFound('Loan type not found', 'LOAN_TYPE_NOT_FOUND');
    const row = await prisma.loanType.findUniqueOrThrow({ where: { id } });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LOAN_TYPE_UPDATED',
      entityType: 'LoanType',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { loanTypeCode: row.loanTypeCode },
    });
    return serializeLoanType(row);
  }

  public async setLoanTypeStatus(auth: AdminAuthorizationContext, id: string, isActive: boolean, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_LOAN_POLICY', 'WRITE');
    const row = await prisma.loanType.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!row) throw ApiError.notFound('Loan type not found', 'LOAN_TYPE_NOT_FOUND');
    const updated = await prisma.loanType.update({
      where: { id },
      data: { isActive, updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LOAN_TYPE_STATUS_CHANGED',
      entityType: 'LoanType',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { isActive },
    });
    return serializeLoanType(updated);
  }

  // ==========================================================================
  // Loan Policies (Versioned, Immutable Published)
  // ==========================================================================

  public async createLoanPolicy(
    auth: AdminAuthorizationContext,
    input: {
      loanTypeId: string;
      policyCode?: string;
      policyName: string;
      description?: string | null;
      initialVersion?: {
        applicableBranchIds: string[];
        applicableDepartmentIds: string[];
        applicableEmploymentTypes: string[];
        minServiceMonths: number;
        allowDuringProbation: boolean;
        minLoanAmount: string;
        maxLoanAmount: string;
        maxSalaryMultiple?: string | null;
        minRepaymentMonths: number;
        maxRepaymentMonths: number;
        interestMethod: 'ZERO_INTEREST' | 'FLAT_INTEREST' | 'REDUCING_BALANCE';
        annualInterestRate: string;
        allowInterestFree: boolean;
        maxConcurrentLoans: number;
        maxSalaryRecoveryPercent: string;
        minRemainingSalary: string;
        requiredDocuments: string[];
        allowEarlyRepayment: boolean;
        approvalWorkflowId?: string | null;
        repaymentStartRule: string;
        effectiveFrom: string;
        effectiveTo?: string | null;
      };
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_LOAN_POLICY', 'WRITE');
    const loanType = await prisma.loanType.findFirst({
      where: { id: input.loanTypeId, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!loanType) throw ApiError.notFound('Loan type not found', 'LOAN_TYPE_NOT_FOUND');

    const code = (
      input.policyCode ??
      `LP_${input.policyName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24)}`
    ).toUpperCase();

    if (input.initialVersion) {
      this.validatePolicyVersionNumbers(input.initialVersion);
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const policy = await tx.loanPolicy.create({
          data: {
            organizationId: auth.organizationId,
            loanTypeId: input.loanTypeId,
            policyCode: code,
            policyName: input.policyName.trim(),
            description: input.description ?? null,
            createdBy: auth.userId,
          },
        });
        let version = null;
        if (input.initialVersion) {
          const iv = input.initialVersion;
          version = await tx.loanPolicyVersion.create({
            data: {
              policyId: policy.id,
              versionNumber: 1,
              status: 'DRAFT',
              applicableBranchIds: iv.applicableBranchIds,
              applicableDepartmentIds: iv.applicableDepartmentIds,
              applicableEmploymentTypes: iv.applicableEmploymentTypes,
              minServiceMonths: iv.minServiceMonths,
              allowDuringProbation: iv.allowDuringProbation,
              minLoanAmount: d(iv.minLoanAmount),
              maxLoanAmount: d(iv.maxLoanAmount),
              maxSalaryMultiple: iv.maxSalaryMultiple ? d(iv.maxSalaryMultiple) : null,
              minRepaymentMonths: iv.minRepaymentMonths,
              maxRepaymentMonths: iv.maxRepaymentMonths,
              interestMethod: iv.interestMethod,
              annualInterestRate: d(iv.annualInterestRate),
              allowInterestFree: iv.allowInterestFree,
              maxConcurrentLoans: iv.maxConcurrentLoans,
              maxSalaryRecoveryPercent: d(iv.maxSalaryRecoveryPercent),
              minRemainingSalary: d(iv.minRemainingSalary),
              requiredDocuments: iv.requiredDocuments,
              allowEarlyRepayment: iv.allowEarlyRepayment,
              approvalWorkflowId: iv.approvalWorkflowId ?? null,
              repaymentStartRule: iv.repaymentStartRule,
              effectiveFrom: parseIsoDateOnly(iv.effectiveFrom),
              effectiveTo: iv.effectiveTo ? parseIsoDateOnly(iv.effectiveTo) : null,
              createdBy: auth.userId,
            },
          });
        }
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LOAN_POLICY_CREATED',
            entityType: 'LoanPolicy',
            entityId: policy.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { policyCode: code, loanTypeId: input.loanTypeId },
          },
          tx,
        );
        return {
          ...policy,
          versions: version ? [serializeLoanPolicyVersion(version)] : [],
        };
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(`Loan policy code "${code}" already exists`, 'DUPLICATE_LOAN_POLICY');
      }
      throw err;
    }
  }

  private validatePolicyVersionNumbers(v: {
    minLoanAmount: string;
    maxLoanAmount: string;
    minRepaymentMonths: number;
    maxRepaymentMonths: number;
    effectiveFrom: string;
    effectiveTo?: string | null;
    maxSalaryRecoveryPercent: string;
  }) {
    if (d(v.minLoanAmount).gt(d(v.maxLoanAmount))) {
      throw ApiError.validation([{ field: 'minLoanAmount', message: 'minLoanAmount cannot exceed maxLoanAmount' }]);
    }
    if (v.minRepaymentMonths > v.maxRepaymentMonths) {
      throw ApiError.validation([{ field: 'minRepaymentMonths', message: 'minRepaymentMonths cannot exceed maxRepaymentMonths' }]);
    }
    if (v.effectiveTo && v.effectiveTo < v.effectiveFrom) {
      throw ApiError.validation([{ field: 'effectiveTo', message: 'effectiveTo must be >= effectiveFrom' }]);
    }
    if (d(v.maxSalaryRecoveryPercent).gt(100)) {
      throw ApiError.validation([{ field: 'maxSalaryRecoveryPercent', message: 'Cannot exceed 100%' }]);
    }
  }

  public async listLoanPolicies(auth: AdminAuthorizationContext, loanTypeId?: string) {
    await requirePhase12Scope(auth, ['HR_LOAN_POLICY', 'HR_LOAN_MANAGEMENT'], 'READ');
    const policies = await prisma.loanPolicy.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(loanTypeId ? { loanTypeId } : {}),
      },
      include: {
        loanType: { select: { loanTypeCode: true, loanTypeName: true, category: true } },
        versions: { orderBy: { versionNumber: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return policies.map((p) => ({
      ...p,
      versions: p.versions.map(serializeLoanPolicyVersion),
    }));
  }

  public async getLoanPolicyById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_LOAN_POLICY', 'HR_LOAN_MANAGEMENT'], 'READ');
    const policy = await prisma.loanPolicy.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        loanType: { select: { loanTypeCode: true, loanTypeName: true, category: true } },
        versions: { orderBy: { versionNumber: 'desc' } },
      },
    });
    if (!policy) throw ApiError.notFound('Loan policy not found', 'LOAN_POLICY_NOT_FOUND');
    return { ...policy, versions: policy.versions.map(serializeLoanPolicyVersion) };
  }

  public async updateLoanPolicy(
    auth: AdminAuthorizationContext,
    id: string,
    input: { policyName?: string; description?: string | null; isActive?: boolean },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_LOAN_POLICY', 'WRITE');
    const policy = await prisma.loanPolicy.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!policy) throw ApiError.notFound('Loan policy not found', 'LOAN_POLICY_NOT_FOUND');
    const updated = await prisma.loanPolicy.update({
      where: { id },
      data: {
        ...(input.policyName !== undefined ? { policyName: input.policyName.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LOAN_POLICY_UPDATED',
      entityType: 'LoanPolicy',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { policyCode: updated.policyCode },
    });
    return updated;
  }

  public async createLoanPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    iv: NonNullable<Parameters<LoanService['createLoanPolicy']>[1]['initialVersion']>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_LOAN_POLICY', 'WRITE');
    this.validatePolicyVersionNumbers(iv);
    return prisma.$transaction(async (tx) => {
      const policy = await tx.loanPolicy.findFirst({
        where: { id: policyId, organizationId: auth.organizationId },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!policy) throw ApiError.notFound('Loan policy not found', 'LOAN_POLICY_NOT_FOUND');
      const nextVer = (policy.versions[0]?.versionNumber ?? 0) + 1;
      const version = await tx.loanPolicyVersion.create({
        data: {
          policyId,
          versionNumber: nextVer,
          status: 'DRAFT',
          applicableBranchIds: iv.applicableBranchIds,
          applicableDepartmentIds: iv.applicableDepartmentIds,
          applicableEmploymentTypes: iv.applicableEmploymentTypes,
          minServiceMonths: iv.minServiceMonths,
          allowDuringProbation: iv.allowDuringProbation,
          minLoanAmount: d(iv.minLoanAmount),
          maxLoanAmount: d(iv.maxLoanAmount),
          maxSalaryMultiple: iv.maxSalaryMultiple ? d(iv.maxSalaryMultiple) : null,
          minRepaymentMonths: iv.minRepaymentMonths,
          maxRepaymentMonths: iv.maxRepaymentMonths,
          interestMethod: iv.interestMethod,
          annualInterestRate: d(iv.annualInterestRate),
          allowInterestFree: iv.allowInterestFree,
          maxConcurrentLoans: iv.maxConcurrentLoans,
          maxSalaryRecoveryPercent: d(iv.maxSalaryRecoveryPercent),
          minRemainingSalary: d(iv.minRemainingSalary),
          requiredDocuments: iv.requiredDocuments,
          allowEarlyRepayment: iv.allowEarlyRepayment,
          approvalWorkflowId: iv.approvalWorkflowId ?? null,
          repaymentStartRule: iv.repaymentStartRule,
          effectiveFrom: parseIsoDateOnly(iv.effectiveFrom),
          effectiveTo: iv.effectiveTo ? parseIsoDateOnly(iv.effectiveTo) : null,
          createdBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_POLICY_VERSION_CREATED',
          entityType: 'LoanPolicyVersion',
          entityId: version.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyId, versionNumber: nextVer },
        },
        tx,
      );
      return serializeLoanPolicyVersion(version);
    });
  }

  public async publishLoanPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_LOAN_POLICY', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const version = await tx.loanPolicyVersion.findFirst({
        where: { id: versionId, policyId, policy: { organizationId: auth.organizationId } },
      });
      if (!version) throw ApiError.notFound('Loan policy version not found', 'POLICY_VERSION_NOT_FOUND');
      if (version.status === 'PUBLISHED') {
        throw ApiError.conflict('Policy version is already published and immutable', 'ALREADY_PUBLISHED');
      }
      const todayIso = getTodayIsoDateUtc();
      const targetStatus = formatDateOnly(version.effectiveFrom) > todayIso ? 'SCHEDULED' : 'PUBLISHED';
      const updated = await tx.loanPolicyVersion.update({
        where: { id: versionId },
        data: { status: targetStatus, publishedBy: auth.userId, publishedAt: new Date() },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_POLICY_PUBLISHED',
          entityType: 'LoanPolicyVersion',
          entityId: versionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyId, versionNumber: version.versionNumber, status: targetStatus },
        },
        tx,
      );
      return serializeLoanPolicyVersion(updated);
    });
  }

  // ==========================================================================
  // Eligibility & Self-Service
  // ==========================================================================

  private async evaluateEligibility(
    organizationId: string,
    employeeProfileId: string,
    loanTypeId: string,
    asOfIso = getTodayIsoDateUtc(),
  ) {
    const asOfDate = parseIsoDateOnly(asOfIso);
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId },
      include: {
        user: { select: { id: true, isActive: true, fullName: true } },
        departmentAssignments: { where: { effectiveTo: null }, orderBy: [{ isPrimary: 'desc' }], take: 1 },
        salaryAssignments: {
          where: { status: 'ACTIVE', effectiveFrom: { lte: asOfDate }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }] },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
      },
    });
    if (!emp || !emp.user.isActive) {
      throw ApiError.forbidden('Inactive employees are not eligible for loans', 'EMPLOYEE_INACTIVE');
    }

    const loanType = await prisma.loanType.findFirst({
      where: { id: loanTypeId, organizationId, isActive: true, deletedAt: null },
    });
    if (!loanType) throw ApiError.notFound('Active loan type not found', 'LOAN_TYPE_NOT_FOUND');

    const policyVersion = await prisma.loanPolicyVersion.findFirst({
      where: {
        policy: { organizationId, loanTypeId, isActive: true },
        status: 'PUBLISHED',
        effectiveFrom: { lte: asOfDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
      },
      orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
    });
    if (!policyVersion) {
      return {
        eligible: false,
        reasons: ['NO_PUBLISHED_LOAN_POLICY'],
        loanType: serializeLoanType(loanType),
        policyVersion: null,
        maxEligibleAmount: '0.00',
        activeLoanCount: 0,
        outstandingTotal: '0.00',
        serviceMonths: diffWholeMonths(emp.joiningDate, asOfDate),
      };
    }

    const reasons: string[] = [];
    const activeSalary = emp.salaryAssignments[0] ?? null;
    if (!activeSalary) reasons.push('NO_ACTIVE_SALARY_ASSIGNMENT');

    const branchId = activeSalary?.payrollBranchId ?? emp.departmentAssignments[0]?.branchId ?? null;
    const deptId = emp.departmentAssignments[0]?.departmentId ?? null;
    const branchList = Array.isArray(policyVersion.applicableBranchIds)
      ? (policyVersion.applicableBranchIds as string[])
      : [];
    const deptList = Array.isArray(policyVersion.applicableDepartmentIds)
      ? (policyVersion.applicableDepartmentIds as string[])
      : [];
    const empTypes = Array.isArray(policyVersion.applicableEmploymentTypes)
      ? (policyVersion.applicableEmploymentTypes as string[])
      : [];

    if (branchList.length > 0 && (!branchId || !branchList.includes(branchId))) {
      reasons.push('BRANCH_NOT_ELIGIBLE');
    }
    if (deptList.length > 0 && (!deptId || !deptList.includes(deptId))) {
      reasons.push('DEPARTMENT_NOT_ELIGIBLE');
    }
    if (empTypes.length > 0 && (!emp.employmentType || !empTypes.includes(emp.employmentType))) {
      reasons.push('EMPLOYMENT_TYPE_NOT_ELIGIBLE');
    }
    if (emp.employmentType === 'PROBATION' && !policyVersion.allowDuringProbation) {
      reasons.push('PROBATION_NOT_ELIGIBLE');
    }

    const serviceMonths = diffWholeMonths(emp.joiningDate, asOfDate);
    if (serviceMonths < policyVersion.minServiceMonths) {
      reasons.push(`MIN_SERVICE_MONTHS_NOT_MET:${serviceMonths}<${policyVersion.minServiceMonths}`);
    }

    const activeLoans = await prisma.employeeLoan.findMany({
      where: {
        organizationId,
        employeeProfileId,
        loanTypeId,
        status: { in: ['APPROVED', 'AWAITING_DISBURSEMENT', 'ACTIVE', 'PARTIALLY_REPAID', 'RESTRUCTURED'] },
      },
      select: { id: true, outstandingAmount: true, monthlyEmi: true },
    });
    if (activeLoans.length >= policyVersion.maxConcurrentLoans) {
      reasons.push(`MAX_CONCURRENT_LOANS_REACHED:${activeLoans.length}>=${policyVersion.maxConcurrentLoans}`);
    }

    const outstandingTotal = activeLoans.reduce((s, l) => dAdd(s, l.outstandingAmount), ZERO);
    const existingMonthlyEmi = activeLoans.reduce((s, l) => dAdd(s, l.monthlyEmi), ZERO);
    const monthlyGross = activeSalary ? activeSalary.monthlyGross : ZERO;
    const salaryCap = policyVersion.maxSalaryMultiple
      ? dMul(monthlyGross, policyVersion.maxSalaryMultiple)
      : policyVersion.maxLoanAmount;
    const maxEligibleAmount = dMin(policyVersion.maxLoanAmount, salaryCap);
    const maxMonthlyRecovery = dDiv(dMul(monthlyGross, policyVersion.maxSalaryRecoveryPercent), 100);

    return {
      eligible: reasons.length === 0,
      reasons,
      loanType: serializeLoanType(loanType),
      policyVersion: serializeLoanPolicyVersion(policyVersion),
      rawPolicyVersion: policyVersion,
      payrollBranchId: branchId,
      monthlyGross: formatMoney(monthlyGross),
      existingMonthlyEmi: formatMoney(existingMonthlyEmi),
      maxMonthlyRecovery: formatMoney(maxMonthlyRecovery),
      maxEligibleAmount: formatMoney(maxEligibleAmount),
      activeLoanCount: activeLoans.length,
      outstandingTotal: formatMoney(outstandingTotal),
      serviceMonths,
    };
  }

  public async getMyLoanTypes(auth: AdminAuthorizationContext) {
    await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.loanType.findMany({
      where: { organizationId: auth.organizationId, isActive: true, deletedAt: null },
      orderBy: { loanTypeName: 'asc' },
    });
    return rows.map(serializeLoanType);
  }

  public async getMyLoanEligibility(auth: AdminAuthorizationContext, loanTypeId?: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    if (loanTypeId) {
      const res = await this.evaluateEligibility(auth.organizationId, emp.id, loanTypeId);
      const { rawPolicyVersion: _omit, ...safe } = res;
      return safe;
    }
    const types = await prisma.loanType.findMany({
      where: { organizationId: auth.organizationId, isActive: true, deletedAt: null },
    });
    const results = [];
    for (const t of types) {
      const r = await this.evaluateEligibility(auth.organizationId, emp.id, t.id);
      const { rawPolicyVersion: _omit, ...safe } = r;
      results.push(safe);
    }
    return results;
  }

  public async previewMyLoan(
    auth: AdminAuthorizationContext,
    input: { loanTypeId: string; requestedAmount: string; requestedRepaymentMonths: number; repaymentStartDate?: string },
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const elig = await this.evaluateEligibility(auth.organizationId, emp.id, input.loanTypeId);
    if (!elig.rawPolicyVersion) {
      throw ApiError.conflict('No published loan policy available for this loan type', 'MISSING_LOAN_POLICY');
    }
    const pv = elig.rawPolicyVersion;
    const emi = calculateLoanEmiSchedule({
      principal: input.requestedAmount,
      interestMethod: pv.interestMethod,
      annualInterestRate: pv.annualInterestRate,
      repaymentMonths: input.requestedRepaymentMonths,
      repaymentStartDateIso: input.repaymentStartDate ?? getTodayIsoDateUtc(),
    });
    return {
      eligibility: {
        eligible: elig.eligible,
        reasons: elig.reasons,
        maxEligibleAmount: elig.maxEligibleAmount,
        maxMonthlyRecovery: elig.maxMonthlyRecovery,
      },
      calculation: serializeEmiResult(emi),
    };
  }

  public async applyLoanOrAdvance(
    auth: AdminAuthorizationContext,
    input: {
      loanTypeId: string;
      requestedAmount: string;
      requestedRepaymentMonths: number;
      preferredEmi?: string | null;
      reason: string;
      requiredDate: string;
      employeeRemarks?: string | null;
      consentRecorded: boolean;
    },
    expectedCategory: LoanCategory | null,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const elig = await this.evaluateEligibility(auth.organizationId, emp.id, input.loanTypeId);
    if (expectedCategory && elig.loanType.category !== expectedCategory) {
      throw ApiError.validation([
        { field: 'loanTypeId', message: `Loan type must belong to category ${expectedCategory}` },
      ]);
    }
    if (!elig.eligible || !elig.rawPolicyVersion) {
      throw ApiError.conflict(
        `Employee is not eligible for this loan: ${elig.reasons.join(', ')}`,
        'LOAN_INELIGIBLE',
      );
    }

    const pv = elig.rawPolicyVersion;
    const reqAmt = d(input.requestedAmount);
    if (reqAmt.lt(pv.minLoanAmount) || reqAmt.gt(d(elig.maxEligibleAmount ?? pv.maxLoanAmount))) {
      throw ApiError.validation([
        {
          field: 'requestedAmount',
          message: `Requested amount must be between ${formatMoney(pv.minLoanAmount)} and ${elig.maxEligibleAmount}`,
        },
      ]);
    }
    if (
      input.requestedRepaymentMonths < pv.minRepaymentMonths ||
      input.requestedRepaymentMonths > pv.maxRepaymentMonths
    ) {
      throw ApiError.validation([
        {
          field: 'requestedRepaymentMonths',
          message: `Repayment months must be between ${pv.minRepaymentMonths} and ${pv.maxRepaymentMonths}`,
        },
      ]);
    }

    const emiPreview = calculateLoanEmiSchedule({
      principal: reqAmt,
      interestMethod: pv.interestMethod,
      annualInterestRate: pv.annualInterestRate,
      repaymentMonths: input.requestedRepaymentMonths,
      repaymentStartDateIso: input.requiredDate,
    });

    const totalProjectedEmi = dAdd(d(elig.existingMonthlyEmi ?? '0'), emiPreview.monthlyEmi);
    const maxRecovery = d(elig.maxMonthlyRecovery ?? '0');
    const monthlyGross = d(elig.monthlyGross ?? '0');
    if (maxRecovery.gt(ZERO) && totalProjectedEmi.gt(maxRecovery)) {
      throw ApiError.validation([
        {
          field: 'requestedAmount',
          message: `Projected EMI (${formatMoney(totalProjectedEmi)}) exceeds recovery limit (${formatMoney(maxRecovery)})`,
        },
      ]);
    }
    if (pv.minRemainingSalary.gt(ZERO) && dSub(monthlyGross, totalProjectedEmi).lt(pv.minRemainingSalary)) {
      throw ApiError.validation([
        {
          field: 'requestedAmount',
          message: `Remaining salary would fall below configured minimum (${formatMoney(pv.minRemainingSalary)})`,
        },
      ]);
    }

    const branchId = elig.payrollBranchId ?? (await resolveEmployeePayrollBranch(auth.organizationId, emp.id));

    const created = await prisma.$transaction(async (tx) => {
      const appNum = await nextLoanCode(tx, auth.organizationId, 'LAPP');
      const loanPrefix = elig.loanType.category === 'SALARY_ADVANCE' ? 'ADV' : 'LN';
      const loanNumber = await nextLoanCode(tx, auth.organizationId, loanPrefix);

      const app = await tx.employeeLoanApplication.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          payrollBranchId: branchId,
          loanTypeId: input.loanTypeId,
          policyVersionId: pv.id,
          applicationNumber: appNum,
          requestedAmount: reqAmt,
          requestedRepaymentMonths: input.requestedRepaymentMonths,
          preferredEmi: input.preferredEmi ? d(input.preferredEmi) : null,
          reason: input.reason,
          requiredDate: parseIsoDateOnly(input.requiredDate),
          employeeRemarks: input.employeeRemarks ?? null,
          consentRecorded: input.consentRecorded,
          consentTimestamp: input.consentRecorded ? new Date() : null,
          eligibilitySnapshot: {
            serviceMonths: elig.serviceMonths,
            maxEligibleAmount: elig.maxEligibleAmount,
            maxMonthlyRecovery: elig.maxMonthlyRecovery,
            policyVersionNumber: pv.versionNumber,
          },
          status: 'SUBMITTED',
        },
      });

      const loan = await tx.employeeLoan.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          payrollBranchId: branchId,
          applicationId: app.id,
          loanNumber,
          loanTypeId: input.loanTypeId,
          policyVersionId: pv.id,
          category: elig.loanType.category,
          approvedPrincipal: reqAmt,
          disbursedAmount: ZERO,
          interestMethod: pv.interestMethod,
          annualInterestRate: pv.annualInterestRate,
          repaymentMonths: input.requestedRepaymentMonths,
          monthlyEmi: emiPreview.monthlyEmi,
          totalInterest: emiPreview.totalInterest,
          totalRepayable: emiPreview.totalRepayable,
          outstandingPrincipal: ZERO,
          outstandingInterest: ZERO,
          outstandingAmount: ZERO,
          calculationSnapshot: serializeEmiResult(emiPreview),
          status: 'SUBMITTED',
          createdBy: auth.userId,
        },
        include: {
          loanType: { select: { loanTypeCode: true, loanTypeName: true, category: true } },
          payrollBranch: { select: { branchCode: true, branchName: true } },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_APPLICATION_CREATED',
          entityType: 'EmployeeLoan',
          entityId: loan.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { loanNumber, applicationNumber: appNum, category: loan.category },
        },
        tx,
      );

      return loan;
    });

    await phase12NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: auth.userId,
      eventType: 'LOAN_SUBMITTED',
      title: 'Loan Application Submitted',
      message: `Your ${created.category === 'SALARY_ADVANCE' ? 'salary advance' : 'loan'} application (${created.loanNumber}) has been submitted for review.`,
      entityType: 'EmployeeLoan',
      entityId: created.id,
      referenceCode: created.loanNumber,
      idempotencyKey: `loan-submitted:${created.id}`,
    });

    return serializeLoan(created);
  }

  public async listMyLoans(auth: AdminAuthorizationContext, category?: LoanCategory) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.employeeLoan.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        ...(category ? { category } : {}),
      },
      include: {
        loanType: { select: { loanTypeCode: true, loanTypeName: true, category: true } },
        payrollBranch: { select: { branchCode: true, branchName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(serializeLoan);
  }

  public async getMyLoanById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const loan = await prisma.employeeLoan.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: {
        loanType: { select: { loanTypeCode: true, loanTypeName: true, category: true } },
        payrollBranch: { select: { branchCode: true, branchName: true } },
        schedules: { where: { isActive: true }, orderBy: { installmentNumber: 'asc' } },
        repayments: { orderBy: { paymentDate: 'desc' } },
      },
    });
    if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
    return {
      ...serializeLoan(loan),
      schedules: loan.schedules.map((s) => ({
        ...s,
        dueDate: formatDateOnly(s.dueDate),
        openingPrincipal: formatMoney(s.openingPrincipal),
        principalComponent: formatMoney(s.principalComponent),
        interestComponent: formatMoney(s.interestComponent),
        installmentAmount: formatMoney(s.installmentAmount),
        amountPaid: formatMoney(s.amountPaid),
        deferredAmount: formatMoney(s.deferredAmount),
        remainingBalance: formatMoney(s.remainingBalance),
        remainingPrincipal: formatMoney(s.remainingPrincipal),
      })),
      repayments: loan.repayments.map((r) => ({
        ...r,
        amount: formatMoney(r.amount),
        principalPaid: formatMoney(r.principalPaid),
        interestPaid: formatMoney(r.interestPaid),
        paymentDate: formatDateOnly(r.paymentDate),
      })),
    };
  }

  public async withdrawMyLoan(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const loan = await tx.employeeLoan.findFirst({
        where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
      });
      if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
      if (!['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'].includes(loan.status)) {
        throw ApiError.conflict(`Cannot withdraw loan in status ${loan.status}`, 'INVALID_STATE_TRANSITION');
      }
      const updated = await tx.employeeLoan.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      if (loan.applicationId) {
        await tx.employeeLoanApplication.update({
          where: { id: loan.applicationId },
          data: { status: 'CANCELLED', withdrawnAt: new Date() },
        });
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_APPLICATION_WITHDRAWN',
          entityType: 'EmployeeLoan',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { loanNumber: loan.loanNumber },
        },
        tx,
      );
      return serializeLoan(updated);
    });
  }

  public async getMyLoanSchedule(auth: AdminAuthorizationContext, id: string) {
    const detail = await this.getMyLoanById(auth, id);
    return detail.schedules;
  }

  public async getMyLoanRepayments(auth: AdminAuthorizationContext, id: string) {
    const detail = await this.getMyLoanById(auth, id);
    return detail.repayments;
  }

  public async uploadAttachment(
    auth: AdminAuthorizationContext,
    loanId: string,
    file: Express.Multer.File | undefined,
    isSelfService: boolean,
  ) {
    if (!file) throw ApiError.validation([{ field: 'file', message: 'Attachment file is required' }]);
    const loan = isSelfService
      ? await prisma.employeeLoan.findFirst({
          where: {
            id: loanId,
            organizationId: auth.organizationId,
            employeeProfile: { userId: auth.userId },
          },
        })
      : await prisma.employeeLoan.findFirst({
          where: { id: loanId, organizationId: auth.organizationId },
        });
    if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');

    const encrypted = encryptPhase12Document(file.buffer, 'LOAN_DOC');
    const hash = computeContentSha256(file.buffer);
    const key = `loans/${loan.employeeProfileId}/${loan.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.bin`;
    await storageService.putObject({
      key,
      body: encrypted,
      contentType: 'application/octet-stream',
    });

    try {
      return await prisma.loanAttachment.create({
        data: {
          applicationId: loan.applicationId,
          loanId: loan.id,
          originalFileName: file.originalname.slice(0, 180),
          storageKey: key,
          mimeType: file.mimetype,
          fileSize: file.size,
          contentHash: hash,
          isEncrypted: true,
          uploadedBy: auth.userId,
        },
      });
    } catch (err) {
      await storageService.deleteObject(key).catch(() => undefined);
      throw err;
    }
  }

  // ==========================================================================
  // HR Loan Management (Approval, Disbursement, Repayment, Reversal, Restructure, Close)
  // ==========================================================================

  public async listLoans(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; branchId?: string; employeeId?: string; status?: string; category?: LoanCategory },
  ) {
    const scope = await requirePhase12Scope(
      auth,
      ['HR_LOAN_MANAGEMENT', 'HR_LOAN_APPROVAL', 'HR_LOAN_DISBURSEMENT', 'HR_LOAN_REPAYMENT'],
      'READ',
      query.branchId,
    );
    const where: Prisma.EmployeeLoanWhereInput = {
      organizationId: auth.organizationId,
      ...(query.employeeId ? { employeeProfileId: query.employeeId } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.status ? { status: query.status as LoanStatus } : {}),
      ...(query.branchId
        ? { payrollBranchId: query.branchId }
        : !scope.isSuperAdmin
          ? { payrollBranchId: { in: scope.branchIds } }
          : {}),
    };
    const [total, items] = await Promise.all([
      prisma.employeeLoan.count({ where }),
      prisma.employeeLoan.findMany({
        where,
        include: {
          loanType: { select: { loanTypeCode: true, loanTypeName: true, category: true } },
          employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
          payrollBranch: { select: { branchCode: true, branchName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      total,
      page: query.page,
      limit: query.limit,
      items: items.map(serializeLoan),
    };
  }

  public async getLoanById(auth: AdminAuthorizationContext, id: string) {
    const loan = await prisma.employeeLoan.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        loanType: { select: { loanTypeCode: true, loanTypeName: true, category: true } },
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        payrollBranch: { select: { branchCode: true, branchName: true } },
        disbursements: true,
        schedules: { orderBy: [{ scheduleRevision: 'desc' }, { installmentNumber: 'asc' }] },
        repayments: { orderBy: { createdAt: 'desc' } },
        attachments: true,
      },
    });
    if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
    await requirePhase12Scope(
      auth,
      ['HR_LOAN_MANAGEMENT', 'HR_LOAN_APPROVAL', 'HR_LOAN_DISBURSEMENT', 'HR_LOAN_REPAYMENT'],
      'READ',
      loan.payrollBranchId,
    );
    return {
      ...serializeLoan(loan),
      disbursements: loan.disbursements.map((dis) => ({
        ...dis,
        approvedAmount: formatMoney(dis.approvedAmount),
        disbursedAmount: formatMoney(dis.disbursedAmount),
        paymentDate: formatDateOnly(dis.paymentDate),
      })),
      schedules: loan.schedules.map((s) => ({
        ...s,
        dueDate: formatDateOnly(s.dueDate),
        openingPrincipal: formatMoney(s.openingPrincipal),
        principalComponent: formatMoney(s.principalComponent),
        interestComponent: formatMoney(s.interestComponent),
        installmentAmount: formatMoney(s.installmentAmount),
        amountPaid: formatMoney(s.amountPaid),
        deferredAmount: formatMoney(s.deferredAmount),
        remainingBalance: formatMoney(s.remainingBalance),
        remainingPrincipal: formatMoney(s.remainingPrincipal),
      })),
      repayments: loan.repayments.map((r) => ({
        ...r,
        amount: formatMoney(r.amount),
        principalPaid: formatMoney(r.principalPaid),
        interestPaid: formatMoney(r.interestPaid),
        paymentDate: formatDateOnly(r.paymentDate),
      })),
    };
  }

  public async approveLoan(
    auth: AdminAuthorizationContext,
    id: string,
    input: { approvedAmount?: string; approvedMonths?: number; remarks?: string | null },
    meta: RequestAuditMeta,
  ) {
    const result = await prisma.$transaction(async (tx) => {
      // Concurrency-safe row lock
      await tx.$queryRaw`SELECT "id" FROM "employee_loans" WHERE "id" = ${id}::uuid FOR UPDATE`;

      const loan = await tx.employeeLoan.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: { employeeProfile: { select: { userId: true } } },
      });
      if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');

      const cap = loan.category === 'SALARY_ADVANCE' ? 'HR_SALARY_ADVANCE_APPROVAL' : 'HR_LOAN_APPROVAL';
      await requirePhase12Scope(auth, cap, 'WRITE', loan.payrollBranchId);

      // Strict maker-checker: prevent self-approval
      if (loan.employeeProfile.userId === auth.userId || loan.createdBy === auth.userId) {
        throw ApiError.forbidden('You cannot approve your own loan or application', 'SELF_APPROVAL_FORBIDDEN');
      }
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(loan.status)) {
        throw ApiError.conflict(`Cannot approve loan in status ${loan.status}`, 'INVALID_STATE_TRANSITION');
      }

      const approvedPrincipal = input.approvedAmount ? d(input.approvedAmount) : loan.approvedPrincipal;
      const approvedMonths = input.approvedMonths ?? loan.repaymentMonths;
      const calc = calculateLoanEmiSchedule({
        principal: approvedPrincipal,
        interestMethod: loan.interestMethod,
        annualInterestRate: loan.annualInterestRate,
        repaymentMonths: approvedMonths,
        repaymentStartDateIso: getTodayIsoDateUtc(),
      });

      const updated = await tx.employeeLoan.update({
        where: { id },
        data: {
          approvedPrincipal,
          repaymentMonths: approvedMonths,
          monthlyEmi: calc.monthlyEmi,
          totalInterest: calc.totalInterest,
          totalRepayable: calc.totalRepayable,
          calculationSnapshot: serializeEmiResult(calc),
          status: 'AWAITING_DISBURSEMENT',
          approvedBy: auth.userId,
          approvedAt: new Date(),
        },
        include: {
          loanType: { select: { loanTypeCode: true, loanTypeName: true, category: true } },
          employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
          payrollBranch: { select: { branchCode: true, branchName: true } },
        },
      });
      if (loan.applicationId) {
        await tx.employeeLoanApplication.update({
          where: { id: loan.applicationId },
          data: { status: 'APPROVED', decidedBy: auth.userId, decidedAt: new Date() },
        });
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_APPROVED',
          entityType: 'EmployeeLoan',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { loanNumber: loan.loanNumber, approvedPrincipal: formatMoney(approvedPrincipal) },
        },
        tx,
      );
      return { updated, employeeUserId: loan.employeeProfile.userId };
    });

    await phase12NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: result.employeeUserId,
      eventType: 'LOAN_APPROVED',
      title: 'Loan Application Approved',
      message: `Your loan (${result.updated.loanNumber}) has been approved and is awaiting disbursement.`,
      entityType: 'EmployeeLoan',
      entityId: id,
      referenceCode: result.updated.loanNumber,
      idempotencyKey: `loan-approved:${id}`,
    });

    return serializeLoan(result.updated);
  }

  public async rejectLoan(auth: AdminAuthorizationContext, id: string, reason: string, meta: RequestAuditMeta) {
    const res = await prisma.$transaction(async (tx) => {
      const loan = await tx.employeeLoan.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: { employeeProfile: { select: { userId: true } } },
      });
      if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
      const cap = loan.category === 'SALARY_ADVANCE' ? 'HR_SALARY_ADVANCE_APPROVAL' : 'HR_LOAN_APPROVAL';
      await requirePhase12Scope(auth, cap, 'WRITE', loan.payrollBranchId);
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(loan.status)) {
        throw ApiError.conflict(`Cannot reject loan in status ${loan.status}`, 'INVALID_STATE_TRANSITION');
      }
      const updated = await tx.employeeLoan.update({
        where: { id },
        data: { status: 'REJECTED', closureReason: reason },
      });
      if (loan.applicationId) {
        await tx.employeeLoanApplication.update({
          where: { id: loan.applicationId },
          data: { status: 'REJECTED', rejectionReason: reason, decidedBy: auth.userId, decidedAt: new Date() },
        });
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_REJECTED',
          entityType: 'EmployeeLoan',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { loanNumber: loan.loanNumber },
        },
        tx,
      );
      return { updated, employeeUserId: loan.employeeProfile.userId };
    });

    await phase12NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: res.employeeUserId,
      eventType: 'LOAN_REJECTED',
      title: 'Loan Application Rejected',
      message: `Your loan application (${res.updated.loanNumber}) was rejected. Please review in the portal.`,
      entityType: 'EmployeeLoan',
      entityId: id,
      referenceCode: res.updated.loanNumber,
      idempotencyKey: `loan-rejected:${id}`,
    });

    return serializeLoan(res.updated);
  }

  public async disburseLoan(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      disbursedAmount?: string;
      paymentDate: string;
      paymentMode: string;
      transactionReference: string;
      repaymentStartDate?: string;
      idempotencyKey: string;
      remarks?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "employee_loans" WHERE "id" = ${id}::uuid FOR UPDATE`;

      const existingIdemp = await tx.loanDisbursement.findUnique({
        where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey: input.idempotencyKey } },
      });
      if (existingIdemp) {
        return {
          ...existingIdemp,
          approvedAmount: formatMoney(existingIdemp.approvedAmount),
          disbursedAmount: formatMoney(existingIdemp.disbursedAmount),
          paymentDate: formatDateOnly(existingIdemp.paymentDate),
          idempotentReplay: true,
        };
      }

      const loan = await tx.employeeLoan.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_LOAN_DISBURSEMENT', 'WRITE', loan.payrollBranchId);

      if (loan.status !== 'AWAITING_DISBURSEMENT' && loan.status !== 'APPROVED') {
        throw ApiError.conflict(`Loan cannot be disbursed in status ${loan.status}`, 'INVALID_STATE_TRANSITION');
      }
      const existingDisb = await tx.loanDisbursement.findUnique({ where: { loanId: id } });
      if (existingDisb) {
        throw ApiError.conflict('Loan has already been disbursed', 'DUPLICATE_DISBURSEMENT');
      }

      const disbursedAmount = input.disbursedAmount ? d(input.disbursedAmount) : loan.approvedPrincipal;
      if (disbursedAmount.lte(ZERO) || disbursedAmount.gt(loan.approvedPrincipal)) {
        throw ApiError.validation([
          { field: 'disbursedAmount', message: 'Disbursed amount must be > 0 and <= approved principal' },
        ]);
      }

      const repayStartIso = input.repaymentStartDate ?? input.paymentDate;
      const calc = calculateLoanEmiSchedule({
        principal: disbursedAmount,
        interestMethod: loan.interestMethod,
        annualInterestRate: loan.annualInterestRate,
        repaymentMonths: loan.repaymentMonths,
        repaymentStartDateIso: repayStartIso,
      });

      const disb = await tx.loanDisbursement.create({
        data: {
          organizationId: auth.organizationId,
          loanId: id,
          approvedAmount: loan.approvedPrincipal,
          disbursedAmount,
          paymentDate: parseIsoDateOnly(input.paymentDate),
          paymentMode: input.paymentMode,
          transactionReference: input.transactionReference,
          idempotencyKey: input.idempotencyKey,
          remarks: input.remarks ?? null,
          recordedBy: auth.userId,
        },
      });

      // Create repayment schedule ONLY after confirmed disbursement
      await tx.loanRepaymentSchedule.createMany({
        data: calc.schedule.map((row) => ({
          loanId: id,
          scheduleRevision: 1,
          isActive: true,
          installmentNumber: row.installmentNumber,
          dueDate: parseIsoDateOnly(row.dueDate),
          openingPrincipal: row.openingPrincipal,
          principalComponent: row.principalComponent,
          interestComponent: row.interestComponent,
          installmentAmount: row.installmentAmount,
          remainingPrincipal: row.remainingPrincipal,
          remainingBalance: row.remainingBalance,
          status: 'DUE',
        })),
      });

      await tx.employeeLoan.update({
        where: { id },
        data: {
          disbursedAmount,
          monthlyEmi: calc.monthlyEmi,
          totalInterest: calc.totalInterest,
          totalRepayable: calc.totalRepayable,
          outstandingPrincipal: disbursedAmount,
          outstandingInterest: calc.totalInterest,
          outstandingAmount: calc.totalRepayable,
          repaymentStartDate: parseIsoDateOnly(repayStartIso),
          calculationSnapshot: serializeEmiResult(calc),
          status: 'ACTIVE',
        },
      });

      await tx.loanLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          loanId: id,
          entryType: 'DISBURSEMENT',
          debitAmount: calc.totalRepayable,
          creditAmount: ZERO,
          principalDelta: disbursedAmount,
          interestDelta: calc.totalInterest,
          balanceAfter: calc.totalRepayable,
          referenceType: 'LoanDisbursement',
          referenceId: disb.id,
          notes: `Disbursed via ${input.paymentMode} (${input.transactionReference})`,
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_DISBURSED',
          entityType: 'EmployeeLoan',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            loanNumber: loan.loanNumber,
            disbursedAmount: formatMoney(disbursedAmount),
            totalRepayable: formatMoney(calc.totalRepayable),
          },
        },
        tx,
      );

      return {
        ...disb,
        approvedAmount: formatMoney(disb.approvedAmount),
        disbursedAmount: formatMoney(disb.disbursedAmount),
        paymentDate: formatDateOnly(disb.paymentDate),
        monthlyEmi: formatMoney(calc.monthlyEmi),
        totalInterest: formatMoney(calc.totalInterest),
        totalRepayable: formatMoney(calc.totalRepayable),
      };
    });
  }

  public async recordRepayment(
    auth: AdminAuthorizationContext,
    loanId: string,
    input: {
      amount: string;
      paymentDate: string;
      paymentMode: string;
      transactionReference?: string | null;
      isEarlySettlement?: boolean;
      idempotencyKey: string;
      remarks?: string | null;
      source?: 'DIRECT' | 'PAYROLL' | 'EARLY_SETTLEMENT';
      payrollRunId?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "employee_loans" WHERE "id" = ${loanId}::uuid FOR UPDATE`;

      const existingIdemp = await tx.loanRepayment.findUnique({
        where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey: input.idempotencyKey } },
      });
      if (existingIdemp) {
        return {
          ...existingIdemp,
          amount: formatMoney(existingIdemp.amount),
          principalPaid: formatMoney(existingIdemp.principalPaid),
          interestPaid: formatMoney(existingIdemp.interestPaid),
          paymentDate: formatDateOnly(existingIdemp.paymentDate),
          idempotentReplay: true,
        };
      }

      const loan = await tx.employeeLoan.findFirst({ where: { id: loanId, organizationId: auth.organizationId } });
      if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_LOAN_REPAYMENT', 'WRITE', loan.payrollBranchId);

      if (!['ACTIVE', 'PARTIALLY_REPAID', 'RESTRUCTURED'].includes(loan.status)) {
        throw ApiError.conflict(
          `Repayment not allowed before disbursement or in status ${loan.status}`,
          'LOAN_NOT_ACTIVE',
        );
      }

      const payAmt = d(input.amount);
      if (payAmt.lte(ZERO)) {
        throw ApiError.validation([{ field: 'amount', message: 'Repayment amount must be greater than zero' }]);
      }
      if (payAmt.gt(loan.outstandingAmount)) {
        throw ApiError.validation([
          {
            field: 'amount',
            message: `Repayment amount (${formatMoney(payAmt)}) exceeds outstanding balance (${formatMoney(loan.outstandingAmount)})`,
          },
        ]);
      }

      // Allocate interest first then principal (capped so neither goes negative)
      const interestPaid = dMin(loan.outstandingInterest, payAmt);
      const principalPaid = dMin(loan.outstandingPrincipal, dSub(payAmt, interestPaid));
      const newOutInterest = dMax(ZERO, dSub(loan.outstandingInterest, interestPaid));
      const newOutPrincipal = dMax(ZERO, dSub(loan.outstandingPrincipal, principalPaid));
      const newOutAmount = dMax(ZERO, dSub(loan.outstandingAmount, payAmt));

      // Apply repayment across active due schedule rows
      let remainingToApply = payAmt;
      const dueRows = await tx.loanRepaymentSchedule.findMany({
        where: {
          loanId,
          isActive: true,
          status: { in: ['DUE', 'RESERVED_FOR_PAYROLL', 'PARTIALLY_RECOVERED', 'DEFERRED'] },
        },
        orderBy: { installmentNumber: 'asc' },
      });

      let linkedScheduleId: string | null = null;
      for (const row of dueRows) {
        if (remainingToApply.lte(ZERO)) break;
        const rowDue = dSub(row.installmentAmount, row.amountPaid);
        if (rowDue.lte(ZERO)) continue;
        const applied = dMin(rowDue, remainingToApply);
        const newPaid = dAdd(row.amountPaid, applied);
        const newStatus = newPaid.gte(row.installmentAmount) ? 'RECOVERED' : 'PARTIALLY_RECOVERED';
        await tx.loanRepaymentSchedule.update({
          where: { id: row.id },
          data: {
            amountPaid: newPaid,
            deferredAmount: newStatus === 'PARTIALLY_RECOVERED' ? dSub(row.installmentAmount, newPaid) : ZERO,
            status: newStatus,
          },
        });
        if (!linkedScheduleId) linkedScheduleId = row.id;
        remainingToApply = dSub(remainingToApply, applied);
      }

      const repayment = await tx.loanRepayment.create({
        data: {
          organizationId: auth.organizationId,
          loanId,
          scheduleId: linkedScheduleId,
          source: input.source ?? (input.isEarlySettlement ? 'EARLY_SETTLEMENT' : 'DIRECT'),
          amount: payAmt,
          principalPaid,
          interestPaid,
          paymentDate: parseIsoDateOnly(input.paymentDate),
          paymentMode: input.paymentMode,
          transactionReference: input.transactionReference ?? null,
          payrollRunId: input.payrollRunId ?? null,
          idempotencyKey: input.idempotencyKey,
          remarks: input.remarks ?? null,
          recordedBy: auth.userId,
        },
      });

      const nextStatus: LoanStatus = newOutAmount.isZero() ? 'CLOSED' : 'PARTIALLY_REPAID';
      await tx.employeeLoan.update({
        where: { id: loanId },
        data: {
          outstandingPrincipal: newOutPrincipal,
          outstandingInterest: newOutInterest,
          outstandingAmount: newOutAmount,
          status: nextStatus,
          ...(nextStatus === 'CLOSED'
            ? { closedAt: new Date(), closedBy: auth.userId, closureReason: input.isEarlySettlement ? 'Early settlement' : 'Full repayment' }
            : {}),
        },
      });

      await tx.loanLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          loanId,
          entryType: input.source === 'PAYROLL' ? 'REPAYMENT_PAYROLL' : 'REPAYMENT_DIRECT',
          debitAmount: ZERO,
          creditAmount: payAmt,
          principalDelta: principalPaid.neg(),
          interestDelta: interestPaid.neg(),
          balanceAfter: newOutAmount,
          referenceType: 'LoanRepayment',
          referenceId: repayment.id,
          notes: `${input.paymentMode} repayment (${input.remarks ?? 'recorded'})`,
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_REPAYMENT_RECORDED',
          entityType: 'LoanRepayment',
          entityId: repayment.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            loanNumber: loan.loanNumber,
            amount: formatMoney(payAmt),
            outstandingAfter: formatMoney(newOutAmount),
          },
        },
        tx,
      );

      return {
        ...repayment,
        amount: formatMoney(repayment.amount),
        principalPaid: formatMoney(repayment.principalPaid),
        interestPaid: formatMoney(repayment.interestPaid),
        paymentDate: formatDateOnly(repayment.paymentDate),
        outstandingAmountAfter: formatMoney(newOutAmount),
        loanStatus: nextStatus,
      };
    });
  }

  public async reverseRepayment(
    auth: AdminAuthorizationContext,
    loanId: string,
    paymentId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "employee_loans" WHERE "id" = ${loanId}::uuid FOR UPDATE`;

      const loan = await tx.employeeLoan.findFirst({ where: { id: loanId, organizationId: auth.organizationId } });
      if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_LOAN_REPAYMENT', 'WRITE', loan.payrollBranchId);

      const pay = await tx.loanRepayment.findFirst({
        where: { id: paymentId, loanId, organizationId: auth.organizationId },
      });
      if (!pay) throw ApiError.notFound('Loan repayment not found', 'REPAYMENT_NOT_FOUND');
      if (pay.isReversed) {
        throw ApiError.conflict('Repayment has already been reversed', 'DOUBLE_REVERSAL_FORBIDDEN');
      }

      await tx.loanRepayment.update({
        where: { id: paymentId },
        data: { isReversed: true, reversalReason: reason, reversedBy: auth.userId, reversedAt: new Date() },
      });

      if (pay.scheduleId) {
        const sched = await tx.loanRepaymentSchedule.findUnique({ where: { id: pay.scheduleId } });
        if (sched) {
          const revertedPaid = dMax(ZERO, dSub(sched.amountPaid, pay.amount));
          await tx.loanRepaymentSchedule.update({
            where: { id: sched.id },
            data: {
              amountPaid: revertedPaid,
              status: revertedPaid.isZero() ? 'REVERSED' : 'PARTIALLY_RECOVERED',
            },
          });
        }
      }

      const newOutPrincipal = dAdd(loan.outstandingPrincipal, pay.principalPaid);
      const newOutInterest = dAdd(loan.outstandingInterest, pay.interestPaid);
      const newOutAmount = dAdd(loan.outstandingAmount, pay.amount);

      await tx.employeeLoan.update({
        where: { id: loanId },
        data: {
          outstandingPrincipal: newOutPrincipal,
          outstandingInterest: newOutInterest,
          outstandingAmount: newOutAmount,
          status: 'ACTIVE',
          closedAt: null,
          closedBy: null,
        },
      });

      await tx.loanLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          loanId,
          entryType: 'REPAYMENT_REVERSAL',
          debitAmount: pay.amount,
          creditAmount: ZERO,
          principalDelta: pay.principalPaid,
          interestDelta: pay.interestPaid,
          balanceAfter: newOutAmount,
          referenceType: 'LoanRepayment',
          referenceId: paymentId,
          notes: `Reversal: ${reason}`,
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_REPAYMENT_REVERSED',
          entityType: 'LoanRepayment',
          entityId: paymentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { loanNumber: loan.loanNumber, amount: formatMoney(pay.amount), reason },
        },
        tx,
      );

      return {
        repaymentId: paymentId,
        isReversed: true,
        outstandingAmountAfter: formatMoney(newOutAmount),
        loanStatus: 'ACTIVE',
      };
    });
  }

  public async restructureLoan(
    auth: AdminAuthorizationContext,
    loanId: string,
    input: { newRepaymentMonths: number; newAnnualInterestRate?: string; effectiveDate: string; reason: string },
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "employee_loans" WHERE "id" = ${loanId}::uuid FOR UPDATE`;

      const loan = await tx.employeeLoan.findFirst({ where: { id: loanId, organizationId: auth.organizationId } });
      if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_LOAN_ADJUSTMENT', 'WRITE', loan.payrollBranchId);
      if (!['ACTIVE', 'PARTIALLY_REPAID', 'RESTRUCTURED'].includes(loan.status)) {
        throw ApiError.conflict(`Cannot restructure loan in status ${loan.status}`, 'INVALID_STATE_TRANSITION');
      }

      const prevRev = loan.scheduleRevision;
      const newRev = prevRev + 1;
      const newRate = input.newAnnualInterestRate ? d(input.newAnnualInterestRate) : loan.annualInterestRate;
      const calc = calculateLoanEmiSchedule({
        principal: loan.outstandingPrincipal,
        interestMethod: loan.interestMethod,
        annualInterestRate: newRate,
        repaymentMonths: input.newRepaymentMonths,
        repaymentStartDateIso: input.effectiveDate,
      });

      // Preserve old schedule rows (mark inactive, never delete!)
      await tx.loanRepaymentSchedule.updateMany({
        where: { loanId, isActive: true },
        data: { isActive: false },
      });

      await tx.loanRepaymentSchedule.createMany({
        data: calc.schedule.map((row) => ({
          loanId,
          scheduleRevision: newRev,
          isActive: true,
          installmentNumber: row.installmentNumber,
          dueDate: parseIsoDateOnly(row.dueDate),
          openingPrincipal: row.openingPrincipal,
          principalComponent: row.principalComponent,
          interestComponent: row.interestComponent,
          installmentAmount: row.installmentAmount,
          remainingPrincipal: row.remainingPrincipal,
          remainingBalance: row.remainingBalance,
          status: 'DUE',
        })),
      });

      await tx.loanRestructure.create({
        data: {
          loanId,
          previousRevision: prevRev,
          newRevision: newRev,
          previousMonths: loan.repaymentMonths,
          newMonths: input.newRepaymentMonths,
          previousRate: loan.annualInterestRate,
          newRate,
          outstandingAtChange: loan.outstandingAmount,
          reason: input.reason,
          approvedBy: auth.userId,
          effectiveDate: parseIsoDateOnly(input.effectiveDate),
        },
      });

      const updated = await tx.employeeLoan.update({
        where: { id: loanId },
        data: {
          scheduleRevision: newRev,
          repaymentMonths: input.newRepaymentMonths,
          annualInterestRate: newRate,
          monthlyEmi: calc.monthlyEmi,
          outstandingInterest: calc.totalInterest,
          outstandingAmount: calc.totalRepayable,
          totalInterest: calc.totalInterest,
          totalRepayable: calc.totalRepayable,
          status: 'RESTRUCTURED',
        },
      });

      await tx.loanLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          loanId,
          entryType: 'RESTRUCTURE',
          debitAmount: ZERO,
          creditAmount: ZERO,
          principalDelta: ZERO,
          interestDelta: dSub(calc.totalInterest, loan.outstandingInterest),
          balanceAfter: calc.totalRepayable,
          referenceType: 'LoanRestructure',
          referenceId: loanId,
          notes: `Restructured rev ${prevRev} -> ${newRev}: ${input.reason}`,
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_RESTRUCTURED',
          entityType: 'EmployeeLoan',
          entityId: loanId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { previousRevision: prevRev, newRevision: newRev },
        },
        tx,
      );

      return serializeLoan(updated);
    });
  }

  public async closeLoan(auth: AdminAuthorizationContext, loanId: string, closureReason: string, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      const loan = await tx.employeeLoan.findFirst({ where: { id: loanId, organizationId: auth.organizationId } });
      if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_LOAN_ADJUSTMENT', 'WRITE', loan.payrollBranchId);
      if (loan.outstandingAmount.gt(ZERO)) {
        throw ApiError.conflict(
          `Cannot close loan with outstanding balance (${formatMoney(loan.outstandingAmount)})`,
          'OUTSTANDING_BALANCE_REMAINS',
        );
      }
      const updated = await tx.employeeLoan.update({
        where: { id: loanId },
        data: { status: 'CLOSED', closedAt: new Date(), closedBy: auth.userId, closureReason },
      });
      await tx.loanLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          loanId,
          entryType: 'SETTLEMENT_CLOSURE',
          debitAmount: ZERO,
          creditAmount: ZERO,
          balanceAfter: ZERO,
          referenceType: 'EmployeeLoan',
          referenceId: loanId,
          notes: closureReason,
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LOAN_CLOSED',
          entityType: 'EmployeeLoan',
          entityId: loanId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { loanNumber: loan.loanNumber },
        },
        tx,
      );
      return serializeLoan(updated);
    });
  }

  public async getLoanLedger(auth: AdminAuthorizationContext, loanId: string) {
    const loan = await prisma.employeeLoan.findFirst({ where: { id: loanId, organizationId: auth.organizationId } });
    if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
    await requirePhase12Scope(auth, ['HR_LOAN_MANAGEMENT', 'HR_LOAN_REPAYMENT', 'HR_LOAN_ADJUSTMENT'], 'READ', loan.payrollBranchId);
    const entries = await prisma.loanLedgerEntry.findMany({
      where: { loanId, organizationId: auth.organizationId },
      orderBy: { createdAt: 'asc' },
    });
    return entries.map((e) => ({
      ...e,
      debitAmount: formatMoney(e.debitAmount),
      creditAmount: formatMoney(e.creditAmount),
      principalDelta: formatMoney(e.principalDelta),
      interestDelta: formatMoney(e.interestDelta),
      balanceAfter: formatMoney(e.balanceAfter),
      createdAt: e.createdAt.toISOString(),
    }));
  }

  public async generateStatementPdf(auth: AdminAuthorizationContext, loanId: string, isSelfService: boolean) {
    const loan = await prisma.employeeLoan.findFirst({
      where: {
        id: loanId,
        organizationId: auth.organizationId,
        ...(isSelfService ? { employeeProfile: { userId: auth.userId } } : {}),
      },
      include: {
        organization: { select: { name: true } },
        loanType: { select: { loanTypeName: true, category: true } },
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        payrollBranch: { select: { branchName: true } },
        schedules: { where: { isActive: true }, orderBy: { installmentNumber: 'asc' } },
        ledgerEntries: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!loan) throw ApiError.notFound('Loan record not found', 'LOAN_NOT_FOUND');
    if (!isSelfService) {
      await requirePhase12Scope(auth, ['HR_LOAN_MANAGEMENT', 'HR_LOAN_REPAYMENT'], 'READ', loan.payrollBranchId);
    }

    const pdf = await generateLoanStatementPdf({
      organizationName: loan.organization.name,
      loanNumber: loan.loanNumber,
      loanTypeName: loan.loanType.loanTypeName,
      category: loan.category,
      status: loan.status,
      employeeName: loan.employeeProfile.user.fullName,
      employeeCode: loan.employeeProfile.employeeCode,
      branchName: loan.payrollBranch.branchName,
      approvedPrincipal: formatMoney(loan.approvedPrincipal),
      disbursedAmount: formatMoney(loan.disbursedAmount),
      interestMethod: loan.interestMethod,
      annualInterestRate: loan.annualInterestRate.toFixed(2),
      repaymentMonths: loan.repaymentMonths,
      monthlyEmi: formatMoney(loan.monthlyEmi),
      totalInterest: formatMoney(loan.totalInterest),
      totalRepayable: formatMoney(loan.totalRepayable),
      outstandingAmount: formatMoney(loan.outstandingAmount),
      currency: loan.currency,
      generatedDateIso: getTodayIsoDateUtc(),
      schedule: loan.schedules.map((s) => ({
        installmentNumber: s.installmentNumber,
        dueDate: formatDateOnly(s.dueDate),
        principalComponent: formatMoney(s.principalComponent),
        interestComponent: formatMoney(s.interestComponent),
        installmentAmount: formatMoney(s.installmentAmount),
        amountPaid: formatMoney(s.amountPaid),
        remainingBalance: formatMoney(s.remainingBalance),
        status: s.status,
      })),
      ledger: loan.ledgerEntries.map((e) => ({
        date: e.createdAt.toISOString().slice(0, 10),
        entryType: e.entryType,
        debit: formatMoney(e.debitAmount),
        credit: formatMoney(e.creditAmount),
        balanceAfter: formatMoney(e.balanceAfter),
        notes: e.notes ?? '',
      })),
    });
    return { buffer: pdf, filename: `loan-statement-${loan.loanNumber}.pdf` };
  }

  public async getDashboard(auth: AdminAuthorizationContext, branchId?: string) {
    const scope = await requirePhase12Scope(
      auth,
      ['HR_LOAN_MANAGEMENT', 'HR_LOAN_APPROVAL', 'HR_LOAN_REPAYMENT'],
      'READ',
      branchId,
    );
    const where: Prisma.EmployeeLoanWhereInput = {
      organizationId: auth.organizationId,
      ...(branchId ? { payrollBranchId: branchId } : !scope.isSuperAdmin ? { payrollBranchId: { in: scope.branchIds } } : {}),
    };
    const loans = await prisma.employeeLoan.findMany({ where });
    let totalDisbursed = ZERO;
    let totalOutstanding = ZERO;
    let activeLoans = 0;
    let pendingAdvances = 0;
    for (const l of loans) {
      totalDisbursed = dAdd(totalDisbursed, l.disbursedAmount);
      totalOutstanding = dAdd(totalOutstanding, l.outstandingAmount);
      if (['ACTIVE', 'PARTIALLY_REPAID', 'RESTRUCTURED'].includes(l.status)) activeLoans += 1;
      if (l.category === 'SALARY_ADVANCE' && ['SUBMITTED', 'UNDER_REVIEW'].includes(l.status)) pendingAdvances += 1;
    }
    return {
      totalLoans: loans.length,
      activeEmployeeLoans: activeLoans,
      pendingSalaryAdvances: pendingAdvances,
      totalDisbursedLoan: formatMoney(totalDisbursed),
      outstandingLoanAmount: formatMoney(totalOutstanding),
    };
  }

  public async exportLoans(auth: AdminAuthorizationContext, format: 'csv' | 'xlsx', branchId?: string) {
    const list = await this.listLoans(auth, { page: 1, limit: env.HRMS_FINANCIAL_EXPORT_MAX_ROWS, branchId });
    const cols = [
      { key: 'loanNumber' as const, header: 'Loan Number', width: 16 },
      { key: 'employeeCode' as const, header: 'Employee Code', width: 16 },
      { key: 'employeeName' as const, header: 'Employee Name', width: 24 },
      { key: 'category' as const, header: 'Category', width: 16 },
      { key: 'approvedPrincipal' as const, header: 'Principal', width: 16 },
      { key: 'disbursedAmount' as const, header: 'Disbursed', width: 16 },
      { key: 'monthlyEmi' as const, header: 'EMI', width: 14 },
      { key: 'outstandingAmount' as const, header: 'Outstanding', width: 16 },
      { key: 'status' as const, header: 'Status', width: 20 },
    ];
    if (format === 'csv') {
      return {
        buffer: buildCsvBuffer(cols, list.items as unknown as Array<Record<string, unknown>>),
        filename: 'employee-loans.csv',
        mimeType: 'text/csv; charset=utf-8',
      };
    }
    return {
      buffer: await buildXlsxBuffer('Employee Loans', cols, list.items as unknown as Array<Record<string, unknown>>),
      filename: 'employee-loans.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  /**
   * Reserves due EMI installments into Phase 11 `payroll_external_inputs`.
   * Never marks installments RECOVERED during preview or reservation!
   */
  public async reserveDueInstallmentsForPeriod(
    organizationId: string,
    payrollPeriodId: string,
    actorId: string,
    dryRun = false,
  ) {
    const period = await prisma.payrollPeriod.findFirst({
      where: { id: payrollPeriodId, organizationId },
    });
    if (!period) throw ApiError.notFound('Payroll period not found', 'PAYROLL_PERIOD_NOT_FOUND');

    const dueSchedules = await prisma.loanRepaymentSchedule.findMany({
      where: {
        isActive: true,
        status: { in: ['DUE', 'DEFERRED'] },
        dueDate: { lte: period.periodEnd },
        loan: {
          organizationId,
          status: { in: ['ACTIVE', 'PARTIALLY_REPAID', 'RESTRUCTURED'] },
        },
      },
      include: { loan: true },
      orderBy: { dueDate: 'asc' },
    });

    if (dryRun) {
      return { dryRun: true, eligibleInstallments: dueSchedules.length, reserved: 0 };
    }

    let reserved = 0;
    for (const sched of dueSchedules) {
      const dueAmt = dSub(sched.installmentAmount, sched.amountPaid);
      if (dueAmt.lte(ZERO)) continue;
      const inputCode = `${sched.loan.category === 'SALARY_ADVANCE' ? 'ADV' : 'LOAN'}_${sched.loan.loanNumber}_I${sched.installmentNumber}_R${sched.scheduleRevision}`;
      await prisma.$transaction(async (tx) => {
        await phase12PayrollIntegrationService.upsertExternalInput(tx, {
          organizationId,
          employeeProfileId: sched.loan.employeeProfileId,
          payrollPeriodId,
          payrollBranchId: sched.loan.payrollBranchId,
          category: sched.loan.category === 'SALARY_ADVANCE' ? 'SALARY_ADVANCE_RECOVERY' : 'LOAN_EMI',
          inputCode,
          inputName: `${sched.loan.category === 'SALARY_ADVANCE' ? 'Salary Advance' : 'Loan EMI'} ${sched.loan.loanNumber} #${sched.installmentNumber}`,
          affectsNetPay: true,
          isDeduction: true,
          isRequired: false,
          amount: dueAmt,
          status: 'VERIFIED',
          sourceModule: 'PHASE_12_LOANS',
          externalRefId: `${sched.loan.id}:${sched.id}:rev${sched.scheduleRevision}`,
          sourceRevision: sched.scheduleRevision,
          reservationStatus: 'RESERVED_FOR_PAYROLL',
          verifiedBy: actorId,
        });
        await tx.loanRepaymentSchedule.update({
          where: { id: sched.id },
          data: { status: 'RESERVED_FOR_PAYROLL', externalInputRef: inputCode },
        });
      });
      reserved += 1;
    }

    return { dryRun: false, eligibleInstallments: dueSchedules.length, reserved };
  }
}

export const loanService = new LoanService();
