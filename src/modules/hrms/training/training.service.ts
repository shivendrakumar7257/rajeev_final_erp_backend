import { type Prisma, type TrainingStatus } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import {
  addDaysToIsoDate,
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
  readStreamToBuffer,
} from '../hrms.constants.js';
import { d } from '../payroll/payroll-decimal.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { generateBrandedLetterPdf } from '../phase13/phase13-pdf.service.js';
import { generatePhase14Code, requirePhase14Scope, toJson } from '../phase14/phase14.helpers.js';

export class TrainingService {
  public async createCategory(
    auth: AdminAuthorizationContext,
    input: { categoryCode: string; categoryName: string; description?: string },
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_TRAINING'], 'WRITE');
    try {
      const cat = await prisma.trainingCategory.create({
        data: {
          organizationId: auth.organizationId,
          categoryCode: input.categoryCode.toUpperCase(),
          categoryName: input.categoryName,
          description: input.description ?? null,
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'TRAINING_CATEGORY_CREATED',
        entityType: 'TrainingCategory',
        entityId: cat.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { categoryCode: cat.categoryCode },
      });
      return cat;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Training category code already exists', 'DUPLICATE_CATEGORY_CODE');
      }
      throw err;
    }
  }

  public async listCategories(auth: AdminAuthorizationContext) {
    await requirePhase14Scope(auth, ['HR_TRAINING', 'HR_TRAINING_CERTIFICATES'], 'READ');
    return prisma.trainingCategory.findMany({
      where: { organizationId: auth.organizationId, isActive: true },
      orderBy: { categoryName: 'asc' },
    });
  }

