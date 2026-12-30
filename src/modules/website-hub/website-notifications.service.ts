import { logger } from '../../config/logger.js';
import { communicationOutboxService } from '../communication-management/communication-outbox.service.js';

export type WebsiteNotificationEvent =
  | 'STORE_CUSTOMER_REGISTERED'
  | 'STORE_ORDER_PLACED'
  | 'STORE_PAYMENT_RECEIVED'
  | 'STORE_ORDER_CONFIRMED'
  | 'STORE_ORDER_PACKED'
  | 'STORE_ORDER_SHIPPED'
  | 'STORE_ORDER_DELIVERED'
  | 'STORE_ORDER_CANCELLED'
  | 'STORE_REFUND_INITIATED'
  | 'STORE_REFUND_COMPLETED'
  | 'STORE_ENQUIRY_RECEIVED'
  | 'ACADEMY_STUDENT_REGISTERED'
  | 'ACADEMY_COURSE_PURCHASED'
  | 'ACADEMY_ENROLMENT_ACTIVATED'
  | 'ACADEMY_EXPIRY_APPROACHING'
  | 'ACADEMY_COURSE_EXPIRED'
  | 'ACADEMY_COURSE_RENEWED'
  | 'ACADEMY_PAYMENT_RECEIVED'
  | 'ACADEMY_REFUND_COMPLETED';

export class WebsiteNotificationsService {
  /**
   * Queues branded website-specific notifications via the existing Phase 21 transactional outbox.
   * NEVER throws — notification failures MUST NOT roll back successful purchases, orders, or payments.
   */
  public async queueSafe(params: {
    organizationId: string;
    websiteName: string;
    eventType: WebsiteNotificationEvent;
    entityType: string;
    entityId: string;
    recipientEmail?: string | null;
    recipientPhone?: string | null;
    recipientId?: string;
    subject: string;
    bodyText: string;
    idempotencyBase: string;
    language?: string;
    variables?: Record<string, string | number | null | undefined>;
  }): Promise<void> {
    const channels: Array<{ channel: 'EMAIL' | 'WHATSAPP'; value: string }> = [];
    if (params.recipientEmail) channels.push({ channel: 'EMAIL', value: params.recipientEmail });
    if (params.recipientPhone) channels.push({ channel: 'WHATSAPP', value: params.recipientPhone });

    for (const target of channels) {
      try {
        await communicationOutboxService.enqueueMessage({
          organizationId: params.organizationId,
          idempotencyKey: `${params.idempotencyBase}:${target.channel}`,
          channel: target.channel,
          eventType: params.eventType,
          entityType: params.entityType,
          entityId: params.entityId,
          recipientType: 'USER',
          recipientId: params.recipientId,
          recipientValue: target.value,
          templateCode: params.eventType,
          language: params.language ?? 'en',
          subject: `[${params.websiteName}] ${params.subject}`,
          renderedText: `${params.bodyText}\n\n— ${params.websiteName}`,
          renderedHtml: `<div style="font-family:Arial,sans-serif"><h3>${params.websiteName}</h3><p>${params.bodyText.replace(/\n/g, '<br/>')}</p></div>`,
          variables: params.variables ?? {},
        });
      } catch (err) {
        logger.warn(
          {
            eventType: params.eventType,
            channel: target.channel,
            entityId: params.entityId,
            err: err instanceof Error ? err.message : 'unknown',
          },
          'Non-blocking website notification queueing failed',
        );
      }
    }
  }
}

export const websiteNotificationsService = new WebsiteNotificationsService();
