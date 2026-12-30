import crypto from 'node:crypto';
import type { LabReportStatus } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { labAccessService } from '../lab-access/lab-access.service.js';
import { labNotificationsService } from '../lab-notifications/lab-notifications.service.js';
import {
  ALLOWED_LAB_REPORT_TRANSITIONS,
  getTodayIsoDateInTimezone,
  nextLabReportNumber,
  parseIsoDateOnly,
} from '../lab.constants.js';
import { validateLabReportBuffer } from './lab-report-upload.js';

export class LabReportDocumentsService {
  private assertTransition(from: LabReportStatus, to: LabReportStatus): void {
    if (!ALLOWED_LAB_REPORT_TRANSITIONS[from]?.has(to)) {
      throw ApiError.conflict(
        `Invalid laboratory report status transition from ${from} to ${to}`,
        'INVALID_LAB_REPORT_TRANSITION',
      );
    }
  }

  public async uploadReport(
    auth: AdminAuthorizationContext,
    input: {
      orderId: string;
      fileBuffer: Buffer;
      originalFileName: string;
      reportingOrganization?: string;
      reportDate?: string;
      remarks?: string;
      autoSubmit?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    const order = await prisma.labOrder.findFirst({
      where: { id: input.orderId, organizationId: auth.organizationId },
    });
    if (!order) throw ApiError.notFound('Laboratory order not found', 'LAB_ORDER_NOT_FOUND');

    await labAccessService.assertCapability(auth, 'LAB_REPORT_UPLOAD', 'WRITE', order.branchId);
    const cfg = await labAccessService.requireConfiguration(auth.organizationId);
    const { mimeType, extension } = await validateLabReportBuffer(
      input.fileBuffer,
      cfg.maxReportSizeMb * 1024 * 1024,
    );

    const checksumSha256 = crypto.createHash('sha256').update(input.fileBuffer).digest('hex');
    const storageKey = `lab-reports/${auth.organizationId}/${order.id}/${crypto.randomUUID()}.${extension}`;

    // Store strictly in private storage (never public URLs)
    await storageService.putObject({
      key: storageKey,
      body: input.fileBuffer,
      contentType: mimeType,
      contentDisposition: `attachment; filename="lab-report.${extension}"`,
      cacheControl: 'private, no-store',
    });

    const initialStatus: LabReportStatus = input.autoSubmit ? 'SUBMITTED' : 'DRAFT';

    try {
      const report = await prisma.$transaction(async (tx) => {
        const reportNumber = await nextLabReportNumber(tx, auth.organizationId, cfg.reportPrefix, cfg.defaultTimezone);
        const created = await tx.labReportDocument.create({
          data: {
            organizationId: auth.organizationId,
            orderId: order.id,
            patientId: order.patientId,
            branchId: order.branchId,
            reportNumber,
            versionNumber: 1,
            isCurrent: true,
            reportingOrganization: input.reportingOrganization?.trim() ?? null,
            storageKey,
            originalFileName: input.originalFileName.replace(/[^\w.\- ()]/g, '_').slice(0, 180),
            mimeType,
            fileSize: input.fileBuffer.length,
            checksumSha256,
            reportDate: parseIsoDateOnly(input.reportDate ?? getTodayIsoDateInTimezone(cfg.defaultTimezone)),
            remarks: input.remarks?.trim() ?? null,
            uploadedBy: auth.userId,
            status: initialStatus,
          },
        });

        if (['CONFIRMED', 'IN_PROGRESS', 'REGISTERED', 'PENDING_PAYMENT'].includes(order.status)) {
          await tx.labOrder.update({
            where: { id: order.id },
            data: { status: input.autoSubmit ? 'UNDER_REVIEW' : 'REPORT_RECEIVED', version: { increment: 1 } },
          });
          await tx.labOrderStatusHistory.create({
            data: {
              orderId: order.id,
              fromStatus: order.status,
              toStatus: input.autoSubmit ? 'UNDER_REVIEW' : 'REPORT_RECEIVED',
              reason: `Report ${reportNumber} uploaded`,
              changedBy: auth.userId,
            },
          });
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LAB_REPORT_UPLOADED',
            entityType: 'LabReportDocument',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { reportNumber, orderId: order.id, mimeType, fileSize: input.fileBuffer.length },
          },
          tx,
        );
        return created;
      });

      await labNotificationsService.notifyPatientEvent({
        organizationId: auth.organizationId,
        branchId: order.branchId,
        patientId: order.patientId,
        entityType: 'LabReportDocument',
        entityId: report.id,
        eventType: 'LAB_REPORT_RECEIVED',
        referenceNumber: report.reportNumber,
      });

      return this.sanitizeReport(report);
    } catch (err) {
      await storageService.deleteManyBestEffort([storageKey], 'lab-report-upload-rollback');
      throw err;
    }
  }

