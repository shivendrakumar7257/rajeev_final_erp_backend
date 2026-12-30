import type { DoctorQueueStatus } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import {
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../doctor.constants.js';

const ALLOWED_TRANSITIONS: Record<DoctorQueueStatus, ReadonlySet<DoctorQueueStatus>> = {
  WAITING: new Set(['CALLED', 'IN_CONSULTATION', 'ON_HOLD', 'SKIPPED', 'CANCELLED']),
  CALLED: new Set(['IN_CONSULTATION', 'WAITING', 'ON_HOLD', 'SKIPPED', 'CANCELLED']),
  IN_CONSULTATION: new Set(['COMPLETED', 'ON_HOLD', 'WAITING']),
  ON_HOLD: new Set(['WAITING', 'CALLED', 'IN_CONSULTATION', 'SKIPPED', 'CANCELLED']),
  SKIPPED: new Set(['WAITING', 'CALLED', 'CANCELLED']),
  COMPLETED: new Set([]),
  CANCELLED: new Set([]),
};

export class DoctorQueueService {
  /**
   * Registers an already checked-in central Appointment into the doctor's queue view.
   * Does NOT generate independent reception tokens.
   */
  public async enqueueFromAppointment(
    auth: AdminAuthorizationContext,
    input: {
      branchId: string;
      doctorId: string;
      appointmentRefId: string;
      tokenNumberSnapshot?: string;
      patientRefId: string;
      patientUhidSnapshot?: string;
      queueDate?: string;
      priority?: number;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_QUEUE_MANAGE', 'WRITE', input.branchId);
    const queueDateIso = input.queueDate ?? getTodayIsoDateInTimezone();
    try {
      const entry = await prisma.doctorQueueEntry.create({
        data: {
          organizationId: auth.organizationId,
          branchId: input.branchId,
          doctorId: input.doctorId,
          appointmentRefId: input.appointmentRefId,
          tokenNumberSnapshot: input.tokenNumberSnapshot ?? null,
          patientRefId: input.patientRefId,
          patientUhidSnapshot: input.patientUhidSnapshot ?? null,
          queueDate: parseIsoDateOnly(queueDateIso),
          status: 'WAITING',
          priority: input.priority ?? 0,
          updatedBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'DOCTOR_QUEUE_UPDATED',
        entityType: 'DoctorQueueEntry',
        entityId: entry.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { action: 'ENQUEUED', appointmentRefId: input.appointmentRefId },
      });
      return this.format(entry);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Appointment is already in the doctor queue', 'QUEUE_DUPLICATE_APPOINTMENT');
      }
      throw err;
    }
  }

  public async listQueue(
    auth: AdminAuthorizationContext,
    query: { doctorId?: string; branchId?: string; queueDate?: string; status?: DoctorQueueStatus },
  ) {
    let doctorId = query.doctorId;
    if (!doctorId) {
      const self = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
      if (self) doctorId = self.doctorId;
    }
    await doctorAccessService.assertCapability(auth, 'DOCTOR_QUEUE_MANAGE', 'READ', query.branchId);
    const queueDate = parseIsoDateOnly(query.queueDate ?? getTodayIsoDateInTimezone());

    const rows = await prisma.doctorQueueEntry.findMany({
      where: {
        organizationId: auth.organizationId,
        queueDate,
        ...(doctorId ? { doctorId } : {}),
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: [{ priority: 'desc' }, { checkedInAt: 'asc' }],
    });

    const nowMs = Date.now();
    return rows.map((r) => ({
      ...this.format(r),
      waitingMinutes:
        r.status === 'WAITING' || r.status === 'CALLED' || r.status === 'ON_HOLD'
          ? Math.max(0, Math.floor((nowMs - r.checkedInAt.getTime()) / 60000))
          : 0,
    }));
  }

  public async transition(
    auth: AdminAuthorizationContext,
    entryId: string,
    targetStatus: DoctorQueueStatus,
    notes: string | undefined,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "doctor_queue_entries"
        WHERE "id" = ${entryId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw ApiError.notFound('Queue entry not found', 'QUEUE_ENTRY_NOT_FOUND');

      const entry = await tx.doctorQueueEntry.findUniqueOrThrow({ where: { id: entryId } });
      await doctorAccessService.assertCapability(auth, 'DOCTOR_QUEUE_MANAGE', 'WRITE', entry.branchId, tx);

      if (!ALLOWED_TRANSITIONS[entry.status].has(targetStatus)) {
        throw ApiError.conflict(
          `Invalid queue transition from ${entry.status} to ${targetStatus}`,
          'INVALID_QUEUE_TRANSITION',
        );
      }

      // Starting consultation requires the assigned active doctor (prevents two doctors starting same encounter)
      if (targetStatus === 'IN_CONSULTATION') {
        const doc = await doctorAccessService.requireActiveDoctor(auth, tx);
        if (doc.doctorId !== entry.doctorId) {
          throw ApiError.forbidden('Only the assigned doctor can start this consultation', 'DOCTOR_FORBIDDEN');
        }
      }

      const now = new Date();
      const updated = await tx.doctorQueueEntry.update({
        where: { id: entryId },
        data: {
          status: targetStatus,
          ...(targetStatus === 'CALLED' ? { calledAt: now } : {}),
          ...(targetStatus === 'IN_CONSULTATION' ? { consultationStartAt: entry.consultationStartAt ?? now } : {}),
          ...(targetStatus === 'COMPLETED' ? { consultationEndAt: now } : {}),
          ...(notes !== undefined ? { notes: notes.trim() } : {}),
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_QUEUE_UPDATED',
          entityType: 'DoctorQueueEntry',
          entityId: entryId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { from: entry.status, to: targetStatus },
        },
        tx,
      );

      return this.format(updated);
    });
  }

  public async referToDoctor(
    auth: AdminAuthorizationContext,
    entryId: string,
    targetDoctorId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const entry = await tx.doctorQueueEntry.findFirst({
        where: { id: entryId, organizationId: auth.organizationId },
      });
      if (!entry) throw ApiError.notFound('Queue entry not found', 'QUEUE_ENTRY_NOT_FOUND');
      await doctorAccessService.assertCapability(auth, 'DOCTOR_QUEUE_MANAGE', 'WRITE', entry.branchId, tx);

      const targetDoc = await tx.doctorProfile.findFirst({
        where: { id: targetDoctorId, organizationId: auth.organizationId, profileStatus: 'ACTIVE', archivedAt: null },
        select: { id: true, doctorCode: true },
      });
      if (!targetDoc) throw ApiError.notFound('Target active doctor not found', 'DOCTOR_NOT_FOUND');

      const updated = await tx.doctorQueueEntry.update({
        where: { id: entryId },
        data: {
          doctorId: targetDoctorId,
          referredToDoctorId: targetDoctorId,
          referralReason: reason.trim(),
          status: 'WAITING',
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_QUEUE_UPDATED',
          entityType: 'DoctorQueueEntry',
          entityId: entryId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { action: 'REFERRED', fromDoctorId: entry.doctorId, toDoctorId: targetDoctorId },
        },
        tx,
      );
      return this.format(updated);
    });
  }

  private format<T extends { queueDate: Date }>(row: T) {
    return { ...row, queueDate: formatDateOnly(row.queueDate) };
  }
}

export const doctorQueueService = new DoctorQueueService();
