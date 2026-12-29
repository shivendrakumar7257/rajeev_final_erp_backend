import { type DisciplinaryCaseStatus, type GrievanceStatus, type Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { addDaysToIsoDate, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { generateBrandedLetterPdf } from '../phase13/phase13-pdf.service.js';
import {
  generateNextGrievanceCode,
  generatePhase14Code,
  requirePhase14Scope,
} from '../phase14/phase14.helpers.js';

export class GrievanceService {
  // ---------------------------------------------------------------------------
  // Grievance Confidentiality Guard
  // ---------------------------------------------------------------------------
  private async assertCanAccessGrievanceCase(
    auth: AdminAuthorizationContext,
    grievance: {
      id: string;
      organizationId: string;
      branchId: string;
      isConfidential: boolean;
      accusedUserId: string | null;
      assignedOfficerId: string | null;
    },
    action: 'READ' | 'WRITE',
  ) {
    // CRITICAL: Accused user MUST NEVER access a complaint filed against them through management perms!
    if (grievance.accusedUserId && grievance.accusedUserId === auth.userId) {
      throw ApiError.forbidden(
        'Access denied: conflict of interest on this grievance case',
        'GRIEVANCE_CONFLICT_DENIED',
      );
    }

    if (auth.isSuperAdmin) return;

    if (grievance.isConfidential) {
      await requirePhase14Scope(auth, ['HR_CONFIDENTIAL_GRIEVANCES'], action, grievance.branchId);
      return;
    }
    if (grievance.assignedOfficerId === auth.userId) return;
    await requirePhase14Scope(auth, ['HR_GRIEVANCES', 'HR_CONFIDENTIAL_GRIEVANCES'], action, grievance.branchId);
  }

  // Self-service grievance submission
  public async submitMyGrievance(
    auth: AdminAuthorizationContext,
    input: {
      categoryId?: string;
      subject: string;
      description: string;
      priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
      isConfidential?: boolean;
      accusedUserId?: string;
      incidentDate?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const branchId = emp.departmentAssignments[0]?.branchId;
    if (!branchId) throw ApiError.badRequest('Employee has no active branch assignment', 'BRANCH_REQUIRED');

    let isConfidential = Boolean(input.isConfidential);
    let slaDays = 14;
    if (input.categoryId) {
      const cat = await prisma.grievanceCategory.findFirst({
        where: { id: input.categoryId, organizationId: auth.organizationId },
      });
      if (cat) {
        if (cat.isConfidential) isConfidential = true;
        slaDays = cat.defaultSlaDays;
      }
    }

    const deadlineIso = addDaysToIsoDate(getTodayIsoDateUtc(), slaDays);

    const created = await prisma.$transaction(async (tx) => {
      const complaintNumber = await generateNextGrievanceCode(auth.organizationId, tx);
      const grv = await tx.employeeGrievance.create({
        data: {
          organizationId: auth.organizationId,
          complaintNumber,
          employeeProfileId: emp.id,
          branchId,
          categoryId: input.categoryId ?? null,
          subject: input.subject,
          description: input.description,
          priority: input.priority ?? 'NORMAL',
          isConfidential,
          accusedUserId: input.accusedUserId ?? null,
          incidentDate: input.incidentDate ? parseIsoDateOnly(input.incidentDate) : null,
          resolutionDeadline: parseIsoDateOnly(deadlineIso),
          status: 'SUBMITTED',
          history: {
            create: {
              fromStatus: null,
              toStatus: 'SUBMITTED',
              action: 'SUBMITTED',
              remarks: 'Grievance submitted by employee',
              actorId: auth.userId,
            },
          },
        },
      });
      // Do NOT include confidential complaint content in audit metadata!
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'GRIEVANCE_CREATED',
          entityType: 'EmployeeGrievance',
          entityId: grv.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { complaintNumber, isConfidential },
        },
        tx,
      );
      return grv;
    });
    return created;
  }

  public async listMyGrievances(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.employeeGrievance.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      select: {
        id: true,
        complaintNumber: true,
        subject: true,
        priority: true,
        isConfidential: true,
        status: true,
        resolutionDeadline: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getMyGrievanceById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: {
        // Strictly hide internal HR notes from employee-facing view!
        messages: { where: { isInternal: false }, orderBy: { createdAt: 'asc' } },
        resolution: true,
        attachments: true,
      },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');
    return grv;
  }

  public async addMyGrievanceMessage(
    auth: AdminAuthorizationContext,
    id: string,
    body: string,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');

    const msg = await prisma.grievanceMessage.create({
      data: { grievanceId: id, senderId: auth.userId, isInternal: false, body },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'GRIEVANCE_RESPONDED',
      entityType: 'EmployeeGrievance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { fromEmployee: true },
    });
    return msg;
  }

  public async reopenMyGrievance(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');
    if (grv.status !== 'RESOLVED' && grv.status !== 'CLOSED') {
      throw ApiError.conflict('Only RESOLVED or CLOSED grievances can be reopened', 'INVALID_STATUS');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.employeeGrievance.update({
        where: { id },
        data: { status: 'REOPENED', closedAt: null },
      });
      await tx.grievanceHistory.create({
        data: {
          grievanceId: id,
          fromStatus: grv.status,
          toStatus: 'REOPENED',
          action: 'REOPENED',
          remarks: reason,
          actorId: auth.userId,
        },
      });
      return u;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'GRIEVANCE_REOPENED',
      entityType: 'EmployeeGrievance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return updated;
  }

  // HR Grievance Operations (strict need-to-know)
  public async listGrievances(auth: AdminAuthorizationContext, status?: GrievanceStatus) {
    const canConf = await requirePhase14Scope(auth, ['HR_CONFIDENTIAL_GRIEVANCES'], 'READ')
      .then((s) => s)
      .catch(() => null);
    const canGen = await requirePhase14Scope(auth, ['HR_GRIEVANCES'], 'READ')
      .then((s) => s)
      .catch(() => null);

    if (!canConf && !canGen) {
      throw ApiError.forbidden('Missing required grievance READ permission', 'HRMS_CAPABILITY_DENIED');
    }

    const allowedBranches = new Set([
      ...(canConf?.allowedBranchIds ?? []),
      ...(canGen?.allowedBranchIds ?? []),
    ]);

    const where: Prisma.EmployeeGrievanceWhereInput = {
      organizationId: auth.organizationId,
      ...(status ? { status } : {}),
      // Never show cases where caller is the accused user (preserve rows where accusedUserId IS NULL!)
      OR: [{ accusedUserId: null }, { accusedUserId: { not: auth.userId } }],
      ...(!canConf ? { isConfidential: false } : {}),
      ...(!auth.isSuperAdmin && allowedBranches.size > 0
        ? { branchId: { in: Array.from(allowedBranches) } }
        : {}),
    };
    return prisma.employeeGrievance.findMany({
      where,
      select: {
        id: true,
        complaintNumber: true,
        employeeProfileId: true,
        branchId: true,
        subject: true,
        priority: true,
        isConfidential: true,
        status: true,
        escalationLevel: true,
        assignedOfficerId: true,
        resolutionDeadline: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getGrievanceById(
    auth: AdminAuthorizationContext,
    id: string,
    meta: RequestAuditMeta,
  ) {
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        assignments: { orderBy: { assignedAt: 'desc' } },
        attachments: true,
        messages: { orderBy: { createdAt: 'asc' } },
        history: { orderBy: { createdAt: 'asc' } },
        resolution: true,
      },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');
    await this.assertCanAccessGrievanceCase(auth, grv, 'READ');

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'GRIEVANCE_VIEWED',
      entityType: 'EmployeeGrievance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { isConfidential: grv.isConfidential },
    });
    return grv;
  }

  public async assignOfficer(
    auth: AdminAuthorizationContext,
    id: string,
    officerId: string,
    notes: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');
    await this.assertCanAccessGrievanceCase(auth, grv, 'WRITE');
    if (grv.accusedUserId && grv.accusedUserId === officerId) {
      throw ApiError.conflict(
        'Cannot assign accused user as case officer (conflict of interest)',
        'CONFLICT_OF_INTEREST',
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.grievanceAssignment.create({
        data: { grievanceId: id, officerId, assignedBy: auth.userId, notes: notes ?? null },
      });
      await tx.grievanceHistory.create({
        data: {
          grievanceId: id,
          fromStatus: grv.status,
          toStatus: 'UNDER_REVIEW',
          action: 'ASSIGNED',
          remarks: notes ?? 'Case officer assigned',
          actorId: auth.userId,
        },
      });
      return tx.employeeGrievance.update({
        where: { id },
        data: { assignedOfficerId: officerId, status: 'UNDER_REVIEW' },
      });
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'GRIEVANCE_ASSIGNED',
      entityType: 'EmployeeGrievance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { officerId },
    });
    return updated;
  }

  public async respondGrievance(
    auth: AdminAuthorizationContext,
    id: string,
    input: { body: string; isInternal?: boolean },
    meta: RequestAuditMeta,
  ) {
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');
    await this.assertCanAccessGrievanceCase(auth, grv, 'WRITE');

    const msg = await prisma.grievanceMessage.create({
      data: {
        grievanceId: id,
        senderId: auth.userId,
        isInternal: Boolean(input.isInternal),
        body: input.body,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'GRIEVANCE_RESPONDED',
      entityType: 'EmployeeGrievance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { isInternal: Boolean(input.isInternal) },
    });
    return msg;
  }

  public async escalateGrievance(
    auth: AdminAuthorizationContext,
    id: string,
    remarks: string,
    meta: RequestAuditMeta,
  ) {
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');
    await this.assertCanAccessGrievanceCase(auth, grv, 'WRITE');

    const updated = await prisma.$transaction(async (tx) => {
      await tx.grievanceHistory.create({
        data: {
          grievanceId: id,
          fromStatus: grv.status,
          toStatus: 'INVESTIGATING',
          action: 'ESCALATED',
          remarks,
          actorId: auth.userId,
        },
      });
      return tx.employeeGrievance.update({
        where: { id },
        data: { escalationLevel: { increment: 1 }, status: 'INVESTIGATING' },
      });
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'GRIEVANCE_ESCALATED',
      entityType: 'EmployeeGrievance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { escalationLevel: updated.escalationLevel },
    });
    return updated;
  }

  public async resolveGrievance(
    auth: AdminAuthorizationContext,
    id: string,
    input: { summary: string; outcome: string },
    meta: RequestAuditMeta,
  ) {
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');
    await this.assertCanAccessGrievanceCase(auth, grv, 'WRITE');

    const updated = await prisma.$transaction(async (tx) => {
      await tx.grievanceResolution.upsert({
        where: { grievanceId: id },
        update: { summary: input.summary, outcome: input.outcome, resolvedBy: auth.userId, resolvedAt: new Date() },
        create: { grievanceId: id, summary: input.summary, outcome: input.outcome, resolvedBy: auth.userId },
      });
      await tx.grievanceHistory.create({
        data: {
          grievanceId: id,
          fromStatus: grv.status,
          toStatus: 'RESOLVED',
          action: 'RESOLVED',
          remarks: input.outcome,
          actorId: auth.userId,
        },
      });
      return tx.employeeGrievance.update({
        where: { id },
        data: { status: 'RESOLVED' },
        include: { resolution: true },
      });
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'GRIEVANCE_RESOLVED',
      entityType: 'EmployeeGrievance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return updated;
  }

  public async closeGrievance(
    auth: AdminAuthorizationContext,
    id: string,
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const grv = await prisma.employeeGrievance.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!grv) throw ApiError.notFound('Grievance not found', 'GRIEVANCE_NOT_FOUND');
    await this.assertCanAccessGrievanceCase(auth, grv, 'WRITE');

    const updated = await prisma.$transaction(async (tx) => {
      await tx.grievanceHistory.create({
        data: {
          grievanceId: id,
          fromStatus: grv.status,
          toStatus: 'CLOSED',
          action: 'CLOSED',
          remarks: remarks ?? 'Closed',
          actorId: auth.userId,
        },
      });
      return tx.employeeGrievance.update({
        where: { id },
        data: { status: 'CLOSED', closedAt: new Date() },
      });
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'GRIEVANCE_CLOSED',
      entityType: 'EmployeeGrievance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return updated;
  }

  // ---------------------------------------------------------------------------
  // Disciplinary Cases (NO auto-termination, NO auto-salary-deduction!)
  // ---------------------------------------------------------------------------
  public async createDisciplinaryCase(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      subject: string;
      incidentDate: string;
      description: string;
      severity?: 'MINOR' | 'MODERATE' | 'MAJOR' | 'SEVERE';
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      include: { departmentAssignments: { where: { effectiveTo: null }, orderBy: { isPrimary: 'desc' }, take: 1 } },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    const branchId = emp.departmentAssignments[0]?.branchId;
    if (!branchId) throw ApiError.badRequest('Employee has no active branch', 'BRANCH_REQUIRED');
    await requirePhase14Scope(auth, ['HR_DISCIPLINARY_ACTION'], 'WRITE', branchId);

    const caseNumber = generatePhase14Code('DSC');
    const created = await prisma.disciplinaryCase.create({
      data: {
        organizationId: auth.organizationId,
        caseNumber,
        employeeProfileId: emp.id,
        branchId,
        subject: input.subject,
        incidentDate: parseIsoDateOnly(input.incidentDate),
        description: input.description,
        severity: input.severity ?? 'MINOR',
        status: 'OPEN',
        createdBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DISCIPLINARY_CASE_CREATED',
      entityType: 'DisciplinaryCase',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { caseNumber, severity: created.severity },
    });
    return created;
  }

  public async listDisciplinaryCases(auth: AdminAuthorizationContext, status?: DisciplinaryCaseStatus) {
    const scope = await requirePhase14Scope(auth, ['HR_DISCIPLINARY_ACTION'], 'READ');
    return prisma.disciplinaryCase.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(status ? { status } : {}),
        ...(!scope.isOrgWide ? { branchId: { in: scope.allowedBranchIds } } : {}),
      },
      include: { _count: { select: { notices: true, hearings: true, decisions: true, appeals: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getDisciplinaryCaseById(auth: AdminAuthorizationContext, id: string) {
    const c = await prisma.disciplinaryCase.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        notices: { include: { explanations: true } },
        hearings: true,
        decisions: true,
        appeals: true,
      },
    });
    if (!c) throw ApiError.notFound('Disciplinary case not found', 'CASE_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_DISCIPLINARY_ACTION'], 'READ', c.branchId);
    return c;
  }

  public async issueNotice(
    auth: AdminAuthorizationContext,
    caseId: string,
    input: { noticeType: string; subject: string; body: string; responseDueDate?: string },
    meta: RequestAuditMeta,
  ) {
    const c = await prisma.disciplinaryCase.findFirst({
      where: { id: caseId, organizationId: auth.organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!c) throw ApiError.notFound('Disciplinary case not found', 'CASE_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_DISCIPLINARY_ACTION'], 'WRITE', c.branchId);

    const emp = await prisma.employeeProfile.findUnique({
      where: { id: c.employeeProfileId },
      include: { user: { select: { fullName: true } } },
    });
    const noticeNumber = generatePhase14Code('NTC');
    const pdf = await generateBrandedLetterPdf({
      organizationName: c.organization.name,
      documentTitle: `${input.noticeType.replace('_', ' ')} NOTICE`,
      referenceNumber: noticeNumber,
      issueDate: getTodayIsoDateUtc(),
      recipientName: emp?.user.fullName ?? 'Employee',
      recipientMeta: emp ? [`Employee Code: ${emp.employeeCode}`, `Case: ${c.caseNumber}`] : [],
      paragraphs: [input.subject, input.body],
      keyValues: input.responseDueDate
        ? [{ label: 'Response Due Date', value: input.responseDueDate }]
        : undefined,
    });
    const storageKey = `hrms/disciplinary/${auth.organizationId}/${noticeNumber}.pdf`;
    await storageService.putObject({ key: storageKey, body: pdf, contentType: 'application/pdf' });

    const notice = await prisma.$transaction(async (tx) => {
      const n = await tx.disciplinaryNotice.create({
        data: {
          caseId,
          noticeNumber,
          noticeType: input.noticeType,
          subject: input.subject,
          body: input.body,
          responseDueDate: input.responseDueDate ? parseIsoDateOnly(input.responseDueDate) : null,
          storageKey,
          issuedBy: auth.userId,
        },
      });
      await tx.disciplinaryCase.update({
        where: { id: caseId },
        data: { status: 'NOTICE_ISSUED' },
      });
      return n;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DISCIPLINARY_NOTICE_ISSUED',
      entityType: 'DisciplinaryCase',
      entityId: caseId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { noticeNumber, noticeType: input.noticeType },
    });
    return notice;
  }

  public async recordHearing(
    auth: AdminAuthorizationContext,
    caseId: string,
    input: { scheduledAt: string; location?: string; panelNotes?: string; minutes?: string },
    meta: RequestAuditMeta,
  ) {
    const c = await prisma.disciplinaryCase.findFirst({ where: { id: caseId, organizationId: auth.organizationId } });
    if (!c) throw ApiError.notFound('Disciplinary case not found', 'CASE_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_DISCIPLINARY_ACTION'], 'WRITE', c.branchId);
    const h = await prisma.$transaction(async (tx) => {
      const created = await tx.disciplinaryHearing.create({
        data: {
          caseId,
          scheduledAt: new Date(input.scheduledAt),
          location: input.location ?? null,
          panelNotes: input.panelNotes ?? null,
          minutes: input.minutes ?? null,
          recordedBy: auth.userId,
        },
      });
      await tx.disciplinaryCase.update({ where: { id: caseId }, data: { status: 'HEARING_SCHEDULED' } });
      return created;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DISCIPLINARY_HEARING_RECORDED',
      entityType: 'DisciplinaryCase',
      entityId: caseId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return h;
  }

  public async recordDecision(
    auth: AdminAuthorizationContext,
    caseId: string,
    input: { decisionType: string; summary: string },
    meta: RequestAuditMeta,
  ) {
    const c = await prisma.disciplinaryCase.findFirst({ where: { id: caseId, organizationId: auth.organizationId } });
    if (!c) throw ApiError.notFound('Disciplinary case not found', 'CASE_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_DISCIPLINARY_ACTION'], 'WRITE', c.branchId);
    // Explicitly NEVER auto-terminates employees or deducts salary!
    const dec = await prisma.$transaction(async (tx) => {
      const created = await tx.disciplinaryDecision.create({
        data: { caseId, decisionType: input.decisionType, summary: input.summary, decidedBy: auth.userId },
      });
      await tx.disciplinaryCase.update({ where: { id: caseId }, data: { status: 'DECISION_MADE' } });
      return created;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DISCIPLINARY_DECISION_RECORDED',
      entityType: 'DisciplinaryCase',
      entityId: caseId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { decisionType: input.decisionType },
    });
    return dec;
  }

  public async closeCase(auth: AdminAuthorizationContext, caseId: string, meta: RequestAuditMeta) {
    const c = await prisma.disciplinaryCase.findFirst({ where: { id: caseId, organizationId: auth.organizationId } });
    if (!c) throw ApiError.notFound('Disciplinary case not found', 'CASE_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_DISCIPLINARY_ACTION'], 'WRITE', c.branchId);
    const updated = await prisma.disciplinaryCase.update({
      where: { id: caseId },
      data: { status: 'CLOSED', closedAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DISCIPLINARY_CASE_CLOSED',
      entityType: 'DisciplinaryCase',
      entityId: caseId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return updated;
  }

  // Self-service disciplinary notices & appeals
  public async getMyDisciplinaryNotices(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.disciplinaryNotice.findMany({
      where: { case: { organizationId: auth.organizationId, employeeProfileId: emp.id } },
      include: {
        case: { select: { id: true, caseNumber: true, subject: true, status: true } },
        explanations: { where: { employeeProfileId: emp.id } },
      },
      orderBy: { issuedAt: 'desc' },
    });
  }

  public async respondToNotice(
    auth: AdminAuthorizationContext,
    noticeId: string,
    responseText: string,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const notice = await prisma.disciplinaryNotice.findFirst({
      where: { id: noticeId, case: { organizationId: auth.organizationId, employeeProfileId: emp.id } },
    });
    if (!notice) throw ApiError.notFound('Disciplinary notice not found', 'NOTICE_NOT_FOUND');
    const exp = await prisma.$transaction(async (tx) => {
      const created = await tx.employeeExplanation.create({
        data: { noticeId, employeeProfileId: emp.id, responseText },
      });
      await tx.disciplinaryCase.update({
        where: { id: notice.caseId },
        data: { status: 'EXPLANATION_RECEIVED' },
      });
      return created;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DISCIPLINARY_EXPLANATION_SUBMITTED',
      entityType: 'DisciplinaryNotice',
      entityId: noticeId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return exp;
  }

  public async appealCase(
    auth: AdminAuthorizationContext,
    caseId: string,
    appealReason: string,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const c = await prisma.disciplinaryCase.findFirst({
      where: { id: caseId, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!c) throw ApiError.notFound('Disciplinary case not found', 'CASE_NOT_FOUND');
    const appeal = await prisma.$transaction(async (tx) => {
      const created = await tx.disciplinaryAppeal.create({
        data: { caseId, employeeProfileId: emp.id, appealReason, status: 'SUBMITTED' },
      });
      await tx.disciplinaryCase.update({ where: { id: caseId }, data: { status: 'APPEALED' } });
      return created;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DISCIPLINARY_APPEAL_SUBMITTED',
      entityType: 'DisciplinaryCase',
      entityId: caseId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return appeal;
  }
}

export const grievanceService = new GrievanceService();