  public async submitReport(auth: AdminAuthorizationContext, reportId: string, meta: RequestAuditMeta) {
    const rep = await prisma.labReportDocument.findFirst({ where: { id: reportId, organizationId: auth.organizationId } });
    if (!rep) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_REPORT_UPLOAD', 'WRITE', rep.branchId);
    this.assertTransition(rep.status, 'SUBMITTED');

    const updated = await prisma.labReportDocument.update({
      where: { id: reportId },
      data: { status: 'SUBMITTED' },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_REPORT_SUBMITTED',
      entityType: 'LabReportDocument',
      entityId: reportId,
      requestId: meta.requestId,
    });
    return this.sanitizeReport(updated);
  }

  public async reviewReport(
    auth: AdminAuthorizationContext,
    reportId: string,
    reviewNote: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const rep = await prisma.labReportDocument.findFirst({ where: { id: reportId, organizationId: auth.organizationId } });
    if (!rep) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_REPORT_REVIEW', 'WRITE', rep.branchId);
    this.assertTransition(rep.status, 'UNDER_REVIEW');

    const updated = await prisma.labReportDocument.update({
      where: { id: reportId },
      data: { status: 'UNDER_REVIEW', reviewedBy: auth.userId, reviewedAt: new Date(), reviewNote: reviewNote?.trim() ?? null },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_REPORT_REVIEWED',
      entityType: 'LabReportDocument',
      entityId: reportId,
      requestId: meta.requestId,
    });
    return this.sanitizeReport(updated);
  }

  public async rejectReport(
    auth: AdminAuthorizationContext,
    reportId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const rep = await prisma.labReportDocument.findFirst({ where: { id: reportId, organizationId: auth.organizationId } });
    if (!rep) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_REPORT_REVIEW', 'WRITE', rep.branchId);
    this.assertTransition(rep.status, 'REJECTED');

    const updated = await prisma.labReportDocument.update({
      where: { id: reportId },
      data: { status: 'REJECTED', reviewedBy: auth.userId, reviewedAt: new Date(), rejectionReason: reason.trim() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_REPORT_REJECTED',
      entityType: 'LabReportDocument',
      entityId: reportId,
      requestId: meta.requestId,
      metadata: { reason: reason.trim() },
    });
    return this.sanitizeReport(updated);
  }

  public async approveReport(auth: AdminAuthorizationContext, reportId: string, meta: RequestAuditMeta) {
    const rep = await prisma.labReportDocument.findFirst({ where: { id: reportId, organizationId: auth.organizationId } });
    if (!rep) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_REPORT_APPROVE', 'WRITE', rep.branchId);
    this.assertTransition(rep.status, 'APPROVED');

    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.labReportDocument.update({
        where: { id: reportId },
        data: { status: 'APPROVED', approvedBy: auth.userId, approvedAt: new Date() },
      });
      await tx.labOrder.update({
        where: { id: rep.orderId },
        data: { status: 'APPROVED', version: { increment: 1 } },
      });
      await tx.labOrderStatusHistory.create({
        data: { orderId: rep.orderId, fromStatus: 'UNDER_REVIEW', toStatus: 'APPROVED', reason: `Report ${rep.reportNumber} approved`, changedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LAB_REPORT_APPROVED',
          entityType: 'LabReportDocument',
          entityId: reportId,
          requestId: meta.requestId,
        },
        tx,
      );
      return r;
    });

    await labNotificationsService.notifyPatientEvent({
      organizationId: auth.organizationId,
      branchId: rep.branchId,
      patientId: rep.patientId,
      entityType: 'LabReportDocument',
      entityId: reportId,
      eventType: 'LAB_REPORT_APPROVED',
      referenceNumber: rep.reportNumber,
    });

    return this.sanitizeReport(updated);
  }

