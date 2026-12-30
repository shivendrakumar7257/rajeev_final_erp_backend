import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { logger, sanitizeForLog } from '../../../config/logger.js';
import { emailService } from '../../../services/email/email.service.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';

export type PatientEventType =
  | 'PATIENT_REGISTERED'
  | 'PATIENT_REGISTRATION_COMPLETED'
  | 'PATIENT_PROFILE_UPDATED'
  | 'PATIENT_STATUS_CHANGED'
  | 'PATIENT_CONTACT_VERIFICATION_REQUESTED'
  | 'PATIENT_CONTACT_VERIFIED'
  | 'PATIENT_FAMILY_RELATIONSHIP_REQUESTED'
  | 'PATIENT_REPRESENTATIVE_GRANTED'
  | 'PATIENT_REPRESENTATIVE_REVOKED'
  | 'PATIENT_REPRESENTATIVE_EXPIRED'
  | 'PATIENT_CONSENT_RECORDED'
  | 'PATIENT_CONSENT_WITHDRAWN'
  | 'PATIENT_DOCUMENT_UPLOADED'
  | 'PATIENT_DOCUMENT_VERIFIED'
  | 'PATIENT_DOCUMENT_REJECTED'
  | 'PATIENT_DOCUMENT_EXPIRING'
  | 'PATIENT_ID_CARD_GENERATED'
  | 'PATIENT_MERGE_REQUESTED'
  | 'PATIENT_RECORDS_MERGED';

const SENSITIVE_PATIENT_PAYLOAD_KEYS = new Set([
  'otp',
  'otpCode',
  'otpHash',
  'verificationToken',
  'token',
  'password',
  'aadhaar',
  'aadhaarNumber',
  'encryptedValue',
  'documentNumberEncrypted',
  'storageKey',
  'pdfStorageKey',
  'clinicalNotes',
  'confidentialNotes',
  'medicalHistory',
  'diagnosis',
  'prescription',
  'bodyText',
  'consentTextSnapshot',
  'rawData',
]);

function redactEventPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const sanitized = sanitizeForLog(payload) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(sanitized)) {
    if (SENSITIVE_PATIENT_PAYLOAD_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

export interface MessageDeliveryResult {
  delivered: boolean;
  providerStatus: 'SENT' | 'PROVIDER_UNAVAILABLE' | 'FAILED';
  providerRef?: string;
  sanitizedReason?: string;
}

export interface PatientMessagingProvider {
  readonly channel: 'SMS' | 'WHATSAPP';
  readonly isAvailable: boolean;
  sendMessage(input: {
    recipient: string;
    templateCode: string;
    bodyText: string;
    metadata?: Record<string, string>;
  }): Promise<MessageDeliveryResult>;
}

const unconfiguredSmsProvider: PatientMessagingProvider = {
  channel: 'SMS',
  isAvailable: false,
  sendMessage: () =>
    Promise.resolve({
      delivered: false,
      providerStatus: 'PROVIDER_UNAVAILABLE',
      sanitizedReason: 'SMS_PROVIDER_NOT_CONFIGURED',
    }),
};

const unconfiguredWhatsappProvider: PatientMessagingProvider = {
  channel: 'WHATSAPP',
  isAvailable: false,
  sendMessage: () =>
    Promise.resolve({
      delivered: false,
      providerStatus: 'PROVIDER_UNAVAILABLE',
      sanitizedReason: 'WHATSAPP_PROVIDER_NOT_CONFIGURED',
    }),
};

/**
 * Registry for external patient messaging providers (SMS / WhatsApp Business API).
 * Production defaults are fail-closed (never fake successful live delivery).
 * Tests can inject isolated mock providers and MUST restore via reset().
 */
export class PatientMessagingRegistry {
  public sms: PatientMessagingProvider = unconfiguredSmsProvider;
  public whatsapp: PatientMessagingProvider = unconfiguredWhatsappProvider;

  public getStatus() {
    return {
      sms: { available: this.sms.isAvailable },
      whatsapp: { available: this.whatsapp.isAvailable },
      email: { available: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER) },
    };
  }

  public reset(): void {
    this.sms = unconfiguredSmsProvider;
    this.whatsapp = unconfiguredWhatsappProvider;
  }

  public async sendEmailSafe(input: {
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<MessageDeliveryResult> {
    const res = await emailService.sendEmail(input);
    if (res.accepted) {
      return { delivered: true, providerStatus: 'SENT', providerRef: res.messageId };
    }
    return {
      delivered: false,
      providerStatus:
        res.sanitizedFailureReason === 'SMTP_NOT_CONFIGURED' ? 'PROVIDER_UNAVAILABLE' : 'FAILED',
      sanitizedReason: res.sanitizedFailureReason ?? 'EMAIL_DELIVERY_FAILED',
    };
  }
}

export const patientMessaging = new PatientMessagingRegistry();

export interface PublishPatientEventInput {
  organizationId: string;
  eventType: PatientEventType;
  entityType: string;
  entityId: string;
  eventKey?: string;
  payload: Record<string, unknown>;
  notifyUserIds?: string[];
  notificationTitle?: string;
  notificationMessage?: string;
}

export class PatientEventsService {
  /**
   * Durable, idempotent domain event outbox writer.
   * Never leaks OTPs, raw identity numbers, or clinical notes.
   * Post-commit calls never throw so notifications never fail a committed registration.
   */
  public async publish(input: PublishPatientEventInput, db?: PrismaDbClient): Promise<void> {
    const safePayload = redactEventPayload(input.payload);
    const eventKey =
      input.eventKey ??
      `${input.eventType}:${input.entityType}:${input.entityId}:${crypto.randomUUID()}`;

    const write = async (client: PrismaDbClient) => {
      await client.patientDomainEvent.upsert({
        where: { eventKey },
        create: {
          organizationId: input.organizationId,
          eventKey,
          eventType: input.eventType,
          entityType: input.entityType,
          entityId: input.entityId,
          payload: safePayload as Prisma.InputJsonValue,
          status: 'PENDING',
        },
        update: {},
      });

      if (input.notifyUserIds && input.notifyUserIds.length > 0 && input.notificationTitle) {
        const uniqueUsers = Array.from(new Set(input.notifyUserIds.filter(Boolean)));
        await client.hrNotification.createMany({
          data: uniqueUsers.map((userId) => ({
            organizationId: input.organizationId,
            userId,
            title: input.notificationTitle!,
            message: input.notificationMessage ?? input.notificationTitle!,
            category: 'PATIENT_MANAGEMENT',
            referenceType: input.entityType,
            referenceId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              input.entityId,
            )
              ? input.entityId
              : null,
          })),
        });
      }
    };

    if (db) {
      await write(db);
      return;
    }

    try {
      await write(prisma);
    } catch (err) {
      logger.warn(
        {
          eventType: input.eventType,
          entityType: input.entityType,
          entityId: input.entityId,
          err: err instanceof Error ? { name: err.name, message: err.message } : undefined,
        },
        'Failed to publish PatientDomainEvent (non-fatal post-commit)',
      );
    }
  }
}

export const patientEventsService = new PatientEventsService();
