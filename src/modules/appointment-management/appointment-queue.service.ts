import type { AppointmentPriorityCategory, AppointmentQueueStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { doctorAccessService } from '../doctor-management/doctor-access/doctor-access.service.js';
import { nextEncounterNumber } from '../doctor-management/doctor.helpers.js';
import { appointmentAccessService } from './appointment-access.service.js';
import {
  ALLOWED_QUEUE_TRANSITIONS,
  formatDateOnly,
  formatTokenNumber,
  getTodayIsoDateInTimezone,
  nextDailyTokenSequence,
  parseIsoDateOnly,
  PRIORITY_RANK_MAP,
} from './appointment.constants.js';

export class AppointmentQueueService {
  /**
   * Patient check-in (1 record per appointment, prevents duplicate check-in).
   * Automatically records early/on-time/late arrival status based on configured grace window.
   */
  public async checkIn(
    auth: AdminAuthorizationContext,
    appointmentId: string,
    input: {
      counterId?: string;
      checkInMethod?: 'UHID' | 'APPOINTMENT_NUMBER' | 'BOOKING_REF' | 'ID_CARD' | 'QR' | 'SEARCH';
      remarks?: string;
      generateTokenAndQueue?: boolean;
      priorityCategory?: AppointmentPriorityCategory;
    },
    meta: RequestAuditMeta,
  ) {
    const config = await appointmentAccessService.requireConfiguration(auth.organizationId);
    const pre = await prisma.appointment.findFirst({
      where: { id: appointmentId, organizationId: auth.organizationId },
      include: { branch: { select: { branchCode: true } }, doctor: { select: { doctorCode: true } } },
    });
    if (!pre) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_CHECKIN', 'WRITE', pre.branchId);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "appointments" WHERE "id" = ${appointmentId}::uuid FOR UPDATE`;
      const appt = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });

      if (['CANCELLED', 'COMPLETED', 'EXPIRED'].includes(appt.appointmentStatus)) {
        throw ApiError.conflict(`Cannot check in appointment with status ${appt.appointmentStatus}`, 'CHECKIN_INVALID_STATUS');
      }

      const existingCheckIn = await tx.appointmentCheckIn.findUnique({ where: { appointmentId } });
      if (existingCheckIn) {
        throw ApiError.conflict('Patient has already checked in for this appointment', 'DUPLICATE_CHECK_IN');
      }

      const now = new Date();
      const diffMinutes = Math.round((now.getTime() - appt.startAt.getTime()) / 60000);
      const arrivalStatus =
        diffMinutes < -config.earlyArrivalGraceMinutes
          ? 'EARLY'
          : diffMinutes > config.lateArrivalGraceMinutes
            ? 'LATE'
            : 'ON_TIME';

      const checkIn = await tx.appointmentCheckIn.create({
        data: {
          organizationId: auth.organizationId,
          appointmentId: appt.id,
          patientId: appt.patientId,
          branchId: appt.branchId,
          counterId: input.counterId ?? null,
          checkInMethod: input.checkInMethod ?? 'APPOINTMENT_NUMBER',
          arrivedAt: now,
          checkedInAt: now,
          arrivalStatus,
          checkedInBy: auth.userId,
          remarks: input.remarks?.trim() ?? null,
        },
      });

      await tx.appointment.update({
        where: { id: appt.id },
        data: {
          appointmentStatus: input.generateTokenAndQueue !== false ? 'WAITING' : 'CHECKED_IN',
          checkInAt: now,
          version: { increment: 1 },
        },
      });

      await tx.appointmentStatusHistory.create({
        data: {
          organizationId: auth.organizationId,
          appointmentId: appt.id,
          previousStatus: appt.appointmentStatus,
          newStatus: input.generateTokenAndQueue !== false ? 'WAITING' : 'CHECKED_IN',
          reason: `Checked in (${arrivalStatus})`,
          actorId: auth.userId,
          source: 'RECEPTION',
        },
      });

      let token = null;
      let queueEntry = null;
      if (input.generateTokenAndQueue !== false) {
        const res = await this.generateTokenAndEnqueueTx(tx, {
          organizationId: auth.organizationId,
          appointmentId: appt.id,
          branchId: appt.branchId,
          branchCode: pre.branch.branchCode,
          doctorId: appt.doctorId,
          doctorCode: pre.doctor.doctorCode,
          patientId: appt.patientId,
          counterId: input.counterId,
          businessDate: appt.appointmentDate,
          scope: config.tokenSequenceScope,
          priorityCategory: input.priorityCategory ?? 'NORMAL',
          actorId: auth.userId,
        });
        token = res.token;
        queueEntry = res.queueEntry;
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPOINTMENT_CHECKED_IN',
          entityType: 'AppointmentCheckIn',
          entityId: checkIn.id,
          requestId: meta.requestId,
          metadata: { appointmentId, arrivalStatus, tokenNumber: token?.tokenNumber ?? null },
        },
        tx,
      );

      return { checkIn, token, queueEntry };
    });
  }

  private async generateTokenAndEnqueueTx(
    tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    params: {
      organizationId: string;
      appointmentId: string;
      branchId: string;
      branchCode: string;
      doctorId: string;
      doctorCode: string;
      patientId: string;
      counterId?: string;
      businessDate: Date;
      scope: 'BRANCH_DAILY' | 'DOCTOR_DAILY' | 'DEPARTMENT_DAILY' | 'COUNTER_DAILY';
      priorityCategory: AppointmentPriorityCategory;
      actorId: string;
    },
  ) {
    // Idempotent: return existing active token if already generated
    const existingToken = await tx.appointmentToken.findFirst({
      where: { appointmentId: params.appointmentId, isActive: true },
    });
    const existingQueue = await tx.appointmentQueueEntry.findUnique({
      where: { appointmentId: params.appointmentId },
    });
    if (existingToken && existingQueue) {
      return { token: existingToken, queueEntry: existingQueue };
    }

    const scopeKey =
      params.scope === 'BRANCH_DAILY'
        ? `${params.branchCode}`
        : params.scope === 'COUNTER_DAILY' && params.counterId
          ? `${params.branchCode}-${params.counterId.slice(0, 6).toUpperCase()}`
          : `${params.branchCode}-${params.doctorCode}`;

    const seq = await nextDailyTokenSequence(tx, params.organizationId, scopeKey, params.businessDate);
    const tokenNumber = formatTokenNumber(scopeKey, seq);

    const token =
      existingToken ??
      (await tx.appointmentToken.create({
        data: {
          organizationId: params.organizationId,
          branchId: params.branchId,
          doctorId: params.doctorId,
          appointmentId: params.appointmentId,
          patientId: params.patientId,
          counterId: params.counterId ?? null,
          scopeKey,
          tokenNumber,
          tokenSequence: seq,
          businessDate: params.businessDate,
          priorityCategory: params.priorityCategory,
          queueStatus: 'WAITING',
          isActive: true,
          issuedBy: params.actorId,
        },
      }));

    const queueEntry =
      existingQueue ??
      (await tx.appointmentQueueEntry.create({
        data: {
          organizationId: params.organizationId,
          branchId: params.branchId,
          doctorId: params.doctorId,
          appointmentId: params.appointmentId,
          patientId: params.patientId,
          tokenId: token.id,
          tokenNumber: token.tokenNumber,
          counterId: params.counterId ?? null,
          businessDate: params.businessDate,
          queueStatus: 'WAITING',
          priorityCategory: params.priorityCategory,
          priorityRank: PRIORITY_RANK_MAP[params.priorityCategory] ?? 0,
        },
      }));

    await tx.appointmentQueueHistory.create({
      data: {
        queueEntryId: queueEntry.id,
        previousStatus: null,
        newStatus: 'WAITING',
        action: 'ENQUEUED',
        actorId: params.actorId,
      },
    });

    // Synchronize Phase 16 DoctorQueueEntry (single source of truth token!)
    const patient = await tx.patient.findUnique({ where: { id: params.patientId }, select: { uhid: true } });
    await tx.doctorQueueEntry.upsert({
      where: {
        appointmentRefId: params.appointmentId,
      },
      create: {
        organizationId: params.organizationId,
        branchId: params.branchId,
        doctorId: params.doctorId,
        appointmentRefId: params.appointmentId,
        tokenNumberSnapshot: token.tokenNumber,
        patientRefId: params.patientId,
        patientUhidSnapshot: patient?.uhid ?? null,
        queueDate: params.businessDate,
        status: 'WAITING',
        priority: PRIORITY_RANK_MAP[params.priorityCategory] ?? 0,
        updatedBy: params.actorId,
      },
      update: {
        tokenNumberSnapshot: token.tokenNumber,
        status: 'WAITING',
      },
    });

    return { token, queueEntry };
  }

  public async generateToken(
    auth: AdminAuthorizationContext,
    appointmentId: string,
    counterId: string | undefined,
    priorityCategory: AppointmentPriorityCategory | undefined,
    meta: RequestAuditMeta,
  ) {
    const config = await appointmentAccessService.requireConfiguration(auth.organizationId);
    const appt = await prisma.appointment.findFirst({
      where: { id: appointmentId, organizationId: auth.organizationId },
      include: { branch: { select: { branchCode: true } }, doctor: { select: { doctorCode: true } } },
    });
    if (!appt) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_TOKEN_GENERATE', 'WRITE', appt.branchId);

    return prisma.$transaction(async (tx) => {
      const res = await this.generateTokenAndEnqueueTx(tx, {
        organizationId: auth.organizationId,
        appointmentId: appt.id,
        branchId: appt.branchId,
        branchCode: appt.branch.branchCode,
        doctorId: appt.doctorId,
        doctorCode: appt.doctor.doctorCode,
        patientId: appt.patientId,
        counterId,
        businessDate: appt.appointmentDate,
        scope: config.tokenSequenceScope,
        priorityCategory: priorityCategory ?? 'NORMAL',
        actorId: auth.userId,
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPOINTMENT_TOKEN_GENERATED',
          entityType: 'AppointmentToken',
          entityId: res.token.id,
          requestId: meta.requestId,
          metadata: { tokenNumber: res.token.tokenNumber },
        },
        tx,
      );
      return res.token;
    });
  }

  public async callNext(
    auth: AdminAuthorizationContext,
    params: { branchId?: string; doctorId: string; date?: string; cabinLabel?: string },
    meta: RequestAuditMeta,
  ) {
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_QUEUE_MANAGE', 'WRITE', params.branchId);
    const businessDate = parseIsoDateOnly(params.date ?? getTodayIsoDateInTimezone());

    return prisma.$transaction(async (tx) => {
      // Lock next eligible waiting entry via SKIP LOCKED to prevent two callers grabbing the same token!
      const candidates = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "appointment_queue_entries"
        WHERE "organization_id" = ${auth.organizationId}::uuid
          AND "doctor_id" = ${params.doctorId}::uuid
          AND "business_date" = ${formatDateOnly(businessDate)}::date
          AND "queue_status" IN ('WAITING', 'RECALLED')
        ORDER BY "priority_rank" DESC, "checked_in_at" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `;
      if (candidates.length === 0) {
        return { called: false, entry: null, message: 'No waiting patients in queue' };
      }

      const now = new Date();
      const entry = await tx.appointmentQueueEntry.update({
        where: { id: candidates[0]!.id },
        data: {
          queueStatus: 'CALLED',
          calledAt: now,
          calledBy: auth.userId,
          ...(params.cabinLabel ? { cabinLabel: params.cabinLabel } : {}),
          version: { increment: 1 },
        },
      });
      await tx.appointmentToken.updateMany({
        where: { id: entry.tokenId ?? undefined },
        data: { queueStatus: 'CALLED', calledAt: now },
      });
      await tx.doctorQueueEntry.updateMany({
        where: { organizationId: auth.organizationId, appointmentRefId: entry.appointmentId },
        data: { status: 'CALLED', calledAt: now, updatedBy: auth.userId },
      });
      await tx.appointmentQueueHistory.create({
        data: {
          queueEntryId: entry.id,
          previousStatus: 'WAITING',
          newStatus: 'CALLED',
          action: 'CALL_NEXT',
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'QUEUE_TOKEN_CALLED',
          entityType: 'AppointmentQueueEntry',
          entityId: entry.id,
          requestId: meta.requestId,
          metadata: { tokenNumber: entry.tokenNumber },
        },
        tx,
      );
      return { called: true, entry };
    });
  }

  public async transitionQueueEntry(
    auth: AdminAuthorizationContext,
    entryId: string,
    targetStatus: AppointmentQueueStatus,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "appointment_queue_entries"
        WHERE "id" = ${entryId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw ApiError.notFound('Queue entry not found', 'QUEUE_ENTRY_NOT_FOUND');

      const entry = await tx.appointmentQueueEntry.findUniqueOrThrow({ where: { id: entryId } });
      await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_QUEUE_MANAGE', 'WRITE', entry.branchId, tx);

      if (!ALLOWED_QUEUE_TRANSITIONS[entry.queueStatus].has(targetStatus)) {
        throw ApiError.conflict(
          `Invalid queue transition from ${entry.queueStatus} to ${targetStatus}`,
          'INVALID_QUEUE_TRANSITION',
        );
      }

      const now = new Date();
      let encounterId: string | null = null;

      // Starting consultation enforces active treating doctor & creates/resumes ONE clinical encounter!
      if (targetStatus === 'IN_CONSULTATION') {
        if (!auth.isSuperAdmin) {
          const doc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId, tx);
          if (!doc || doc.doctorId !== entry.doctorId) {
            throw ApiError.forbidden(
              'Only the assigned active doctor can start this consultation',
              'DOCTOR_FORBIDDEN',
            );
          }
        }
        const existingAppt = await tx.appointment.findUniqueOrThrow({ where: { id: entry.appointmentId } });
        if (existingAppt.clinicalEncounterId) {
          encounterId = existingAppt.clinicalEncounterId;
        } else {
          const existingEnc = await tx.clinicalEncounter.findFirst({
            where: { organizationId: auth.organizationId, appointmentId: entry.appointmentId },
            select: { id: true },
          });
          if (existingEnc) {
            encounterId = existingEnc.id;
          } else {
            const patient = await tx.patient.findUnique({ where: { id: entry.patientId }, select: { uhid: true } });
            const encounterNumber = await nextEncounterNumber(tx, auth.organizationId);
            const enc = await tx.clinicalEncounter.create({
              data: {
                organizationId: auth.organizationId,
                branchId: entry.branchId,
                encounterNumber,
                patientId: entry.patientId,
                patientUhidSnapshot: patient?.uhid ?? 'UNKNOWN',
                appointmentId: entry.appointmentId,
                doctorId: entry.doctorId,
                consultationTypeId: existingAppt.consultationTypeId,
                consultationMode: existingAppt.consultationMode as never,
                consultationDate: entry.businessDate,
                status: 'IN_PROGRESS',
                createdBy: auth.userId,
              },
            });
            encounterId = enc.id;
          }
        }

        await tx.appointment.update({
          where: { id: entry.appointmentId },
          data: {
            appointmentStatus: 'IN_CONSULTATION',
            consultationStartedAt: existingAppt.consultationStartedAt ?? now,
            clinicalEncounterId: encounterId,
            version: { increment: 1 },
          },
        });
      }

      if (targetStatus === 'COMPLETED') {
        await tx.appointment.update({
          where: { id: entry.appointmentId },
          data: {
            appointmentStatus: 'COMPLETED',
            completedAt: now,
            version: { increment: 1 },
          },
        });
        await tx.clinicalEncounter.updateMany({
          where: { organizationId: auth.organizationId, appointmentId: entry.appointmentId, status: { in: ['DRAFT', 'IN_PROGRESS'] } },
          data: { status: 'FINALIZED', completedAt: now, signedAt: now, signedBy: auth.userId },
        });
      }

      const updated = await tx.appointmentQueueEntry.update({
        where: { id: entryId },
        data: {
          queueStatus: targetStatus,
          ...(targetStatus === 'RECALLED' ? { recallCount: { increment: 1 }, calledAt: now } : {}),
          ...(targetStatus === 'IN_CONSULTATION' ? { consultationStartAt: entry.consultationStartAt ?? now } : {}),
          ...(targetStatus === 'COMPLETED' ? { consultationEndAt: now } : {}),
          version: { increment: 1 },
        },
      });

      if (entry.tokenId) {
        await tx.appointmentToken.update({
          where: { id: entry.tokenId },
          data: {
            queueStatus: targetStatus,
            ...(targetStatus === 'COMPLETED' ? { completedAt: now } : {}),
          },
        });
      }

      const mappedDoctorStatus =
        targetStatus === 'RECALLED' ? 'CALLED' : targetStatus === 'NO_SHOW' ? 'CANCELLED' : targetStatus;
      await tx.doctorQueueEntry.updateMany({
        where: { organizationId: auth.organizationId, appointmentRefId: entry.appointmentId },
        data: {
          status: mappedDoctorStatus as never,
          ...(targetStatus === 'IN_CONSULTATION' ? { consultationStartAt: now } : {}),
          ...(targetStatus === 'COMPLETED' ? { consultationEndAt: now } : {}),
          updatedBy: auth.userId,
        },
      });

      await tx.appointmentQueueHistory.create({
        data: {
          queueEntryId: entryId,
          previousStatus: entry.queueStatus,
          newStatus: targetStatus,
          action: targetStatus,
          reason: reason?.trim() ?? null,
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: `QUEUE_${targetStatus}`,
          entityType: 'AppointmentQueueEntry',
          entityId: entryId,
          requestId: meta.requestId,
          metadata: { from: entry.queueStatus, to: targetStatus, encounterId },
        },
        tx,
      );

      return { entry: updated, encounterId };
    });
  }

  /**
   * Privacy-safe public waiting display projection:
   * Shows ONLY token number, status, and cabin/counter label (NO patient names, mobile, or diagnosis!).
   */
  public async getPublicDisplayBoard(organizationId: string, branchId: string, date?: string) {
    const businessDate = parseIsoDateOnly(date ?? getTodayIsoDateInTimezone());
    const rows = await prisma.appointmentQueueEntry.findMany({
      where: {
        organizationId,
        branchId,
        businessDate,
        queueStatus: { in: ['WAITING', 'CALLED', 'RECALLED', 'IN_CONSULTATION'] },
      },
      select: {
        tokenNumber: true,
        queueStatus: true,
        cabinLabel: true,
        doctor: { select: { doctorCode: true, professionalDisplayName: true } },
      },
      orderBy: [{ priorityRank: 'desc' }, { checkedInAt: 'asc' }],
    });
    return rows;
  }
}

export const appointmentQueueService = new AppointmentQueueService();