  public async releaseReport(auth: AdminAuthorizationContext, reportId: string, meta: RequestAuditMeta) {
    const rep = await prisma.labReportDocument.findFirst({
      where: { id: reportId, organizationId: auth.organizationId },
      include: { order: true },
    });
    if (!rep) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_REPORT_RELEASE', 'WRITE', rep.branchId);
    this.assertTransition(rep.status, 'RELEASED');

    const updated = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const r = await tx.labReportDocument.update({
        where: { id: reportId },
        data: { status: 'RELEASED', releasedBy: auth.userId, releasedAt: now },
      });
      await tx.labOrder.update({
        where: { id: rep.orderId },
        data: { status: 'RELEASED', version: { increment: 1 } },
      });
      await tx.labOrderStatusHistory.create({
        data: { orderId: rep.orderId, fromStatus: rep.order.status, toStatus: 'RELEASED', reason: `Report ${rep.reportNumber} v${rep.versionNumber} released`, changedBy: auth.userId },
      });
      if (rep.order.investigationRequestId) {
        await tx.doctorInvestigationItem.updateMany({
          where: { requestId: rep.order.investigationRequestId },
          data: { labReportRefId: rep.id, labStatus: 'RELEASED' },
        });
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LAB_REPORT_RELEASED',
          entityType: 'LabReportDocument',
          entityId: reportId,
          requestId: meta.requestId,
        },
        tx,
      );
      return r;
    });

    const isCorrection = rep.versionNumber > 1;
    await labNotificationsService.notifyPatientEvent({
      organizationId: auth.organizationId,
      branchId: rep.branchId,
      patientId: rep.patientId,
      entityType: 'LabReportDocument',
      entityId: rep.id,
      eventType: isCorrection ? 'LAB_REPORT_CORRECTED' : 'LAB_REPORT_AVAILABLE',
      referenceNumber: rep.reportNumber,
      portalType: isCorrection ? 'LAB_REPORT_CORRECTED' : 'LAB_REPORT_AVAILABLE',
    });

    await labNotificationsService.notifyDoctorUser({
      organizationId: auth.organizationId,
      doctorId: rep.order.doctorId,
      title: `Lab Report Released (${rep.reportNumber})`,
      message: `Laboratory report ${rep.reportNumber} v${rep.versionNumber} for order ${rep.order.orderNumber} is released and available for review.`,
      entityType: 'LabReportDocument',
      entityId: rep.id,
    });

    return this.sanitizeReport(updated);
  }

  /**
   * Non-destructive correction workflow: NEVER overwrites previous approved/released versions.
   * Marks previous version SUPERSEDED and creates v(N+1) requiring fresh review & approval.
   */
  public async correctReport(
    auth: AdminAuthorizationContext,
    reportId: string,
    input: { fileBuffer: Buffer; originalFileName: string; correctionReason: string; remarks?: string },
    meta: RequestAuditMeta,
  ) {
    const prev = await prisma.labReportDocument.findFirst({
      where: { id: reportId, organizationId: auth.organizationId },
      include: { order: true },
    });
    if (!prev) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_REPORT_CORRECT', 'WRITE', prev.branchId);
    if (!['APPROVED', 'RELEASED'].includes(prev.status)) {
      throw ApiError.conflict('Only APPROVED or RELEASED reports can be corrected via versioning', 'LAB_REPORT_NOT_CORRECTABLE');
    }

    const cfg = await labAccessService.requireConfiguration(auth.organizationId);
    const { mimeType, extension } = await validateLabReportBuffer(input.fileBuffer, cfg.maxReportSizeMb * 1024 * 1024);
    const checksumSha256 = crypto.createHash('sha256').update(input.fileBuffer).digest('hex');
    const storageKey = `lab-reports/${auth.organizationId}/${prev.orderId}/${crypto.randomUUID()}.${extension}`;

    await storageService.putObject({
      key: storageKey,
      body: input.fileBuffer,
      contentType: mimeType,
      contentDisposition: `attachment; filename="lab-report-v${prev.versionNumber + 1}.${extension}"`,
      cacheControl: 'private, no-store',
    });

    const created = await prisma.$transaction(async (tx) => {
      const nextVer = prev.versionNumber + 1;
      const newDoc = await tx.labReportDocument.create({
        data: {
          organizationId: auth.organizationId,
          orderId: prev.orderId,
          patientId: prev.patientId,
          branchId: prev.branchId,
          reportNumber: prev.reportNumber,
          versionNumber: nextVer,
          isCurrent: true,
          reportingOrganization: prev.reportingOrganization,
          storageKey,
          originalFileName: input.originalFileName.replace(/[^\w.\- ()]/g, '_').slice(0, 180),
          mimeType,
          fileSize: input.fileBuffer.length,
          checksumSha256,
          reportDate: new Date(),
          remarks: input.remarks?.trim() ?? null,
          correctionReason: input.correctionReason.trim(),
          previousVersionId: prev.id,
          uploadedBy: auth.userId,
          status: 'SUBMITTED',
        },
      });

      await tx.labReportDocument.update({
        where: { id: prev.id },
        data: { isCurrent: false, status: 'SUPERSEDED', supersededById: newDoc.id },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LAB_REPORT_CORRECTED',
          entityType: 'LabReportDocument',
          entityId: newDoc.id,
          requestId: meta.requestId,
          metadata: { previousVersionId: prev.id, versionNumber: nextVer, reason: input.correctionReason.trim() },
        },
        tx,
      );
      return newDoc;
    });

    return this.sanitizeReport(created);
  }

  public async withdrawReport(
    auth: AdminAuthorizationContext,
    reportId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const rep = await prisma.labReportDocument.findFirst({ where: { id: reportId, organizationId: auth.organizationId } });
    if (!rep) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_REPORT_CORRECT', 'WRITE', rep.branchId);
    this.assertTransition(rep.status, 'WITHDRAWN');

    const updated = await prisma.labReportDocument.update({
      where: { id: reportId },
      data: { status: 'WITHDRAWN', withdrawalReason: reason.trim(), isCurrent: false },
    });

    await prisma.labReportAccessLog.create({
      data: { reportId, actorType: 'STAFF', actorId: auth.userId, action: 'WITHDRAW', ipAddress: meta.ipAddress, userAgent: meta.userAgent },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_REPORT_WITHDRAWN',
      entityType: 'LabReportDocument',
      entityId: reportId,
      requestId: meta.requestId,
      metadata: { reason: reason.trim() },
    });

    if (rep.status === 'RELEASED') {
      await labNotificationsService.notifyPatientEvent({
        organizationId: auth.organizationId,
        branchId: rep.branchId,
        patientId: rep.patientId,
        entityType: 'LabReportDocument',
        entityId: rep.id,
        eventType: 'LAB_REPORT_WITHDRAWN',
        referenceNumber: rep.reportNumber,
        portalType: 'LAB_REPORT_WITHDRAWN',
      });
    }

    return this.sanitizeReport(updated);
  }

  public async getReportStreamForStaff(auth: AdminAuthorizationContext, reportId: string, meta: RequestAuditMeta) {
    const rep = await prisma.labReportDocument.findFirst({ where: { id: reportId, organizationId: auth.organizationId } });
    if (!rep) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_REPORT_READ', 'READ', rep.branchId);

    await prisma.labReportAccessLog.create({
      data: { reportId, actorType: 'STAFF', actorId: auth.userId, action: 'DOWNLOAD', ipAddress: meta.ipAddress, userAgent: meta.userAgent },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_REPORT_DOWNLOADED',
      entityType: 'LabReportDocument',
      entityId: reportId,
      requestId: meta.requestId,
    });

    const obj = await storageService.getObjectStream(rep.storageKey);
    return { report: rep, stream: obj.stream };
  }

  public async getReportStreamForAuthorizedPatient(
    organizationId: string,
    patientId: string,
    reportId: string,
    portalAccountId: string,
    meta: RequestAuditMeta,
  ) {
    const rep = await prisma.labReportDocument.findFirst({
      where: {
        id: reportId,
        organizationId,
        patientId,
        status: 'RELEASED', // Strictly ONLY released reports are downloadable by patients!
        isCurrent: true,
      },
    });
    if (!rep) {
      throw ApiError.notFound('Released laboratory report not found', 'LAB_REPORT_NOT_FOUND');
    }

    await prisma.labReportAccessLog.create({
      data: {
        reportId,
        actorType: 'PATIENT',
        actorId: portalAccountId,
        action: 'DOWNLOAD',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
    await auditService.record({
      organizationId,
      actorId: null,
      action: 'PORTAL_LAB_REPORT_DOWNLOADED',
      entityType: 'LabReportDocument',
      entityId: reportId,
      requestId: meta.requestId,
      metadata: { portalAccountId, patientId },
    });

    const obj = await storageService.getObjectStream(rep.storageKey);
    return { report: rep, stream: obj.stream };
  }

  public sanitizeReport<T extends { storageKey: string }>(rep: T) {
    const { storageKey: _hidden, ...safe } = rep;
    return safe;
  }
}

export const labReportDocumentsService = new LabReportDocumentsService();
