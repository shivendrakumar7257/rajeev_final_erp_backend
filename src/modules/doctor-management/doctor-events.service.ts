import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { logger, sanitizeForLog } from '../../config/logger.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';

export type DoctorEventType =
  | 'DOCTOR_PROFILE_CREATED'
  | 'DOCTOR_PROFILE_VERIFIED'
  | 'DOCTOR_PROFILE_SUSPENDED'
  | 'DOCTOR_REGISTRATION_EXPIRING'
  | 'DOCTOR_DOCUMENT_EXPIRING'
  | 'DOCTOR_SCHEDULE_PUBLISHED'
  | 'DOCTOR_SCHEDULE_CHANGED'
  | 'DOCTOR_UNAVAILABLE'
  | 'DOCTOR_LEAVE_AFFECTING_SLOTS'
  | 'DOCTOR_APPOINTMENT_ASSIGNED'
  | 'DOCTOR_APPOINTMENT_CANCELLED'
  | 'DOCTOR_APPOINTMENT_RESCHEDULED'
  | 'DOCTOR_PATIENT_CHECKED_IN'
  | 'DOCTOR_PATIENT_WAITING'
  | 'DOCTOR_LAB_REPORT_AVAILABLE'
  | 'DOCTOR_FOLLOWUP_DUE'
  | 'DOCTOR_PRESCRIPTION_FINALIZED'
  | 'DOCTOR_CONSULTATION_COMPLETED';

const CLINICAL_SENSITIVE_KEYS = new Set([
  'clinicalNotes',
  'confidentialNotes',
  'chiefComplaints',
  'chiefComplaintsText',
  'presentingHistory',
  'examinationFindings',
  'provisionalDiagnosis',
  'finalDiagnosis',
  'differentialDiagnosis',
  'diagnosisReference',
  'caseTaking',
  'mentalEmotional',
  'reproductiveHistory',
  'homoeopathyNotes',
  'medicines',
  'prescriptionItems',
  'signatureKey',
  'stampKey',
  'storageKey',
]);

function redactEventPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const sanitized = sanitizeForLog(payload) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(sanitized)) {
    if (CLINICAL_SENSITIVE_KEYS.has(k)) {
      continue;
    }
    out[k] = v;
  }
  return out;
}

export interface PublishDoctorEventInput {
  organizationId: string;
  eventType: DoctorEventType;
  entityType: string;
  entityId: string;
  eventKey?: string;
  payload: Record<string, unknown>;
  notifyUserIds?: string[];
  notificationTitle?: string;
  notificationMessage?: string;
}

/**
 * Durable, idempotent domain event outbox writer.
 * Never throws when called post-commit; never leaks clinical details in payloads.
 * Also writes optional in-app HrNotification records for authorized internal users
 * without sending live external emails/WhatsApp/SMS during dev or tests.
 */
export class DoctorEventsService {
  public async publish(
    input: PublishDoctorEventInput,
    db?: PrismaDbClient,
  ): Promise<void> {
    const safePayload = redactEventPayload(input.payload);
    const eventKey =
      input.eventKey ??
      `${input.eventType}:${input.entityType}:${input.entityId}:${crypto.randomUUID()}`;

    const write = async (client: PrismaDbClient) => {
      await client.doctorDomainEvent.upsert({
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
            category: 'DOCTOR_MANAGEMENT',
            referenceType: input.entityType,
            referenceId: input.entityId.match(
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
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
        'Failed to publish DoctorDomainEvent (non-fatal post-commit)',
      );
    }
  }
}

export const doctorEventsService = new DoctorEventsService();
