import crypto from 'node:crypto';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { emailService } from '../../../services/email/email.service.js';
import { buildPhase10NotificationEmail } from '../../../services/email/templates/hrms-phase10.template.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';

export interface NotifyUserInput {
  organizationId: string;
  recipientUserId: string;
  eventType: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  idempotencyKey?: string;
  sendEmail?: boolean;
}

/**
 * Persists an in-app notification record and optionally sends a sanitized post-commit email
 * using idempotent NotificationDeliveryLog tracking. Never includes medical details.
 */
export class Phase10NotificationService {
  public async createInApp(
    input: NotifyUserInput,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    await db.inAppNotification.create({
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
  }

  public async notifyPostCommit(input: NotifyUserInput): Promise<void> {
    try {
      await this.createInApp(input);

      if (input.sendEmail === false) return;

      const user = await prisma.user.findUnique({
        where: { id: input.recipientUserId },
        select: { email: true, fullName: true, isActive: true },
      });
      if (!user || !user.isActive || !user.email) return;

      const key =
        input.idempotencyKey ??
        `${input.eventType}:${input.entityId ?? ''}:${input.recipientUserId}:${crypto.randomUUID()}`;

      // Idempotent email delivery record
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

      const tpl = buildPhase10NotificationEmail({
        recipientName: user.fullName,
        eventTitle: input.title,
        summaryLine: input.message,
        referenceId: input.entityId,
        actionUrl: env.ERP_LOGIN_URL,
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
          event: 'phase10_notification_failed',
          eventType: input.eventType,
          err: err instanceof Error ? { name: err.name, message: err.message } : undefined,
        },
        'Non-fatal Phase 10 notification error',
      );
    }
  }
}

export const phase10NotificationService = new Phase10NotificationService();
