import { type Prisma, type ProbationRecommendation, type ProbationStatus } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import {
  addDaysToIsoDate,
  diffDaysBetweenIsoDates,
  formatDateOnly,
  getTodayIsoDateUtc,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { d } from '../payroll/payroll-decimal.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import {
  buildPaginationMeta,
  generateDocumentCode,
  requirePhase13Scope,
  toInputJson,
} from '../phase13/phase13.helpers.js';
import { generateBrandedLetterPdf } from '../phase13/phase13-pdf.service.js';

export class ProbationService {
  public async createProbation(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    input: {
      startDate?: string;
      durationDays?: number;
      reportingManagerId?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId: auth.organizationId },
      include: {
        departmentAssignments: {
          where: { effectiveTo: null },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          take: 1,
        },
      },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const activeBranch = emp.departmentAssignments[0]?.branchId;
    if (!activeBranch) {
      throw ApiError.badRequest(
        'Employee must have an active branch assignment before starting probation',
        'BRANCH_ASSIGNMENT_REQUIRED',
      );
    }
    await requirePhase13Scope(auth, ['HR_PROBATION'], 'WRITE', activeBranch);

    const existingActive = await prisma.employeeProbation.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId,
        status: { in: ['ACTIVE', 'REVIEW_DUE', 'EXTENSION_REQUESTED', 'EXTENDED', 'CONFIRMATION_PENDING'] },
      },
    });
    if (existingActive) {
      throw ApiError.conflict('Employee already has an active probation record', 'PROBATION_ALREADY_ACTIVE');
    }

    const startIso = input.startDate ?? formatDateOnly(emp.joiningDate);
    const durationDays = input.durationDays ?? 90;
    const endIso = addDaysToIsoDate(startIso, durationDays);

    const created = await prisma.employeeProbation.create({
      data: {
        organizationId: auth.organizationId,
        employeeProfileId,
        branchId: activeBranch,
        departmentId: emp.departmentAssignments[0]?.departmentId ?? null,
        reportingManagerId: input.reportingManagerId ?? emp.reportingManagerId,
        joiningDate: emp.joiningDate,
        startDate: parseIsoDateOnly(startIso),
        originalEndDate: parseIsoDateOnly(endIso),
        currentEndDate: parseIsoDateOnly(endIso),
        durationDays,
        status: 'ACTIVE',
        createdBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PROBATION_CREATED',
      entityType: 'EmployeeProbation',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { employeeProfileId, durationDays, endDate: endIso },
    });

    return created;
  }

  public async listProbations(
    auth: AdminAuthorizationContext,
    query: { status?: ProbationStatus; branchId?: string; page: number; limit: number },
    filterMode: 'all' | 'upcoming' | 'overdue' = 'all',
  ) {
    const scope = await requirePhase13Scope(
      auth,
      ['HR_PROBATION', 'HR_CONFIRMATION_APPROVAL'],
      'READ',
      query.branchId,
    );

    const todayIso = getTodayIsoDateUtc();
    const today = parseIsoDateOnly(todayIso);
    const upcomingLimit = parseIsoDateOnly(addDaysToIsoDate(todayIso, 30));

    const where: Prisma.EmployeeProbationWhereInput = {
      organizationId: auth.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(!scope.isOrgWide
        ? { branchId: { in: scope.allowedBranchIds } }
        : query.branchId
          ? { branchId: query.branchId }
          : {}),
      ...(filterMode === 'upcoming'
        ? {
            status: { in: ['ACTIVE', 'EXTENDED', 'REVIEW_DUE', 'CONFIRMATION_PENDING'] },
            currentEndDate: { gte: today, lte: upcomingLimit },
          }
        : {}),
      ...(filterMode === 'overdue'
        ? {
            status: { in: ['ACTIVE', 'EXTENDED', 'REVIEW_DUE', 'CONFIRMATION_PENDING'] },
            currentEndDate: { lt: today },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.employeeProbation.findMany({
        where,
        include: { reviews: true, extensions: true, confirmation: true },
        orderBy: { currentEndDate: 'asc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.employeeProbation.count({ where }),
    ]);

    return { items, pagination: buildPaginationMeta(query.page, query.limit, total) };
  }

  public async getEmployeeProbation(auth: AdminAuthorizationContext, employeeProfileId: string) {
    const record = await prisma.employeeProbation.findFirst({
      where: { organizationId: auth.organizationId, employeeProfileId },
      include: { reviews: true, extensions: true, confirmation: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!record) throw ApiError.notFound('Probation record not found', 'PROBATION_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_PROBATION', 'HR_CONFIRMATION_APPROVAL'], 'READ', record.branchId);
    return record;
  }

  public async getMyProbation(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.employeeProbation.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: {
        extensions: true,
        confirmation: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getProbationHistory(auth: AdminAuthorizationContext, id: string) {
    const prob = await prisma.employeeProbation.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        reviews: { orderBy: { createdAt: 'asc' } },
        extensions: { orderBy: { createdAt: 'asc' } },
        confirmation: true,
      },
    });
    if (!prob) throw ApiError.notFound('Probation record not found', 'PROBATION_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_PROBATION', 'HR_CONFIRMATION_APPROVAL'], 'READ', prob.branchId);
    return prob;
  }

  public async submitReview(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      reviewerRole: 'DEPARTMENT_HEAD' | 'REPORTING_MANAGER' | 'HR';
      reviewDate?: string;
      recommendation: ProbationRecommendation;
      feedback: string;
      rating?: number;
    },
    meta: RequestAuditMeta,
  ) {
    const prob = await prisma.employeeProbation.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!prob) throw ApiError.notFound('Probation record not found', 'PROBATION_NOT_FOUND');
    if (prob.status === 'CONFIRMED' || prob.status === 'NOT_CONFIRMED' || prob.status === 'CANCELLED') {
      throw ApiError.conflict(`Cannot review probation in status ${prob.status}`, 'INVALID_PROBATION_STATUS');
    }

    // Allow HR with capability OR reporting manager
    const emp = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (emp && emp.id === prob.employeeProfileId) {
      throw ApiError.forbidden('Employees cannot review their own probation', 'SELF_REVIEW_DENIED');
    }
    const isManager = Boolean(emp && prob.reportingManagerId === emp.id);
    if (!isManager) {
      await requirePhase13Scope(auth, ['HR_PROBATION', 'HR_CONFIRMATION_APPROVAL'], 'WRITE', prob.branchId);
    }

    const nextStatus: ProbationStatus =
      input.recommendation === 'CONFIRM'
        ? 'CONFIRMATION_PENDING'
        : input.recommendation === 'EXTEND'
          ? 'EXTENSION_REQUESTED'
          : 'REVIEW_DUE';

    const result = await prisma.$transaction(async (tx) => {
      const review = await tx.probationReview.create({
        data: {
          organizationId: auth.organizationId,
          probationId: id,
          reviewerId: auth.userId,
          reviewerRole: input.reviewerRole,
          reviewDate: parseIsoDateOnly(input.reviewDate ?? getTodayIsoDateUtc()),
          recommendation: input.recommendation,
          feedback: input.feedback,
          rating: input.rating !== undefined ? d(input.rating) : null,
        },
      });
      await tx.employeeProbation.update({
        where: { id },
        data: { status: nextStatus, updatedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PROBATION_REVIEWED',
          entityType: 'EmployeeProbation',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { recommendation: input.recommendation },
        },
        tx,
      );
      return review;
    });
    return result;
  }

  public async extendProbation(
    auth: AdminAuthorizationContext,
    id: string,
    input: { newEndDate: string; reason: string },
    meta: RequestAuditMeta,
  ) {
    const prob = await prisma.employeeProbation.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!prob) throw ApiError.notFound('Probation record not found', 'PROBATION_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_PROBATION', 'HR_CONFIRMATION_APPROVAL'], 'WRITE', prob.branchId);

    if (prob.status === 'CONFIRMED' || prob.status === 'NOT_CONFIRMED' || prob.status === 'CANCELLED') {
      throw ApiError.conflict(`Cannot extend probation in status ${prob.status}`, 'INVALID_PROBATION_STATUS');
    }

    const prevIso = formatDateOnly(prob.currentEndDate);
    if (input.newEndDate <= prevIso) {
      throw ApiError.validation([
        { field: 'newEndDate', message: 'newEndDate must be after the current probation end date' },
      ]);
    }
    const extensionDays = diffDaysBetweenIsoDates(prevIso, input.newEndDate);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.probationExtension.create({
        data: {
          organizationId: auth.organizationId,
          probationId: id,
          previousEndDate: prob.currentEndDate,
          newEndDate: parseIsoDateOnly(input.newEndDate),
          extensionDays,
          reason: input.reason,
          approvedBy: auth.userId,
        },
      });
      const u = await tx.employeeProbation.update({
        where: { id },
        data: {
          currentEndDate: parseIsoDateOnly(input.newEndDate),
          extensionCount: { increment: 1 },
          status: 'EXTENDED',
          updatedBy: auth.userId,
        },
        include: { extensions: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PROBATION_EXTENDED',
          entityType: 'EmployeeProbation',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { previousEndDate: prevIso, newEndDate: input.newEndDate, extensionDays },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async confirmEmployee(
    auth: AdminAuthorizationContext,
    id: string,
    input: { confirmationDate?: string; remarks?: string },
    meta: RequestAuditMeta,
  ) {
    const prob = await prisma.employeeProbation.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!prob) throw ApiError.notFound('Probation record not found', 'PROBATION_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_CONFIRMATION_APPROVAL'], 'WRITE', prob.branchId);

    if (prob.status === 'CONFIRMED') {
      throw ApiError.conflict('Employee is already confirmed', 'ALREADY_CONFIRMED');
    }

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: prob.employeeProfileId },
      include: { user: { select: { fullName: true, email: true } } },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    if (!auth.isSuperAdmin && emp.userId === auth.userId) {
      throw ApiError.forbidden('Cannot confirm own probation', 'SELF_APPROVAL_DENIED');
    }

    const confDateIso = input.confirmationDate ?? getTodayIsoDateUtc();
    const letterNumber = generateDocumentCode('CNF');

    const pdf = await generateBrandedLetterPdf({
      organizationName: prob.organization.name,
      documentTitle: 'CONFIRMATION OF EMPLOYMENT',
      referenceNumber: letterNumber,
      issueDate: confDateIso,
      recipientName: emp.user.fullName,
      recipientMeta: [`Employee Code: ${emp.employeeCode}`, `Designation: ${emp.designation}`],
      paragraphs: [
        `Following successful completion of your probationary period, we are pleased to confirm your employment with ${prob.organization.name} effective ${confDateIso}.`,
        input.remarks ?? 'All other terms and conditions of your appointment remain unchanged.',
      ],
      keyValues: [
        { label: 'Employee Code', value: emp.employeeCode },
        { label: 'Designation', value: emp.designation },
        { label: 'Joining Date', value: formatDateOnly(emp.joiningDate) },
        { label: 'Confirmation Date', value: confDateIso },
      ],
    });
    const letterStorageKey = `hrms/probation/confirmations/${auth.organizationId}/${letterNumber}.pdf`;
    await storageService.putObject({ key: letterStorageKey, body: pdf, contentType: 'application/pdf' });

    const result = await prisma.$transaction(async (tx) => {
      const confirmation = await tx.employeeConfirmation.create({
        data: {
          organizationId: auth.organizationId,
          probationId: id,
          employeeProfileId: emp.id,
          confirmationDate: parseIsoDateOnly(confDateIso),
          letterNumber,
          letterStorageKey,
          approvedBy: auth.userId,
          remarks: input.remarks ?? null,
        },
      });
      await tx.employeeProbation.update({
        where: { id },
        data: {
          status: 'CONFIRMED',
          confirmationDate: parseIsoDateOnly(confDateIso),
          decisionRemarks: input.remarks ?? null,
          updatedBy: auth.userId,
        },
      });
      await tx.employeeEmploymentHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          eventType: 'CONFIRMED',
          effectiveDate: parseIsoDateOnly(confDateIso),
          branchId: prob.branchId,
          departmentId: prob.departmentId,
          referenceType: 'EmployeeConfirmation',
          referenceId: confirmation.id,
          summary: `Employment confirmed (${letterNumber})`,
          metadata: toInputJson({ letterNumber }),
          recordedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PROBATION_CONFIRMED',
          entityType: 'EmployeeProbation',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: emp.id, letterNumber, confirmationDate: confDateIso },
        },
        tx,
      );
      return confirmation;
    });
    return result;
  }

  public async markNotConfirmed(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const prob = await prisma.employeeProbation.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!prob) throw ApiError.notFound('Probation record not found', 'PROBATION_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_CONFIRMATION_APPROVAL'], 'WRITE', prob.branchId);
    if (prob.status === 'CONFIRMED') {
      throw ApiError.conflict('Cannot mark an already confirmed employee as not confirmed', 'ALREADY_CONFIRMED');
    }

    // Explicitly does NOT auto-terminate employee — requires authorized HR exit workflow.
    const updated = await prisma.employeeProbation.update({
      where: { id },
      data: { status: 'NOT_CONFIRMED', decisionRemarks: reason, updatedBy: auth.userId },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PROBATION_NOT_CONFIRMED',
      entityType: 'EmployeeProbation',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }
}

export const probationService = new ProbationService();
