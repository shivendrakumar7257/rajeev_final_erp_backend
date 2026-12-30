import type { PatientPortalNotificationType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { communicationOutboxService } from '../../communication-management/communication-outbox.service.js';

/**
 * Reuses Phase 21 CommunicationOutboxService & InAppNotification.
 * STRICT PRIVACY RULE: Never includes medical results, diagnosis values,
 * or private report attachments in ordinary WhatsApp, SMS, or email messages.
 */
export class LabNotificationsService {
  private async getPatientPrimaryContacts(organizationId: string, patientId: string) {
    const patient = await prisma.patient.findFirst({
      where: { id: patientId, organizationId },
      select: {
        id: true,
        displayName: true,
        normalizedMobileNumber: true,
        normalizedEmail: true,
      },
    });
    return patient;
  }

  public async notifyPatientEvent(params: {
    organizationId: string;
    branchId: string;
    patientId: string;
    entityType: 'LabOrder' | 'LabReportDocument';
    entityId: string;
    eventType:
      | 'LAB_ORDER_REGISTERED'
      | 'LAB_PAYMENT_RECEIVED'
      | 'LAB_REPORT_RECEIVED'
      | 'LAB_REPORT_APPROVED'
      | 'LAB_REPORT_AVAILABLE'
      | 'LAB_REPORT_CORRECTED'
      | 'LAB_REPORT_WITHDRAWN'
      | 'LAB_ORDER_CANCELLED';
    referenceNumber: string;
    portalType?: PatientPortalNotificationType;
    customMessage?: string;
  }) {
    const patient = await this.getPatientPrimaryContacts(params.organizationId, params.patientId);
    if (!patient) return;

    const textMap: Record<typeof params.eventType, string> = {
      LAB_ORDER_REGISTERED: `Dear ${patient.displayName},\n\nYour laboratory order (${params.referenceNumber}) has been registered.\n\nDr. Rajeev's Abhi Healthcare`,
      LAB_PAYMENT_RECEIVED: `Dear ${patient.displayName},\n\nPayment for laboratory order (${params.referenceNumber}) has been received.\n\nDr. Rajeev's Abhi Healthcare`,
      LAB_REPORT_RECEIVED: `Dear ${patient.displayName},\n\nYour laboratory report for order (${params.referenceNumber}) has been received and is pending authorized review.\n\nDr. Rajeev's Abhi Healthcare`,
      LAB_REPORT_APPROVED: `Dear ${patient.displayName},\n\nYour laboratory report (${params.referenceNumber}) has been approved and will be available shortly.\n\nDr. Rajeev's Abhi Healthcare`,
      LAB_REPORT_AVAILABLE: `Dear ${patient.displayName},\n\nYour laboratory report is now available.\n\nPlease sign in to your patient portal to view and download the report securely.\n\nDr. Rajeev's Abhi Healthcare`,
      LAB_REPORT_CORRECTED: `Dear ${patient.displayName},\n\nA corrected version of your laboratory report (${params.referenceNumber}) is now available in your patient portal. Please sign in to review the latest authorized report.\n\nDr. Rajeev's Abhi Healthcare`,
      LAB_REPORT_WITHDRAWN: `Dear ${patient.displayName},\n\nYour previously released laboratory report (${params.referenceNumber}) has been withdrawn by authorized staff. Please sign in to your patient portal or contact the clinic for details.\n\nDr. Rajeev's Abhi Healthcare`,
      LAB_ORDER_CANCELLED: `Dear ${patient.displayName},\n\nYour laboratory order (${params.referenceNumber}) has been cancelled.\n\nDr. Rajeev's Abhi Healthcare`,
    };

    const bodyText = params.customMessage ?? textMap[params.eventType];

    // Queue via Phase 21 outbox (non-blocking if external providers are disabled)
    try {
      if (patient.normalizedEmail) {
        await communicationOutboxService.enqueueMessage({
          organizationId: params.organizationId,
          branchId: params.branchId,
          idempotencyKey: `${params.eventType}:${params.entityId}:EMAIL`,
          channel: 'EMAIL',
          eventType: params.eventType,
          entityType: params.entityType,
          entityId: params.entityId,
          recipientType: 'PATIENT',
          recipientId: patient.id,
          recipientValue: patient.normalizedEmail,
          subject: `Laboratory Update - ${params.referenceNumber}`,
          renderedText: bodyText,
          renderedHtml: `<p>${bodyText.replace(/\n/g, '<br/>')}</p>`,
        });
      }
      if (patient.normalizedMobileNumber) {
        await communicationOutboxService.enqueueMessage({
          organizationId: params.organizationId,
          branchId: params.branchId,
          idempotencyKey: `${params.eventType}:${params.entityId}:WHATSAPP`,
          channel: 'WHATSAPP',
          eventType: params.eventType,
          entityType: params.entityType,
          entityId: params.entityId,
          recipientType: 'PATIENT',
          recipientId: patient.id,
          recipientValue: patient.normalizedMobileNumber,
          renderedText: bodyText,
        });
      }
    } catch {
      // Never fail laboratory business workflow because notification queuing failed
    }

    // Also create Patient Portal in-app notifications for all verified linked accounts
    if (params.portalType) {
      const links = await prisma.patientPortalPatientLink.findMany({
        where: {
          organizationId: params.organizationId,
          patientId: params.patientId,
          status: 'VERIFIED',
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        select: { accountId: true },
      });

      if (links.length > 0) {
        await prisma.patientPortalNotification.createMany({
          data: links.map((l) => ({
            organizationId: params.organizationId,
            accountId: l.accountId,
            patientId: params.patientId,
            type: params.portalType!,
            title: `Laboratory Update (${params.referenceNumber})`,
            message: bodyText,
            entityType: params.entityType,
            entityId: params.entityId,
          })),
        });
      }
    }
  }

  public async notifyDoctorUser(params: {
    organizationId: string;
    doctorId: string | null;
    title: string;
    message: string;
    entityType: string;
    entityId: string;
  }) {
    if (!params.doctorId) return;
    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: params.doctorId, organizationId: params.organizationId },
      select: { employee: { select: { userId: true } } },
    });
    const userId = doctor?.employee?.userId;
    if (!userId) return;

    await prisma.inAppNotification.create({
      data: {
        organizationId: params.organizationId,
        recipientUserId: userId,
        eventType: 'LAB_REPORT_UPDATE',
        category: 'LABORATORY',
        title: params.title,
        message: params.message,
        entityType: params.entityType,
        entityId: params.entityId,
      },
    });
  }
}

export const labNotificationsService = new LabNotificationsService();
