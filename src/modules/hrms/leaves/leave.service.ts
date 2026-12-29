import type { Prisma, LeaveDurationType, LeavePaymentType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { approvalWorkflowService, registerApprovalHooks } from '../approvals/approval.service.js';
import { getTrustedServerNow } from '../attendance/clock.js';
import { getWeekdayForIsoDate, listIsoDatesInRange, localTimeToMinutes } from '../attendance/timezone.utils.js';
import {
  diffDaysBetweenIsoDates,
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  normalizeComparisonKey,
  normalizeDisplayName,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { policyResolverService } from '../policies/policy-resolver.service.js';
import { effectiveAttendanceService } from '../phase10/effective-attendance.service.js';
import { phase10NotificationService } from '../phase10/phase10-notification.service.js';
import {
  assertEmployeeEligibleForBranch,
  buildCsvBuffer,
  buildXlsxBuffer,
  dec,
  decAdd,
  decMax,
  decMin,
  decSub,
  readAttachmentBuffer,
  requireAuthenticatedEmployee,
  validateAndEncryptAttachment,
  type ExportColumn,
} from '../phase10/phase10.helpers.js';
import { computeLeaveYearKey, leaveLedgerService } from './leave-ledger.service.js';

export interface LeaveCalculationInput {
  leaveTypeId: string;
  branchId?: string;
  fromDate: string;
  toDate: string;
  durationType: LeaveDurationType;
  firstDayPortion?: LeaveDurationType;
  lastDayPortion?: LeaveDurationType;
  hourlyStartTime?: string;
  hourlyEndTime?: string;
}

export class LeaveService {
  constructor() {
    registerApprovalHooks('LEAVE', {
      onFinalApproved: async (tx, approvalReq, actor, _comment, meta) => {
        await this.finalizeLeaveApprovalTx(tx, approvalReq.entityId, actor, meta);
      },
      onRejected: async (tx, approvalReq, actor, comment, meta) => {
        const lr = await tx.leaveRequest.findUnique({ where: { id: approvalReq.entityId } });
        if (!lr) return;
        await leaveLedgerService.releaseReservationTx(tx, 'LeaveRequest', lr.id);
        await tx.leaveRequestDay.updateMany({ where: { leaveRequestId: lr.id }, data: { isActiveBlock: false } });
        await tx.leaveRequest.update({
          where: { id: lr.id },
          data: { status: 'REJECTED', rejectedAt: getTrustedServerNow(), rejectionReason: comment ?? 'Rejected' },
        });
        await auditService.record(
          {
            organizationId: approvalReq.organizationId,
            actorId: actor.userId,
            action: 'LEAVE_REQUEST_REJECTED',
            entityType: 'LeaveRequest',
            entityId: lr.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      },
      onChangesRequested: async (tx, approvalReq, actor, _comment, meta) => {
        const lr = await tx.leaveRequest.findUnique({ where: { id: approvalReq.entityId } });
        if (!lr) return;
        await tx.leaveRequest.update({
          where: { id: lr.id },
          data: { status: 'CHANGES_REQUESTED' },
        });
        await auditService.record(
          {
            organizationId: approvalReq.organizationId,
            actorId: actor.userId,
            action: 'LEAVE_REQUEST_CHANGES_REQUESTED',
            entityType: 'LeaveRequest',
            entityId: lr.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      },
    });

    registerApprovalHooks('LEAVE_ENCASHMENT', {
      onFinalApproved: async (tx, approvalReq, actor, _comment, meta) => {
        const enc = await tx.leaveEncashmentRequest.findUnique({ where: { id: approvalReq.entityId } });
        if (!enc || enc.status === 'APPROVED') return;
        await leaveLedgerService.consumeReservationTx(tx, {
          sourceEntityType: 'LeaveEncashmentRequest',
          sourceEntityId: enc.id,
          transactionType: 'ENCASHMENT_RESERVATION',
          actorUserId: actor.userId,
          reason: `Approved leave encashment (${enc.requestedUnits.toString()} units)`,
        });
        await tx.leaveEncashmentRequest.update({
          where: { id: enc.id },
          data: { status: 'APPROVED', approvedUnits: enc.requestedUnits, payrollReady: true, decidedAt: getTrustedServerNow() },
        });
        await auditService.record(
          {
            organizationId: approvalReq.organizationId,
            actorId: actor.userId,
            action: 'LEAVE_ENCASHMENT_APPROVED',
            entityType: 'LeaveEncashmentRequest',
            entityId: enc.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      },
      onRejected: async (tx, approvalReq, actor, comment, meta) => {
        const enc = await tx.leaveEncashmentRequest.findUnique({ where: { id: approvalReq.entityId } });
        if (!enc) return;
        await leaveLedgerService.releaseReservationTx(tx, 'LeaveEncashmentRequest', enc.id);
        await tx.leaveEncashmentRequest.update({
          where: { id: enc.id },
          data: { status: 'REJECTED', rejectionReason: comment ?? 'Rejected', decidedAt: getTrustedServerNow() },
        });
        await auditService.record(
          {
            organizationId: approvalReq.organizationId,
            actorId: actor.userId,
            action: 'LEAVE_ENCASHMENT_REJECTED',
            entityType: 'LeaveEncashmentRequest',
            entityId: enc.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      },
    });
  }

  // ==========================================================================
  // Leave Type Management (100% Dynamic — never seeded!)
  // ==========================================================================

  public async createLeaveType(
    auth: AdminAuthorizationContext,
    input: {
      leaveCode: string;
      leaveName: string;
      description?: string | null;
      paymentType: LeavePaymentType;
      paidPercentage?: number | string | null;
      balanceUnit: 'DAYS' | 'HOURS';
      requiresBalance: boolean;
      isCompOff?: boolean;
      isActive?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    if (input.paymentType === 'PARTIALLY_PAID') {
      const pct = dec(input.paidPercentage);
      if (pct.lte(0) || pct.gte(100)) {
        throw ApiError.validation([
          { field: 'paidPercentage', message: 'PARTIALLY_PAID leave requires paidPercentage strictly between 0 and 100' },
        ]);
      }
    }

    const codeNorm = normalizeDisplayName(input.leaveCode).toUpperCase();
    const nameNorm = normalizeDisplayName(input.leaveName);

    const existing = await prisma.leaveType.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null },
      select: { leaveCode: true, leaveName: true },
    });
    if (
      existing.some(
        (e) =>
          normalizeComparisonKey(e.leaveCode) === normalizeComparisonKey(codeNorm) ||
          normalizeComparisonKey(e.leaveName) === normalizeComparisonKey(nameNorm),
      )
    ) {
      throw ApiError.conflict('Leave type with the same code or name already exists', 'DUPLICATE_LEAVE_TYPE');
    }

    try {
      const created = await prisma.$transaction(async (tx) => {
        const lt = await tx.leaveType.create({
          data: {
            organizationId: auth.organizationId,
            leaveCode: codeNorm,
            leaveName: nameNorm,
            description: input.description ?? null,
            paymentType: input.paymentType,
            paidPercentage: input.paymentType === 'PARTIALLY_PAID' ? dec(input.paidPercentage) : null,
            balanceUnit: input.balanceUnit,
            requiresBalance: input.requiresBalance,
            isCompOff: Boolean(input.isCompOff),
            isActive: input.isActive ?? true,
            createdBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LEAVE_TYPE_CREATED',
            entityType: 'LeaveType',
            entityId: lt.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { leaveCode: lt.leaveCode, paymentType: lt.paymentType },
          },
          tx,
        );
        return lt;
      });
      return created;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Leave type with the same code or name already exists', 'DUPLICATE_LEAVE_TYPE');
      }
      throw err;
    }
  }

  public async listLeaveTypes(auth: AdminAuthorizationContext, includeDeleted = false) {
    return prisma.leaveType.findMany({
      where: { organizationId: auth.organizationId, ...(includeDeleted ? {} : { deletedAt: null }) },
      orderBy: { leaveName: 'asc' },
    });
  }

  public async getLeaveTypeById(auth: AdminAuthorizationContext, id: string) {
    const lt = await prisma.leaveType.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!lt) throw ApiError.notFound('Leave type not found', 'LEAVE_TYPE_NOT_FOUND');
    return lt;
  }

  public async updateLeaveType(
    auth: AdminAuthorizationContext,
    id: string,
    input: { leaveName?: string; description?: string | null; paidPercentage?: number | string | null; requiresBalance?: boolean },
    meta: RequestAuditMeta,
  ) {
    const existing = await this.getLeaveTypeById(auth, id);
    const updated = await prisma.leaveType.update({
      where: { id: existing.id },
      data: {
        ...(input.leaveName !== undefined ? { leaveName: normalizeDisplayName(input.leaveName) } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.paidPercentage !== undefined ? { paidPercentage: input.paidPercentage != null ? dec(input.paidPercentage) : null } : {}),
        ...(input.requiresBalance !== undefined ? { requiresBalance: input.requiresBalance } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_TYPE_UPDATED',
      entityType: 'LeaveType',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async setLeaveTypeStatus(auth: AdminAuthorizationContext, id: string, isActive: boolean, meta: RequestAuditMeta) {
    const existing = await this.getLeaveTypeById(auth, id);
    const updated = await prisma.leaveType.update({
      where: { id: existing.id },
      data: { isActive, updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_TYPE_STATUS_CHANGED',
      entityType: 'LeaveType',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { isActive },
    });
    return updated;
  }

  public async softDeleteLeaveType(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const existing = await this.getLeaveTypeById(auth, id);
    const usageCount = await prisma.leaveRequest.count({ where: { leaveTypeId: existing.id } });
    if (usageCount > 0) {
      throw ApiError.conflict(
        'Cannot delete a leave type that has existing leave requests. Deactivate it instead.',
        'LEAVE_TYPE_IN_USE',
      );
    }
    const updated = await prisma.leaveType.update({
      where: { id: existing.id },
      data: { deletedAt: new Date(), isActive: false, updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_TYPE_DELETED',
      entityType: 'LeaveType',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async restoreLeaveType(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const existing = await this.getLeaveTypeById(auth, id);
    const updated = await prisma.leaveType.update({
      where: { id: existing.id },
      data: { deletedAt: null, isActive: true, updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_TYPE_RESTORED',
      entityType: 'LeaveType',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  // ==========================================================================
  // Leave Policy Management (Versioned & Overlap-Protected)
  // ==========================================================================

  private buildPolicyVersionData(v: Record<string, unknown>, createdBy: string, policyId: string, versionNumber: number) {
    return {
      policyId,
      versionNumber,
      status: 'DRAFT' as const,
      effectiveFrom: parseIsoDateOnly(String(v.effectiveFrom)),
      effectiveTo: typeof v.effectiveTo === 'string' ? parseIsoDateOnly(v.effectiveTo) : null,
      eligibleBranchIds: (v.eligibleBranchIds as string[]) ?? [],
      eligibleDepartmentIds: (v.eligibleDepartmentIds as string[]) ?? [],
      eligibleDesignationIds: (v.eligibleDesignationIds as string[]) ?? [],
      eligibleEmploymentTypes: ((v.eligibleEmploymentTypes as string[]) ?? []) as never[],
      overrideEmployeeIds: (v.overrideEmployeeIds as string[]) ?? [],
      eligibilityAfterJoiningDays: Number(v.eligibilityAfterJoiningDays ?? 0),
      probationEligible: Boolean(v.probationEligible ?? true),
      annualAllocation: dec(v.annualAllocation as string | number | undefined),
      monthlyAccrual: dec(v.monthlyAccrual as string | number | undefined),
      accrualFrequency: (v.accrualFrequency as never) ?? 'ANNUAL',
      joiningDateProration: Boolean(v.joiningDateProration ?? true),
      accrualCreditDay: Number(v.accrualCreditDay ?? 1),
      leaveYearType: (v.leaveYearType as never) ?? 'CALENDAR_YEAR',
      leaveYearStartMonth: Number(v.leaveYearStartMonth ?? 1),
      leaveYearStartDay: Number(v.leaveYearStartDay ?? 1),
      maxBalance: v.maxBalance != null ? dec(v.maxBalance as string | number) : null,
      maxConsecutiveDays: v.maxConsecutiveDays != null ? dec(v.maxConsecutiveDays as string | number) : null,
      minAdvanceNoticeDays: Number(v.minAdvanceNoticeDays ?? 0),
      maxAdvanceApplicationDays: v.maxAdvanceApplicationDays != null ? Number(v.maxAdvanceApplicationDays) : null,
      backdatedAllowed: Boolean(v.backdatedAllowed ?? false),
      maxBackdatedDays: v.maxBackdatedDays != null ? Number(v.maxBackdatedDays) : null,
      halfDayAllowed: Boolean(v.halfDayAllowed ?? true),
      hourlyLeaveAllowed: Boolean(v.hourlyLeaveAllowed ?? false),
      minHourlyLeaveMinutes: v.minHourlyLeaveMinutes != null ? Number(v.minHourlyLeaveMinutes) : null,
      medicalDocRequiredAfterDays: v.medicalDocRequiredAfterDays != null ? dec(v.medicalDocRequiredAfterDays as string | number) : null,
      supportingDocRequired: Boolean(v.supportingDocRequired ?? false),
      carryForwardAllowed: Boolean(v.carryForwardAllowed ?? false),
      maxCarryForward: v.maxCarryForward != null ? dec(v.maxCarryForward as string | number) : null,
      carryForwardExpiryDays: v.carryForwardExpiryDays != null ? Number(v.carryForwardExpiryDays) : null,
      encashmentAllowed: Boolean(v.encashmentAllowed ?? false),
      encashmentMinRetainedBalance: dec(v.encashmentMinRetainedBalance as string | number | undefined),
      encashmentMaxUnits: v.encashmentMaxUnits != null ? dec(v.encashmentMaxUnits as string | number) : null,
      negativeBalanceAllowed: Boolean(v.negativeBalanceAllowed ?? false),
      maxNegativeBalance: dec(v.maxNegativeBalance as string | number | undefined),
      countWeekends: Boolean(v.countWeekends ?? false),
      countHolidays: Boolean(v.countHolidays ?? false),
      sandwichPolicyEnabled: Boolean(v.sandwichPolicyEnabled ?? false),
      approvalWorkflowId: (v.approvalWorkflowId as string | null) ?? null,
      cancellationRequiresApproval: Boolean(v.cancellationRequiresApproval ?? true),
      disallowedCombinationTypeIds: (v.disallowedCombinationTypeIds as string[]) ?? [],
      createdBy,
    };
  }

  public async createLeavePolicy(
    auth: AdminAuthorizationContext,
    input: {
      leaveTypeId: string;
      policyName: string;
      description?: string | null;
      isOrgDefault: boolean;
      isActive: boolean;
      version?: Record<string, unknown>;
    },
    meta: RequestAuditMeta,
  ) {
    const lt = await this.getLeaveTypeById(auth, input.leaveTypeId);
    return prisma.$transaction(async (tx) => {
      const policy = await tx.leavePolicy.create({
        data: {
          organizationId: auth.organizationId,
          leaveTypeId: lt.id,
          policyName: normalizeDisplayName(input.policyName),
          description: input.description ?? null,
          isOrgDefault: input.isOrgDefault,
          isActive: input.isActive,
          createdBy: auth.userId,
        },
      });
      if (input.version) {
        await tx.leavePolicyVersion.create({
          data: this.buildPolicyVersionData(input.version, auth.userId, policy.id, 1),
        });
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LEAVE_POLICY_CREATED',
          entityType: 'LeavePolicy',
          entityId: policy.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return tx.leavePolicy.findUnique({
        where: { id: policy.id },
        include: { leaveType: true, versions: { orderBy: { versionNumber: 'desc' } } },
      });
    });
  }

  public async listLeavePolicies(auth: AdminAuthorizationContext, leaveTypeId?: string) {
    return prisma.leavePolicy.findMany({
      where: { organizationId: auth.organizationId, ...(leaveTypeId ? { leaveTypeId } : {}) },
      include: { leaveType: true, versions: { orderBy: { versionNumber: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getLeavePolicyById(auth: AdminAuthorizationContext, id: string) {
    const p = await prisma.leavePolicy.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { leaveType: true, versions: { orderBy: { versionNumber: 'desc' } } },
    });
    if (!p) throw ApiError.notFound('Leave policy not found', 'LEAVE_POLICY_NOT_FOUND');
    return p;
  }

  public async updateLeavePolicy(
    auth: AdminAuthorizationContext,
    id: string,
    input: { policyName?: string; description?: string | null; isOrgDefault?: boolean; isActive?: boolean },
    meta: RequestAuditMeta,
  ) {
    const existing = await this.getLeavePolicyById(auth, id);
    const updated = await prisma.leavePolicy.update({
      where: { id: existing.id },
      data: {
        ...(input.policyName !== undefined ? { policyName: normalizeDisplayName(input.policyName) } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.isOrgDefault !== undefined ? { isOrgDefault: input.isOrgDefault } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_POLICY_UPDATED',
      entityType: 'LeavePolicy',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async createLeavePolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionInput: Record<string, unknown>,
    meta: RequestAuditMeta,
  ) {
    const policy = await this.getLeavePolicyById(auth, policyId);
    const latest = await prisma.leavePolicyVersion.findFirst({
      where: { policyId: policy.id },
      orderBy: { versionNumber: 'desc' },
      select: { versionNumber: true },
    });
    const version = await prisma.leavePolicyVersion.create({
      data: this.buildPolicyVersionData(versionInput, auth.userId, policy.id, (latest?.versionNumber ?? 0) + 1),
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_POLICY_VERSION_CREATED',
      entityType: 'LeavePolicyVersion',
      entityId: version.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return version;
  }

  public async publishLeavePolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    const policy = await this.getLeavePolicyById(auth, policyId);
    const version = await prisma.leavePolicyVersion.findFirst({
      where: { id: versionId, policyId: policy.id },
    });
    if (!version) throw ApiError.notFound('Leave policy version not found', 'LEAVE_POLICY_VERSION_NOT_FOUND');
    if (version.status === 'PUBLISHED') return version;

    // Explicit overlap check (in addition to PostgreSQL EXCLUDE constraint!)
    const overlapping = await prisma.leavePolicyVersion.findFirst({
      where: {
        policyId: policy.id,
        status: 'PUBLISHED',
        id: { not: version.id },
        AND: [
          ...(version.effectiveTo ? [{ effectiveFrom: { lte: version.effectiveTo } }] : []),
          { OR: [{ effectiveTo: null }, { effectiveTo: { gte: version.effectiveFrom } }] },
        ],
      },
    });
    if (overlapping) {
      throw ApiError.conflict(
        'Cannot publish policy version: its effective date range overlaps an existing published version',
        'POLICY_VERSION_OVERLAP',
      );
    }

    try {
      const published = await prisma.leavePolicyVersion.update({
        where: { id: version.id },
        data: { status: 'PUBLISHED', publishedAt: getTrustedServerNow(), publishedBy: auth.userId },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'LEAVE_POLICY_PUBLISHED',
        entityType: 'LeavePolicyVersion',
        entityId: published.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return published;
    } catch (err) {
      if (String(err).includes('23P01') || String(err).includes('overlap')) {
        throw ApiError.conflict('Overlapping published policy version dates', 'POLICY_VERSION_OVERLAP');
      }
      throw err;
    }
  }

  public async resolveEffectiveLeavePolicy(
    organizationId: string,
    leaveTypeId: string,
    employee: {
      id: string;
      employmentType: string | null;
      departmentAssignments: Array<{ branchId: string; departmentId: string; designationId: string }>;
    },
    branchId: string,
    asOfDateIso: string,
    db: PrismaDbClient = prisma,
  ) {
    const asOfDate = parseIsoDateOnly(asOfDateIso);
    const policies = await db.leavePolicy.findMany({
      where: {
        organizationId,
        leaveTypeId,
        isActive: true,
        versions: {
          some: {
            status: 'PUBLISHED',
            effectiveFrom: { lte: asOfDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
          },
        },
      },
      include: {
        leaveType: true,
        versions: {
          where: {
            status: 'PUBLISHED',
            effectiveFrom: { lte: asOfDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
          },
          orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
          take: 1,
        },
      },
    });

    const empDeptIds = new Set(employee.departmentAssignments.map((d) => d.departmentId));
    const empDesigIds = new Set(employee.departmentAssignments.map((d) => d.designationId));

    const scored = policies
      .map((p) => {
        const v = p.versions[0]!;
        let score = 0;
        if (v.overrideEmployeeIds.includes(employee.id)) {
          score += 1000;
        } else {
          if (v.eligibleBranchIds.length > 0 && !v.eligibleBranchIds.includes(branchId)) return null;
          if (v.eligibleDepartmentIds.length > 0 && !v.eligibleDepartmentIds.some((d) => empDeptIds.has(d))) return null;
          if (v.eligibleDesignationIds.length > 0 && !v.eligibleDesignationIds.some((d) => empDesigIds.has(d))) return null;
          if (
            v.eligibleEmploymentTypes.length > 0 &&
            (!employee.employmentType || !v.eligibleEmploymentTypes.includes(employee.employmentType as never))
          ) {
            return null;
          }
          if (v.eligibleBranchIds.includes(branchId)) score += 100;
          if (v.eligibleDepartmentIds.length > 0) score += 50;
          if (v.eligibleDesignationIds.length > 0) score += 25;
          if (p.isOrgDefault) score += 10;
          else score += 5;
        }
        return { policy: p, version: v, score };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score);

    return scored[0] ?? null;
  }

  // ==========================================================================
  // Preview & Calculation Engine (strictly non-mutating!)
  // ==========================================================================

  public async calculateLeaveBreakdown(
    organizationId: string,
    employee: Awaited<ReturnType<typeof requireAuthenticatedEmployee>>,
    input: LeaveCalculationInput,
    db: PrismaDbClient = prisma,
  ) {
    if (input.toDate < input.fromDate) {
      throw ApiError.validation([{ field: 'toDate', message: 'toDate must be >= fromDate' }]);
    }

    const branchId =
      input.branchId ??
      employee.departmentAssignments[0]?.branchId ??
      employee.assignments[0]?.branchId;
    if (!branchId) {
      throw ApiError.badRequest('branchId is required', 'BRANCH_REQUIRED');
    }
    await assertEmployeeEligibleForBranch(organizationId, employee.id, branchId, db);

    const leaveType = await db.leaveType.findFirst({
      where: { id: input.leaveTypeId, organizationId, deletedAt: null, isActive: true },
    });
    if (!leaveType) throw ApiError.notFound('Active leave type not found', 'LEAVE_TYPE_NOT_FOUND');

    const resolved = await this.resolveEffectiveLeavePolicy(
      organizationId,
      leaveType.id,
      employee,
      branchId,
      input.fromDate,
      db,
    );
    if (!resolved) {
      throw ApiError.conflict('No eligible published leave policy found for this employee', 'LEAVE_POLICY_NOT_FOUND');
    }
    const pv = resolved.version;

    // Validate joining date & probation
    const joiningIso = formatDateOnly(employee.joiningDate);
    if (input.fromDate < joiningIso) {
      throw ApiError.badRequest('Cannot apply leave before joining date', 'BEFORE_JOINING_DATE');
    }
    if (!pv.probationEligible && employee.employmentType === 'PROBATION') {
      throw ApiError.forbidden('Probation employees are not eligible for this leave type', 'PROBATION_INELIGIBLE');
    }
    if (pv.eligibilityAfterJoiningDays > 0 && diffDaysBetweenIsoDates(joiningIso, input.fromDate) < pv.eligibilityAfterJoiningDays) {
      throw ApiError.forbidden('Employee has not met waiting period after joining', 'WAITING_PERIOD_NOT_MET');
    }

    // Half-day / hourly permissions
    const isHalf =
      input.durationType === 'FIRST_HALF' ||
      input.durationType === 'SECOND_HALF' ||
      input.firstDayPortion === 'FIRST_HALF' ||
      input.firstDayPortion === 'SECOND_HALF' ||
      input.lastDayPortion === 'FIRST_HALF' ||
      input.lastDayPortion === 'SECOND_HALF';
    if (isHalf && !pv.halfDayAllowed) {
      throw ApiError.badRequest('Half-day leave is not allowed under this policy', 'HALF_DAY_NOT_ALLOWED');
    }
    if (input.durationType === 'HOURLY') {
      if (!pv.hourlyLeaveAllowed) {
        throw ApiError.badRequest('Hourly leave is not allowed under this policy', 'HOURLY_LEAVE_NOT_ALLOWED');
      }
      if (!input.hourlyStartTime || !input.hourlyEndTime) {
        throw ApiError.validation([{ field: 'hourlyStartTime', message: 'hourlyStartTime and hourlyEndTime are required for HOURLY leave' }]);
      }
    }

    const dates = listIsoDatesInRange(input.fromDate, input.toDate);
    const hrPolicy = await policyResolverService.resolveEffectivePolicy(organizationId, branchId, input.fromDate, db);
    const policyWeeklyOffs = new Set(hrPolicy.effectiveSettings?.weeklyOffDays ?? []);

    // Fetch roster entries & holidays in range
    const [rosters, holidays] = await Promise.all([
      db.dutyRosterEntry.findMany({
        where: {
          organizationId,
          employeeProfileId: employee.id,
          dutyDate: { gte: parseIsoDateOnly(input.fromDate), lte: parseIsoDateOnly(input.toDate) },
          isPublishedActive: true,
        },
        include: { segments: { orderBy: { segmentOrder: 'asc' } } },
      }),
      db.holiday.findMany({
        where: {
          organizationId,
          status: 'PUBLISHED',
          deletedAt: null,
          isOptional: false,
          startDate: { lte: parseIsoDateOnly(input.toDate) },
          endDate: { gte: parseIsoDateOnly(input.fromDate) },
          OR: [{ isOrgWide: true }, { branches: { some: { branchId } } }],
        },
      }),
    ]);

    const rosterByDate = new Map(rosters.map((r) => [formatDateOnly(r.dutyDate), r]));
    const isHolidayDate = (iso: string) =>
      holidays.some((h) => formatDateOnly(h.startDate) <= iso && formatDateOnly(h.endDate) >= iso);

    const breakdown: Array<{
      businessDate: string;
      durationType: LeaveDurationType;
      rosterEntryId: string | null;
      intervalStartAt: Date | null;
      intervalEndAt: Date | null;
      workDurationSeconds: number;
      deductionUnits: Prisma.Decimal;
      isHoliday: boolean;
      isWeeklyOff: boolean;
      paymentType: LeavePaymentType;
    }> = [];

    let workingDays = 0;
    let holidayDays = 0;
    let weeklyOffDays = 0;
    let chargeableLeaveDays = dec(0);
    let totalLeaveSeconds = 0;

    for (let i = 0; i < dates.length; i += 1) {
      const iso = dates[i]!;
      const roster = rosterByDate.get(iso) ?? null;
      const isHol = isHolidayDate(iso);
      const isWo = roster ? roster.dutyType === 'WEEKLY_OFF' : policyWeeklyOffs.has(getWeekdayForIsoDate(iso));

      if (isHol) holidayDays += 1;
      if (isWo) weeklyOffDays += 1;
      if (!isHol && !isWo) workingDays += 1;

      const isNonWorking = isHol || isWo;
      let shouldCount = true;
      if (isHol && !pv.countHolidays && !pv.sandwichPolicyEnabled) shouldCount = false;
      if (isWo && !pv.countWeekends && !pv.sandwichPolicyEnabled) shouldCount = false;

      // Sandwich policy: count intermediate holidays/weekly offs ONLY when explicitly enabled AND bounded by leave on both sides
      if (isNonWorking && pv.sandwichPolicyEnabled && !(isHol && pv.countHolidays) && !(isWo && pv.countWeekends)) {
        shouldCount = i > 0 && i < dates.length - 1;
      }

      let dayDuration: LeaveDurationType = input.durationType;
      if (dates.length > 1) {
        if (i === 0 && input.firstDayPortion) dayDuration = input.firstDayPortion;
        else if (i === dates.length - 1 && input.lastDayPortion) dayDuration = input.lastDayPortion;
        else dayDuration = 'FULL_DAY';
      }

      let deduction = dec(0);
      let secs = 0;
      let intervalStartAt: Date | null = null;
      let intervalEndAt: Date | null = null;

      if (shouldCount) {
        if (dayDuration === 'HOURLY' && input.hourlyStartTime && input.hourlyEndTime) {
          const startMin = localTimeToMinutes(input.hourlyStartTime);
          const endMin = localTimeToMinutes(input.hourlyEndTime);
          if (endMin <= startMin) {
            throw ApiError.badRequest('hourlyEndTime must be after hourlyStartTime', 'INVALID_HOURLY_INTERVAL');
          }
          const mins = endMin - startMin;
          if (pv.minHourlyLeaveMinutes && mins < pv.minHourlyLeaveMinutes) {
            throw ApiError.badRequest(
              `Hourly leave must be at least ${pv.minHourlyLeaveMinutes} minutes`,
              'BELOW_MIN_HOURLY_LEAVE',
            );
          }
          secs = mins * 60;
          deduction =
            leaveType.balanceUnit === 'HOURS'
              ? dec(mins).div(60).toDecimalPlaces(4)
              : dec(mins).div(480).toDecimalPlaces(4);
        } else if (dayDuration === 'FIRST_HALF' || dayDuration === 'SECOND_HALF') {
          deduction = dec('0.5');
          if (roster?.scheduledStartAt && roster?.scheduledEndAt) {
            const halfMs = Math.floor((roster.scheduledEndAt.getTime() - roster.scheduledStartAt.getTime()) / 2);
            intervalStartAt =
              dayDuration === 'FIRST_HALF'
                ? roster.scheduledStartAt
                : new Date(roster.scheduledStartAt.getTime() + halfMs);
            intervalEndAt =
              dayDuration === 'FIRST_HALF'
                ? new Date(roster.scheduledStartAt.getTime() + halfMs)
                : roster.scheduledEndAt;
            secs = Math.floor(halfMs / 1000);
          } else {
            secs = 14400;
          }
        } else {
          deduction = dec(1);
          if (roster?.scheduledStartAt && roster?.scheduledEndAt) {
            intervalStartAt = roster.scheduledStartAt;
            intervalEndAt = roster.scheduledEndAt;
            secs = Math.floor((roster.scheduledEndAt.getTime() - roster.scheduledStartAt.getTime()) / 1000);
          } else {
            secs = 28800;
          }
        }
      }

      chargeableLeaveDays = decAdd(chargeableLeaveDays, deduction);
      totalLeaveSeconds += secs;

      breakdown.push({
        businessDate: iso,
        durationType: dayDuration,
        rosterEntryId: roster?.id ?? null,
        intervalStartAt,
        intervalEndAt,
        workDurationSeconds: secs,
        deductionUnits: deduction,
        isHoliday: isHol,
        isWeeklyOff: isWo,
        paymentType: leaveType.paymentType,
      });
    }

    const ly = computeLeaveYearKey(input.fromDate, pv.leaveYearType, pv.leaveYearStartMonth, pv.leaveYearStartDay);
    const acc = await db.leaveBalanceAccount.findUnique({
      where: {
        employeeProfileId_leaveTypeId_leaveYearKey: {
          employeeProfileId: employee.id,
          leaveTypeId: leaveType.id,
          leaveYearKey: ly.leaveYearKey,
        },
      },
    });
    const availableBalance = acc ? dec(acc.availableUnits) : dec(0);
    const remainingBalance = decSub(availableBalance, chargeableLeaveDays);

    let paidDays = dec(0);
    let unpaidDays = dec(0);
    if (leaveType.paymentType === 'PAID') {
      paidDays = chargeableLeaveDays;
    } else if (leaveType.paymentType === 'UNPAID') {
      unpaidDays = chargeableLeaveDays;
    } else {
      const pct = dec(leaveType.paidPercentage ?? 0).div(100);
      paidDays = chargeableLeaveDays.mul(pct).toDecimalPlaces(4);
      unpaidDays = decSub(chargeableLeaveDays, paidDays);
    }

    const minAllowedBalance = pv.negativeBalanceAllowed ? dec(pv.maxNegativeBalance).neg() : dec(0);
    const hasSufficientBalance = !leaveType.requiresBalance || remainingBalance.gte(minAllowedBalance);
    const requiresMedicalDoc =
      pv.medicalDocRequiredAfterDays !== null && chargeableLeaveDays.gte(pv.medicalDocRequiredAfterDays);

    return {
      branchId,
      leaveType,
      policy: resolved.policy,
      policyVersion: pv,
      leaveYearKey: ly.leaveYearKey,
      calendarDays: dates.length,
      workingDays,
      holidayDays,
      weeklyOffDays,
      chargeableLeaveDays: chargeableLeaveDays.toNumber(),
      chargeableLeaveUnitsDec: chargeableLeaveDays,
      totalLeaveSeconds,
      availableBalance: availableBalance.toNumber(),
      remainingBalance: remainingBalance.toNumber(),
      paidDays: paidDays.toNumber(),
      paidUnitsDec: paidDays,
      unpaidDays: unpaidDays.toNumber(),
      unpaidUnitsDec: unpaidDays,
      eligible: hasSufficientBalance,
      requiresMedicalDoc,
      requiresSupportingDoc: pv.supportingDocRequired || requiresMedicalDoc,
      breakdown,
    };
  }

  public async previewSelf(auth: AdminAuthorizationContext, input: LeaveCalculationInput) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const calc = await this.calculateLeaveBreakdown(auth.organizationId, emp, input);
    return {
      calendarDays: calc.calendarDays,
      workingDays: calc.workingDays,
      holidayDays: calc.holidayDays,
      weeklyOffDays: calc.weeklyOffDays,
      chargeableLeaveDays: calc.chargeableLeaveDays,
      availableBalance: calc.availableBalance,
      remainingBalance: calc.remainingBalance,
      paidDays: calc.paidDays,
      unpaidDays: calc.unpaidDays,
      eligible: calc.eligible,
      requiresMedicalDoc: calc.requiresMedicalDoc,
      requiresSupportingDoc: calc.requiresSupportingDoc,
      leaveYearKey: calc.leaveYearKey,
      breakdown: calc.breakdown.map((b) => ({
        businessDate: b.businessDate,
        durationType: b.durationType,
        deductionUnits: b.deductionUnits.toNumber(),
        isHoliday: b.isHoliday,
        isWeeklyOff: b.isWeeklyOff,
        paymentType: b.paymentType,
      })),
    };
  }

  // ==========================================================================
  // Leave Application, Overlap Check & Balance Reservation
  // ==========================================================================

  private async assertNoOverlappingLeaveTx(
    tx: PrismaDbClient,
    employeeProfileId: string,
    days: Array<{ businessDate: string; durationType: LeaveDurationType; deductionUnits: Prisma.Decimal }>,
    excludeRequestId?: string,
  ): Promise<void> {
    const activeDates = days.filter((d) => d.deductionUnits.gt(0));
    if (activeDates.length === 0) return;

    const existingDays = await tx.leaveRequestDay.findMany({
      where: {
        employeeProfileId,
        isActiveBlock: true,
        businessDate: { in: activeDates.map((d) => parseIsoDateOnly(d.businessDate)) },
        ...(excludeRequestId ? { leaveRequestId: { not: excludeRequestId } } : {}),
      },
    });

    for (const d of activeDates) {
      const conflicts = existingDays.filter((ex) => formatDateOnly(ex.businessDate) === d.businessDate);
      for (const c of conflicts) {
        // FULL_DAY overlaps everything; same half overlaps; FIRST_HALF + SECOND_HALF on same day are ALLOWED!
        if (
          d.durationType === 'FULL_DAY' ||
          c.durationType === 'FULL_DAY' ||
          d.durationType === c.durationType
        ) {
          throw ApiError.conflict(
            `Overlapping leave request already exists for ${d.businessDate}`,
            'OVERLAPPING_LEAVE_REQUEST',
          );
        }
      }
    }
  }

  public async createSelf(
    auth: AdminAuthorizationContext,
    input: LeaveCalculationInput & {
      reason: string;
      emergencyContact?: string | null;
      handoverDetails?: string | null;
      handoverEmployeeId?: string | null;
      submitImmediately?: boolean;
    },
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const calc = await this.calculateLeaveBreakdown(auth.organizationId, emp, input);

    if (calc.policyVersion.maxConsecutiveDays && calc.chargeableLeaveUnitsDec.gt(calc.policyVersion.maxConsecutiveDays)) {
      throw ApiError.badRequest(
        `Requested leave exceeds maximum consecutive days (${calc.policyVersion.maxConsecutiveDays.toString()})`,
        'MAX_CONSECUTIVE_LEAVE_EXCEEDED',
      );
    }

    const todayIso = getTodayIsoDateUtc();
    const daysNotice = diffDaysBetweenIsoDates(todayIso, input.fromDate);
    if (daysNotice < 0 && !calc.policyVersion.backdatedAllowed) {
      throw ApiError.badRequest('Backdated leave is not allowed under this policy', 'BACKDATED_LEAVE_FORBIDDEN');
    }
    if (daysNotice >= 0 && calc.policyVersion.minAdvanceNoticeDays > 0 && daysNotice < calc.policyVersion.minAdvanceNoticeDays) {
      throw ApiError.badRequest(
        `Minimum advance notice of ${calc.policyVersion.minAdvanceNoticeDays} day(s) is required`,
        'INSUFFICIENT_ADVANCE_NOTICE',
      );
    }

    if (input.submitImmediately && !calc.eligible) {
      throw ApiError.conflict('Insufficient leave balance for this request', 'INSUFFICIENT_LEAVE_BALANCE');
    }

    if ((calc.requiresMedicalDoc || calc.requiresSupportingDoc) && input.submitImmediately && !file) {
      throw ApiError.badRequest(
        'Supporting/medical documentation is required for this leave request',
        'LEAVE_DOCUMENT_REQUIRED',
      );
    }

    return prisma.$transaction(async (tx) => {
      // Lock employee row to serialize concurrent multi-branch/cross-type leave submissions!
      await tx.$queryRaw`
        SELECT "id" FROM "employee_profiles" WHERE "id" = ${emp.id}::uuid FOR UPDATE
      `;

      await this.assertNoOverlappingLeaveTx(tx, emp.id, calc.breakdown);

      const leaveReq = await tx.leaveRequest.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          branchId: calc.branchId,
          leaveTypeId: calc.leaveType.id,
          leavePolicyVersionId: calc.policyVersion.id,
          fromDate: parseIsoDateOnly(input.fromDate),
          toDate: parseIsoDateOnly(input.toDate),
          durationType: input.durationType,
          firstDayPortion: input.firstDayPortion ?? null,
          lastDayPortion: input.lastDayPortion ?? null,
          hourlyStartTime: input.hourlyStartTime ?? null,
          hourlyEndTime: input.hourlyEndTime ?? null,
          reason: input.reason,
          emergencyContact: input.emergencyContact ?? null,
          handoverDetails: input.handoverDetails ?? null,
          handoverEmployeeId: input.handoverEmployeeId ?? null,
          totalLeaveUnits: calc.chargeableLeaveUnitsDec,
          paidLeaveUnits: calc.paidUnitsDec,
          unpaidLeaveUnits: calc.unpaidUnitsDec,
          totalLeaveSeconds: calc.totalLeaveSeconds,
          status: 'DRAFT',
          days: {
            create: calc.breakdown.map((b) => ({
              employeeProfileId: emp.id,
              businessDate: parseIsoDateOnly(b.businessDate),
              rosterEntryId: b.rosterEntryId,
              durationType: b.durationType,
              intervalStartAt: b.intervalStartAt,
              intervalEndAt: b.intervalEndAt,
              workDurationSeconds: b.workDurationSeconds,
              deductionUnits: b.deductionUnits,
              paymentType: b.paymentType,
              isHoliday: b.isHoliday,
              isWeeklyOff: b.isWeeklyOff,
              isActiveBlock: false,
              policyVersionId: calc.policyVersion.id,
            })),
          },
        },
      });

      if (file) {
        const stored = await validateAndEncryptAttachment(file, `leaves/${emp.id}/${leaveReq.id}`);
        await tx.leaveRequestAttachment.create({
          data: {
            leaveRequestId: leaveReq.id,
            storageKey: stored.storageKey,
            originalFileName: stored.originalFileName,
            mimeType: stored.mimeType,
            fileSize: stored.fileSize,
            isMedical: calc.requiresMedicalDoc,
            isEncrypted: stored.isEncrypted,
            uploadedBy: auth.userId,
          },
        });
      }

      if (input.submitImmediately) {
        await this.submitLeaveTx(tx, auth, emp, leaveReq.id, calc, meta);
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LEAVE_REQUEST_CREATED',
          entityType: 'LeaveRequest',
          entityId: leaveReq.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { leaveTypeId: calc.leaveType.id, totalUnits: calc.chargeableLeaveUnitsDec.toString() },
        },
        tx,
      );

      return tx.leaveRequest.findUniqueOrThrow({
        where: { id: leaveReq.id },
        include: { days: true, attachments: { select: { id: true, originalFileName: true, mimeType: true, fileSize: true, isMedical: true } } },
      });
    });
  }

  private async submitLeaveTx(
    tx: PrismaDbClient,
    auth: AdminAuthorizationContext,
    emp: Awaited<ReturnType<typeof requireAuthenticatedEmployee>>,
    leaveRequestId: string,
    calc: Awaited<ReturnType<LeaveService['calculateLeaveBreakdown']>>,
    meta: RequestAuditMeta,
  ) {
    if (calc.leaveType.requiresBalance && calc.chargeableLeaveUnitsDec.gt(0)) {
      await leaveLedgerService.reserveUnitsTx(tx, {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        leaveTypeId: calc.leaveType.id,
        leaveYearKey: calc.leaveYearKey,
        sourceEntityType: 'LeaveRequest',
        sourceEntityId: leaveRequestId,
        units: calc.chargeableLeaveUnitsDec,
        seconds: calc.totalLeaveSeconds,
        negativeBalanceAllowed: calc.policyVersion.negativeBalanceAllowed,
        maxNegativeBalance: calc.policyVersion.maxNegativeBalance,
      });
    }

    await tx.leaveRequestDay.updateMany({
      where: { leaveRequestId, deductionUnits: { gt: 0 } },
      data: { isActiveBlock: true },
    });

    const deptId = emp.departmentAssignments[0]?.departmentId ?? null;
    const approval = await approvalWorkflowService.submitForApproval(tx, {
      organizationId: auth.organizationId,
      requestType: 'LEAVE',
      entityType: 'LeaveRequest',
      entityId: leaveRequestId,
      requesterUserId: auth.userId,
      requesterEmployeeId: emp.id,
      branchId: calc.branchId,
      departmentId: deptId,
      summary: `Leave request (${calc.leaveType.leaveCode}): ${calc.chargeableLeaveUnitsDec.toString()} unit(s)`,
      asOfDateIso: getTodayIsoDateUtc(),
      explicitWorkflowId: calc.policyVersion.approvalWorkflowId,
      meta,
    });

    await tx.leaveRequest.update({
      where: { id: leaveRequestId },
      data: {
        status: 'IN_REVIEW',
        submittedAt: getTrustedServerNow(),
        approvalRequestId: approval.id,
        rowVersion: { increment: 1 },
      },
    });
  }

  public async submitSelf(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "employee_profiles" WHERE "id" = ${emp.id}::uuid FOR UPDATE
      `;
      const lr = await tx.leaveRequest.findFirst({
        where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
        include: { attachments: true },
      });
      if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
      if (lr.status !== 'DRAFT' && lr.status !== 'CHANGES_REQUESTED') {
        throw ApiError.conflict(`Cannot submit leave request in status ${lr.status}`, 'INVALID_STATE_TRANSITION');
      }

      const calc = await this.calculateLeaveBreakdown(auth.organizationId, emp, {
        leaveTypeId: lr.leaveTypeId,
        branchId: lr.branchId,
        fromDate: formatDateOnly(lr.fromDate),
        toDate: formatDateOnly(lr.toDate),
        durationType: lr.durationType,
        firstDayPortion: lr.firstDayPortion ?? undefined,
        lastDayPortion: lr.lastDayPortion ?? undefined,
        hourlyStartTime: lr.hourlyStartTime ?? undefined,
        hourlyEndTime: lr.hourlyEndTime ?? undefined,
      }, tx);

      if ((calc.requiresMedicalDoc || calc.requiresSupportingDoc) && lr.attachments.length === 0) {
        throw ApiError.badRequest('Required supporting/medical document must be uploaded before submitting', 'LEAVE_DOCUMENT_REQUIRED');
      }

      await this.assertNoOverlappingLeaveTx(tx, emp.id, calc.breakdown, lr.id);
      await this.submitLeaveTx(tx, auth, emp, lr.id, calc, meta);
      return tx.leaveRequest.findUniqueOrThrow({ where: { id: lr.id }, include: { days: true } });
    });
    return updated;
  }

  public async withdrawSelf(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const lr = await tx.leaveRequest.findFirst({
        where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
      });
      if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
      if (!['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED'].includes(lr.status)) {
        throw ApiError.conflict(`Cannot withdraw leave in status ${lr.status}`, 'INVALID_STATE_TRANSITION');
      }
      await leaveLedgerService.releaseReservationTx(tx, 'LeaveRequest', lr.id);
      await tx.leaveRequestDay.updateMany({ where: { leaveRequestId: lr.id }, data: { isActiveBlock: false } });
      if (lr.approvalRequestId) {
        await approvalWorkflowService.withdraw(tx, lr.approvalRequestId, auth.userId);
      }
      const updated = await tx.leaveRequest.update({
        where: { id: lr.id },
        data: { status: 'WITHDRAWN', rowVersion: { increment: 1 } },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LEAVE_REQUEST_WITHDRAWN',
          entityType: 'LeaveRequest',
          entityId: lr.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return updated;
    });
  }

  public async finalizeLeaveApprovalTx(
    tx: PrismaDbClient,
    leaveRequestId: string,
    actor: AdminAuthorizationContext,
    meta: RequestAuditMeta,
  ): Promise<void> {
    const lr = await tx.leaveRequest.findUnique({
      where: { id: leaveRequestId },
      include: { leaveType: true, leavePolicyVersion: true, days: true },
    });
    if (!lr || lr.status === 'APPROVED') return;

    const ly = computeLeaveYearKey(
      formatDateOnly(lr.fromDate),
      lr.leavePolicyVersion.leaveYearType,
      lr.leavePolicyVersion.leaveYearStartMonth,
      lr.leavePolicyVersion.leaveYearStartDay,
    );

    if (lr.leaveType.requiresBalance && lr.totalLeaveUnits.gt(0)) {
      await leaveLedgerService.consumeReservationTx(tx, {
        sourceEntityType: 'LeaveRequest',
        sourceEntityId: lr.id,
        transactionType: lr.leaveType.isCompOff ? 'COMP_OFF_DEBIT' : 'LEAVE_DEBIT',
        actorUserId: actor.userId,
        policyVersionId: lr.leavePolicyVersionId,
        reason: `Approved ${lr.leaveType.leaveCode} leave`,
        asOfDateIso: formatDateOnly(lr.fromDate),
      });
    }

    await tx.leaveRequest.update({
      where: { id: lr.id },
      data: { status: 'APPROVED', approvedAt: getTrustedServerNow(), rowVersion: { increment: 1 } },
    });

    // Integrate with Phase 9 attendance & check worked-during-leave conflicts
    for (const day of lr.days) {
      if (day.deductionUnits.lte(0)) continue;
      const iso = formatDateOnly(day.businessDate);
      const existingAtt = await tx.attendanceDay.findUnique({
        where: { employeeProfileId_dutyDate: { employeeProfileId: lr.employeeProfileId, dutyDate: day.businessDate } },
      });
      if (existingAtt && existingAtt.netWorkingSeconds > 0 && day.durationType === 'FULL_DAY') {
        await tx.reconciliationConflict.create({
          data: {
            organizationId: lr.organizationId,
            employeeProfileId: lr.employeeProfileId,
            branchId: lr.branchId,
            dutyDate: day.businessDate,
            conflictType: 'WORKED_DURING_LEAVE',
            description: `Employee has recorded attendance (${existingAtt.netWorkingSeconds}s) on approved full-day leave (${iso}).`,
            metadata: { leaveRequestId: lr.id, attendanceDayId: existingAtt.id },
          },
        });
      }
      await effectiveAttendanceService.resolveEmployeeDay(lr.organizationId, lr.employeeProfileId, iso, tx);
    }

    await auditService.record(
      {
        organizationId: lr.organizationId,
        actorId: actor.userId,
        action: 'LEAVE_REQUEST_APPROVED',
        entityType: 'LeaveRequest',
        entityId: lr.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { leaveYearKey: ly.leaveYearKey, totalUnits: lr.totalLeaveUnits.toString() },
      },
      tx,
    );
  }

  public async cancelApprovedSelf(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    partialDates: string[] | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const lr = await tx.leaveRequest.findFirst({
        where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
        include: { days: true, leaveType: true, leavePolicyVersion: true },
      });
      if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
      if (lr.status !== 'APPROVED' && lr.status !== 'PARTIALLY_CANCELLED') {
        throw ApiError.conflict(`Only APPROVED leave can be cancelled (current: ${lr.status})`, 'INVALID_STATE_TRANSITION');
      }

      const targetDays = partialDates
        ? lr.days.filter((d) => !d.isCancelled && partialDates.includes(formatDateOnly(d.businessDate)))
        : lr.days.filter((d) => !d.isCancelled);

      if (targetDays.length === 0) {
        throw ApiError.badRequest('No cancellable leave days matched', 'NO_DAYS_TO_CANCEL');
      }

      const unitsToRestore = targetDays.reduce((acc, d) => decAdd(acc, d.deductionUnits), dec(0));
      const isPartial = lr.days.some((d) => !d.isCancelled && !targetDays.some((td) => td.id === d.id));

      for (const td of targetDays) {
        await tx.leaveRequestDay.update({
          where: { id: td.id },
          data: { isCancelled: true, isActiveBlock: false },
        });
      }

      const ly = computeLeaveYearKey(
        formatDateOnly(lr.fromDate),
        lr.leavePolicyVersion.leaveYearType,
        lr.leavePolicyVersion.leaveYearStartMonth,
        lr.leavePolicyVersion.leaveYearStartDay,
      );

      let restored = dec(0);
      if (lr.leaveType.requiresBalance && unitsToRestore.gt(0)) {
        restored = await leaveLedgerService.reverseLeaveUnitsTx(tx, {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          leaveTypeId: lr.leaveTypeId,
          leaveYearKey: ly.leaveYearKey,
          leaveRequestId: lr.id,
          unitsToRestore,
          actorUserId: auth.userId,
          reason: `${isPartial ? 'Partial' : 'Full'} leave cancellation: ${reason}`,
          idempotencyKey: `cancel:${lr.id}:${partialDates?.sort().join(',') ?? 'full'}:${Date.now()}`,
        });
      }

      await tx.leaveCancellationRequest.create({
        data: {
          organizationId: auth.organizationId,
          leaveRequestId: lr.id,
          cancelledDates: targetDays.map((d) => formatDateOnly(d.businessDate)),
          isPartial,
          restoredUnits: restored,
          reason,
          status: 'APPROVED',
          requestedBy: auth.userId,
          processedAt: getTrustedServerNow(),
        },
      });

      const updated = await tx.leaveRequest.update({
        where: { id: lr.id },
        data: {
          status: isPartial ? 'PARTIALLY_CANCELLED' : 'CANCELLED',
          cancelledAt: getTrustedServerNow(),
          cancellationReason: reason,
          rowVersion: { increment: 1 },
        },
        include: { days: true },
      });

      for (const td of targetDays) {
        await effectiveAttendanceService.resolveEmployeeDay(
          auth.organizationId,
          emp.id,
          formatDateOnly(td.businessDate),
          tx,
        );
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isPartial ? 'LEAVE_REQUEST_PARTIALLY_CANCELLED' : 'LEAVE_REQUEST_CANCELLED',
          entityType: 'LeaveRequest',
          entityId: lr.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { isPartial, restoredUnits: restored.toString() },
        },
        tx,
      );

      return { leaveRequest: updated, restoredUnits: restored.toString() };
    });
  }

  // ==========================================================================
  // Attachments (Strict Medical Document Protection)
  // ==========================================================================

  public async uploadAttachmentSelf(
    auth: AdminAuthorizationContext,
    leaveRequestId: string,
    file: Express.Multer.File,
    isMedical: boolean,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const lr = await prisma.leaveRequest.findFirst({
      where: { id: leaveRequestId, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');

    const stored = await validateAndEncryptAttachment(file, `leaves/${emp.id}/${lr.id}`);
    const att = await prisma.leaveRequestAttachment.create({
      data: {
        leaveRequestId: lr.id,
        storageKey: stored.storageKey,
        originalFileName: stored.originalFileName,
        mimeType: stored.mimeType,
        fileSize: stored.fileSize,
        isMedical,
        isEncrypted: stored.isEncrypted,
        uploadedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_ATTACHMENT_UPLOADED',
      entityType: 'LeaveRequestAttachment',
      entityId: att.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { isMedical },
    });
    return { id: att.id, originalFileName: att.originalFileName, mimeType: att.mimeType, fileSize: att.fileSize, isMedical: att.isMedical };
  }

  public async downloadAttachment(
    auth: AdminAuthorizationContext,
    leaveRequestId: string,
    attachmentId: string,
    meta: RequestAuditMeta,
  ) {
    const lr = await prisma.leaveRequest.findFirst({
      where: { id: leaveRequestId, organizationId: auth.organizationId },
      include: { employeeProfile: { select: { userId: true } }, attachments: { where: { id: attachmentId } } },
    });
    if (!lr || lr.attachments.length === 0) throw ApiError.notFound('Attachment not found', 'ATTACHMENT_NOT_FOUND');
    const att = lr.attachments[0]!;
    const isOwner = lr.employeeProfile.userId === auth.userId;

    if (!isOwner && !auth.isSuperAdmin) {
      if (att.isMedical) {
        // Medical documents require explicit HR_LEAVE_SENSITIVE_DOCUMENTS capability!
        const hasSensitive = await hrmsAccessService.hasHrmsCapability(
          auth.userId,
          'HR_LEAVE_SENSITIVE_DOCUMENTS',
          'READ',
          lr.branchId,
        );
        if (!hasSensitive) {
          throw ApiError.forbidden(
            'Sensitive medical documents require explicit HR_LEAVE_SENSITIVE_DOCUMENTS permission',
            'MEDICAL_DOCUMENT_FORBIDDEN',
          );
        }
      } else {
        const canRead = await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_LEAVE_MANAGEMENT', 'READ', lr.branchId);
        if (!canRead) throw ApiError.forbidden('Access denied to leave attachment', 'FORBIDDEN');
      }
    }

    const buffer = await readAttachmentBuffer(att.storageKey, att.isEncrypted);
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_ATTACHMENT_VIEWED',
      entityType: 'LeaveRequestAttachment',
      entityId: att.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { isMedical: att.isMedical },
    });
    return { buffer, originalFileName: att.originalFileName, mimeType: att.mimeType };
  }

  // ==========================================================================
  // Leave Encashment Eligibility & Requests (Preparation Only — No Salary!)
  // ==========================================================================

  public async getEncashmentEligibilitySelf(auth: AdminAuthorizationContext, leaveTypeId?: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const branchId = emp.departmentAssignments[0]?.branchId ?? emp.assignments[0]?.branchId;
    if (!branchId) return [];

    const types = await prisma.leaveType.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null, isActive: true, ...(leaveTypeId ? { id: leaveTypeId } : {}) },
    });

    const todayIso = getTodayIsoDateUtc();
    const results = [];
    for (const lt of types) {
      const resolved = await this.resolveEffectiveLeavePolicy(auth.organizationId, lt.id, emp, branchId, todayIso);
      if (!resolved || !resolved.version.encashmentAllowed) continue;
      const pv = resolved.version;
      const ly = computeLeaveYearKey(todayIso, pv.leaveYearType, pv.leaveYearStartMonth, pv.leaveYearStartDay);
      const acc = await prisma.leaveBalanceAccount.findUnique({
        where: {
          employeeProfileId_leaveTypeId_leaveYearKey: {
            employeeProfileId: emp.id,
            leaveTypeId: lt.id,
            leaveYearKey: ly.leaveYearKey,
          },
        },
      });
      const avail = acc ? dec(acc.availableUnits) : dec(0);
      const aboveRetained = decMax(0, decSub(avail, pv.encashmentMinRetainedBalance));
      const maxEligible = pv.encashmentMaxUnits ? decMin(aboveRetained, pv.encashmentMaxUnits) : aboveRetained;
      results.push({
        leaveTypeId: lt.id,
        leaveCode: lt.leaveCode,
        leaveName: lt.leaveName,
        leaveYearKey: ly.leaveYearKey,
        availableUnits: avail.toNumber(),
        minRetainedBalance: pv.encashmentMinRetainedBalance.toNumber(),
        maxEligibleUnits: maxEligible.toNumber(),
      });
    }
    return results;
  }

  public async createEncashmentSelf(
    auth: AdminAuthorizationContext,
    input: { leaveTypeId: string; leaveYearKey?: string; requestedUnits: number | string; reason?: string },
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const branchId = emp.departmentAssignments[0]?.branchId ?? emp.assignments[0]?.branchId;
    if (!branchId) throw ApiError.badRequest('Employee branch not found', 'BRANCH_REQUIRED');

    const reqUnits = dec(input.requestedUnits);
    if (reqUnits.lte(0)) throw ApiError.validation([{ field: 'requestedUnits', message: 'Must be > 0' }]);

    const todayIso = getTodayIsoDateUtc();
    const resolved = await this.resolveEffectiveLeavePolicy(auth.organizationId, input.leaveTypeId, emp, branchId, todayIso);
    if (!resolved || !resolved.version.encashmentAllowed) {
      throw ApiError.forbidden('Leave encashment is not enabled for this leave type', 'ENCASHMENT_NOT_ALLOWED');
    }
    const pv = resolved.version;
    const ly = computeLeaveYearKey(todayIso, pv.leaveYearType, pv.leaveYearStartMonth, pv.leaveYearStartDay);
    const yearKey = input.leaveYearKey ?? ly.leaveYearKey;

    return prisma.$transaction(async (tx) => {
      const existingPending = await tx.leaveEncashmentRequest.findFirst({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          leaveTypeId: input.leaveTypeId,
          leaveYearKey: yearKey,
          status: { in: ['SUBMITTED', 'IN_REVIEW'] },
        },
      });
      if (existingPending) {
        throw ApiError.conflict('A pending encashment request already exists for this leave type and year', 'DUPLICATE_ENCASHMENT_REQUEST');
      }

      const acc = await leaveLedgerService.getOrCreateAccountTx(tx, {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        leaveTypeId: input.leaveTypeId,
        leaveYearKey: yearKey,
      });
      const locked = await leaveLedgerService.lockAccountTx(tx, acc.id);
      const maxEnc = decMax(0, decSub(locked.availableUnits, pv.encashmentMinRetainedBalance));
      const allowedMax = pv.encashmentMaxUnits ? decMin(maxEnc, pv.encashmentMaxUnits) : maxEnc;
      if (reqUnits.gt(allowedMax)) {
        throw ApiError.conflict(
          `Requested encashment (${reqUnits.toString()}) exceeds eligible units (${allowedMax.toString()})`,
          'ENCASHMENT_EXCEEDS_ELIGIBLE',
        );
      }

      const enc = await tx.leaveEncashmentRequest.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          leaveTypeId: input.leaveTypeId,
          leaveYearKey: yearKey,
          requestedUnits: reqUnits,
          reason: input.reason ?? null,
          status: 'IN_REVIEW',
        },
      });

      await leaveLedgerService.reserveUnitsTx(tx, {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        leaveTypeId: input.leaveTypeId,
        leaveYearKey: yearKey,
        sourceEntityType: 'LeaveEncashmentRequest',
        sourceEntityId: enc.id,
        units: reqUnits,
      });

      const wf = await approvalWorkflowService.resolveWorkflowVersion(
        auth.organizationId,
        'LEAVE_ENCASHMENT',
        branchId,
        emp.departmentAssignments[0]?.departmentId ?? null,
        todayIso,
        null,
        tx,
      );
      if (wf) {
        const approval = await approvalWorkflowService.submitForApproval(tx, {
          organizationId: auth.organizationId,
          requestType: 'LEAVE_ENCASHMENT',
          entityType: 'LeaveEncashmentRequest',
          entityId: enc.id,
          requesterUserId: auth.userId,
          requesterEmployeeId: emp.id,
          branchId,
          departmentId: emp.departmentAssignments[0]?.departmentId ?? null,
          summary: `Leave encashment request: ${reqUnits.toString()} units`,
          asOfDateIso: todayIso,
          meta,
        });
        await tx.leaveEncashmentRequest.update({ where: { id: enc.id }, data: { approvalRequestId: approval.id } });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LEAVE_ENCASHMENT_REQUESTED',
          entityType: 'LeaveEncashmentRequest',
          entityId: enc.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return tx.leaveEncashmentRequest.findUniqueOrThrow({ where: { id: enc.id } });
    });
  }

  // ==========================================================================
  // HR Approvals, Balance Adjustments, Reports, Calendars & Export
  // ==========================================================================

  public async approveByHr(auth: AdminAuthorizationContext, id: string, comment: string | undefined, meta: RequestAuditMeta) {
    const lr = await prisma.leaveRequest.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
    if (!lr.approvalRequestId) throw ApiError.conflict('Leave request has not been submitted for approval', 'NOT_SUBMITTED');

    const approval = await approvalWorkflowService.approve(auth, lr.approvalRequestId, comment, meta);
    const updated = await prisma.leaveRequest.findUnique({ where: { id: lr.id }, include: { days: true } });
    if (approval.status === 'APPROVED') {
      const emp = await prisma.employeeProfile.findUnique({ where: { id: lr.employeeProfileId }, select: { userId: true } });
      if (emp) {
        await phase10NotificationService.notifyPostCommit({
          organizationId: auth.organizationId,
          recipientUserId: emp.userId,
          eventType: 'LEAVE_APPROVED',
          title: 'Leave Request Approved',
          message: `Your leave request (${formatDateOnly(lr.fromDate)} to ${formatDateOnly(lr.toDate)}) has been approved.`,
          entityType: 'LeaveRequest',
          entityId: lr.id,
        });
      }
    }
    return { leaveRequest: updated, approval };
  }

  public async rejectByHr(auth: AdminAuthorizationContext, id: string, reason: string, meta: RequestAuditMeta) {
    const lr = await prisma.leaveRequest.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
    if (!lr.approvalRequestId) throw ApiError.conflict('Leave request has not been submitted', 'NOT_SUBMITTED');
    const approval = await approvalWorkflowService.reject(auth, lr.approvalRequestId, reason, meta);
    return { leaveRequest: await prisma.leaveRequest.findUnique({ where: { id: lr.id } }), approval };
  }

  public async adjustBalanceByHr(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    input: {
      leaveTypeId: string;
      leaveYearKey: string;
      adjustmentType: 'MANUAL_CREDIT' | 'MANUAL_DEBIT' | 'OPENING_BALANCE' | 'ADJUSTMENT';
      units: number | string;
      reason: string;
      idempotencyKey?: string;
      expiresOn?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId: auth.organizationId },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const result = await prisma.$transaction(async (tx) => {
      if (input.adjustmentType === 'MANUAL_DEBIT') {
        const entry = await leaveLedgerService.postManualDebitTx(tx, {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          leaveTypeId: input.leaveTypeId,
          leaveYearKey: input.leaveYearKey,
          units: input.units,
          actorUserId: auth.userId,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LEAVE_BALANCE_ADJUSTED',
            entityType: 'LeaveLedgerEntry',
            entityId: entry.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { adjustmentType: input.adjustmentType, units: String(input.units) },
          },
          tx,
        );
        return tx.leaveBalanceAccount.findUnique({ where: { id: entry.accountId } });
      }

      const credit = await leaveLedgerService.postCreditTx(tx, {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        leaveTypeId: input.leaveTypeId,
        leaveYearKey: input.leaveYearKey,
        transactionType: input.adjustmentType,
        units: input.units,
        idempotencyKey: input.idempotencyKey,
        actorUserId: auth.userId,
        reason: input.reason,
        expiresOnIso: input.expiresOn ?? null,
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LEAVE_BALANCE_ADJUSTED',
          entityType: 'LeaveBalanceAccount',
          entityId: credit.account.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { adjustmentType: input.adjustmentType, units: String(input.units) },
        },
        tx,
      );
      return credit.account;
    });

    await phase10NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: emp.userId,
      eventType: 'LEAVE_BALANCE_ADJUSTED',
      title: 'Leave Balance Updated',
      message: `Your leave balance was updated (${input.adjustmentType}: ${input.units} units).`,
      entityType: 'LeaveBalanceAccount',
      entityId: result?.id,
    });

    return result;
  }

  public async getMyBalances(auth: AdminAuthorizationContext, leaveYearKey?: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.leaveBalanceAccount.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id, ...(leaveYearKey ? { leaveYearKey } : {}) },
      include: { leaveType: true },
      orderBy: { leaveYearKey: 'desc' },
    });
  }

  public async getMyLedger(auth: AdminAuthorizationContext, leaveTypeId?: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.leaveLedgerEntry.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id, ...(leaveTypeId ? { leaveTypeId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  public async listSelfLeaves(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.leaveRequest.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { leaveType: true, days: true, attachments: { select: { id: true, originalFileName: true, mimeType: true, fileSize: true, isMedical: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async listHrLeaves(auth: AdminAuthorizationContext, branchId?: string, status?: string) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_LEAVE_MANAGEMENT', 'READ');
    const where: Prisma.LeaveRequestWhereInput = {
      organizationId: auth.organizationId,
      ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
      ...(branchId ? { branchId } : {}),
      ...(status ? { status: status as never } : {}),
    };
    return prisma.leaveRequest.findMany({
      where,
      include: {
        leaveType: true,
        employeeProfile: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
        days: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  public async getDashboard(auth: AdminAuthorizationContext) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_LEAVE_MANAGEMENT', 'READ');
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const baseWhere: Prisma.LeaveRequestWhereInput = {
      organizationId: auth.organizationId,
      ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
    };
    const [onLeaveToday, pendingRequests, upcomingLeave] = await Promise.all([
      prisma.leaveRequest.count({
        where: { ...baseWhere, status: 'APPROVED', fromDate: { lte: today }, toDate: { gte: today } },
      }),
      prisma.leaveRequest.count({ where: { ...baseWhere, status: { in: ['SUBMITTED', 'IN_REVIEW'] } } }),
      prisma.leaveRequest.count({ where: { ...baseWhere, status: 'APPROVED', fromDate: { gt: today } } }),
    ]);
    return { onLeaveToday, pendingRequests, upcomingLeave };
  }

  public async exportLeaves(auth: AdminAuthorizationContext, format: 'csv' | 'xlsx', branchId: string | undefined, meta: RequestAuditMeta) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_PHASE10_REPORT_EXPORT', 'READ');
    const leaves = await prisma.leaveRequest.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
        ...(branchId ? { branchId } : {}),
      },
      include: {
        leaveType: true,
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
      },
      orderBy: { fromDate: 'desc' },
    });

    // NEVER export medical documents or sensitive private reason details
    const rows = leaves.map((l) => ({
      employeeCode: l.employeeProfile.employeeCode,
      employeeName: l.employeeProfile.user.fullName,
      leaveCode: l.leaveType.leaveCode,
      fromDate: formatDateOnly(l.fromDate),
      toDate: formatDateOnly(l.toDate),
      totalUnits: l.totalLeaveUnits.toString(),
      paidUnits: l.paidLeaveUnits.toString(),
      unpaidUnits: l.unpaidLeaveUnits.toString(),
      status: l.status,
    }));
    const cols: Array<ExportColumn<(typeof rows)[number]>> = [
      { key: 'employeeCode', header: 'Employee Code', width: 16 },
      { key: 'employeeName', header: 'Employee Name', width: 24 },
      { key: 'leaveCode', header: 'Leave Code', width: 14 },
      { key: 'fromDate', header: 'From Date', width: 14 },
      { key: 'toDate', header: 'To Date', width: 14 },
      { key: 'totalUnits', header: 'Total Units', width: 14 },
      { key: 'paidUnits', header: 'Paid Units', width: 14 },
      { key: 'unpaidUnits', header: 'Unpaid Units', width: 14 },
      { key: 'status', header: 'Status', width: 18 },
    ];

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PHASE10_REPORT_EXPORTED',
      entityType: 'LeaveReport',
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { format, rowCount: rows.length },
    });

    if (format === 'xlsx') {
      return {
        buffer: await buildXlsxBuffer('Leave Report', cols, rows),
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileName: `leave-report-${getTodayIsoDateUtc()}.xlsx`,
      };
    }
    return {
      buffer: buildCsvBuffer(cols, rows),
      contentType: 'text/csv; charset=utf-8',
      fileName: `leave-report-${getTodayIsoDateUtc()}.csv`,
    };
  }
}

export const leaveService = new LeaveService();
