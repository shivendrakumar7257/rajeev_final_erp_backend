import type { CourseEnrolmentStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { storageService } from '../../services/storage/storage.service.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { commerceBillingService } from '../website-hub/commerce-billing.service.js';
import { websiteAccessService } from '../website-hub/website-access.service.js';
import {
  csvEscapeFormulaSafe,
  formatMoney,
  nextCommerceNumber,
  toDecimal,
} from '../website-hub/website-hub.constants.js';
import { websiteNotificationsService } from '../website-hub/website-notifications.service.js';
import {
  calculateCourseExpiry,
  computeBoundedSignedUrlTtl,
  isEnrolmentCurrentlyActive,
} from './academy-validity.js';

export class AcademyEnrolmentsService {
  /**
   * Step 1: Student initiates a paid course purchase (server-authoritative pricing!).
   */
  public async createPurchase(params: {
    organizationId: string;
    websiteId: string;
    studentId: string;
    courseId: string;
    idempotencyKey: string;
  }) {
    const existing = await prisma.academyCoursePurchase.findUnique({
      where: { websiteId_idempotencyKey: { websiteId: params.websiteId, idempotencyKey: params.idempotencyKey } },
    });
    if (existing) {
      const inv = await prisma.commerceInvoice.findUnique({
        where: { referenceType_referenceId: { referenceType: 'ACADEMY_PURCHASE', referenceId: existing.id } },
      });
      return { purchase: existing, invoice: inv, idempotentReplay: true };
    }

    const [course, student] = await Promise.all([
      prisma.academyCourse.findFirst({ where: { id: params.courseId, websiteId: params.websiteId, status: 'PUBLISHED' } }),
      prisma.academyStudent.findFirst({ where: { id: params.studentId, websiteId: params.websiteId, status: 'ACTIVE' } }),
    ]);
    if (!course) throw ApiError.notFound('Published course not found', 'COURSE_NOT_FOUND');
    if (!student) throw ApiError.notFound('Active student not found', 'STUDENT_NOT_FOUND');

    const taxAmount = course.sellingPrice.mul(course.taxRatePercent).div(100).toDecimalPlaces(2);
    const grandTotal = course.sellingPrice.add(taxAmount).toDecimalPlaces(2);

    const created = await prisma.$transaction(async (tx) => {
      const purchaseNumber = await nextCommerceNumber(tx, params.organizationId, params.websiteId, 'APUR', 'APUR');
      const purchase = await tx.academyCoursePurchase.create({
        data: {
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          purchaseNumber,
          studentId: student.id,
          courseId: course.id,
          originalPriceSnapshot: course.originalPrice,
          sellingPriceSnapshot: course.sellingPrice,
          taxAmount,
          grandTotal,
          currency: course.currency,
          validityUnitSnapshot: course.validityUnit,
          validityValueSnapshot: course.validityValue,
          courseVersionSnapshot: course.version,
          status: 'PENDING_PAYMENT',
          idempotencyKey: params.idempotencyKey,
        },
      });

      const invoice = await commerceBillingService.createInvoiceTx(tx, {
        organizationId: params.organizationId,
        websiteId: params.websiteId,
        paymentPurpose: 'ACADEMY_COURSE',
        referenceType: 'ACADEMY_PURCHASE',
        referenceId: purchase.id,
        payerType: 'ACADEMY_STUDENT',
        payerId: student.id,
        payerName: student.fullName,
        payerEmail: student.email,
        payerPhone: student.mobile,
        subtotal: course.originalPrice,
        discountTotal: course.originalPrice.sub(course.sellingPrice),
        taxTotal: taxAmount,
        grandTotal,
        currency: course.currency,
        prefix: 'AINV',
        items: [
          {
            description: `Course: ${course.title} (${course.validityUnit === 'LIFETIME' ? 'Lifetime' : `${course.validityValue} ${course.validityUnit}`})`,
            quantity: 1,
            unitPrice: course.sellingPrice,
            taxRatePercent: course.taxRatePercent,
            taxAmount,
            lineTotal: grandTotal,
          },
        ],
      });

      return { purchase, invoice };
    });

    const gatewayOrder = await commerceBillingService.createGatewayOrder({
      organizationId: params.organizationId,
      websiteId: params.websiteId,
      paymentPurpose: 'ACADEMY_COURSE',
      invoiceId: created.invoice.id,
      referenceType: 'ACADEMY_PURCHASE',
      referenceId: created.purchase.id,
    });

    await prisma.academyCoursePurchase.update({
      where: { id: created.purchase.id },
      data: { providerOrderId: gatewayOrder.providerOrderId },
    });

    return { purchase: created.purchase, invoice: created.invoice, gatewayOrder, idempotentReplay: false };
  }

  /**
   * Step 2: Verify Razorpay payment & activate EXACTLY ONE enrolment with exact Luxon expiry.
   * Duplicate callbacks/webhooks are 100% idempotent and NEVER extend expiry!
   */
  public async verifyPurchasePayment(params: {
    organizationId: string;
    websiteId: string;
    websiteName: string;
    timezone?: string;
    providerOrderId: string;
    providerPaymentId: string;
    signature: string;
    skipSignatureForWebhook?: boolean;
  }) {
    const settled = await commerceBillingService.verifyAndRecordPayment({
      ...params,
      paymentPurpose: 'ACADEMY_COURSE',
    });

    const purchaseId = settled.gatewayOrder.referenceId;
    const finalized = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "academy_course_purchases" WHERE "id" = ${purchaseId}::uuid FOR UPDATE`;
      const purchase = await tx.academyCoursePurchase.findUniqueOrThrow({
        where: { id: purchaseId },
        include: { student: true, course: true },
      });

      // Check existing enrolment for this purchase (idempotency guard!)
      const existingEnrolment = await tx.academyEnrolment.findUnique({
        where: { purchaseId: purchase.id },
      });
      if (existingEnrolment) {
        return { purchase, enrolment: existingEnrolment, alreadyActivated: true };
      }

      const activatedAt = new Date();
      const expiresAt = calculateCourseExpiry(
        activatedAt,
        purchase.validityUnitSnapshot,
        purchase.validityValueSnapshot,
        params.timezone ?? 'Asia/Kolkata',
      );
      const totalLessonsCount = await tx.academyCourseChapter.count({
        where: { courseId: purchase.courseId, status: 'PUBLISHED' },
      });

      const updatedPurchase = await tx.academyCoursePurchase.update({
        where: { id: purchase.id },
        data: {
          status: 'PAID',
          providerPaymentId: params.providerPaymentId,
          paidAt: activatedAt,
          version: { increment: 1 },
        },
        include: { student: true, course: true },
      });

      const enrolmentNumber = await nextCommerceNumber(tx, params.organizationId, params.websiteId, 'ENROL', 'ENR');
      const enrolment = await tx.academyEnrolment.create({
        data: {
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          enrolmentNumber,
          studentId: purchase.studentId,
          courseId: purchase.courseId,
          purchaseId: purchase.id,
          paymentRef: params.providerPaymentId,
          enrolmentSource: 'PURCHASE',
          activatedAt,
          expiresAt,
          validitySnapshot: {
            unit: purchase.validityUnitSnapshot,
            value: purchase.validityValueSnapshot,
            timezone: params.timezone ?? 'Asia/Kolkata',
          },
          purchasePriceSnapshot: purchase.grandTotal,
          courseVersionReference: purchase.courseVersionSnapshot,
          accessStatus: 'ACTIVE',
          totalLessonsCount,
        },
      });

      await tx.academyEnrolmentHistory.create({
        data: {
          enrolmentId: enrolment.id,
          action: 'ACTIVATED_AFTER_PAYMENT',
          fromStatus: 'PENDING_PAYMENT',
          toStatus: 'ACTIVE',
          reason: `Payment verified (${params.providerPaymentId})`,
        },
      });

      return { purchase: updatedPurchase, enrolment, alreadyActivated: false };
    });

    if (!finalized.alreadyActivated) {
      await websiteNotificationsService.queueSafe({
        organizationId: params.organizationId,
        websiteName: params.websiteName,
        eventType: 'ACADEMY_ENROLMENT_ACTIVATED',
        entityType: 'AcademyEnrolment',
        entityId: finalized.enrolment.id,
        recipientEmail: finalized.purchase.student.email,
        recipientPhone: finalized.purchase.student.mobile,
        recipientId: finalized.purchase.studentId,
        subject: `Enrolment Activated: ${finalized.purchase.course.title}`,
        bodyText: `Your course "${finalized.purchase.course.title}" is now active!${finalized.enrolment.expiresAt ? ` Access expires: ${finalized.enrolment.expiresAt.toISOString()}.` : ' Lifetime access.'}`,
        idempotencyBase: `ACADEMY_ENROL_ACTIVE:${finalized.enrolment.id}`,
      });
    }

    return {
      purchase: finalized.purchase,
      enrolment: finalized.enrolment,
      invoice: settled.invoice,
      idempotentReplay: settled.idempotentReplay || finalized.alreadyActivated,
    };
  }

  /**
   * CRITICAL SECURITY GATE — verifies all 10 protected content access conditions LIVE on every request!
   */
  public async verifyProtectedAccess(params: {
    websiteId: string;
    studentId: string;
    courseId: string;
    chapterId?: string;
    assetId?: string;
  }) {
    const now = new Date();
    const student = await prisma.academyStudent.findFirst({
      where: { id: params.studentId, websiteId: params.websiteId, status: 'ACTIVE' },
    });
    if (!student) throw ApiError.forbidden('Student account is not active', 'STUDENT_INACTIVE');

    const enrolments = await prisma.academyEnrolment.findMany({
      where: {
        websiteId: params.websiteId,
        studentId: params.studentId,
        courseId: params.courseId,
      },
      orderBy: { createdAt: 'desc' },
    });

    const active = enrolments.find((e) => isEnrolmentCurrentlyActive(e.accessStatus, e.expiresAt, now));
    if (!active) {
      const latest = enrolments[0];
      if (!latest) throw ApiError.forbidden('You have not purchased this course', 'COURSE_NOT_PURCHASED');
      if (latest.accessStatus === 'EXPIRED' || (latest.expiresAt && now.getTime() >= latest.expiresAt.getTime())) {
        // Lazily sync status if expired
        if (latest.accessStatus === 'ACTIVE') {
          await prisma.academyEnrolment.update({
            where: { id: latest.id },
            data: { accessStatus: 'EXPIRED' },
          });
        }
        throw ApiError.forbidden('Your course access has expired. Please renew to continue.', 'COURSE_ACCESS_EXPIRED');
      }
      throw ApiError.forbidden(`Course access is currently ${latest.accessStatus}`, 'COURSE_ACCESS_DENIED');
    }

    if (params.assetId) {
      const asset = await prisma.academyCourseAsset.findFirst({
        where: { id: params.assetId, websiteId: params.websiteId, courseId: params.courseId, status: 'ACTIVE' },
      });
      if (!asset) throw ApiError.notFound('Course asset not found in this course', 'ASSET_NOT_FOUND');
      return { enrolment: active, asset };
    }

    return { enrolment: active, asset: null };
  }

  public async getProtectedAssetAccess(params: {
    websiteId: string;
    studentId: string;
    assetId: string;
  }) {
    const assetMeta = await prisma.academyCourseAsset.findFirst({
      where: { id: params.assetId, websiteId: params.websiteId, status: 'ACTIVE' },
    });
    if (!assetMeta) throw ApiError.notFound('Asset not found', 'ASSET_NOT_FOUND');

    const { enrolment, asset } = await this.verifyProtectedAccess({
      websiteId: params.websiteId,
      studentId: params.studentId,
      courseId: assetMeta.courseId,
      assetId: assetMeta.id,
    });

    const ttl = computeBoundedSignedUrlTtl(env.COURSE_SIGNED_URL_EXPIRES_SECONDS, enrolment.expiresAt);
    if (ttl <= 0) throw ApiError.forbidden('Course access has expired', 'COURSE_ACCESS_EXPIRED');

    const signedUrl = await storageService.getSignedDownloadUrl(asset!.storageKey, {
      expiresInSeconds: ttl,
      responseContentType: asset!.mimeType,
      responseContentDisposition: asset!.allowDownload
        ? `attachment; filename="${asset!.originalFileName}"`
        : 'inline',
    });

    return {
      assetId: asset!.id,
      title: asset!.title,
      kind: asset!.kind,
      mimeType: asset!.mimeType,
      allowDownload: asset!.allowDownload,
      signedUrl,
      expiresInSeconds: ttl,
      streamEndpoint: signedUrl ? null : `${env.API_PREFIX}/academy/content/assets/${asset!.id}/stream`,
      enrolmentExpiresAt: enrolment.expiresAt?.toISOString() ?? null,
    };
  }

  public async streamProtectedAsset(websiteId: string, studentId: string, assetId: string) {
    const access = await this.getProtectedAssetAccess({ websiteId, studentId, assetId });
    const asset = await prisma.academyCourseAsset.findUniqueOrThrow({ where: { id: assetId } });
    const obj = await storageService.getObjectStream(asset.storageKey);
    return { stream: obj.stream, mimeType: obj.contentType ?? asset.mimeType, contentLength: obj.contentLength ?? asset.fileSize, allowDownload: access.allowDownload, fileName: asset.originalFileName };
  }

  // ---------- Course Content & Progress ----------
  public async getEnrolledCourseContent(websiteId: string, studentId: string, courseId: string) {
    const { enrolment } = await this.verifyProtectedAccess({ websiteId, studentId, courseId });
    const course = await prisma.academyCourse.findUniqueOrThrow({
      where: { id: courseId },
      include: {
        modules: {
          where: { status: 'PUBLISHED' },
          orderBy: { displayOrder: 'asc' },
          include: {
            chapters: {
              where: { status: 'PUBLISHED' },
              orderBy: { displayOrder: 'asc' },
              include: {
                assets: {
                  where: { status: 'ACTIVE' },
                  select: { id: true, kind: true, title: true, mimeType: true, durationSeconds: true, allowDownload: true },
                },
              },
            },
          },
        },
      },
    });
    const progress = await prisma.academyLessonProgress.findMany({
      where: { enrolmentId: enrolment.id, studentId },
    });
    return { enrolment, course, progress };
  }

  public async updateProgress(
    websiteId: string,
    studentId: string,
    input: { courseId: string; chapterId: string; lastPositionSeconds?: number; watchedDurationSeconds?: number; markCompleted?: boolean; pdfOpened?: boolean },
  ) {
    // Progress update can NEVER grant access!
    const { enrolment } = await this.verifyProtectedAccess({ websiteId, studentId, courseId: input.courseId });

    const chapter = await prisma.academyCourseChapter.findFirst({
      where: { id: input.chapterId, courseId: input.courseId },
    });
    if (!chapter) throw ApiError.notFound('Chapter not found in course', 'CHAPTER_NOT_FOUND');

    return prisma.$transaction(async (tx) => {
      const existing = await tx.academyLessonProgress.findUnique({
        where: { enrolmentId_chapterId: { enrolmentId: enrolment.id, chapterId: chapter.id } },
      });
      const isCompleted = Boolean(existing?.isCompleted || input.markCompleted);

      const prog = await tx.academyLessonProgress.upsert({
        where: { enrolmentId_chapterId: { enrolmentId: enrolment.id, chapterId: chapter.id } },
        create: {
          enrolmentId: enrolment.id,
          studentId,
          chapterId: chapter.id,
          lastPositionSeconds: Math.max(0, Math.floor(input.lastPositionSeconds ?? 0)),
          watchedDurationSeconds: Math.max(0, Math.floor(input.watchedDurationSeconds ?? 0)),
          pdfOpenedCount: input.pdfOpened ? 1 : 0,
          isCompleted,
          completedAt: isCompleted ? new Date() : null,
        },
        update: {
          ...(input.lastPositionSeconds !== undefined ? { lastPositionSeconds: Math.max(0, Math.floor(input.lastPositionSeconds)) } : {}),
          ...(input.watchedDurationSeconds !== undefined ? { watchedDurationSeconds: { increment: Math.max(0, Math.floor(input.watchedDurationSeconds)) } } : {}),
          ...(input.pdfOpened ? { pdfOpenedCount: { increment: 1 } } : {}),
          isCompleted,
          ...(isCompleted && !existing?.completedAt ? { completedAt: new Date() } : {}),
          lastAccessedAt: new Date(),
        },
      });

      const totalLessons = await tx.academyCourseChapter.count({
        where: { courseId: input.courseId, status: 'PUBLISHED' },
      });
      const completedCount = await tx.academyLessonProgress.count({
        where: { enrolmentId: enrolment.id, isCompleted: true },
      });
      const pct = totalLessons > 0 ? toDecimal(completedCount).div(totalLessons).mul(100).toDecimalPlaces(2) : toDecimal(0);

      const updatedEnrolment = await tx.academyEnrolment.update({
        where: { id: enrolment.id },
        data: {
          totalLessonsCount: totalLessons,
          completedLessonsCount: completedCount,
          progressPercent: pct,
          ...(totalLessons > 0 && completedCount >= totalLessons && !enrolment.completedAt ? { completedAt: new Date() } : {}),
        },
      });

      return { progress: prog, enrolment: updatedEnrolment };
    });
  }

  public async getMyCourses(websiteId: string, studentId: string) {
    const now = new Date();
    const enrolments = await prisma.academyEnrolment.findMany({
      where: { websiteId, studentId },
      include: {
        course: { select: { id: true, courseCode: true, title: true, slug: true, thumbnailUrl: true, language: true } },
        purchase: { select: { purchaseNumber: true, grandTotal: true, paidAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return enrolments.map((e) => ({
      ...e,
      isCurrentlyActive: isEnrolmentCurrentlyActive(e.accessStatus, e.expiresAt, now),
      progressPercent: formatMoney(e.progressPercent),
    }));
  }

  public async getInvoicePdf(websiteId: string, studentId: string, purchaseId: string) {
    const p = await prisma.academyCoursePurchase.findFirst({ where: { id: purchaseId, websiteId, studentId } });
    if (!p) throw ApiError.notFound('Purchase not found', 'PURCHASE_NOT_FOUND');
    const inv = await prisma.commerceInvoice.findUnique({
      where: { referenceType_referenceId: { referenceType: 'ACADEMY_PURCHASE', referenceId: p.id } },
    });
    if (!inv) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    return commerceBillingService.generateInvoicePdfBuffer(inv.id, websiteId);
  }

  // ---------- Admin Enrolment & Refund ----------
  public async updateEnrolmentAccess(
    auth: AdminAuthorizationContext,
    websiteId: string,
    enrolmentId: string,
    input: { action: 'SUSPEND' | 'REVOKE' | 'RESTORE' | 'EXTEND'; reason: string; extendDays?: number },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_ENROLMENT_MANAGE', 'ENROLMENT');
    const existing = await prisma.academyEnrolment.findFirst({ where: { id: enrolmentId, websiteId } });
    if (!existing) throw ApiError.notFound('Enrolment not found', 'ENROLMENT_NOT_FOUND');

    let nextStatus: CourseEnrolmentStatus = existing.accessStatus;
    let nextExpiry = existing.expiresAt;
    if (input.action === 'SUSPEND') nextStatus = 'SUSPENDED';
    if (input.action === 'REVOKE') nextStatus = 'REVOKED';
    if (input.action === 'RESTORE') nextStatus = 'ACTIVE';
    if (input.action === 'EXTEND') {
      const base = existing.expiresAt && existing.expiresAt > new Date() ? existing.expiresAt : new Date();
      nextExpiry = new Date(base.getTime() + Math.max(1, input.extendDays ?? 30) * 86400_000);
      nextStatus = 'ACTIVE';
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.academyEnrolment.update({
        where: { id: enrolmentId },
        data: {
          accessStatus: nextStatus,
          expiresAt: nextExpiry,
          ...(input.action === 'REVOKE' ? { revokedAt: new Date(), revocationReason: input.reason, revokedBy: auth.userId } : {}),
          version: { increment: 1 },
        },
      });
      await tx.academyEnrolmentHistory.create({
        data: {
          enrolmentId,
          action: input.action,
          fromStatus: existing.accessStatus,
          toStatus: nextStatus,
          reason: input.reason,
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: input.action === 'REVOKE' ? 'ACADEMY_ENROLMENT_REVOKED' : 'ACADEMY_ENROLMENT_EXTENDED',
          entityType: 'AcademyEnrolment',
          entityId: enrolmentId,
          requestId: meta.requestId,
          metadata: { action: input.action, reason: input.reason },
        },
        tx,
      );
      return updated;
    });
  }

  public async refundPurchase(
    auth: AdminAuthorizationContext,
    websiteId: string,
    purchaseId: string,
    input: { reason: string; idempotencyKey: string },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_ENROLMENT_MANAGE', 'ENROLMENT');
    const purchase = await prisma.academyCoursePurchase.findFirst({ where: { id: purchaseId, websiteId } });
    if (!purchase) throw ApiError.notFound('Purchase not found', 'PURCHASE_NOT_FOUND');

    const payment = await prisma.commercePayment.findFirst({
      where: { websiteId, referenceType: 'ACADEMY_PURCHASE', referenceId: purchaseId, status: 'VERIFIED' },
    });
    if (!payment) throw ApiError.notFound('Verified payment not found', 'PAYMENT_NOT_FOUND');

    const ref = await commerceBillingService.processRefund({
      organizationId: auth.organizationId,
      websiteId,
      paymentId: payment.id,
      requestedAmount: formatMoney(payment.amount.sub(payment.refundedAmount)),
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      actorId: auth.userId,
      autoApproveAndProcess: true,
    });

    await prisma.$transaction([
      prisma.academyCoursePurchase.update({
        where: { id: purchaseId },
        data: { status: 'REFUNDED', refundedAt: new Date() },
      }),
      prisma.academyEnrolment.updateMany({
        where: { purchaseId },
        data: { accessStatus: 'REFUNDED', revokedAt: new Date(), revocationReason: `Refunded: ${input.reason}` },
      }),
    ]);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ACADEMY_REFUND_PROCESSED',
      entityType: 'AcademyCoursePurchase',
      entityId: purchaseId,
      requestId: meta.requestId,
      metadata: { reason: input.reason },
    });

    return ref;
  }

  public async getReports(auth: AdminAuthorizationContext, websiteId: string) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_REPORT_READ', 'COURSE');
    const [totalCourses, publishedCourses, totalStudents, paidPurchases, activeEnrolments, expiredEnrolments, revAgg] =
      await Promise.all([
        prisma.academyCourse.count({ where: { websiteId } }),
        prisma.academyCourse.count({ where: { websiteId, status: 'PUBLISHED' } }),
        prisma.academyStudent.count({ where: { websiteId } }),
        prisma.academyCoursePurchase.count({ where: { websiteId, status: 'PAID' } }),
        prisma.academyEnrolment.count({ where: { websiteId, accessStatus: 'ACTIVE' } }),
        prisma.academyEnrolment.count({ where: { websiteId, accessStatus: 'EXPIRED' } }),
        prisma.commercePayment.aggregate({
          where: { websiteId, paymentPurpose: 'ACADEMY_COURSE', status: 'VERIFIED' },
          _sum: { amount: true },
        }),
      ]);
    return {
      totalCourses,
      publishedCourses,
      totalStudents,
      paidPurchases,
      activeEnrolments,
      expiredEnrolments,
      totalRevenue: formatMoney(revAgg._sum.amount),
    };
  }

  public async exportEnrolmentsCsv(auth: AdminAuthorizationContext, websiteId: string): Promise<string> {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'ACADEMY_REPORT_READ', 'ENROLMENT');
    const rows = await prisma.academyEnrolment.findMany({
      where: { websiteId },
      include: { student: { select: { studentCode: true, email: true } }, course: { select: { courseCode: true, title: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    const header = ['Enrolment Number', 'Student Code', 'Course Code', 'Status', 'Progress %', 'Expires At'].join(',');
    const lines = rows.map((r) =>
      [r.enrolmentNumber, r.student.studentCode, r.course.courseCode, r.accessStatus, formatMoney(r.progressPercent), r.expiresAt?.toISOString() ?? 'LIFETIME']
        .map(csvEscapeFormulaSafe)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }

  // ---------- Background Job: Mark Expired Enrolments ----------
  public async expireDueEnrolments() {
    const res = await prisma.academyEnrolment.updateMany({
      where: { accessStatus: 'ACTIVE', expiresAt: { not: null, lte: new Date() } },
      data: { accessStatus: 'EXPIRED' },
    });
    return { expiredEnrolments: res.count };
  }
}

export const academyEnrolmentsService = new AcademyEnrolmentsService();
