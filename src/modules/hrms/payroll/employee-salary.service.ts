import {
  Prisma,
  type SalaryBasis,
  type SalaryCalculationType,
  type SalaryPaymentMode,
  type SalaryRevisionType,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { formatDateOnly, getPreviousIsoDate, parseIsoDateOnly } from '../hrms.constants.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { d, formatMoneyOrNull } from './payroll-decimal.js';
import {
  evaluateSalaryFormula,
  serializeFormulaResult,
  type FormulaComponentNode,
} from './salary-formula.engine.js';
import { salaryStructuresService } from './salary-structures.service.js';

export interface ComponentOverrideInput {
  salaryComponentId: string;
  calculationType?: SalaryCalculationType;
  fixedAmount?: string | null;
  percentageValue?: string | null;
  perDayRate?: string | null;
  perHourRate?: string | null;
  overtimeMultiplier?: string | null;
  reason?: string | null;
}

export interface AssignSalaryInput {
  payrollBranchId: string;
  salaryStructureVersionId: string;
  currency: string;
  salaryBasis: SalaryBasis;
  targetGrossInput?: string | null;
  dailyRate?: string | null;
  hourlyRate?: string | null;
  paymentMode: SalaryPaymentMode;
  effectiveFrom: string;
  effectiveTo?: string | null;
  revisionReason?: string | null;
  overrides?: ComponentOverrideInput[];
}

export function serializeSalaryAssignment(a: {
  id: string;
  organizationId: string;
  employeeProfileId: string;
  payrollBranchId: string;
  salaryStructureVersionId: string;
  currency: string;
  salaryBasis: SalaryBasis;
  monthlyGross: Prisma.Decimal | null;
  monthlyDeductions: Prisma.Decimal | null;
  monthlyEmployerCost: Prisma.Decimal | null;
  monthlyNonCashBenefits: Prisma.Decimal | null;
  annualizedRecurringCost: Prisma.Decimal | null;
  annualCTC: Prisma.Decimal | null;
  dailyRate: Prisma.Decimal | null;
  hourlyRate: Prisma.Decimal | null;
  targetGrossInput: Prisma.Decimal | null;
  paymentMode: SalaryPaymentMode;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  revisionReason: string | null;
  previousAssignmentId: string | null;
  calculationSnapshot: Prisma.JsonValue | null;
  status: string;
  approvedBy: string | null;
  approvedAt: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  overrides?: Array<{
    id: string;
    salaryComponentId: string;
    calculationType: SalaryCalculationType | null;
    fixedAmount: Prisma.Decimal | null;
    percentageValue: Prisma.Decimal | null;
    perDayRate: Prisma.Decimal | null;
    perHourRate: Prisma.Decimal | null;
    overtimeMultiplier: Prisma.Decimal | null;
    reason: string | null;
  }>;
  structureVer?: {
    id: string;
    versionNumber: number;
    salaryStructure?: { id: string; structureCode: string; structureName: string };
  };
  payrollBranch?: { id: string; branchCode: string; branchName: string };
}) {
  return {
    id: a.id,
    organizationId: a.organizationId,
    employeeProfileId: a.employeeProfileId,
    payrollBranchId: a.payrollBranchId,
    payrollBranch: a.payrollBranch ?? null,
    salaryStructureVersionId: a.salaryStructureVersionId,
    structureVersion: a.structureVer ?? null,
    currency: a.currency,
    salaryBasis: a.salaryBasis,
    monthlyGross: formatMoneyOrNull(a.monthlyGross),
    monthlyDeductions: formatMoneyOrNull(a.monthlyDeductions),
    monthlyEmployerCost: formatMoneyOrNull(a.monthlyEmployerCost),
    monthlyNonCashBenefits: formatMoneyOrNull(a.monthlyNonCashBenefits),
    annualizedRecurringCost: formatMoneyOrNull(a.annualizedRecurringCost),
    annualCTC: formatMoneyOrNull(a.annualCTC),
    dailyRate: formatMoneyOrNull(a.dailyRate, 4),
    hourlyRate: formatMoneyOrNull(a.hourlyRate, 4),
    targetGrossInput: formatMoneyOrNull(a.targetGrossInput),
    paymentMode: a.paymentMode,
    effectiveFrom: formatDateOnly(a.effectiveFrom),
    effectiveTo: a.effectiveTo ? formatDateOnly(a.effectiveTo) : null,
    revisionReason: a.revisionReason,
    previousAssignmentId: a.previousAssignmentId,
    calculationSnapshot: a.calculationSnapshot,
    status: a.status,
    approvedBy: a.approvedBy,
    approvedAt: a.approvedAt ? a.approvedAt.toISOString() : null,
    overrides: (a.overrides ?? []).map((o) => ({
      id: o.id,
      salaryComponentId: o.salaryComponentId,
      calculationType: o.calculationType,
      fixedAmount: formatMoneyOrNull(o.fixedAmount, 4),
      percentageValue: o.percentageValue ? o.percentageValue.toFixed(4) : null,
      perDayRate: formatMoneyOrNull(o.perDayRate, 4),
      perHourRate: formatMoneyOrNull(o.perHourRate, 4),
      overtimeMultiplier: o.overtimeMultiplier ? o.overtimeMultiplier.toFixed(4) : null,
      reason: o.reason,
    })),
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export class EmployeeSalaryService {
  private async computeNodesWithOverrides(
    tx: Prisma.TransactionClient,
    organizationId: string,
    salaryStructureVersionId: string,
    overrides: ComponentOverrideInput[] | undefined,
    targetGrossInput: string | null | undefined,
    dailyRate?: string | null,
    hourlyRate?: string | null,
  ) {
    const version = await tx.salaryStructureVersion.findFirst({
      where: { id: salaryStructureVersionId, organizationId },
      include: {
        salaryStructure: true,
        components: { include: { component: true }, orderBy: { displayOrder: 'asc' } },
      },
    });
    if (!version) {
      throw ApiError.notFound('Salary structure version not found', 'STRUCTURE_VERSION_NOT_FOUND');
    }
    if (version.status !== 'PUBLISHED') {
      throw ApiError.conflict(
        'Only PUBLISHED salary structure versions can be assigned to employees',
        'STRUCTURE_VERSION_NOT_PUBLISHED',
      );
    }

    const overrideMap = new Map((overrides ?? []).map((o) => [o.salaryComponentId, o]));
    const nodes: FormulaComponentNode[] = version.components.map((c) => {
      const ov = overrideMap.get(c.salaryComponentId);
      return {
        componentId: c.salaryComponentId,
        organizationId: c.component.organizationId,
        componentCode: c.component.componentCode,
        componentName: c.component.componentName,
        componentType: c.component.componentType,
        calculationType: ov?.calculationType ?? c.calculationType,
        isRecurring: c.component.isRecurring,
        isProratable: c.isProratableOverride ?? c.component.isProratable,
        includeInGross: c.component.includeInGross,
        includeInCTC: c.component.includeInCTC,
        affectsNetPay: c.component.affectsNetPay,
        displayOrder: c.displayOrder,
        fixedAmount: ov?.fixedAmount !== undefined ? ov.fixedAmount : c.fixedAmount,
        percentageValue: ov?.percentageValue !== undefined ? ov.percentageValue : c.percentageValue,
        baseComponentId: c.baseComponentId,
        baseComponentIds: Array.isArray(c.baseComponentIds) ? (c.baseComponentIds as string[]) : null,
        perDayRate: ov?.perDayRate !== undefined ? ov.perDayRate : (dailyRate ?? c.perDayRate),
        perHourRate: ov?.perHourRate !== undefined ? ov.perHourRate : (hourlyRate ?? c.perHourRate),
        overtimeMultiplier: ov?.overtimeMultiplier !== undefined ? ov.overtimeMultiplier : c.overtimeMultiplier,
        minAmount: c.minAmount,
        maxAmount: c.maxAmount,
      };
    });

    const result = evaluateSalaryFormula(nodes, {
      organizationId,
      targetGrossInput: targetGrossInput ?? null,
    });

    return { version, result };
  }

  private async assertBranchSalaryScope(
    auth: AdminAuthorizationContext,
    capability: 'HR_SALARY_ASSIGNMENT' | 'HR_SALARY_VIEW' | 'HR_SALARY_REVISION',
    action: 'READ' | 'WRITE',
    payrollBranchId: string,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(auth, capability, action, payrollBranchId);
  }

  public async previewEmployeeSalary(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    input: AssignSalaryInput,
  ) {
    await this.assertBranchSalaryScope(auth, 'HR_SALARY_VIEW', 'READ', input.payrollBranchId);
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId: auth.organizationId },
      select: { id: true, employeeCode: true },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const { version, result } = await this.computeNodesWithOverrides(
      prisma,
      auth.organizationId,
      input.salaryStructureVersionId,
      input.overrides,
      input.targetGrossInput,
      input.dailyRate,
      input.hourlyRate,
    );

    return {
      employeeProfileId,
      employeeCode: emp.employeeCode,
      payrollBranchId: input.payrollBranchId,
      salaryStructureId: version.salaryStructureId,
      salaryStructureVersionId: version.id,
      versionNumber: version.versionNumber,
      currency: input.currency || version.currency,
      salaryBasis: input.salaryBasis,
      ...serializeFormulaResult(result),
    };
  }

  public async assignSalary(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    input: AssignSalaryInput,
    meta: RequestAuditMeta,
  ) {
    await this.assertBranchSalaryScope(auth, 'HR_SALARY_ASSIGNMENT', 'WRITE', input.payrollBranchId);

    return prisma.$transaction(async (tx) => {
      // Serialize concurrent salary assignments for the same employee
      await tx.$queryRaw`
        SELECT "id" FROM "employee_profiles"
        WHERE "id" = ${employeeProfileId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;

      const emp = await tx.employeeProfile.findFirst({
        where: { id: employeeProfileId, organizationId: auth.organizationId },
        select: { id: true, employeeCode: true, userId: true },
      });
      if (!emp) {
        throw ApiError.notFound('Employee not found in organization', 'EMPLOYEE_NOT_FOUND');
      }

      const { version, result } = await this.computeNodesWithOverrides(
        tx,
        auth.organizationId,
        input.salaryStructureVersionId,
        input.overrides,
        input.targetGrossInput,
        input.dailyRate,
        input.hourlyRate,
      );

      await salaryStructuresService.assertEmployeeEligibleForStructure(
        tx,
        auth.organizationId,
        version.salaryStructureId,
        employeeProfileId,
        input.payrollBranchId,
      );

      const newStart = parseIsoDateOnly(input.effectiveFrom);
      const newEnd = input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null;
      if (newEnd && newEnd < newStart) {
        throw ApiError.validation([
          { field: 'effectiveTo', message: 'effectiveTo cannot be before effectiveFrom' },
        ]);
      }

      // Check overlapping ACTIVE assignments for this employee
      const overlapping = await tx.employeeSalaryAssignment.findMany({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId,
          status: 'ACTIVE',
          AND: [
            ...(newEnd ? [{ effectiveFrom: { lte: newEnd } }] : []),
            { OR: [{ effectiveTo: null }, { effectiveTo: { gte: newStart } }] },
          ],
        },
        orderBy: { effectiveFrom: 'asc' },
      });

      if (overlapping.length > 0) {
        throw ApiError.conflict(
          `Employee already has an overlapping active salary assignment starting ${formatDateOnly(overlapping[0]!.effectiveFrom)}. Use the salary revision workflow to change effective salary.`,
          'OVERLAPPING_SALARY_ASSIGNMENT',
        );
      }

      const snapshot = serializeFormulaResult(result);
      const created = await tx.employeeSalaryAssignment.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId,
          payrollBranchId: input.payrollBranchId,
          salaryStructureVersionId: version.id,
          currency: input.currency || version.currency,
          salaryBasis: input.salaryBasis,
          monthlyGross: result.monthlyGrossEarnings,
          monthlyDeductions: result.monthlyRecurringDeductions,
          monthlyEmployerCost: result.monthlyEmployerCosts,
          monthlyNonCashBenefits: result.monthlyNonCashBenefits,
          annualizedRecurringCost: result.annualizedRecurringCost,
          annualCTC: result.annualCTC,
          dailyRate: input.dailyRate !== undefined && input.dailyRate !== null ? d(input.dailyRate) : null,
          hourlyRate: input.hourlyRate !== undefined && input.hourlyRate !== null ? d(input.hourlyRate) : null,
          targetGrossInput:
            input.targetGrossInput !== undefined && input.targetGrossInput !== null
              ? d(input.targetGrossInput)
              : null,
          paymentMode: input.paymentMode,
          effectiveFrom: newStart,
          effectiveTo: newEnd,
          revisionReason: input.revisionReason ?? null,
          calculationSnapshot: snapshot,
          status: 'ACTIVE',
          approvedBy: auth.userId,
          approvedAt: new Date(),
          createdBy: auth.userId,
          overrides: input.overrides?.length
            ? {
                create: input.overrides.map((o) => ({
                  salaryComponentId: o.salaryComponentId,
                  calculationType: o.calculationType ?? null,
                  fixedAmount: o.fixedAmount !== undefined && o.fixedAmount !== null ? d(o.fixedAmount) : null,
                  percentageValue:
                    o.percentageValue !== undefined && o.percentageValue !== null ? d(o.percentageValue) : null,
                  perDayRate: o.perDayRate !== undefined && o.perDayRate !== null ? d(o.perDayRate) : null,
                  perHourRate: o.perHourRate !== undefined && o.perHourRate !== null ? d(o.perHourRate) : null,
                  overtimeMultiplier:
                    o.overtimeMultiplier !== undefined && o.overtimeMultiplier !== null
                      ? d(o.overtimeMultiplier)
                      : null,
                  reason: o.reason ?? null,
                })),
              }
            : undefined,
        },
        include: {
          overrides: true,
          payrollBranch: { select: { id: true, branchCode: true, branchName: true } },
          structureVer: {
            select: {
              id: true,
              versionNumber: true,
              salaryStructure: { select: { id: true, structureCode: true, structureName: true } },
            },
          },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_SALARY_ASSIGNED',
          entityType: 'EmployeeSalaryAssignment',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId,
            payrollBranchId: input.payrollBranchId,
            salaryStructureVersionId: version.id,
            effectiveFrom: input.effectiveFrom,
          },
        },
        tx,
      );

      return serializeSalaryAssignment(created);
    });
  }

  public async getCurrentSalary(auth: AdminAuthorizationContext, employeeProfileId: string, asOfDate?: string) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_SALARY_VIEW', 'READ');
    if (!auth.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('Explicit HR_SALARY_VIEW READ permission required', 'FORBIDDEN');
    }

    const refDate = parseIsoDateOnly(asOfDate ?? new Date().toISOString().slice(0, 10));
    const assignment = await prisma.employeeSalaryAssignment.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId,
        status: 'ACTIVE',
        effectiveFrom: { lte: refDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: refDate } }],
      },
      orderBy: { effectiveFrom: 'desc' },
      include: {
        overrides: true,
        payrollBranch: { select: { id: true, branchCode: true, branchName: true } },
        structureVer: {
          select: {
            id: true,
            versionNumber: true,
            salaryStructure: { select: { id: true, structureCode: true, structureName: true } },
          },
        },
      },
    });
    if (!assignment) {
      throw ApiError.notFound('Active salary assignment not found for employee', 'SALARY_ASSIGNMENT_NOT_FOUND');
    }
    // Enforce payroll-owning branch scope (prevents exposing full salary to secondary branch admins)
    if (!auth.isSuperAdmin && !scope.branchIds.includes(assignment.payrollBranchId)) {
      throw ApiError.forbidden(
        'Access denied: you do not have HR_SALARY_VIEW permission for this employee payroll-owning branch',
        'PAYROLL_BRANCH_SCOPE_DENIED',
      );
    }
    return serializeSalaryAssignment(assignment);
  }

  public async getSalaryHistory(auth: AdminAuthorizationContext, employeeProfileId: string) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_SALARY_VIEW', 'READ');
    if (!auth.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('Explicit HR_SALARY_VIEW READ permission required', 'FORBIDDEN');
    }

    const rows = await prisma.employeeSalaryAssignment.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId,
        ...(!auth.isSuperAdmin ? { payrollBranchId: { in: scope.branchIds } } : {}),
      },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      include: {
        overrides: true,
        payrollBranch: { select: { id: true, branchCode: true, branchName: true } },
        structureVer: {
          select: {
            id: true,
            versionNumber: true,
            salaryStructure: { select: { id: true, structureCode: true, structureName: true } },
          },
        },
      },
    });

    return rows.map(serializeSalaryAssignment);
  }

  public async createRevisionRequest(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    input: {
      payrollBranchId?: string;
      salaryStructureVersionId: string;
      revisionType: SalaryRevisionType;
      effectiveFrom: string;
      currency?: string;
      salaryBasis?: SalaryBasis;
      targetGrossInput?: string | null;
      dailyRate?: string | null;
      hourlyRate?: string | null;
      paymentMode?: SalaryPaymentMode;
      reason: string;
      overrides?: ComponentOverrideInput[];
    },
    meta: RequestAuditMeta,
  ) {
    const effDate = parseIsoDateOnly(input.effectiveFrom);
    // Resolve the assignment actually effective AS OF input.effectiveFrom (not a later future revision!)
    const current =
      (await prisma.employeeSalaryAssignment.findFirst({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId,
          status: 'ACTIVE',
          effectiveFrom: { lte: effDate },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: effDate } }],
        },
        orderBy: { effectiveFrom: 'desc' },
      })) ??
      (await prisma.employeeSalaryAssignment.findFirst({
        where: { organizationId: auth.organizationId, employeeProfileId, status: 'ACTIVE' },
        orderBy: { effectiveFrom: 'desc' },
      }));

    const payrollBranchId = input.payrollBranchId ?? current?.payrollBranchId;
    if (!payrollBranchId) {
      throw ApiError.validation([
        { field: 'payrollBranchId', message: 'payrollBranchId is required when no active assignment exists' },
      ]);
    }
    await this.assertBranchSalaryScope(auth, 'HR_SALARY_REVISION', 'WRITE', payrollBranchId);

    return prisma.$transaction(async (tx) => {
      const { version, result } = await this.computeNodesWithOverrides(
        tx,
        auth.organizationId,
        input.salaryStructureVersionId,
        input.overrides,
        input.targetGrossInput,
        input.dailyRate,
        input.hourlyRate,
      );

      // Detect if effectiveFrom affects any already locked/paid payroll period
      const lockedRun = await tx.payrollRunEmployee.findFirst({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId,
          payrollRun: {
            status: { in: ['APPROVED', 'LOCKED', 'PARTIALLY_PAID', 'PAID'] },
            payrollPeriod: { periodEnd: { gte: effDate } },
          },
        },
        select: { id: true, payrollRun: { select: { payrollPeriodId: true } } },
      });

      const revision = await tx.salaryRevisionRequest.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId,
          payrollBranchId,
          previousAssignmentId: current?.id ?? null,
          salaryStructureVersionId: version.id,
          revisionType: input.revisionType,
          effectiveFrom: effDate,
          currency: input.currency ?? current?.currency ?? version.currency,
          salaryBasis: input.salaryBasis ?? current?.salaryBasis ?? version.salaryBasis,
          targetGrossInput:
            input.targetGrossInput !== undefined && input.targetGrossInput !== null
              ? d(input.targetGrossInput)
              : null,
          dailyRate: input.dailyRate !== undefined && input.dailyRate !== null ? d(input.dailyRate) : null,
          hourlyRate: input.hourlyRate !== undefined && input.hourlyRate !== null ? d(input.hourlyRate) : null,
          paymentMode: input.paymentMode ?? current?.paymentMode ?? 'BANK_TRANSFER',
          overridesJson: input.overrides ? (input.overrides as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
          previewSnapshot: serializeFormulaResult(result),
          previousMonthlyGross: current?.monthlyGross ?? null,
          proposedMonthlyGross: result.monthlyGrossEarnings,
          reason: input.reason,
          affectsLockedPayroll: Boolean(lockedRun),
          status: 'PENDING_APPROVAL',
          requestedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_SALARY_REVISED',
          entityType: 'SalaryRevisionRequest',
          entityId: revision.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId,
            revisionType: input.revisionType,
            effectiveFrom: input.effectiveFrom,
            affectsLockedPayroll: Boolean(lockedRun),
          },
        },
        tx,
      );

      return {
        ...revision,
        effectiveFrom: formatDateOnly(revision.effectiveFrom),
        previousMonthlyGross: formatMoneyOrNull(revision.previousMonthlyGross),
        proposedMonthlyGross: formatMoneyOrNull(revision.proposedMonthlyGross),
        targetGrossInput: formatMoneyOrNull(revision.targetGrossInput),
        dailyRate: formatMoneyOrNull(revision.dailyRate, 4),
        hourlyRate: formatMoneyOrNull(revision.hourlyRate, 4),
      };
    });
  }

  public async approveRevision(
    auth: AdminAuthorizationContext,
    revisionId: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const revision = await tx.salaryRevisionRequest.findFirst({
        where: { id: revisionId, organizationId: auth.organizationId },
      });
      if (!revision) {
        throw ApiError.notFound('Salary revision request not found', 'SALARY_REVISION_NOT_FOUND');
      }

      await this.assertBranchSalaryScope(auth, 'HR_SALARY_REVISION', 'WRITE', revision.payrollBranchId);

      // Lock employee row to serialize concurrent revisions
      await tx.$queryRaw`
        SELECT "id" FROM "employee_profiles" WHERE "id" = ${revision.employeeProfileId}::uuid FOR UPDATE
      `;

      const emp = await tx.employeeProfile.findUnique({
        where: { id: revision.employeeProfileId },
        select: { userId: true },
      });

      // Prevent self-approval (both requester AND subject employee)
      if (revision.requestedBy === auth.userId) {
        throw ApiError.forbidden(
          'Maker-checker policy: you cannot approve a salary revision you requested',
          'SELF_APPROVAL_FORBIDDEN',
        );
      }
      if (emp?.userId === auth.userId) {
        throw ApiError.forbidden(
          'You cannot approve your own salary revision',
          'SELF_APPROVAL_FORBIDDEN',
        );
      }

      if (revision.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Salary revision is already in status ${revision.status}`, 'INVALID_STATE_TRANSITION');
      }

      const overrides = Array.isArray(revision.overridesJson)
        ? (revision.overridesJson as unknown as ComponentOverrideInput[])
        : undefined;

      const { result } = await this.computeNodesWithOverrides(
        tx,
        auth.organizationId,
        revision.salaryStructureVersionId,
        overrides,
        revision.targetGrossInput?.toString() ?? null,
        revision.dailyRate?.toString() ?? null,
        revision.hourlyRate?.toString() ?? null,
      );

      const effFromIso = formatDateOnly(revision.effectiveFrom);
      const effFromDate = revision.effectiveFrom;
      const prevEndDate = parseIsoDateOnly(getPreviousIsoDate(effFromIso));

      // Close previous overlapping active assignment cleanly at day before new effectiveFrom
      const activeAssignments = await tx.employeeSalaryAssignment.findMany({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: revision.employeeProfileId,
          status: 'ACTIVE',
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: effFromDate } }],
        },
      });

      let previousAssignmentId: string | null = revision.previousAssignmentId;
      for (const old of activeAssignments) {
        previousAssignmentId = old.id;
        if (old.effectiveFrom < effFromDate) {
          await tx.employeeSalaryAssignment.update({
            where: { id: old.id },
            data: { effectiveTo: prevEndDate },
          });
        } else {
          // Same or later start date — supersede completely
          await tx.employeeSalaryAssignment.update({
            where: { id: old.id },
            data: { status: 'SUPERSEDED' },
          });
        }
      }

      const createdAssignment = await tx.employeeSalaryAssignment.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: revision.employeeProfileId,
          payrollBranchId: revision.payrollBranchId,
          salaryStructureVersionId: revision.salaryStructureVersionId,
          currency: revision.currency,
          salaryBasis: revision.salaryBasis,
          monthlyGross: result.monthlyGrossEarnings,
          monthlyDeductions: result.monthlyRecurringDeductions,
          monthlyEmployerCost: result.monthlyEmployerCosts,
          monthlyNonCashBenefits: result.monthlyNonCashBenefits,
          annualizedRecurringCost: result.annualizedRecurringCost,
          annualCTC: result.annualCTC,
          dailyRate: revision.dailyRate,
          hourlyRate: revision.hourlyRate,
          targetGrossInput: revision.targetGrossInput,
          paymentMode: revision.paymentMode,
          effectiveFrom: effFromDate,
          effectiveTo: null,
          revisionReason: revision.reason,
          previousAssignmentId,
          calculationSnapshot: serializeFormulaResult(result),
          status: 'ACTIVE',
          approvedBy: auth.userId,
          approvedAt: new Date(),
          createdBy: revision.requestedBy,
          overrides: overrides?.length
            ? {
                create: overrides.map((o) => ({
                  salaryComponentId: o.salaryComponentId,
                  calculationType: o.calculationType ?? null,
                  fixedAmount: o.fixedAmount !== undefined && o.fixedAmount !== null ? d(o.fixedAmount) : null,
                  percentageValue:
                    o.percentageValue !== undefined && o.percentageValue !== null ? d(o.percentageValue) : null,
                  perDayRate: o.perDayRate !== undefined && o.perDayRate !== null ? d(o.perDayRate) : null,
                  perHourRate: o.perHourRate !== undefined && o.perHourRate !== null ? d(o.perHourRate) : null,
                  overtimeMultiplier:
                    o.overtimeMultiplier !== undefined && o.overtimeMultiplier !== null
                      ? d(o.overtimeMultiplier)
                      : null,
                  reason: o.reason ?? null,
                })),
              }
            : undefined,
        },
      });

      // If retroactive revision affects locked/paid payroll, DO NOT mutate locked payroll — create arrears requirement!
      const affectedLocked = await tx.payrollRunEmployee.findMany({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: revision.employeeProfileId,
          payrollRun: {
            runType: 'REGULAR',
            status: { in: ['APPROVED', 'LOCKED', 'PARTIALLY_PAID', 'PAID'] },
            payrollPeriod: { periodEnd: { gte: effFromDate } },
          },
        },
        include: { payrollRun: { select: { payrollPeriodId: true } } },
      });

      const createdArrears: string[] = [];
      for (const affected of affectedLocked) {
        const delta = result.monthlyGrossEarnings.minus(revision.previousMonthlyGross ?? 0);
        const existingArrears = await tx.payrollArrearsRequirement.findFirst({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: revision.employeeProfileId,
            affectedPeriodId: affected.payrollRun.payrollPeriodId,
            salaryRevisionId: revision.id,
          },
        });
        if (!existingArrears && !delta.isZero()) {
          const ar = await tx.payrollArrearsRequirement.create({
            data: {
              organizationId: auth.organizationId,
              employeeProfileId: revision.employeeProfileId,
              affectedPeriodId: affected.payrollRun.payrollPeriodId,
              salaryRevisionId: revision.id,
              deltaAmount: delta,
              currency: revision.currency,
              reason: `Retroactive salary revision effective ${effFromIso}: ${revision.reason}`,
              status: 'PENDING_REVIEW',
              createdBy: auth.userId,
            },
          });
          createdArrears.push(ar.id);
        }
      }

      const updatedRevision = await tx.salaryRevisionRequest.update({
        where: { id: revision.id },
        data: {
          status: 'APPLIED',
          resultingAssignmentId: createdAssignment.id,
          affectsLockedPayroll: affectedLocked.length > 0,
          decidedBy: auth.userId,
          decidedAt: new Date(),
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_REVISION_APPROVED',
          entityType: 'SalaryRevisionRequest',
          entityId: revision.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId: revision.employeeProfileId,
            resultingAssignmentId: createdAssignment.id,
            arrearsCreatedCount: createdArrears.length,
          },
        },
        tx,
      );

      return {
        revision: {
          ...updatedRevision,
          effectiveFrom: formatDateOnly(updatedRevision.effectiveFrom),
          previousMonthlyGross: formatMoneyOrNull(updatedRevision.previousMonthlyGross),
          proposedMonthlyGross: formatMoneyOrNull(updatedRevision.proposedMonthlyGross),
        },
        assignment: serializeSalaryAssignment(createdAssignment),
        arrearsRequirementIds: createdArrears,
      };
    });
  }

  public async rejectRevision(
    auth: AdminAuthorizationContext,
    revisionId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const revision = await tx.salaryRevisionRequest.findFirst({
        where: { id: revisionId, organizationId: auth.organizationId },
      });
      if (!revision) {
        throw ApiError.notFound('Salary revision request not found', 'SALARY_REVISION_NOT_FOUND');
      }
      await this.assertBranchSalaryScope(auth, 'HR_SALARY_REVISION', 'WRITE', revision.payrollBranchId);
      if (revision.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Salary revision is already in status ${revision.status}`, 'INVALID_STATE_TRANSITION');
      }
      const updated = await tx.salaryRevisionRequest.update({
        where: { id: revisionId },
        data: { status: 'REJECTED', rejectionReason: reason, decidedBy: auth.userId, decidedAt: new Date() },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_REVISION_REJECTED',
          entityType: 'SalaryRevisionRequest',
          entityId: revisionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: revision.employeeProfileId },
        },
        tx,
      );

      return updated;
    });
  }

  public async bulkPreview(
    auth: AdminAuthorizationContext,
    items: Array<AssignSalaryInput & { employeeProfileId: string }>,
  ) {
    const results = [];
    for (const item of items) {
      try {
        const preview = await this.previewEmployeeSalary(auth, item.employeeProfileId, item);
        results.push({ employeeProfileId: item.employeeProfileId, valid: true, preview });
      } catch (err) {
        results.push({
          employeeProfileId: item.employeeProfileId,
          valid: false,
          error: err instanceof Error ? err.message : 'Preview failed',
        });
      }
    }
    return {
      total: items.length,
      validCount: results.filter((r) => r.valid).length,
      invalidCount: results.filter((r) => !r.valid).length,
      results,
    };
  }

  public async bulkAssign(
    auth: AdminAuthorizationContext,
    items: Array<AssignSalaryInput & { employeeProfileId: string }>,
    meta: RequestAuditMeta,
  ) {
    const results = [];
    for (const item of items) {
      try {
        const assignment = await this.assignSalary(auth, item.employeeProfileId, item, meta);
        results.push({ employeeProfileId: item.employeeProfileId, success: true, assignmentId: assignment.id });
      } catch (err) {
        results.push({
          employeeProfileId: item.employeeProfileId,
          success: false,
          error: err instanceof Error ? err.message : 'Assignment failed',
        });
      }
    }
    return {
      total: items.length,
      successCount: results.filter((r) => r.success).length,
      failureCount: results.filter((r) => !r.success).length,
      results,
    };
  }

  // Employee Self-Service
  public async getMySalary(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const refDate = parseIsoDateOnly(new Date().toISOString().slice(0, 10));
    const assignment = await prisma.employeeSalaryAssignment.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        status: 'ACTIVE',
        effectiveFrom: { lte: refDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: refDate } }],
      },
      orderBy: { effectiveFrom: 'desc' },
      include: {
        overrides: true,
        payrollBranch: { select: { id: true, branchCode: true, branchName: true } },
        structureVer: {
          select: {
            id: true,
            versionNumber: true,
            salaryStructure: { select: { id: true, structureCode: true, structureName: true } },
          },
        },
      },
    });
    if (!assignment) {
      throw ApiError.notFound('No active salary assignment found', 'SALARY_ASSIGNMENT_NOT_FOUND');
    }
    return serializeSalaryAssignment(assignment);
  }

  public async getMySalaryHistory(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.employeeSalaryAssignment.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      include: {
        overrides: true,
        payrollBranch: { select: { id: true, branchCode: true, branchName: true } },
        structureVer: {
          select: {
            id: true,
            versionNumber: true,
            salaryStructure: { select: { id: true, structureCode: true, structureName: true } },
          },
        },
      },
    });
    return rows.map(serializeSalaryAssignment);
  }
}

export const employeeSalaryService = new EmployeeSalaryService();