  public async createProgram(
    auth: AdminAuthorizationContext,
    input: {
      title: string;
      description?: string;
      categoryId: string;
      trainerName: string;
      isExternalTrainer?: boolean;
      startDate: string;
      endDate: string;
      location?: string;
      meetingLink?: string;
      applicableBranchIds?: string[];
      applicableDepartmentIds?: string[];
      maxSeats: number;
      isMandatory?: boolean;
      passingScore?: number;
      certificateValidityDays?: number;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_TRAINING'], 'WRITE');
    if (input.endDate < input.startDate) {
      throw ApiError.validation([{ field: 'endDate', message: 'endDate cannot be before startDate' }]);
    }
    const cat = await prisma.trainingCategory.findFirst({
      where: { id: input.categoryId, organizationId: auth.organizationId },
    });
    if (!cat) throw ApiError.notFound('Training category not found', 'TRAINING_CATEGORY_NOT_FOUND');

    const prog = await prisma.trainingProgram.create({
      data: {
        organizationId: auth.organizationId,
        trainingCode: generatePhase14Code('TRN'),
        title: input.title,
        description: input.description ?? null,
        categoryId: input.categoryId,
        trainerName: input.trainerName,
        isExternalTrainer: Boolean(input.isExternalTrainer),
        startDate: parseIsoDateOnly(input.startDate),
        endDate: parseIsoDateOnly(input.endDate),
        location: input.location ?? null,
        meetingLink: input.meetingLink ?? null,
        applicableBranchIds: toJson(input.applicableBranchIds ?? []),
        applicableDepartmentIds: toJson(input.applicableDepartmentIds ?? []),
        maxSeats: input.maxSeats,
        isMandatory: Boolean(input.isMandatory),
        passingScore: input.passingScore !== undefined ? d(input.passingScore) : null,
        certificateValidityDays: input.certificateValidityDays ?? null,
        status: 'SCHEDULED',
        createdBy: auth.userId,
      },
      include: { category: true },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRAINING_CREATED',
      entityType: 'TrainingProgram',
      entityId: prog.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { trainingCode: prog.trainingCode, maxSeats: prog.maxSeats },
    });
    return prog;
  }

  public async listPrograms(auth: AdminAuthorizationContext, status?: TrainingStatus) {
    await requirePhase14Scope(auth, ['HR_TRAINING', 'HR_TRAINING_CERTIFICATES'], 'READ');
    return prisma.trainingProgram.findMany({
      where: { organizationId: auth.organizationId, ...(status ? { status } : {}) },
      include: { category: true, _count: { select: { enrollments: true, certificates: true } } },
      orderBy: { startDate: 'desc' },
    });
  }

  public async getProgramById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase14Scope(auth, ['HR_TRAINING', 'HR_TRAINING_CERTIFICATES'], 'READ');
    const prog = await prisma.trainingProgram.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        category: true,
        enrollments: { include: { result: true } },
        certificates: true,
        feedbacks: true,
      },
    });
    if (!prog) throw ApiError.notFound('Training program not found', 'TRAINING_NOT_FOUND');
    return prog;
  }

  public async updateProgram(
    auth: AdminAuthorizationContext,
    id: string,
    input: Partial<{
      title: string;
      description: string;
      trainerName: string;
      maxSeats: number;
      status: TrainingStatus;
      location: string;
      meetingLink: string;
    }>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_TRAINING'], 'WRITE');
    const existing = await prisma.trainingProgram.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { _count: { select: { enrollments: true } } },
    });
    if (!existing) throw ApiError.notFound('Training program not found', 'TRAINING_NOT_FOUND');
    if (input.maxSeats !== undefined && input.maxSeats < existing._count.enrollments) {
      throw ApiError.conflict('Cannot reduce maxSeats below current enrollment count', 'SEATS_BELOW_ENROLLED');
    }
    const updated = await prisma.trainingProgram.update({
      where: { id },
      data: { ...input, updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRAINING_UPDATED',
      entityType: 'TrainingProgram',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { trainingCode: existing.trainingCode },
    });
    return updated;
  }

  public async enrollEmployee(
    auth: AdminAuthorizationContext,
    trainingId: string,
    employeeProfileId: string,
    meta: RequestAuditMeta,
    skipCapCheck = false,
  ) {
    if (!skipCapCheck) {
      await requirePhase14Scope(auth, ['HR_TRAINING'], 'WRITE');
    }
    const result = await prisma.$transaction(async (tx) => {
      const prog = await tx.trainingProgram.findFirst({
        where: { id: trainingId, organizationId: auth.organizationId },
      });
      if (!prog) throw ApiError.notFound('Training program not found', 'TRAINING_NOT_FOUND');
      if (prog.status === 'CANCELLED' || prog.status === 'COMPLETED') {
        throw ApiError.conflict(`Cannot enroll into training with status ${prog.status}`, 'TRAINING_NOT_OPEN');
      }

      const existing = await tx.trainingEnrollment.findUnique({
        where: { trainingId_employeeProfileId: { trainingId, employeeProfileId } },
      });
      if (existing) {
        throw ApiError.conflict('Employee is already enrolled in this training', 'DUPLICATE_ENROLLMENT');
      }

      const activeCount = await tx.trainingEnrollment.count({
        where: { trainingId, status: { not: 'CANCELLED' } },
      });
      if (activeCount >= prog.maxSeats) {
        throw ApiError.conflict('Training program has reached maximum seat capacity', 'TRAINING_FULL');
      }

      const enrollment = await tx.trainingEnrollment.create({
        data: {
          organizationId: auth.organizationId,
          trainingId,
          employeeProfileId,
          status: 'ENROLLED',
          enrolledBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'TRAINING_ENROLLED',
          entityType: 'TrainingEnrollment',
          entityId: enrollment.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { trainingId, employeeProfileId },
        },
        tx,
      );
      return enrollment;
    });
    return result;
  }

  public async bulkEnroll(
    auth: AdminAuthorizationContext,
    trainingId: string,
    employeeProfileIds: string[],
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_TRAINING'], 'WRITE');
    const enrolled: string[] = [];
    const skipped: Array<{ employeeProfileId: string; reason: string }> = [];
    for (const empId of Array.from(new Set(employeeProfileIds))) {
      try {
        await this.enrollEmployee(auth, trainingId, empId, meta, true);
        enrolled.push(empId);
      } catch (err) {
        skipped.push({
          employeeProfileId: empId,
          reason: err instanceof Error ? err.message : 'Failed',
        });
      }
    }
    return { enrolledCount: enrolled.length, enrolled, skipped };
  }

  public async recordAttendance(
    auth: AdminAuthorizationContext,
    trainingId: string,
    entries: Array<{ employeeProfileId: string; status: 'PRESENT' | 'ABSENT' | 'EXCUSED'; attendanceDate?: string }>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_TRAINING'], 'WRITE');
    const prog = await prisma.trainingProgram.findFirst({
      where: { id: trainingId, organizationId: auth.organizationId },
    });
    if (!prog) throw ApiError.notFound('Training program not found', 'TRAINING_NOT_FOUND');

    // Note: Training attendance is isolated and does NOT create daily attendance punches.
    const saved = [];
    for (const e of entries) {
      const dateIso = e.attendanceDate ?? getTodayIsoDateUtc();
      const row = await prisma.trainingAttendance.upsert({
        where: {
          trainingId_employeeProfileId_attendanceDate: {
            trainingId,
            employeeProfileId: e.employeeProfileId,
            attendanceDate: parseIsoDateOnly(dateIso),
          },
        },
        update: { status: e.status, recordedBy: auth.userId },
        create: {
          trainingId,
          employeeProfileId: e.employeeProfileId,
          status: e.status,
          attendanceDate: parseIsoDateOnly(dateIso),
          recordedBy: auth.userId,
        },
      });
      saved.push(row);
    }
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRAINING_ATTENDANCE_RECORDED',
      entityType: 'TrainingProgram',
      entityId: trainingId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { count: saved.length },
    });
    return saved;
  }

  public async recordResults(
    auth: AdminAuthorizationContext,
    trainingId: string,
    entries: Array<{ employeeProfileId: string; score?: number; passed: boolean; remarks?: string }>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_TRAINING'], 'WRITE');
    const saved = [];
    for (const e of entries) {
      const enroll = await prisma.trainingEnrollment.findUnique({
        where: { trainingId_employeeProfileId: { trainingId, employeeProfileId: e.employeeProfileId } },
      });
      if (!enroll) continue;
      const res = await prisma.$transaction(async (tx) => {
        const r = await tx.trainingResult.upsert({
          where: { enrollmentId: enroll.id },
          update: {
            score: e.score !== undefined ? d(e.score) : null,
            passed: e.passed,
            remarks: e.remarks ?? null,
            recordedBy: auth.userId,
            recordedAt: new Date(),
          },
          create: {
            enrollmentId: enroll.id,
            trainingId,
            employeeProfileId: e.employeeProfileId,
            score: e.score !== undefined ? d(e.score) : null,
            passed: e.passed,
            remarks: e.remarks ?? null,
            recordedBy: auth.userId,
          },
        });
        await tx.trainingEnrollment.update({
          where: { id: enroll.id },
          data: { status: e.passed ? 'COMPLETED' : 'FAILED' },
        });
        return r;
      });
      saved.push(res);
    }
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRAINING_RESULT_RECORDED',
      entityType: 'TrainingProgram',
      entityId: trainingId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { count: saved.length },
    });
    return saved;
  }

  public async issueCertificates(
    auth: AdminAuthorizationContext,
    trainingId: string,
    employeeProfileIds: string[] | undefined,
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_TRAINING_CERTIFICATES', 'HR_TRAINING'], 'WRITE');
    const prog = await prisma.trainingProgram.findFirst({
      where: { id: trainingId, organizationId: auth.organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!prog) throw ApiError.notFound('Training program not found', 'TRAINING_NOT_FOUND');

    // ONLY verified passed completions can receive certificates!
    const whereResults: Prisma.TrainingResultWhereInput = {
      trainingId,
      passed: true,
      ...(employeeProfileIds && employeeProfileIds.length > 0
        ? { employeeProfileId: { in: employeeProfileIds } }
        : {}),
    };
    const passedResults = await prisma.trainingResult.findMany({ where: whereResults });
    if (passedResults.length === 0) {
      throw ApiError.conflict(
        'No verified passed completions eligible for certificate generation',
        'NO_ELIGIBLE_COMPLETIONS',
      );
    }

    const certs = [];
    const issuedIso = getTodayIsoDateUtc();
    const expiryIso = prog.certificateValidityDays
      ? addDaysToIsoDate(issuedIso, prog.certificateValidityDays)
      : null;

    for (const r of passedResults) {
      const existing = await prisma.trainingCertificate.findUnique({
        where: { trainingId_employeeProfileId: { trainingId, employeeProfileId: r.employeeProfileId } },
      });
      if (existing) {
        certs.push(existing);
        continue;
      }
      const emp = await prisma.employeeProfile.findUnique({
        where: { id: r.employeeProfileId },
        include: { user: { select: { fullName: true } } },
      });
      if (!emp) continue;

      const certNum = generatePhase14Code('CERT');
      const pdf = await generateBrandedLetterPdf({
        organizationName: prog.organization.name,
        documentTitle: 'CERTIFICATE OF COMPLETION',
        referenceNumber: certNum,
        issueDate: issuedIso,
        recipientName: emp.user.fullName,
        recipientMeta: [`Employee Code: ${emp.employeeCode}`],
        paragraphs: [
          `This certifies that ${emp.user.fullName} has successfully completed the training program "${prog.title}" (${prog.trainingCode}) conducted by ${prog.trainerName}.`,
        ],
        keyValues: [
          { label: 'Training Code', value: prog.trainingCode },
          { label: 'Issued Date', value: issuedIso },
          { label: 'Valid Until', value: expiryIso ?? 'No Expiry' },
        ],
      });
      const storageKey = `hrms/training/certs/${auth.organizationId}/${certNum}.pdf`;
      await storageService.putObject({ key: storageKey, body: pdf, contentType: 'application/pdf' });

      const cert = await prisma.trainingCertificate.create({
        data: {
          organizationId: auth.organizationId,
          trainingId,
          employeeProfileId: emp.id,
          certificateNumber: certNum,
          issuedDate: parseIsoDateOnly(issuedIso),
          expiryDate: expiryIso ? parseIsoDateOnly(expiryIso) : null,
          storageKey,
          issuedBy: auth.userId,
        },
      });
      certs.push(cert);
    }

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRAINING_CERTIFICATE_ISSUED',
      entityType: 'TrainingProgram',
      entityId: trainingId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { issuedCount: certs.length },
    });
    return certs;
  }

  public async getCalendar(auth: AdminAuthorizationContext) {
    await requirePhase14Scope(auth, ['HR_TRAINING', 'HR_TRAINING_CERTIFICATES'], 'READ');
    const items = await prisma.trainingProgram.findMany({
      where: { organizationId: auth.organizationId, status: { not: 'CANCELLED' } },
      select: {
        id: true,
        trainingCode: true,
        title: true,
        startDate: true,
        endDate: true,
        location: true,
        status: true,
        maxSeats: true,
        _count: { select: { enrollments: true } },
      },
      orderBy: { startDate: 'asc' },
    });
    return items.map((i) => ({
      ...i,
      startDate: formatDateOnly(i.startDate),
      endDate: formatDateOnly(i.endDate),
      enrolledCount: i._count.enrollments,
    }));
  }

  public async getReports(auth: AdminAuthorizationContext) {
    await requirePhase14Scope(auth, ['HR_TRAINING', 'HR_TRAINING_CERTIFICATES'], 'READ');
    const [programs, enrollments, completed, certs] = await Promise.all([
      prisma.trainingProgram.count({ where: { organizationId: auth.organizationId } }),
      prisma.trainingEnrollment.count({ where: { organizationId: auth.organizationId } }),
      prisma.trainingEnrollment.count({ where: { organizationId: auth.organizationId, status: 'COMPLETED' } }),
      prisma.trainingCertificate.count({ where: { organizationId: auth.organizationId } }),
    ]);
    return {
      totalPrograms: programs,
      totalEnrollments: enrollments,
      completedEnrollments: completed,
      certificatesIssued: certs,
      completionRatePct: enrollments > 0 ? Number(((completed / enrollments) * 100).toFixed(2)) : null,
    };
  }

  // Self-service
  public async getMyTrainings(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const [enrollments, certificates] = await Promise.all([
      prisma.trainingEnrollment.findMany({
        where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
        include: { training: { include: { category: true } }, result: true },
        orderBy: { enrolledAt: 'desc' },
      }),
      prisma.trainingCertificate.findMany({
        where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
        orderBy: { issuedDate: 'desc' },
      }),
    ]);
    return { enrollments, certificates };
  }

  public async selfEnroll(auth: AdminAuthorizationContext, trainingId: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return this.enrollEmployee(auth, trainingId, emp.id, meta, true);
  }

  public async submitFeedback(
    auth: AdminAuthorizationContext,
    trainingId: string,
    rating: number,
    comments: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const enroll = await prisma.trainingEnrollment.findUnique({
      where: { trainingId_employeeProfileId: { trainingId, employeeProfileId: emp.id } },
    });
    if (!enroll) {
      throw ApiError.forbidden('Must be enrolled in training to submit feedback', 'NOT_ENROLLED');
    }
    const fb = await prisma.trainingFeedback.upsert({
      where: { trainingId_employeeProfileId: { trainingId, employeeProfileId: emp.id } },
      update: { rating, comments: comments ?? null, submittedAt: new Date() },
      create: { trainingId, employeeProfileId: emp.id, rating, comments: comments ?? null },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRAINING_FEEDBACK_SUBMITTED',
      entityType: 'TrainingProgram',
      entityId: trainingId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { rating },
    });
    return fb;
  }

  public async downloadMyCertificate(auth: AdminAuthorizationContext, trainingId: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const cert = await prisma.trainingCertificate.findUnique({
      where: { trainingId_employeeProfileId: { trainingId, employeeProfileId: emp.id } },
    });
    if (!cert) throw ApiError.notFound('Certificate not found for this training', 'CERTIFICATE_NOT_FOUND');
    const obj = await storageService.getObjectStream(cert.storageKey);
    const buffer = await readStreamToBuffer(obj.stream);
    return { buffer, mimeType: 'application/pdf', filename: `${cert.certificateNumber}.pdf` };
  }
}

export const trainingService = new TrainingService();
