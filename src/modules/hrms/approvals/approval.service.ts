import type {
  ApprovalApproverType,
  ApprovalRequestType,
  ApprovalStatus,
  ApprovalWorkflowStatus,
  HrmsCapability,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { getTrustedServerNow } from '../attendance/clock.js';
import { phase10NotificationService } from '../phase10/phase10-notification.service.js';

export type ApprovalFinalCallback = (
  tx: PrismaDbClient,
  approvalRequest: {
    id: string;
    organizationId: string;
    requestType: ApprovalRequestType;
    entityType: string;
    entityId: string;
    status: ApprovalStatus;
  },
  actor: AdminAuthorizationContext,
  comment: string | undefined,
  meta: RequestAuditMeta,
) => Promise<void>;

const REQUEST_TYPE_DEFAULT_CAPABILITY: Record<ApprovalRequestType, HrmsCapability> = {
  ATTENDANCE_REGULARIZATION: 'HR_ATTENDANCE_CORRECTION_APPROVAL',
  OVERTIME: 'HR_OVERTIME_APPROVAL',
  LEAVE: 'HR_LEAVE_APPROVAL',
  LEAVE_CANCELLATION: 'HR_LEAVE_APPROVAL',
  LEAVE_ENCASHMENT: 'HR_LEAVE_ENCASHMENT_APPROVAL',
  COMPENSATORY_OFF: 'HR_COMP_OFF_APPROVAL',
  HOLIDAY_DUTY: 'HR_HOLIDAY_APPROVAL',
  // Phase 11 Approval Request Types
  SALARY_ASSIGNMENT: 'HR_SALARY_ASSIGNMENT',
  SALARY_REVISION: 'HR_SALARY_REVISION',
  PAYROLL_RUN: 'HR_PAYROLL_APPROVAL',
  PAYROLL_ADJUSTMENT: 'HR_PAYROLL_ADJUSTMENT',
  PAYROLL_HOLD: 'HR_PAYROLL_HOLD_RELEASE',
  PAYROLL_CORRECTION: 'HR_PAYROLL_APPROVAL',
  BANK_ACCOUNT_CHANGE: 'HR_BANK_VERIFICATION',
  // Phase 12 Approval Request Types
  EMPLOYEE_LOAN: 'HR_LOAN_APPROVAL',
  SALARY_ADVANCE: 'HR_SALARY_ADVANCE_APPROVAL',
  LOAN_DISBURSEMENT: 'HR_LOAN_DISBURSEMENT',
  LOAN_RESTRUCTURE: 'HR_LOAN_ADJUSTMENT',
  LOAN_ADJUSTMENT: 'HR_LOAN_ADJUSTMENT',
  EXPENSE_CLAIM: 'HR_EXPENSE_APPROVAL',
  REIMBURSEMENT: 'HR_REIMBURSEMENT_PAYMENT',
  BONUS_AWARD: 'HR_BONUS_APPROVAL',
  INCENTIVE_AWARD: 'HR_INCENTIVE_APPROVAL',
  STATUTORY_RULE: 'HR_STATUTORY_VERIFICATION',
  TAX_DECLARATION: 'HR_TAX_DOCUMENT_VERIFICATION',
  STATUTORY_ADJUSTMENT: 'HR_STATUTORY_CALCULATION',
};

const finalApprovedHooks = new Map<ApprovalRequestType, ApprovalFinalCallback>();
const rejectedHooks = new Map<ApprovalRequestType, ApprovalFinalCallback>();
const changesRequestedHooks = new Map<ApprovalRequestType, ApprovalFinalCallback>();

export function registerApprovalHooks(
  requestType: ApprovalRequestType,
  hooks: {
    onFinalApproved?: ApprovalFinalCallback;
    onRejected?: ApprovalFinalCallback;
    onChangesRequested?: ApprovalFinalCallback;
  },
): void {
  if (hooks.onFinalApproved) finalApprovedHooks.set(requestType, hooks.onFinalApproved);
  if (hooks.onRejected) rejectedHooks.set(requestType, hooks.onRejected);
  if (hooks.onChangesRequested) changesRequestedHooks.set(requestType, hooks.onChangesRequested);
}

export class ApprovalWorkflowService {
  // ==========================================================================
  // Workflow Template Management
  // ==========================================================================

  public async createWorkflow(
    auth: AdminAuthorizationContext,
    input: {
      requestType: ApprovalRequestType;
      workflowName: string;
      description?: string | null;
      branchId?: string | null;
      departmentId?: string | null;
      isDefault?: boolean;
      effectiveFrom?: string;
      effectiveTo?: string | null;
      minimumApprovalLevels?: number;
      escalationFallbackType?: ApprovalApproverType | null;
      escalationFallbackUserId?: string | null;
      steps?: Array<{
        stepOrder: number;
        stepName: string;
        approverType: ApprovalApproverType;
        specificUserId?: string | null;
        requiredCapability?: string | null;
        slaHours?: number | null;
        escalateAfterHours?: number | null;
        escalateToType?: ApprovalApproverType | null;
        escalateToUserId?: string | null;
        allowReassignment?: boolean;
        requireCommentOnApprove?: boolean;
      }>;
    },
    meta: RequestAuditMeta,
  ) {
    if (input.branchId) {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_APPROVAL_WORKFLOW_SETTINGS',
        'WRITE',
        input.branchId,
      );
      const branch = await prisma.branch.findFirst({
        where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null },
      });
      if (!branch) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
    }

    if (input.departmentId) {
      const dept = await prisma.department.findFirst({
        where: { id: input.departmentId, organizationId: auth.organizationId, deletedAt: null },
      });
      if (!dept) throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
    }

    return prisma.$transaction(async (tx) => {
      const workflow = await tx.approvalWorkflow.create({
        data: {
          organizationId: auth.organizationId,
          requestType: input.requestType,
          workflowName: input.workflowName,
          description: input.description ?? null,
          branchId: input.branchId ?? null,
          departmentId: input.departmentId ?? null,
          isDefault: Boolean(input.isDefault),
          status: 'ACTIVE',
          createdBy: auth.userId,
        },
      });

      if (input.steps && input.steps.length > 0) {
        this.validateSteps(input.steps, input.minimumApprovalLevels ?? 1);
        await tx.approvalWorkflowVersion.create({
          data: {
            workflowId: workflow.id,
            versionNumber: 1,
            status: 'DRAFT',
            minimumApprovalLevels: input.minimumApprovalLevels ?? 1,
            effectiveFrom: parseIsoDateOnly(input.effectiveFrom ?? getTodayIsoDateUtc()),
            effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
            escalationFallbackType: input.escalationFallbackType ?? null,
            escalationFallbackUserId: input.escalationFallbackUserId ?? null,
            createdBy: auth.userId,
            steps: {
              create: input.steps.map((s) => ({
                stepOrder: s.stepOrder,
                stepName: s.stepName,
                approverType: s.approverType,
                specificUserId: s.specificUserId ?? null,
                requiredCapability: (s.requiredCapability as HrmsCapability | null | undefined) ?? null,
                slaHours: s.slaHours ?? null,
                escalateAfterHours: s.escalateAfterHours ?? null,
                escalateToType: s.escalateToType ?? null,
                escalateToUserId: s.escalateToUserId ?? null,
                allowReassignment: s.allowReassignment ?? true,
                requireCommentOnApprove: s.requireCommentOnApprove ?? false,
              })),
            },
          },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_WORKFLOW_CREATED',
          entityType: 'ApprovalWorkflow',
          entityId: workflow.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            requestType: workflow.requestType,
            branchId: workflow.branchId,
            departmentId: workflow.departmentId,
          },
        },
        tx,
      );

      return tx.approvalWorkflow.findUnique({
        where: { id: workflow.id },
        include: { versions: { include: { steps: { orderBy: { stepOrder: 'asc' } } }, orderBy: { versionNumber: 'desc' } } },
      });
    });
  }

  private validateSteps(
    steps: Array<{ stepOrder: number; approverType: ApprovalApproverType; specificUserId?: string | null }>,
    minimumApprovalLevels: number,
  ): void {
    const orders = new Set<number>();
    for (const s of steps) {
      if (orders.has(s.stepOrder)) {
        throw ApiError.validation([{ field: 'steps', message: `Duplicate stepOrder: ${s.stepOrder}` }]);
      }
      orders.add(s.stepOrder);
      if (s.approverType === 'SPECIFIC_AUTHORIZED_USER' && !s.specificUserId) {
        throw ApiError.validation([
          { field: 'steps.specificUserId', message: `Step ${s.stepOrder} requires specificUserId` },
        ]);
      }
    }
    if (minimumApprovalLevels > steps.length) {
      throw ApiError.validation([
        { field: 'minimumApprovalLevels', message: 'Cannot exceed total number of steps' },
      ]);
    }
  }

  public async listWorkflows(
    auth: AdminAuthorizationContext,
    query: {
      requestType?: ApprovalRequestType;
      branchId?: string;
      departmentId?: string;
      status?: ApprovalWorkflowStatus;
      page: number;
      limit: number;
    },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_APPROVAL_WORKFLOW_SETTINGS',
      'READ',
    );
    const where: Prisma.ApprovalWorkflowWhereInput = {
      organizationId: auth.organizationId,
      ...(query.requestType ? { requestType: query.requestType } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    if (!scope.isSuperAdmin) {
      where.OR = [{ branchId: null }, { branchId: { in: scope.branchIds } }];
    }
    if (query.branchId) where.branchId = query.branchId;

    const [total, items] = await Promise.all([
      prisma.approvalWorkflow.count({ where }),
      prisma.approvalWorkflow.findMany({
        where,
        include: {
          versions: {
            include: { steps: { orderBy: { stepOrder: 'asc' } } },
            orderBy: { versionNumber: 'desc' },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return { total, page: query.page, limit: query.limit, items };
  }

  public async getWorkflowById(auth: AdminAuthorizationContext, id: string) {
    const wf = await prisma.approvalWorkflow.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        versions: {
          include: { steps: { orderBy: { stepOrder: 'asc' } } },
          orderBy: { versionNumber: 'desc' },
        },
      },
    });
    if (!wf) throw ApiError.notFound('Approval workflow not found', 'WORKFLOW_NOT_FOUND');
    if (wf.branchId) {
      await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_APPROVAL_WORKFLOW_SETTINGS', 'READ', wf.branchId);
    }
    return wf;
  }

  public async updateWorkflow(
    auth: AdminAuthorizationContext,
    id: string,
    input: { workflowName?: string; description?: string | null; isDefault?: boolean },
    meta: RequestAuditMeta,
  ) {
    const existing = await this.getWorkflowById(auth, id);
    return prisma.$transaction(async (tx) => {
      const updated = await tx.approvalWorkflow.update({
        where: { id: existing.id },
        data: {
          ...(input.workflowName !== undefined ? { workflowName: input.workflowName } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
          updatedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_WORKFLOW_UPDATED',
          entityType: 'ApprovalWorkflow',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return updated;
    });
  }

  public async updateWorkflowStatus(
    auth: AdminAuthorizationContext,
    id: string,
    status: ApprovalWorkflowStatus,
    meta: RequestAuditMeta,
  ) {
    const existing = await this.getWorkflowById(auth, id);
    return prisma.$transaction(async (tx) => {
      const updated = await tx.approvalWorkflow.update({
        where: { id: existing.id },
        data: { status, updatedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_WORKFLOW_STATUS_CHANGED',
          entityType: 'ApprovalWorkflow',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { fromStatus: existing.status, toStatus: status },
        },
        tx,
      );
      return updated;
    });
  }

  public async createWorkflowVersion(
    auth: AdminAuthorizationContext,
    workflowId: string,
    input: {
      effectiveFrom: string;
      effectiveTo?: string | null;
      minimumApprovalLevels?: number;
      escalationFallbackType?: ApprovalApproverType | null;
      escalationFallbackUserId?: string | null;
      steps: Array<{
        stepOrder: number;
        stepName: string;
        approverType: ApprovalApproverType;
        specificUserId?: string | null;
        requiredCapability?: string | null;
        slaHours?: number | null;
        escalateAfterHours?: number | null;
        escalateToType?: ApprovalApproverType | null;
        escalateToUserId?: string | null;
        allowReassignment?: boolean;
        requireCommentOnApprove?: boolean;
      }>;
    },
    meta: RequestAuditMeta,
  ) {
    const wf = await this.getWorkflowById(auth, workflowId);
    if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
      throw ApiError.validation([{ field: 'effectiveTo', message: 'effectiveTo must be >= effectiveFrom' }]);
    }
    this.validateSteps(input.steps, input.minimumApprovalLevels ?? 1);

    return prisma.$transaction(async (tx) => {
      const latest = await tx.approvalWorkflowVersion.findFirst({
        where: { workflowId: wf.id },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true },
      });
      const versionNumber = (latest?.versionNumber ?? 0) + 1;

      const version = await tx.approvalWorkflowVersion.create({
        data: {
          workflowId: wf.id,
          versionNumber,
          status: 'DRAFT',
          minimumApprovalLevels: input.minimumApprovalLevels ?? 1,
          effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
          escalationFallbackType: input.escalationFallbackType ?? null,
          escalationFallbackUserId: input.escalationFallbackUserId ?? null,
          createdBy: auth.userId,
          steps: {
            create: input.steps.map((s) => ({
              stepOrder: s.stepOrder,
              stepName: s.stepName,
              approverType: s.approverType,
              specificUserId: s.specificUserId ?? null,
              requiredCapability: (s.requiredCapability as HrmsCapability | null | undefined) ?? null,
              slaHours: s.slaHours ?? null,
              escalateAfterHours: s.escalateAfterHours ?? null,
              escalateToType: s.escalateToType ?? null,
              escalateToUserId: s.escalateToUserId ?? null,
              allowReassignment: s.allowReassignment ?? true,
              requireCommentOnApprove: s.requireCommentOnApprove ?? false,
            })),
          },
        },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_WORKFLOW_VERSION_CREATED',
          entityType: 'ApprovalWorkflowVersion',
          entityId: version.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { workflowId: wf.id, versionNumber },
        },
        tx,
      );

      return version;
    });
  }

  public async publishWorkflowVersion(
    auth: AdminAuthorizationContext,
    workflowId: string,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    const wf = await this.getWorkflowById(auth, workflowId);
    return prisma.$transaction(async (tx) => {
      const version = await tx.approvalWorkflowVersion.findFirst({
        where: { id: versionId, workflowId: wf.id },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
      if (!version) throw ApiError.notFound('Workflow version not found', 'WORKFLOW_VERSION_NOT_FOUND');
      if (version.status === 'PUBLISHED') return version;
      if (version.steps.length === 0) {
        throw ApiError.badRequest('Cannot publish a workflow version with no steps', 'WORKFLOW_EMPTY_STEPS');
      }

      // Archive previously published versions for the same workflow that overlap without mutating in-flight requests
      await tx.approvalWorkflowVersion.updateMany({
        where: { workflowId: wf.id, status: 'PUBLISHED', id: { not: version.id } },
        data: { status: 'ARCHIVED' },
      });

      const published = await tx.approvalWorkflowVersion.update({
        where: { id: version.id },
        data: {
          status: 'PUBLISHED',
          publishedAt: getTrustedServerNow(),
          publishedBy: auth.userId,
        },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_WORKFLOW_PUBLISHED',
          entityType: 'ApprovalWorkflowVersion',
          entityId: published.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { workflowId: wf.id, versionNumber: published.versionNumber },
        },
        tx,
      );

      return published;
    });
  }

  // ==========================================================================
  // Workflow Resolution & Submission
  // ==========================================================================

  /**
   * Precedence: (branch + department) > (department only) > (branch only) > (org default).
   */
  public async resolveWorkflowVersion(
    organizationId: string,
    requestType: ApprovalRequestType,
    branchId: string | null | undefined,
    departmentId: string | null | undefined,
    asOfDateIso: string,
    explicitWorkflowId: string | null | undefined,
    db: PrismaDbClient = prisma,
  ) {
    const asOfDate = parseIsoDateOnly(asOfDateIso);

    if (explicitWorkflowId) {
      const explicit = await db.approvalWorkflowVersion.findFirst({
        where: {
          workflowId: explicitWorkflowId,
          status: 'PUBLISHED',
          effectiveFrom: { lte: asOfDate },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
          workflow: { organizationId, status: 'ACTIVE' },
        },
        include: { workflow: true, steps: { orderBy: { stepOrder: 'asc' } } },
        orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
      });
      if (explicit && explicit.steps.length > 0) return explicit;
    }

    const candidates = await db.approvalWorkflow.findMany({
      where: {
        organizationId,
        requestType,
        status: 'ACTIVE',
        versions: {
          some: {
            status: 'PUBLISHED',
            effectiveFrom: { lte: asOfDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
          },
        },
      },
      include: {
        versions: {
          where: {
            status: 'PUBLISHED',
            effectiveFrom: { lte: asOfDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
          },
          include: { steps: { orderBy: { stepOrder: 'asc' } } },
          orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
          take: 1,
        },
      },
    });

    const scored = candidates
      .filter((wf) => {
        if (wf.branchId && wf.branchId !== branchId) return false;
        if (wf.departmentId && wf.departmentId !== departmentId) return false;
        return wf.versions.length > 0 && wf.versions[0]!.steps.length > 0;
      })
      .map((wf) => {
        let score: number;
        if (wf.branchId && wf.departmentId) score = 40;
        else if (wf.departmentId) score = 30;
        else if (wf.branchId) score = 20;
        else if (wf.isDefault) score = 10;
        else score = 5;
        return { wf, score };
      })
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (!best) return null;
    return { ...best.wf.versions[0]!, workflow: best.wf };
  }

  public async resolveStepApproverUserId(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      requestType: ApprovalRequestType;
      approverType: ApprovalApproverType;
      specificUserId?: string | null;
      requiredCapability?: HrmsCapability | null;
      requesterUserId: string;
      requesterEmployeeId?: string | null;
      branchId?: string | null;
      departmentId?: string | null;
    },
  ): Promise<string | null> {
    if (params.approverType === 'SPECIFIC_AUTHORIZED_USER') {
      if (!params.specificUserId || params.specificUserId === params.requesterUserId) return null;
      const u = await tx.user.findFirst({
        where: { id: params.specificUserId, organizationId: params.organizationId, isActive: true },
        select: { id: true },
      });
      return u?.id ?? null;
    }

    if (params.approverType === 'REPORTING_MANAGER') {
      if (!params.requesterEmployeeId) return null;
      const emp = await tx.employeeProfile.findFirst({
        where: { id: params.requesterEmployeeId, organizationId: params.organizationId },
        include: {
          reportingManager: { include: { user: { select: { id: true, isActive: true } } } },
        },
      });
      const mgrUser = emp?.reportingManager?.user;
      if (!mgrUser || !mgrUser.isActive || mgrUser.id === params.requesterUserId) return null;
      return mgrUser.id;
    }

    if (params.approverType === 'DEPARTMENT_HEAD') {
      if (!params.branchId || !params.departmentId) return null;
      const dbLink = await tx.departmentBranch.findFirst({
        where: {
          organizationId: params.organizationId,
          branchId: params.branchId,
          departmentId: params.departmentId,
          isActive: true,
        },
        select: { id: true },
      });
      if (!dbLink) return null;
      const head = await tx.departmentHeadAssignment.findFirst({
        where: { organizationId: params.organizationId, departmentBranchId: dbLink.id, effectiveTo: null },
        include: { employeeProfile: { include: { user: { select: { id: true, isActive: true } } } } },
      });
      const headUser = head?.employeeProfile?.user;
      if (!headUser || !headUser.isActive || headUser.id === params.requesterUserId) return null;
      return headUser.id;
    }

    if (params.approverType === 'SUPER_ADMIN') {
      const sa = await tx.user.findFirst({
        where: {
          organizationId: params.organizationId,
          isSuperAdmin: true,
          isActive: true,
          id: { not: params.requesterUserId },
        },
        select: { id: true },
      });
      return sa?.id ?? null;
    }

    // AUTHORIZED_HR or AUTHORIZED_ADMIN
    const cap = params.requiredCapability ?? REQUEST_TYPE_DEFAULT_CAPABILITY[params.requestType];
    const grants = await tx.hrmsPermissionGrant.findMany({
      where: {
        organizationId: params.organizationId,
        capability: cap,
        canRead: true,
        canWrite: true,
        isExplicitDeny: false,
        revokedAt: null,
        userId: { not: params.requesterUserId },
        ...(params.branchId ? { branchId: params.branchId } : {}),
      },
      include: {
        user: { select: { id: true, isActive: true, adminProfile: { select: { id: true } } } },
      },
    });
    for (const g of grants) {
      if (!g.user.isActive) continue;
      if (params.approverType === 'AUTHORIZED_ADMIN' && !g.user.adminProfile) continue;
      return g.user.id;
    }
    return null;
  }

  public async submitForApproval(
    tx: PrismaDbClient,
    input: {
      organizationId: string;
      requestType: ApprovalRequestType;
      entityType: string;
      entityId: string;
      requesterUserId: string;
      requesterEmployeeId?: string | null;
      branchId?: string | null;
      departmentId?: string | null;
      summary: string;
      asOfDateIso?: string;
      explicitWorkflowId?: string | null;
      meta?: RequestAuditMeta;
    },
  ) {
    const asOfDateIso = input.asOfDateIso ?? getTodayIsoDateUtc();
    const now = getTrustedServerNow();

    const version = await this.resolveWorkflowVersion(
      input.organizationId,
      input.requestType,
      input.branchId,
      input.departmentId,
      asOfDateIso,
      input.explicitWorkflowId,
      tx,
    );

    if (!version) {
      throw ApiError.conflict(
        `No published approval workflow is configured for ${input.requestType}. Please configure and publish a workflow first.`,
        'APPROVAL_WORKFLOW_NOT_CONFIGURED',
      );
    }

    const orderedSteps = [...version.steps].sort((a, b) => a.stepOrder - b.stepOrder);
    const resolvedSteps: Array<{
      stepOrder: number;
      stepName: string;
      approverType: ApprovalApproverType;
      assignedUserId: string | null;
      requiredCapability: HrmsCapability | null;
      dueAt: Date | null;
      escalateAt: Date | null;
      escalateToType: ApprovalApproverType | null;
      escalateToUserId: string | null;
      escalated: boolean;
    }> = [];

    for (const s of orderedSteps) {
      let approverId = await this.resolveStepApproverUserId(tx, {
        organizationId: input.organizationId,
        requestType: input.requestType,
        approverType: s.approverType,
        specificUserId: s.specificUserId,
        requiredCapability: s.requiredCapability,
        requesterUserId: input.requesterUserId,
        requesterEmployeeId: input.requesterEmployeeId,
        branchId: input.branchId,
        departmentId: input.departmentId,
      });
      let escalated = false;

      // Never silently auto-approve missing approver: use configured fallback or fail cleanly
      if (!approverId && version.escalationFallbackType) {
        approverId = await this.resolveStepApproverUserId(tx, {
          organizationId: input.organizationId,
          requestType: input.requestType,
          approverType: version.escalationFallbackType,
          specificUserId: version.escalationFallbackUserId,
          requiredCapability: s.requiredCapability,
          requesterUserId: input.requesterUserId,
          requesterEmployeeId: input.requesterEmployeeId,
          branchId: input.branchId,
          departmentId: input.departmentId,
        });
        if (approverId) escalated = true;
      }

      if (!approverId) {
        throw ApiError.conflict(
          `No eligible approver could be resolved for workflow step "${s.stepName}" (${s.approverType}). Configure a valid approver or escalation fallback.`,
          'APPROVAL_APPROVER_MISSING',
        );
      }

      const dueAt = s.slaHours ? new Date(now.getTime() + s.slaHours * 3600_000) : null;
      const escalateAt = s.escalateAfterHours
        ? new Date(now.getTime() + s.escalateAfterHours * 3600_000)
        : null;

      resolvedSteps.push({
        stepOrder: s.stepOrder,
        stepName: s.stepName,
        approverType: s.approverType,
        assignedUserId: approverId,
        requiredCapability: s.requiredCapability,
        dueAt,
        escalateAt,
        escalateToType: s.escalateToType,
        escalateToUserId: s.escalateToUserId,
        escalated,
      });
    }

    const firstStepOrder = orderedSteps[0]!.stepOrder;

    const approvalRequest = await tx.approvalRequest.create({
      data: {
        organizationId: input.organizationId,
        workflowId: version.workflowId,
        workflowVersionId: version.id,
        workflowSnapshot: {
          workflowId: version.workflowId,
          workflowName: version.workflow.workflowName,
          versionId: version.id,
          versionNumber: version.versionNumber,
          minimumApprovalLevels: version.minimumApprovalLevels,
          steps: orderedSteps.map((s) => ({
            stepOrder: s.stepOrder,
            stepName: s.stepName,
            approverType: s.approverType,
            slaHours: s.slaHours,
            escalateAfterHours: s.escalateAfterHours,
          })),
        },
        requestType: input.requestType,
        entityType: input.entityType,
        entityId: input.entityId,
        branchId: input.branchId ?? null,
        departmentId: input.departmentId ?? null,
        requesterUserId: input.requesterUserId,
        requesterEmployeeId: input.requesterEmployeeId ?? null,
        summary: input.summary.slice(0, 1000),
        status: 'IN_REVIEW',
        currentStepOrder: firstStepOrder,
        totalSteps: resolvedSteps.length,
        submittedAt: now,
        steps: {
          create: resolvedSteps.map((rs) => ({
            stepOrder: rs.stepOrder,
            stepName: rs.stepName,
            approverType: rs.approverType,
            assignedUserId: rs.assignedUserId,
            requiredCapability: rs.requiredCapability,
            status: rs.stepOrder === firstStepOrder ? 'IN_REVIEW' : 'PENDING',
            dueAt: rs.dueAt,
            escalateAt: rs.escalateAt,
            escalatedAt: rs.escalated ? now : null,
            escalateToType: rs.escalateToType,
            escalateToUserId: rs.escalateToUserId,
          })),
        },
      },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
    });

    await tx.approvalActionHistory.create({
      data: {
        approvalRequestId: approvalRequest.id,
        stepOrder: firstStepOrder,
        actionType: 'SUBMITTED',
        actorUserId: input.requesterUserId,
        fromStatus: 'DRAFT',
        toStatus: 'IN_REVIEW',
        comment: input.summary.slice(0, 500),
      },
    });

    return approvalRequest;
  }

  // ==========================================================================
  // Authorization check for an approval step action (rechecked on EVERY call)
  // ==========================================================================

  private async assertCanActOnStep(
    tx: PrismaDbClient,
    auth: AdminAuthorizationContext,
    request: {
      organizationId: string;
      requestType: ApprovalRequestType;
      requesterUserId: string;
      branchId: string | null;
    },
    step: {
      assignedUserId: string | null;
      approverType: ApprovalApproverType;
      requiredCapability: HrmsCapability | null;
    },
  ): Promise<void> {
    if (request.organizationId !== auth.organizationId) {
      throw ApiError.notFound('Approval request not found', 'APPROVAL_NOT_FOUND');
    }

    // Strict self-approval prohibition — even Super Admin cannot approve own request
    if (request.requesterUserId === auth.userId) {
      throw ApiError.forbidden('You cannot approve or decide your own request', 'SELF_APPROVAL_FORBIDDEN');
    }

    const cap = step.requiredCapability ?? REQUEST_TYPE_DEFAULT_CAPABILITY[request.requestType];

    // If explicitly assigned to a specific user (manager, dept head, reassigned approver, or specific user)
    if (step.assignedUserId === auth.userId) {
      // For capability-gated approver types, re-verify current grant isn't revoked
      if (step.approverType === 'AUTHORIZED_HR' || step.approverType === 'AUTHORIZED_ADMIN') {
        const hasCap = await hrmsAccessService.hasHrmsCapability(
          auth.userId,
          cap,
          'WRITE',
          request.branchId ?? undefined,
          tx,
        );
        if (!hasCap && !auth.isSuperAdmin) {
          throw ApiError.forbidden(
            'Your approval authorization has been revoked for this branch/capability',
            'APPROVAL_UNAUTHORIZED',
          );
        }
      }
      return;
    }

    // Super Admin can act on escalated / organization approval steps (never self)
    if (auth.isSuperAdmin) {
      return;
    }

    // For pool-based steps (AUTHORIZED_HR / AUTHORIZED_ADMIN) without strict match, reject if assigned to someone else
    throw ApiError.forbidden(
      'You are not the authorized approver for the current workflow step',
      'APPROVAL_UNAUTHORIZED',
    );
  }

  // ==========================================================================
  // Actions: Approve, Reject, Request Changes, Reassign, Escalate, Withdraw
  // ==========================================================================

  public async approve(
    auth: AdminAuthorizationContext,
    approvalRequestId: string,
    comment: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const result = await prisma.$transaction(async (tx) => {
      // Row-lock request for concurrency-safe approval
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "approval_requests"
        WHERE "id" = ${approvalRequestId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw ApiError.notFound('Approval request not found', 'APPROVAL_NOT_FOUND');
      }

      const req = await tx.approvalRequest.findUniqueOrThrow({
        where: { id: approvalRequestId },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });

      if (req.status === 'APPROVED') {
        throw ApiError.conflict('This request has already been approved', 'ALREADY_APPROVED');
      }
      if (req.status !== 'IN_REVIEW' && req.status !== 'SUBMITTED') {
        throw ApiError.conflict(
          `Cannot approve request in status ${req.status}`,
          'INVALID_APPROVAL_TRANSITION',
        );
      }

      const currentStep = req.steps.find((s) => s.stepOrder === req.currentStepOrder);
      if (!currentStep) {
        throw ApiError.conflict('Current workflow step not found', 'WORKFLOW_STEP_MISSING');
      }
      if (currentStep.status === 'APPROVED') {
        throw ApiError.conflict('Current step has already been approved', 'DUPLICATE_APPROVAL');
      }

      await this.assertCanActOnStep(tx, auth, req, currentStep);

      const now = getTrustedServerNow();
      await tx.approvalRequestStep.update({
        where: { id: currentStep.id },
        data: {
          status: 'APPROVED',
          actedByUserId: auth.userId,
          actedAt: now,
          comment: comment ?? null,
        },
      });

      const nextStep = req.steps.find(
        (s) => s.stepOrder > currentStep.stepOrder && s.status === 'PENDING',
      );

      let updatedReq;
      let isFinal = false;

      if (nextStep) {
        await tx.approvalRequestStep.update({
          where: { id: nextStep.id },
          data: { status: 'IN_REVIEW' },
        });
        updatedReq = await tx.approvalRequest.update({
          where: { id: req.id },
          data: {
            currentStepOrder: nextStep.stepOrder,
            status: 'IN_REVIEW',
            rowVersion: { increment: 1 },
          },
          include: { steps: { orderBy: { stepOrder: 'asc' } } },
        });
      } else {
        isFinal = true;
        updatedReq = await tx.approvalRequest.update({
          where: { id: req.id },
          data: {
            status: 'APPROVED',
            completedAt: now,
            rowVersion: { increment: 1 },
          },
          include: { steps: { orderBy: { stepOrder: 'asc' } } },
        });
      }

      await tx.approvalActionHistory.create({
        data: {
          approvalRequestId: req.id,
          stepOrder: currentStep.stepOrder,
          actionType: 'APPROVED',
          actorUserId: auth.userId,
          fromStatus: req.status,
          toStatus: updatedReq.status,
          comment: comment ?? null,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_ACTION_TAKEN',
          entityType: 'ApprovalRequest',
          entityId: req.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            requestType: req.requestType,
            decision: 'APPROVED',
            stepOrder: currentStep.stepOrder,
            isFinal,
          },
        },
        tx,
      );

      if (isFinal) {
        const hook = finalApprovedHooks.get(req.requestType);
        if (hook) {
          await hook(tx, updatedReq, auth, comment, meta);
        }
      }

      return { updatedReq, isFinal, nextApproverUserId: nextStep?.assignedUserId ?? null };
    });

    if (result.nextApproverUserId) {
      await phase10NotificationService.notifyPostCommit({
        organizationId: auth.organizationId,
        recipientUserId: result.nextApproverUserId,
        eventType: 'APPROVAL_PENDING',
        title: `Approval Required: ${result.updatedReq.requestType}`,
        message: result.updatedReq.summary,
        entityType: 'ApprovalRequest',
        entityId: result.updatedReq.id,
      });
    }

    return result.updatedReq;
  }

  public async reject(
    auth: AdminAuthorizationContext,
    approvalRequestId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    if (!reason || reason.trim().length < 3) {
      throw ApiError.validation([{ field: 'reason', message: 'Rejection reason is required' }]);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "approval_requests"
        WHERE "id" = ${approvalRequestId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw ApiError.notFound('Approval request not found', 'APPROVAL_NOT_FOUND');

      const req = await tx.approvalRequest.findUniqueOrThrow({
        where: { id: approvalRequestId },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });

      if (req.status !== 'IN_REVIEW' && req.status !== 'SUBMITTED') {
        throw ApiError.conflict(`Cannot reject request in status ${req.status}`, 'INVALID_APPROVAL_TRANSITION');
      }

      const currentStep = req.steps.find((s) => s.stepOrder === req.currentStepOrder);
      if (!currentStep) throw ApiError.conflict('Current step not found', 'WORKFLOW_STEP_MISSING');

      await this.assertCanActOnStep(tx, auth, req, currentStep);

      const now = getTrustedServerNow();
      await tx.approvalRequestStep.update({
        where: { id: currentStep.id },
        data: { status: 'REJECTED', actedByUserId: auth.userId, actedAt: now, comment: reason },
      });

      const updatedReq = await tx.approvalRequest.update({
        where: { id: req.id },
        data: { status: 'REJECTED', completedAt: now, rowVersion: { increment: 1 } },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });

      await tx.approvalActionHistory.create({
        data: {
          approvalRequestId: req.id,
          stepOrder: currentStep.stepOrder,
          actionType: 'REJECTED',
          actorUserId: auth.userId,
          fromStatus: req.status,
          toStatus: 'REJECTED',
          comment: reason,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_ACTION_TAKEN',
          entityType: 'ApprovalRequest',
          entityId: req.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { requestType: req.requestType, decision: 'REJECTED', stepOrder: currentStep.stepOrder },
        },
        tx,
      );

      const hook = rejectedHooks.get(req.requestType);
      if (hook) {
        await hook(tx, updatedReq, auth, reason, meta);
      }

      return updatedReq;
    });

    await phase10NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: updated.requesterUserId,
      eventType: 'REQUEST_REJECTED',
      title: `Request Rejected: ${updated.requestType}`,
      message: `Your request was rejected. Reason: ${reason}`,
      entityType: updated.entityType,
      entityId: updated.entityId,
    });

    return updated;
  }

  public async requestChanges(
    auth: AdminAuthorizationContext,
    approvalRequestId: string,
    comment: string,
    meta: RequestAuditMeta,
  ) {
    const updated = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "approval_requests"
        WHERE "id" = ${approvalRequestId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw ApiError.notFound('Approval request not found', 'APPROVAL_NOT_FOUND');

      const req = await tx.approvalRequest.findUniqueOrThrow({
        where: { id: approvalRequestId },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
      if (req.status !== 'IN_REVIEW' && req.status !== 'SUBMITTED') {
        throw ApiError.conflict(`Cannot request changes in status ${req.status}`, 'INVALID_APPROVAL_TRANSITION');
      }
      const currentStep = req.steps.find((s) => s.stepOrder === req.currentStepOrder);
      if (!currentStep) throw ApiError.conflict('Current step not found', 'WORKFLOW_STEP_MISSING');
      await this.assertCanActOnStep(tx, auth, req, currentStep);

      const now = getTrustedServerNow();
      await tx.approvalRequestStep.update({
        where: { id: currentStep.id },
        data: { status: 'CHANGES_REQUESTED', actedByUserId: auth.userId, actedAt: now, comment },
      });
      const updatedReq = await tx.approvalRequest.update({
        where: { id: req.id },
        data: { status: 'CHANGES_REQUESTED', rowVersion: { increment: 1 } },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
      await tx.approvalActionHistory.create({
        data: {
          approvalRequestId: req.id,
          stepOrder: currentStep.stepOrder,
          actionType: 'CHANGES_REQUESTED',
          actorUserId: auth.userId,
          fromStatus: req.status,
          toStatus: 'CHANGES_REQUESTED',
          comment,
        },
      });
      const hook = changesRequestedHooks.get(req.requestType);
      if (hook) {
        await hook(tx, updatedReq, auth, comment, meta);
      }
      return updatedReq;
    });
    return updated;
  }

  public async reassign(
    auth: AdminAuthorizationContext,
    approvalRequestId: string,
    targetUserId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const req = await tx.approvalRequest.findFirst({
        where: { id: approvalRequestId, organizationId: auth.organizationId },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
      if (!req) throw ApiError.notFound('Approval request not found', 'APPROVAL_NOT_FOUND');
      if (req.status !== 'IN_REVIEW' && req.status !== 'SUBMITTED') {
        throw ApiError.conflict('Only active approval requests can be reassigned', 'INVALID_APPROVAL_TRANSITION');
      }
      if (targetUserId === req.requesterUserId) {
        throw ApiError.forbidden('Cannot reassign approval to the requester', 'SELF_APPROVAL_FORBIDDEN');
      }
      const targetUser = await tx.user.findFirst({
        where: { id: targetUserId, organizationId: auth.organizationId, isActive: true },
        select: { id: true },
      });
      if (!targetUser) throw ApiError.notFound('Target approver not found or inactive', 'USER_NOT_FOUND');

      const currentStep = req.steps.find((s) => s.stepOrder === req.currentStepOrder);
      if (!currentStep) throw ApiError.conflict('Current step not found', 'WORKFLOW_STEP_MISSING');

      const canManage =
        auth.isSuperAdmin ||
        currentStep.assignedUserId === auth.userId ||
        (await hrmsAccessService.hasHrmsCapability(
          auth.userId,
          'HR_APPROVAL_WORKFLOW_SETTINGS',
          'WRITE',
          req.branchId ?? undefined,
          tx,
        ));
      if (!canManage) {
        throw ApiError.forbidden('You are not authorized to reassign this approval', 'FORBIDDEN');
      }

      const previousApprover = currentStep.assignedUserId;
      await tx.approvalRequestStep.update({
        where: { id: currentStep.id },
        data: { assignedUserId: targetUserId },
      });
      await tx.approvalActionHistory.create({
        data: {
          approvalRequestId: req.id,
          stepOrder: currentStep.stepOrder,
          actionType: 'REASSIGNED',
          actorUserId: auth.userId,
          fromStatus: req.status,
          toStatus: req.status,
          comment: reason,
          metadata: { previousApprover, newApprover: targetUserId },
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_REASSIGNED',
          entityType: 'ApprovalRequest',
          entityId: req.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { previousApprover, newApprover: targetUserId },
        },
        tx,
      );
      return tx.approvalRequest.findUnique({
        where: { id: req.id },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
    });
  }

  public async escalate(
    auth: AdminAuthorizationContext,
    approvalRequestId: string,
    targetUserId: string | undefined,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const req = await tx.approvalRequest.findFirst({
        where: { id: approvalRequestId, organizationId: auth.organizationId },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
      if (!req) throw ApiError.notFound('Approval request not found', 'APPROVAL_NOT_FOUND');
      if (req.status !== 'IN_REVIEW' && req.status !== 'SUBMITTED') {
        throw ApiError.conflict('Only active approval requests can be escalated', 'INVALID_APPROVAL_TRANSITION');
      }
      const currentStep = req.steps.find((s) => s.stepOrder === req.currentStepOrder);
      if (!currentStep) throw ApiError.conflict('Current step not found', 'WORKFLOW_STEP_MISSING');

      let escalatedTo = targetUserId ?? currentStep.escalateToUserId ?? null;
      if (!escalatedTo && currentStep.escalateToType) {
        escalatedTo = await this.resolveStepApproverUserId(tx, {
          organizationId: auth.organizationId,
          requestType: req.requestType,
          approverType: currentStep.escalateToType,
          requiredCapability: currentStep.requiredCapability,
          requesterUserId: req.requesterUserId,
          requesterEmployeeId: req.requesterEmployeeId,
          branchId: req.branchId,
          departmentId: req.departmentId,
        });
      }
      if (!escalatedTo) {
        escalatedTo = await this.resolveStepApproverUserId(tx, {
          organizationId: auth.organizationId,
          requestType: req.requestType,
          approverType: 'SUPER_ADMIN',
          requesterUserId: req.requesterUserId,
        });
      }
      if (!escalatedTo || escalatedTo === req.requesterUserId) {
        throw ApiError.conflict('No eligible escalation authority available', 'ESCALATION_TARGET_MISSING');
      }

      const now = getTrustedServerNow();
      await tx.approvalRequestStep.update({
        where: { id: currentStep.id },
        data: { assignedUserId: escalatedTo, escalatedAt: now },
      });
      await tx.approvalActionHistory.create({
        data: {
          approvalRequestId: req.id,
          stepOrder: currentStep.stepOrder,
          actionType: 'ESCALATED',
          actorUserId: auth.userId,
          fromStatus: req.status,
          toStatus: req.status,
          comment: reason,
          metadata: { escalatedTo },
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPROVAL_ESCALATED',
          entityType: 'ApprovalRequest',
          entityId: req.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { escalatedTo, reason },
        },
        tx,
      );
      return tx.approvalRequest.findUnique({
        where: { id: req.id },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
    });
  }

  public async withdraw(
    tx: PrismaDbClient,
    approvalRequestId: string,
    actorUserId: string,
    reason?: string,
  ): Promise<void> {
    const req = await tx.approvalRequest.findUnique({ where: { id: approvalRequestId } });
    if (!req) return;
    if (req.status === 'APPROVED' || req.status === 'REJECTED' || req.status === 'WITHDRAWN') {
      return;
    }
    await tx.approvalRequest.update({
      where: { id: req.id },
      data: { status: 'WITHDRAWN', completedAt: getTrustedServerNow(), rowVersion: { increment: 1 } },
    });
    await tx.approvalActionHistory.create({
      data: {
        approvalRequestId: req.id,
        stepOrder: req.currentStepOrder,
        actionType: 'WITHDRAWN',
        actorUserId,
        fromStatus: req.status,
        toStatus: 'WITHDRAWN',
        comment: reason ?? 'Withdrawn by requester',
      },
    });
  }

  // ==========================================================================
  // Inbox, Queries & Summary
  // ==========================================================================

  public async getInbox(
    auth: AdminAuthorizationContext,
    query: { requestType?: ApprovalRequestType; status?: string; page: number; limit: number },
  ) {
    const statusFilter = query.status ? (query.status as ApprovalStatus) : 'IN_REVIEW';
    const where: Prisma.ApprovalRequestWhereInput = {
      organizationId: auth.organizationId,
      status: statusFilter,
      ...(query.requestType ? { requestType: query.requestType } : {}),
      ...(auth.isSuperAdmin
        ? {}
        : {
            steps: {
              some: {
                assignedUserId: auth.userId,
                status: 'IN_REVIEW',
              },
            },
          }),
    };

    const [total, items] = await Promise.all([
      prisma.approvalRequest.count({ where }),
      prisma.approvalRequest.findMany({
        where,
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
        orderBy: { submittedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return { total, page: query.page, limit: query.limit, items };
  }

  public async getById(auth: AdminAuthorizationContext, id: string) {
    const req = await prisma.approvalRequest.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
        history: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!req) throw ApiError.notFound('Approval request not found', 'APPROVAL_NOT_FOUND');

    const isParticipant =
      auth.isSuperAdmin ||
      req.requesterUserId === auth.userId ||
      req.steps.some((s) => s.assignedUserId === auth.userId);
    if (!isParticipant) {
      throw ApiError.forbidden('You do not have access to this approval request', 'FORBIDDEN');
    }
    return req;
  }

  public async getHistory(auth: AdminAuthorizationContext, id: string) {
    const req = await this.getById(auth, id);
    return req.history;
  }

  public async getMyRequests(
    auth: AdminAuthorizationContext,
    query: { requestType?: ApprovalRequestType; status?: string; page: number; limit: number },
  ) {
    const where: Prisma.ApprovalRequestWhereInput = {
      organizationId: auth.organizationId,
      requesterUserId: auth.userId,
      ...(query.requestType ? { requestType: query.requestType } : {}),
      ...(query.status ? { status: query.status as ApprovalStatus } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.approvalRequest.count({ where }),
      prisma.approvalRequest.findMany({
        where,
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { total, page: query.page, limit: query.limit, items };
  }

  public async getSummary(auth: AdminAuthorizationContext) {
    const baseWhere: Prisma.ApprovalRequestWhereInput = {
      organizationId: auth.organizationId,
      ...(auth.isSuperAdmin
        ? {}
        : {
            steps: { some: { assignedUserId: auth.userId } },
          }),
    };
    const [pendingReview, approved, rejected, changesRequested] = await Promise.all([
      prisma.approvalRequest.count({ where: { ...baseWhere, status: 'IN_REVIEW' } }),
      prisma.approvalRequest.count({ where: { ...baseWhere, status: 'APPROVED' } }),
      prisma.approvalRequest.count({ where: { ...baseWhere, status: 'REJECTED' } }),
      prisma.approvalRequest.count({ where: { ...baseWhere, status: 'CHANGES_REQUESTED' } }),
    ]);
    return { pendingReview, approved, rejected, changesRequested };
  }
}

export const approvalWorkflowService = new ApprovalWorkflowService();
