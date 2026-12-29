import crypto from 'node:crypto';
import type { HrmsCapability } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  addDaysToIsoDate,
  formatDateOnly,
  getTodayIsoDateUtc,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { generateBrandedLetterPdf } from '../phase13/phase13-pdf.service.js';

export async function requirePhase15Scope(
  auth: AdminAuthorizationContext,
  capabilities: HrmsCapability[],
  action: 'READ' | 'WRITE',
  branchId?: string,
): Promise<{ isOrgWide: boolean; allowedBranchIds: string[] }> {
  await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
  if (auth.isSuperAdmin) {
    if (branchId) {
      const br = await prisma.branch.findFirst({
        where: { id: branchId, organizationId: auth.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!br) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
      return { isOrgWide: false, allowedBranchIds: [branchId] };
    }
    return { isOrgWide: true, allowedBranchIds: [] };
  }
  if (branchId) {
    for (const cap of capabilities) {
      try {
        await hrmsAccessService.assertHrmsBranchScope(auth, cap, action, branchId);
        return { isOrgWide: false, allowedBranchIds: [branchId] };
      } catch {
        // try next
      }
    }
    throw ApiError.forbidden(`Missing ${action} permission for ${capabilities.join(' or ')}`, 'HRMS_CAPABILITY_DENIED');
  }
  const union = new Set<string>();
  for (const cap of capabilities) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, cap, action);
    for (const b of scope.branchIds) union.add(b);
  }
  if (union.size === 0) {
    throw ApiError.forbidden(`Missing ${action} permission for ${capabilities.join(' or ')}`, 'HRMS_CAPABILITY_DENIED');
  }
  return { isOrgWide: false, allowedBranchIds: Array.from(union) };
}

