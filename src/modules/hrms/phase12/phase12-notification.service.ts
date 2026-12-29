import crypto from 'node:crypto';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { emailService } from '../../../services/email/email.service.js';
import { buildPhase12NotificationEmail } from '../../../services/email/templates/hrms-phase12.template.js';

export interface Phase12NotifyInput {
  organizationId: string;
  recipientUserId: string;
  eventType: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  referenceCode?: string | null;
  idempotencyKey?: string;
  sendEmail?: boolean;
}

/**
 * Persists in-app notifications and delivers sanitized idempotent emails.
 * Never includes bank details, PAN, UAN, ESIC, medical details, or raw tax proofs.
 */
export class Phase12NotificationService {
  public async notifyPostCommit(input: Phase12NotifyInput): Promise<void> {
    try {
      await prisma.inAppNotification.create({
        data: {
          organizationId: input.organizationId,
          recipientUserId: input.recipientUserId,
          eventType: input.eventType,
          title: input.title.slice(0, 200),
          message: input.message.slice(0, 2000),
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
        },
      });

      if (input.sendEmail === false) return;

      const user = await prisma.user.findUnique({
        where: { id: input.recipientUserId },
        select: { email: true, fullName: true, isActive: true, organization: { select: { name: true } } },
      });
      if (!user || !user.isActive || !user.email) return;

      const key =
        input.idempotencyKey ??
        `${input.eventType}:${input.entityId ?? ''}:${input.recipientUserId}:${crypto.randomUUID()}`;

      const existing = await prisma.notificationDeliveryLog.findUnique({
        where: {
          organizationId_channel_idempotencyKey: {
            organizationId: input.organizationId,
            channel: 'EMAIL',
            idempotencyKey: key,
          },
        },
      });
      if (existing && existing.state === 'SENT') return;

      const logRow =
        existing ??
        (await prisma.notificationDeliveryLog.create({
          data: {
            organizationId: input.organizationId,
            channel: 'EMAIL',
            eventType: input.eventType,
            recipientRef: user.email,
            idempotencyKey: key,
            state: 'PENDING',
          },
        }));

      if (logRow.attempts >= 3) return;

      const tpl = buildPhase12NotificationEmail({
        recipientName: user.fullName,
        eventTitle: input.title,
        summaryLine: input.message,
        referenceCode: input.referenceCode ?? null,
        portalUrl: env.ERP_LOGIN_URL,
        organizationName: user.organization.name,
      });

      const res = await emailService.sendEmail({
        to: user.email,
        subject: tpl.subject,
        text: tpl.text,
        html: tpl.html,
      });

      await prisma.notificationDeliveryLog.update({
        where: { id: logRow.id },
        data: {
          attempts: { increment: 1 },
          state: res.accepted ? 'SENT' : 'FAILED',
          sanitizedError: res.sanitizedFailureReason,
          sentAt: res.accepted ? new Date() : null,
        },
      });
    } catch (err) {
      logger.warn(
        {
          event: 'phase12_notification_failed',
          eventType: input.eventType,
          err: err instanceof Error ? { name: err.name, message: err.message } : undefined,
        },
        'Non-fatal Phase 12 notification error',
      );
    }
  }
}

export const phase12NotificationService = new Phase12NotificationService();
