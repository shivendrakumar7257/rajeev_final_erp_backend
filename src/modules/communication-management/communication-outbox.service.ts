import type { CommunicationChannel, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { maskEmail, maskPhoneNumber } from '../patient-management/patient.constants.js';
import { communicationProviders } from './communication.providers.js';
import {
  DEFAULT_APPOINTMENT_CONFIRMATION_EN,
  DEFAULT_APPOINTMENT_CONFIRMATION_HI,
  renderTemplateString,
} from './communication-templates.service.js';

export function maskRecipient(channel: CommunicationChannel, value: string): string {
  if (channel === 'EMAIL') return maskEmail(value) ?? '***';
  if (channel === 'WHATSAPP' || channel === 'SMS') return maskPhoneNumber(value) ?? 'XXXX';
  return `${value.slice(0, 4)}***`;
}

export class CommunicationOutboxService {
  /**
   * Idempotently persist a communication message into the durable transactional outbox.
   * NEVER makes external API calls inside business transactions.
   * NEVER stores plaintext OTP in notification history.
   */
  public async enqueueMessage(input: {
    organizationId: string;
    branchId?: string | null;
    idempotencyKey: string;
    channel: CommunicationChannel;
    eventType: string;
    entityType?: string;
    entityId?: string;
    recipientType?: 'PATIENT' | 'USER' | 'STAFF';
    recipientId?: string;
    recipientValue: string;
    templateCode?: string;
    language?: string;
    subject?: string;
    renderedText: string;
    renderedHtml?: string;
    variables?: Record<string, string | number | null | undefined>;
    scheduledFor?: Date;
    maxAttempts?: number;
  }) {
    const existing = await prisma.communicationMessage.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) return existing;

    return prisma.communicationMessage.create({
      data: {
        organizationId: input.organizationId,
        branchId: input.branchId ?? null,
        idempotencyKey: input.idempotencyKey,
        channel: input.channel,
        eventType: input.eventType,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        recipientType: input.recipientType ?? 'PATIENT',
        recipientId: input.recipientId ?? null,
        recipientValue: input.recipientValue,
        recipientMasked: maskRecipient(input.channel, input.recipientValue),
        templateCode: input.templateCode ?? null,
        language: input.language ?? 'en',
        subject: input.subject ?? null,
        renderedText: input.renderedText,
        renderedHtml: input.renderedHtml ?? null,
        variables: (input.variables ?? {}) as Prisma.InputJsonValue,
        status: 'QUEUED',
        maxAttempts: input.maxAttempts ?? env.COMMUNICATION_MAX_RETRIES,
        scheduledFor: input.scheduledFor ?? new Date(),
      },
    });
  }

  /**
   * Queue appointment confirmation (English or Hindi) safely using idempotency key per channel.
   */
  public async queueAppointmentConfirmation(params: {
    organizationId: string;
    branchId: string;
    appointmentId: string;
    appointmentNumber: string;
    patientId: string;
    patientName: string;
    patientPhone?: string | null;
    patientEmail?: string | null;
    doctorName: string;
    appointmentDate: string;
    appointmentTime: string;
    branchName: string;
    supportNumber?: string;
    language?: 'en' | 'hi';
  }) {
    const lang = params.language ?? 'en';
    const tpl = lang === 'hi' ? DEFAULT_APPOINTMENT_CONFIRMATION_HI : DEFAULT_APPOINTMENT_CONFIRMATION_EN;
    const vars = {
      patientName: params.patientName,
      appointmentNumber: params.appointmentNumber,
      doctorName: params.doctorName,
      appointmentDate: params.appointmentDate,
      appointmentTime: params.appointmentTime,
      branchName: params.branchName,
      supportNumber: params.supportNumber ?? 'Clinic Front Desk',
    };
    const text = renderTemplateString(tpl.plainText, vars);
    const html =
      'html' in tpl && typeof tpl.html === 'string'
        ? renderTemplateString(tpl.html, vars, { htmlEscape: true })
        : `<p>${text.replace(/\n/g, '<br/>')}</p>`;
    const subject = renderTemplateString(tpl.subject, vars);

    const queued = [];
    if (params.patientPhone) {
      queued.push(
        await this.enqueueMessage({
          organizationId: params.organizationId,
          branchId: params.branchId,
          idempotencyKey: `APT_CONFIRMED:${params.appointmentId}:WHATSAPP`,
          channel: 'WHATSAPP',
          eventType: 'APPOINTMENT_CONFIRMED',
          entityType: 'Appointment',
          entityId: params.appointmentId,
          recipientId: params.patientId,
          recipientValue: params.patientPhone,
          templateCode: 'APPOINTMENT_CONFIRMED',
          language: lang,
          renderedText: text,
          variables: vars,
        }),
      );
    }
    if (params.patientEmail) {
      queued.push(
        await this.enqueueMessage({
          organizationId: params.organizationId,
          branchId: params.branchId,
          idempotencyKey: `APT_CONFIRMED:${params.appointmentId}:EMAIL`,
          channel: 'EMAIL',
          eventType: 'APPOINTMENT_CONFIRMED',
          entityType: 'Appointment',
          entityId: params.appointmentId,
          recipientId: params.patientId,
          recipientValue: params.patientEmail,
          templateCode: 'APPOINTMENT_CONFIRMED',
          language: lang,
          subject,
          renderedText: text,
          renderedHtml: html,
          variables: vars,
        }),
      );
    }
    return queued;
  }

  /**
   * Schedule version-bound appointment reminders (default: 24h and 2h prior).
   * Skips past timestamps automatically.
   */
  public async scheduleAppointmentReminders(params: {
    organizationId: string;
    appointmentId: string;
    appointmentVersion: number;
    startAt: Date;
    offsetsMinutes?: number[];
    channels?: CommunicationChannel[];
  }) {
    const offsets = params.offsetsMinutes ?? [1440, 120];
    const channels = params.channels ?? ['WHATSAPP', 'EMAIL'];
    const now = Date.now();

    const created = [];
    for (const offset of offsets) {
      const scheduledFor = new Date(params.startAt.getTime() - offset * 60000);
      if (scheduledFor.getTime() <= now) continue; // Never schedule past reminders
      for (const channel of channels) {
        const rem = await prisma.communicationReminder.upsert({
          where: {
            appointmentId_appointmentVersion_offsetMinutes_channel: {
              appointmentId: params.appointmentId,
              appointmentVersion: params.appointmentVersion,
              offsetMinutes: offset,
              channel,
            },
          },
          create: {
            organizationId: params.organizationId,
            appointmentId: params.appointmentId,
            appointmentVersion: params.appointmentVersion,
            offsetMinutes: offset,
            channel,
            scheduledFor,
            status: 'SCHEDULED',
          },
          update: {},
        });
        created.push(rem);
      }
    }
    return created;
  }

  /**
   * Bounded retry worker with exponential backoff and dead-letter handling.
   * Provider failure NEVER rolls back appointments, payments, or invoices.
   */
  public async processDueMessages(organizationId?: string, batchSize = 50) {
    const now = new Date();
    const messages = await prisma.communicationMessage.findMany({
      where: {
        ...(organizationId ? { organizationId } : {}),
        status: { in: ['QUEUED', 'FAILED'] },
        scheduledFor: { lte: now },
        OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
      },
      orderBy: { createdAt: 'asc' },
      take: batchSize,
    });

    let sent = 0;
    let submitted = 0;
    let failed = 0;
    let deadLettered = 0;

    for (const msg of messages) {
      // Atomic claim
      const claim = await prisma.communicationMessage.updateMany({
        where: { id: msg.id, status: msg.status },
        data: { status: 'PROCESSING', attempts: { increment: 1 } },
      });
      if (claim.count === 0) continue;

      const t0 = Date.now();
      let res;
      if (msg.channel === 'EMAIL') {
        res = await communicationProviders.email.send({
          to: msg.recipientValue,
          subject: msg.subject ?? 'Notification from Dr. Rajeev\'s Abhi Healthcare',
          text: msg.renderedText,
          html: msg.renderedHtml ?? `<p>${msg.renderedText.replace(/\n/g, '<br/>')}</p>`,
        });
      } else if (msg.channel === 'WHATSAPP') {
        res = await communicationProviders.whatsapp.sendTemplate({
          toPhoneE164: msg.recipientValue,
          templateName: msg.templateCode ?? 'clinic_notification',
          languageCode: msg.language,
          bodyParameters: [],
        });
      } else if (msg.channel === 'SMS') {
        res = await communicationProviders.sms.send({
          toPhoneE164: msg.recipientValue,
          text: msg.renderedText,
          templateRef: msg.templateCode ?? undefined,
        });
      } else {
        res = {
          submitted: true,
          providerStatus: 'SENT' as const,
          providerName: 'IN_APP',
        };
      }

      const durationMs = Date.now() - t0;
      const attemptNo = msg.attempts + 1;

      await prisma.communicationAttempt.create({
        data: {
          messageId: msg.id,
          attemptNumber: attemptNo,
          providerName: res.providerName,
          status: res.providerStatus,
          providerMessageId: res.providerMessageId ?? null,
          sanitizedError: res.sanitizedError ?? null,
          durationMs,
        },
      });

      if (res.submitted) {
        await prisma.communicationMessage.update({
          where: { id: msg.id },
          data: {
            status: res.providerStatus === 'SUBMITTED' ? 'SUBMITTED' : 'SENT',
            providerName: res.providerName,
            providerMessageId: res.providerMessageId ?? null,
            sentAt: new Date(),
            lastError: null,
          },
        });
        if (res.providerStatus === 'SUBMITTED') submitted++;
        else sent++;
      } else {
        const exhausted = attemptNo >= msg.maxAttempts;
        const backoffMinutes = Math.min(60, 2 ** Math.min(attemptNo, 6));
        await prisma.communicationMessage.update({
          where: { id: msg.id },
          data: {
            status: exhausted ? 'DEAD_LETTER' : 'FAILED',
            providerName: res.providerName,
            lastError: res.sanitizedError ?? 'DELIVERY_FAILED',
            nextRetryAt: exhausted ? null : new Date(Date.now() + backoffMinutes * 60000),
            deadLetteredAt: exhausted ? new Date() : null,
          },
        });
        if (exhausted) deadLettered++;
        else failed++;
      }
    }

    return { scanned: messages.length, sent, submitted, failed, deadLettered };
  }

  /**
   * Process provider delivery callback (WhatsApp Cloud webhook statuses: sent, delivered, read, failed).
   */
  public async applyDeliveryCallback(params: {
    provider: string;
    providerMessageId: string;
    status: 'SUBMITTED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
    timestamp?: Date;
    sanitizedReason?: string;
  }) {
    const msg = await prisma.communicationMessage.findFirst({
      where: { providerMessageId: params.providerMessageId },
    });
    if (!msg) return { matched: false };

    const ts = params.timestamp ?? new Date();
    await prisma.communicationDeliveryEvent.create({
      data: {
        messageId: msg.id,
        provider: params.provider,
        providerMessageId: params.providerMessageId,
        eventStatus: params.status,
        eventTimestamp: ts,
        sanitizedReason: params.sanitizedReason ?? null,
      },
    });

    await prisma.communicationMessage.update({
      where: { id: msg.id },
      data: {
        status: params.status,
        ...(params.status === 'DELIVERED' ? { deliveredAt: ts } : {}),
        ...(params.status === 'READ' ? { readAt: ts } : {}),
        ...(params.status === 'FAILED' ? { lastError: params.sanitizedReason ?? 'PROVIDER_FAILED' } : {}),
      },
    });
    return { matched: true, messageId: msg.id, status: params.status };
  }
}

export const communicationOutboxService = new CommunicationOutboxService();