function genExitRef(prefix: string): string {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export class ExitService {
  // Employee self-service resignations
  public async createResignation(
    auth: AdminAuthorizationContext,
    input: {
      resignationDate?: string;
      preferredLwd: string;
      reason: string;
      remarks?: string;
      handoverDetails?: string;
      noticeDays?: number;
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const activeAssign = emp.departmentAssignments[0];
    if (!activeAssign) {
      throw ApiError.badRequest('Employee has no active branch assignment', 'BRANCH_REQUIRED');
    }

    const activeResig = await prisma.employeeResignation.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        status: { in: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'SERVING_NOTICE', 'CLEARANCE_PENDING', 'SETTLEMENT_PENDING'] },
      },
    });
    if (activeResig) {
      throw ApiError.conflict('An active resignation request already exists', 'RESIGNATION_ALREADY_ACTIVE');
    }

    const regIso = input.resignationDate ?? getTodayIsoDateUtc();
    const noticeDays = input.noticeDays ?? 30;
    const expectedLwdIso = addDaysToIsoDate(regIso, noticeDays);

    const created = await prisma.employeeResignation.create({
      data: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        branchId: activeAssign.branchId,
        departmentId: activeAssign.departmentId,
        reportingManagerId: emp.reportingManagerId,
        resignationDate: parseIsoDateOnly(regIso),
        preferredLwd: parseIsoDateOnly(input.preferredLwd),
        expectedLwd: parseIsoDateOnly(expectedLwdIso),
        applicableNoticeDays: noticeDays,
        reason: input.reason,
        remarks: input.remarks ?? null,
        handoverDetails: input.handoverDetails ?? null,
        status: 'DRAFT',
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RESIGNATION_CREATED',
      entityType: 'EmployeeResignation',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { expectedLwd: expectedLwdIso },
    });
    return created;
  }

  public async listMyResignations(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.employeeResignation.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { approvals: true, adjustments: true, separation: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getMyResignationById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const r = await prisma.employeeResignation.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { approvals: true, adjustments: true, separation: { include: { clearance: { include: { items: true } }, documents: true } } },
    });
    if (!r) throw ApiError.notFound('Resignation not found', 'RESIGNATION_NOT_FOUND');
    return r;
  }

  public async submitResignation(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const r = await prisma.employeeResignation.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!r) throw ApiError.notFound('Resignation not found', 'RESIGNATION_NOT_FOUND');
    if (r.status !== 'DRAFT') {
      throw ApiError.conflict(`Cannot submit resignation from status ${r.status}`, 'INVALID_STATUS');
    }
    // IMPORTANT: Do NOT deactivate employee upon resignation submission!
    const updated = await prisma.employeeResignation.update({
      where: { id },
      data: { status: 'SUBMITTED', submittedAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RESIGNATION_SUBMITTED',
      entityType: 'EmployeeResignation',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return updated;
  }

  public async withdrawResignation(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const r = await prisma.employeeResignation.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!r) throw ApiError.notFound('Resignation not found', 'RESIGNATION_NOT_FOUND');
    if (r.status === 'EXIT_COMPLETED' || r.status === 'WITHDRAWN' || r.status === 'REJECTED') {
      throw ApiError.conflict(`Cannot withdraw resignation in status ${r.status}`, 'INVALID_STATUS');
    }
    const updated = await prisma.employeeResignation.update({
      where: { id },
      data: { status: 'WITHDRAWN', withdrawnAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RESIGNATION_WITHDRAWN',
      entityType: 'EmployeeResignation',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return updated;
  }

  // HR Resignation & Exit Management
  public async listResignations(auth: AdminAuthorizationContext) {
    const scope = await requirePhase15Scope(auth, ['HR_RESIGNATION', 'HR_EXIT_APPROVAL'], 'READ');
    return prisma.employeeResignation.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(!scope.isOrgWide ? { branchId: { in: scope.allowedBranchIds } } : {}),
      },
      include: { approvals: true, separation: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getResignationById(auth: AdminAuthorizationContext, id: string) {
    const r = await prisma.employeeResignation.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        approvals: true,
        adjustments: true,
        separation: { include: { clearance: { include: { items: true } }, exitInterview: true, documents: true } },
      },
    });
    if (!r) throw ApiError.notFound('Resignation not found', 'RESIGNATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_RESIGNATION', 'HR_EXIT_APPROVAL', 'HR_EXIT_CLEARANCE'], 'READ', r.branchId);
    return r;
  }

  public async approveResignation(
    auth: AdminAuthorizationContext,
    id: string,
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const r = await prisma.employeeResignation.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!r) throw ApiError.notFound('Resignation not found', 'RESIGNATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_APPROVAL'], 'WRITE', r.branchId);
    if (r.status !== 'SUBMITTED' && r.status !== 'UNDER_REVIEW') {
      throw ApiError.conflict(`Cannot approve resignation in status ${r.status}`, 'INVALID_STATUS');
    }
    const emp = await prisma.employeeProfile.findUnique({ where: { id: r.employeeProfileId }, select: { userId: true } });
    if (!auth.isSuperAdmin && emp?.userId === auth.userId) {
      throw ApiError.forbidden('Cannot self-approve own resignation', 'SELF_APPROVAL_DENIED');
    }

    const effectiveLwd = r.revisedLwd ?? r.expectedLwd;
    const result = await prisma.$transaction(async (tx) => {
      await tx.resignationApproval.create({
        data: {
          resignationId: id,
          approverId: auth.userId,
          approverRole: auth.isSuperAdmin ? 'SUPER_ADMIN' : 'HR',
          decision: 'APPROVED',
          remarks: remarks ?? null,
        },
      });
      const updated = await tx.employeeResignation.update({
        where: { id },
        data: { status: 'SERVING_NOTICE' },
      });
      const separation = await tx.employeeSeparation.upsert({
        where: { resignationId: id },
        update: { lastWorkingDate: effectiveLwd },
        create: {
          organizationId: auth.organizationId,
          resignationId: id,
          employeeProfileId: r.employeeProfileId,
          branchId: r.branchId,
          separationType: 'RESIGNATION',
          lastWorkingDate: effectiveLwd,
          status: 'SERVING_NOTICE',
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'RESIGNATION_APPROVED',
          entityType: 'EmployeeResignation',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { separationId: separation.id },
        },
        tx,
      );
      return { resignation: updated, separation };
    });
    return result;
  }

  public async rejectResignation(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const r = await prisma.employeeResignation.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!r) throw ApiError.notFound('Resignation not found', 'RESIGNATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_APPROVAL'], 'WRITE', r.branchId);
    if (r.status !== 'SUBMITTED' && r.status !== 'UNDER_REVIEW') {
      throw ApiError.conflict(`Cannot reject resignation in status ${r.status}`, 'INVALID_STATUS');
    }
    const updated = await prisma.$transaction(async (tx) => {
      await tx.resignationApproval.create({
        data: {
          resignationId: id,
          approverId: auth.userId,
          approverRole: auth.isSuperAdmin ? 'SUPER_ADMIN' : 'HR',
          decision: 'REJECTED',
          remarks: reason,
        },
      });
      return tx.employeeResignation.update({
        where: { id },
        data: { status: 'REJECTED', rejectionReason: reason },
      });
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RESIGNATION_REJECTED',
      entityType: 'EmployeeResignation',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }

  public async adjustOrWaiveNotice(
    auth: AdminAuthorizationContext,
    id: string,
    adjustmentType: 'ADJUST' | 'WAIVE',
    input: { newDays?: number; newLwd?: string; reason: string },
    meta: RequestAuditMeta,
  ) {
    const r = await prisma.employeeResignation.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!r) throw ApiError.notFound('Resignation not found', 'RESIGNATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_APPROVAL'], 'WRITE', r.branchId);

    const newDays = adjustmentType === 'WAIVE' ? 0 : (input.newDays ?? r.applicableNoticeDays);
    const newLwdIso =
      input.newLwd ??
      (adjustmentType === 'WAIVE'
        ? getTodayIsoDateUtc()
        : addDaysToIsoDate(formatDateOnly(r.resignationDate), newDays));

    const updated = await prisma.$transaction(async (tx) => {
      await tx.noticePeriodAdjustment.create({
        data: {
          resignationId: id,
          adjustmentType,
          previousDays: r.applicableNoticeDays,
          newDays,
          previousLwd: r.revisedLwd ?? r.expectedLwd,
          newLwd: parseIsoDateOnly(newLwdIso),
          reason: input.reason,
          approvedBy: auth.userId,
        },
      });
      const u = await tx.employeeResignation.update({
        where: { id },
        data: { applicableNoticeDays: newDays, revisedLwd: parseIsoDateOnly(newLwdIso) },
      });
      await tx.employeeSeparation.updateMany({
        where: { resignationId: id },
        data: { lastWorkingDate: parseIsoDateOnly(newLwdIso) },
      });
      return u;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'NOTICE_PERIOD_ADJUSTED',
      entityType: 'EmployeeResignation',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { adjustmentType, newDays, newLwd: newLwdIso },
    });
    return updated;
  }

  // Exit Clearance (auto-detects unreturned assets, open loans, pending expenses!)
  public async startClearance(auth: AdminAuthorizationContext, separationId: string, meta: RequestAuditMeta) {
    const sep = await prisma.employeeSeparation.findFirst({
      where: { id: separationId, organizationId: auth.organizationId },
    });
    if (!sep) throw ApiError.notFound('Separation record not found', 'SEPARATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_CLEARANCE'], 'WRITE', sep.branchId);

    const existing = await prisma.exitClearance.findUnique({
      where: { separationId },
      include: { items: true },
    });
    if (existing) return existing;

    const [unreturnedAssets, openLoans, pendingExpenses, activeIdCards] = await Promise.all([
      prisma.assetAssignment.count({
        where: { organizationId: auth.organizationId, employeeProfileId: sep.employeeProfileId, returnedAt: null },
      }),
      prisma.employeeLoan.count({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: sep.employeeProfileId,
          status: { in: ['ACTIVE', 'PARTIALLY_REPAID'] },
        },
      }),
      prisma.expenseClaim.count({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: sep.employeeProfileId,
          status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED'] },
        },
      }),
      prisma.employeeIdCard.count({
        where: { employeeProfileId: sep.employeeProfileId, status: 'ACTIVE' },
      }),
    ]);

    const clearance = await prisma.$transaction(async (tx) => {
      const created = await tx.exitClearance.create({
        data: {
          separationId,
          startedBy: auth.userId,
          detectedIssues: { unreturnedAssets, openLoans, pendingExpenses, activeIdCards },
          items: {
            create: [
              { departmentLabel: 'DEPARTMENT', itemTitle: 'Department Handover', detectedCount: 0 },
              { departmentLabel: 'MANAGER', itemTitle: 'Reporting Manager Clearance', detectedCount: 0 },
              { departmentLabel: 'ASSETS', itemTitle: 'Company Asset Return', detectedCount: unreturnedAssets },
              { departmentLabel: 'FINANCE', itemTitle: 'Loan & Expense Clearance', detectedCount: openLoans + pendingExpenses },
              { departmentLabel: 'IT', itemTitle: 'IT Access & Device Clearance', detectedCount: 0 },
              { departmentLabel: 'ID_CARD', itemTitle: 'Employee ID Card Return', detectedCount: activeIdCards },
              { departmentLabel: 'HR', itemTitle: 'Final HR Clearance', detectedCount: 0 },
            ],
          },
        },
        include: { items: true },
      });
      await tx.employeeSeparation.update({ where: { id: separationId }, data: { status: 'CLEARANCE_PENDING' } });
      if (sep.resignationId) {
        await tx.employeeResignation.update({ where: { id: sep.resignationId }, data: { status: 'CLEARANCE_PENDING' } });
      }
      return created;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EXIT_CLEARANCE_STARTED',
      entityType: 'EmployeeSeparation',
      entityId: separationId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { unreturnedAssets, openLoans, pendingExpenses, activeIdCards },
    });
    return clearance;
  }

  public async getClearance(auth: AdminAuthorizationContext, separationId: string) {
    const sep = await prisma.employeeSeparation.findFirst({
      where: { id: separationId, organizationId: auth.organizationId },
    });
    if (!sep) throw ApiError.notFound('Separation record not found', 'SEPARATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_CLEARANCE', 'HR_EXIT_APPROVAL', 'HR_RESIGNATION'], 'READ', sep.branchId);
    const clr = await prisma.exitClearance.findUnique({
      where: { separationId },
      include: { items: { orderBy: { createdAt: 'asc' } } },
    });
    if (!clr) throw ApiError.notFound('Clearance not started', 'CLEARANCE_NOT_FOUND');
    return clr;
  }

  public async decideClearanceItem(
    auth: AdminAuthorizationContext,
    separationId: string,
    itemId: string,
    decision: 'APPROVED' | 'REJECTED',
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const sep = await prisma.employeeSeparation.findFirst({
      where: { id: separationId, organizationId: auth.organizationId },
    });
    if (!sep) throw ApiError.notFound('Separation record not found', 'SEPARATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_CLEARANCE'], 'WRITE', sep.branchId);

    const item = await prisma.exitClearanceItem.findFirst({
      where: { id: itemId, clearance: { separationId } },
    });
    if (!item) throw ApiError.notFound('Clearance item not found', 'CLEARANCE_ITEM_NOT_FOUND');

    const updated = await prisma.exitClearanceItem.update({
      where: { id: itemId },
      data: { status: decision, remarks: remarks ?? null, decidedBy: auth.userId, decidedAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: decision === 'APPROVED' ? 'EXIT_CLEARANCE_APPROVED' : 'EXIT_CLEARANCE_REJECTED',
      entityType: 'ExitClearanceItem',
      entityId: itemId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { separationId, departmentLabel: item.departmentLabel },
    });
    return updated;
  }

  public async recordExitInterview(
    auth: AdminAuthorizationContext,
    separationId: string,
    input: { interviewDate?: string; reasonCategory?: string; feedbackSummary: string; wouldRejoin?: boolean },
    meta: RequestAuditMeta,
  ) {
    const sep = await prisma.employeeSeparation.findFirst({
      where: { id: separationId, organizationId: auth.organizationId },
    });
    if (!sep) throw ApiError.notFound('Separation record not found', 'SEPARATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_INTERVIEW', 'HR_EXIT_APPROVAL'], 'WRITE', sep.branchId);
    const interview = await prisma.exitInterview.upsert({
      where: { separationId },
      update: {
        feedbackSummary: input.feedbackSummary,
        reasonCategory: input.reasonCategory ?? null,
        wouldRejoin: input.wouldRejoin ?? null,
        interviewerId: auth.userId,
      },
      create: {
        separationId,
        employeeProfileId: sep.employeeProfileId,
        interviewerId: auth.userId,
        interviewDate: parseIsoDateOnly(input.interviewDate ?? getTodayIsoDateUtc()),
        reasonCategory: input.reasonCategory ?? null,
        feedbackSummary: input.feedbackSummary,
        wouldRejoin: input.wouldRejoin ?? null,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EXIT_INTERVIEW_RECORDED',
      entityType: 'EmployeeSeparation',
      entityId: separationId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return interview;
  }

  /**
   * Completes authorized employee exit:
   * - Revokes active ERP permissions, sessions, refresh tokens
   * - Disables normal ERP login (isActive = false)
   * - Invalidates active EmployeeIdCard records
   * - Ends active department/module assignments (preserving history!)
   * - Records SEPARATED event in EmployeeEmploymentHistory
   * - NEVER deletes User or EmployeeProfile!
   */
  public async completeExit(auth: AdminAuthorizationContext, separationId: string, meta: RequestAuditMeta) {
    const sep = await prisma.employeeSeparation.findFirst({
      where: { id: separationId, organizationId: auth.organizationId },
    });
    if (!sep) throw ApiError.notFound('Separation record not found', 'SEPARATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_APPROVAL'], 'WRITE', sep.branchId);
    if (sep.status === 'EXIT_COMPLETED') {
      throw ApiError.conflict('Employee exit is already completed', 'EXIT_ALREADY_COMPLETED');
    }

    const emp = await prisma.employeeProfile.findUnique({
      where: { id: sep.employeeProfileId },
      select: { id: true, userId: true, employeeCode: true },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    if (emp.userId === auth.userId) {
      throw ApiError.forbidden('Cannot complete own exit', 'SELF_APPROVAL_DENIED');
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      // End active assignments (preserve history)
      await tx.employeeDepartmentAssignment.updateMany({
        where: { employeeProfileId: emp.id, effectiveTo: null },
        data: { effectiveTo: sep.lastWorkingDate },
      });
      await tx.employeeModuleAssignment.updateMany({
        where: { employeeProfileId: emp.id, revokedAt: null },
        data: { revokedAt: now, revokedBy: auth.userId },
      });
      // Revoke active HRMS permission grants
      await tx.hrmsPermissionGrant.updateMany({
        where: { userId: emp.userId, revokedAt: null },
        data: { revokedAt: now, revokedBy: auth.userId },
      });
      // Revoke active auth sessions & refresh tokens
      const sessions = await tx.authSession.findMany({
        where: { userId: emp.userId, revokedAt: null },
        select: { id: true },
      });
      if (sessions.length > 0) {
        await tx.refreshToken.updateMany({
          where: { sessionId: { in: sessions.map((s) => s.id) }, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      await tx.authSession.updateMany({
        where: { userId: emp.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      // Disable normal ERP login (preserve User record!)
      await tx.user.update({
        where: { id: emp.userId },
        data: { isActive: false },
      });
      // Invalidate active employee ID cards
      await tx.employeeIdCard.updateMany({
        where: { employeeProfileId: emp.id, status: 'ACTIVE' },
        data: { status: 'REVOKED', revokedAt: now, revokedBy: auth.userId, revocationReason: 'Employee exited' },
      });
      // Record historical separation event
      await tx.employeeEmploymentHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          eventType: 'SEPARATED',
          effectiveDate: sep.lastWorkingDate,
          branchId: sep.branchId,
          referenceType: 'EmployeeSeparation',
          referenceId: sep.id,
          summary: `Employee separated (${sep.separationType})`,
          metadata: { employeeCode: emp.employeeCode },
          recordedBy: auth.userId,
        },
      });
      const u = await tx.employeeSeparation.update({
        where: { id: separationId },
        data: {
          status: 'EXIT_COMPLETED',
          completedAt: now,
          completedBy: auth.userId,
          accessRevokedAt: now,
          idCardsRevokedAt: now,
        },
      });
      if (sep.resignationId) {
        await tx.employeeResignation.update({
          where: { id: sep.resignationId },
          data: { status: 'EXIT_COMPLETED' },
        });
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_EXIT_COMPLETED',
          entityType: 'EmployeeSeparation',
          entityId: separationId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: emp.id, sessionsRevoked: sessions.length },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async generateExitLetter(
    auth: AdminAuthorizationContext,
    separationId: string,
    documentType: 'EXPERIENCE_LETTER' | 'RELIEVING_LETTER',
    meta: RequestAuditMeta,
  ) {
    const sep = await prisma.employeeSeparation.findFirst({
      where: { id: separationId, organizationId: auth.organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!sep) throw ApiError.notFound('Separation record not found', 'SEPARATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_RELIEVING_LETTER', 'HR_EXIT_APPROVAL'], 'WRITE', sep.branchId);

    const emp = await prisma.employeeProfile.findUnique({
      where: { id: sep.employeeProfileId },
      include: { user: { select: { fullName: true } } },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const ref = genExitRef(documentType === 'EXPERIENCE_LETTER' ? 'EXP' : 'REL');
    const title = documentType === 'EXPERIENCE_LETTER' ? 'EXPERIENCE CERTIFICATE' : 'RELIEVING LETTER';
    const pdf = await generateBrandedLetterPdf({
      organizationName: sep.organization.name,
      documentTitle: title,
      referenceNumber: ref,
      issueDate: getTodayIsoDateUtc(),
      recipientName: emp.user.fullName,
      recipientMeta: [`Employee Code: ${emp.employeeCode}`, `Designation: ${emp.designation}`],
      paragraphs: [
        documentType === 'EXPERIENCE_LETTER'
          ? `This is to certify that ${emp.user.fullName} worked with ${sep.organization.name} as ${emp.designation} from ${formatDateOnly(emp.joiningDate)} to ${formatDateOnly(sep.lastWorkingDate)}.`
          : `This is to confirm that ${emp.user.fullName} has been relieved from the position of ${emp.designation} effective close of business on ${formatDateOnly(sep.lastWorkingDate)}.`,
        'We wish them success in all future endeavors.',
      ],
      keyValues: [
        { label: 'Employee Code', value: emp.employeeCode },
        { label: 'Joining Date', value: formatDateOnly(emp.joiningDate) },
        { label: 'Last Working Date', value: formatDateOnly(sep.lastWorkingDate) },
      ],
    });
    const storageKey = `hrms/exits/${auth.organizationId}/${ref}.pdf`;
    await storageService.putObject({ key: storageKey, body: pdf, contentType: 'application/pdf' });

    const doc = await prisma.exitDocument.create({
      data: { separationId, documentType, referenceNumber: ref, storageKey, generatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EXIT_DOCUMENT_GENERATED',
      entityType: 'EmployeeSeparation',
      entityId: separationId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { documentType, referenceNumber: ref },
    });
    return doc;
  }

  public async getExitHistory(auth: AdminAuthorizationContext, separationId: string) {
    const sep = await prisma.employeeSeparation.findFirst({
      where: { id: separationId, organizationId: auth.organizationId },
      include: {
        resignation: { include: { approvals: true, adjustments: true } },
        clearance: { include: { items: true } },
        exitInterview: true,
        documents: true,
        finalSettlement: true,
      },
    });
    if (!sep) throw ApiError.notFound('Separation record not found', 'SEPARATION_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_EXIT_APPROVAL', 'HR_EXIT_CLEARANCE', 'HR_RESIGNATION'], 'READ', sep.branchId);
    return sep;
  }
}

export const exitService = new ExitService();
