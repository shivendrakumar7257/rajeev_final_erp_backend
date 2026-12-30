import type { DoctorConsultationMode, HrWeekday, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { doctorEventsService } from '../doctor-events.service.js';
import {
  DEFAULT_DOCTOR_TIMEZONE,
  formatDateOnly,
  isTimeRangeOverlap,
  parseIsoDateOnly,
  timeToMinutes,
} from '../doctor.constants.js';

export interface CreateScheduleInput {
  doctorId: string;
  branchId: string;
  consultationTypeId?: string;
  consultationModes?: DoctorConsultationMode[];
  title?: string;
  isRecurring?: boolean;
  dayOfWeek?: HrWeekday;
  scheduleDate?: string;
  startTime: string;
  endTime: string;
  timezone?: string;
  slotDurationMinutes?: number;
  bufferMinutes?: number;
  maxPatients?: number;
  walkInLimit?: number;
  onlineBookingLimit?: number;
  advanceBookingDays?: number;
  minimumBookingNoticeMinutes?: number;
  effectiveFrom: string;
  effectiveTo?: string;
  breaks?: Array<{ label: string; startTime: string; endTime: string }>;
}

export class DoctorSchedulesService {
  private validateTimes(input: {
    isRecurring?: boolean;
    dayOfWeek?: HrWeekday;
    scheduleDate?: string;
    startTime: string;
    endTime: string;
    effectiveFrom: string;
    effectiveTo?: string;
    breaks?: Array<{ label: string; startTime: string; endTime: string }>;
  }) {
    if (timeToMinutes(input.endTime) <= timeToMinutes(input.startTime)) {
      throw ApiError.validation([{ field: 'endTime', message: 'End time must be after start time' }]);
    }
    const isRecurring = input.isRecurring ?? true;
    if (isRecurring && !input.dayOfWeek) {
      throw ApiError.validation([{ field: 'dayOfWeek', message: 'dayOfWeek is required for recurring schedules' }]);
    }
    if (!isRecurring && !input.scheduleDate) {
      throw ApiError.validation([{ field: 'scheduleDate', message: 'scheduleDate is required for date-specific schedules' }]);
    }
    if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
      throw ApiError.validation([{ field: 'effectiveTo', message: 'effectiveTo cannot precede effectiveFrom' }]);
    }
    if (input.breaks) {
      for (const b of input.breaks) {
        if (timeToMinutes(b.endTime) <= timeToMinutes(b.startTime)) {
          throw ApiError.validation([{ field: 'breaks', message: `Break "${b.label}" end time must be after start time` }]);
        }
        if (
          timeToMinutes(b.startTime) < timeToMinutes(input.startTime) ||
          timeToMinutes(b.endTime) > timeToMinutes(input.endTime)
        ) {
          throw ApiError.validation([{ field: 'breaks', message: `Break "${b.label}" must lie within schedule hours` }]);
        }
      }
    }
  }

  private async checkOverlap(
    tx: Prisma.TransactionClient,
    organizationId: string,
    candidate: {
      excludeId?: string;
      doctorId: string;
      branchId: string;
      isRecurring: boolean;
      dayOfWeek: HrWeekday | null;
      scheduleDate: Date | null;
      startTime: string;
      endTime: string;
      effectiveFrom: Date;
      effectiveTo: Date | null;
    },
    travelBufferMinutes: number,
  ) {
    const others = await tx.doctorSchedule.findMany({
      where: {
        organizationId,
        doctorId: candidate.doctorId,
        status: 'PUBLISHED',
        archivedAt: null,
        ...(candidate.excludeId ? { id: { not: candidate.excludeId } } : {}),
      },
      include: { branch: { select: { branchCode: true, branchName: true } } },
    });

    const cStart = candidate.effectiveFrom.getTime();
    const cEnd = candidate.effectiveTo ? candidate.effectiveTo.getTime() : Number.POSITIVE_INFINITY;

    for (const other of others) {
      const oStart = other.effectiveFrom.getTime();
      const oEnd = other.effectiveTo ? other.effectiveTo.getTime() : Number.POSITIVE_INFINITY;
      if (!(cStart <= oEnd && oStart <= cEnd)) continue;

      const sameDayMatch =
        candidate.isRecurring && other.isRecurring
          ? candidate.dayOfWeek === other.dayOfWeek
          : !candidate.isRecurring && !other.isRecurring
            ? candidate.scheduleDate?.getTime() === other.scheduleDate?.getTime()
            : false;

      if (!sameDayMatch) continue;

      // Apply configurable travel buffer when schedules span two different physical branches
      const requiredBuffer = other.branchId !== candidate.branchId ? travelBufferMinutes : 0;
      if (isTimeRangeOverlap(candidate.startTime, candidate.endTime, other.startTime, other.endTime, requiredBuffer)) {
        throw ApiError.conflict(
          requiredBuffer > 0
            ? `Schedule conflicts with another branch schedule (${other.branch.branchCode}: ${other.startTime}-${other.endTime}) including ${requiredBuffer} min travel buffer.`
            : `Schedule overlaps with existing published schedule (${other.startTime}-${other.endTime}).`,
          'SCHEDULE_OVERLAP_CONFLICT',
        );
      }
    }
  }

  public async createSchedule(
    auth: AdminAuthorizationContext,
    input: CreateScheduleInput,
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SCHEDULE_MANAGE', 'WRITE', input.branchId);
    const config = await doctorAccessService.requireConfiguration(auth.organizationId);
    this.validateTimes(input);

    return prisma.$transaction(async (tx) => {
      // Lock doctor row to serialize concurrent schedule operations
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "doctor_profiles"
        WHERE "id" = ${input.doctorId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');

      const isRecurring = input.isRecurring ?? true;
      const effectiveFrom = parseIsoDateOnly(input.effectiveFrom);
      const effectiveTo = input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null;
      const scheduleDate = !isRecurring && input.scheduleDate ? parseIsoDateOnly(input.scheduleDate) : null;

      await this.checkOverlap(
        tx,
        auth.organizationId,
        {
          doctorId: input.doctorId,
          branchId: input.branchId,
          isRecurring,
          dayOfWeek: isRecurring ? (input.dayOfWeek ?? null) : null,
          scheduleDate,
          startTime: input.startTime,
          endTime: input.endTime,
          effectiveFrom,
          effectiveTo,
        },
        config.travelBufferMinutes,
      );

      const created = await tx.doctorSchedule.create({
        data: {
          organizationId: auth.organizationId,
          doctorId: input.doctorId,
          branchId: input.branchId,
          consultationTypeId: input.consultationTypeId ?? null,
          consultationModes: input.consultationModes ?? ['IN_CLINIC'],
          title: input.title?.trim() ?? null,
          isRecurring,
          dayOfWeek: isRecurring ? (input.dayOfWeek ?? null) : null,
          scheduleDate,
          startTime: input.startTime,
          endTime: input.endTime,
          timezone: input.timezone ?? config.defaultTimezone ?? DEFAULT_DOCTOR_TIMEZONE,
          slotDurationMinutes: input.slotDurationMinutes ?? 15,
          bufferMinutes: input.bufferMinutes ?? 0,
          maxPatients: input.maxPatients ?? 1,
          walkInLimit: input.walkInLimit ?? 0,
          onlineBookingLimit: input.onlineBookingLimit ?? 1,
          advanceBookingDays: input.advanceBookingDays ?? 30,
          minimumBookingNoticeMinutes: input.minimumBookingNoticeMinutes ?? 30,
          effectiveFrom,
          effectiveTo,
          status: 'DRAFT',
          createdBy: auth.userId,
          breaks: input.breaks?.length
            ? {
                createMany: {
                  data: input.breaks.map((b) => ({
                    label: b.label.trim(),
                    startTime: b.startTime,
                    endTime: b.endTime,
                  })),
                },
              }
            : undefined,
        },
        include: { breaks: true, branch: { select: { id: true, branchCode: true, branchName: true } } },
      });

      await tx.doctorScheduleVersion.create({
        data: {
          scheduleId: created.id,
          version: 1,
          snapshot: {
            startTime: created.startTime,
            endTime: created.endTime,
            dayOfWeek: created.dayOfWeek,
            status: created.status,
            breaks: created.breaks,
          } as Prisma.InputJsonValue,
          changedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_SCHEDULE_CREATED',
          entityType: 'DoctorSchedule',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { doctorId: input.doctorId, branchId: input.branchId, dayOfWeek: created.dayOfWeek },
        },
        tx,
      );

      return this.formatSchedule(created);
    });
  }

  public async publishSchedule(
    auth: AdminAuthorizationContext,
    scheduleId: string,
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.doctorSchedule.findFirst({
      where: { id: scheduleId, organizationId: auth.organizationId, archivedAt: null },
      select: { id: true, doctorId: true, branchId: true },
    });
    if (!pre) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');

    await doctorAccessService.assertCapability(auth, 'DOCTOR_SCHEDULE_MANAGE', 'WRITE', pre.branchId);
    const config = await doctorAccessService.requireConfiguration(auth.organizationId);

    return prisma.$transaction(async (tx) => {
      // Critical concurrency lock: serialize simultaneous schedule publishing per doctor!
      await tx.$queryRaw`
        SELECT "id" FROM "doctor_profiles"
        WHERE "id" = ${pre.doctorId}::uuid
        FOR UPDATE
      `;

      const sched = await tx.doctorSchedule.findFirst({
        where: { id: scheduleId, organizationId: auth.organizationId, archivedAt: null },
        include: {
          breaks: true,
          doctor: { select: { id: true, employeeId: true, profileStatus: true, employee: { select: { userId: true } } } },
        },
      });
      if (!sched) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');

      if (sched.status === 'PUBLISHED') {
        return this.formatSchedule(sched);
      }

      if (sched.doctor.profileStatus !== 'ACTIVE') {
        throw ApiError.conflict(
          `Cannot publish schedule for non-active doctor (status: ${sched.doctor.profileStatus})`,
          'DOCTOR_NOT_ACTIVE',
        );
      }

      await this.checkOverlap(
        tx,
        auth.organizationId,
        {
          excludeId: sched.id,
          doctorId: sched.doctorId,
          branchId: sched.branchId,
          isRecurring: sched.isRecurring,
          dayOfWeek: sched.dayOfWeek,
          scheduleDate: sched.scheduleDate,
          startTime: sched.startTime,
          endTime: sched.endTime,
          effectiveFrom: sched.effectiveFrom,
          effectiveTo: sched.effectiveTo,
        },
        config.travelBufferMinutes,
      );

      // Optional HRMS Duty Roster check when enabled in DoctorConfiguration
      if (config.checkDutyRoster && sched.scheduleDate) {
        const rosterEntry = await tx.dutyRosterEntry.findFirst({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: sched.doctor.employeeId,
            branchId: sched.branchId,
            dutyDate: sched.scheduleDate,
            isPublishedActive: true,
          },
          select: { id: true },
        });
        if (!rosterEntry) {
          throw ApiError.conflict(
            'No matching published HRMS duty roster entry found for this doctor on the selected date.',
            'ROSTER_CONSTRAINT_VIOLATION',
          );
        }
      }

      const updated = await tx.doctorSchedule.update({
        where: { id: scheduleId },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
          publishedBy: auth.userId,
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
        include: { breaks: true, branch: { select: { id: true, branchCode: true, branchName: true } } },
      });

      await tx.doctorScheduleVersion.create({
        data: {
          scheduleId: updated.id,
          version: updated.version,
          snapshot: {
            status: 'PUBLISHED',
            startTime: updated.startTime,
            endTime: updated.endTime,
            dayOfWeek: updated.dayOfWeek,
          } as Prisma.InputJsonValue,
          changedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_SCHEDULE_PUBLISHED',
          entityType: 'DoctorSchedule',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { doctorId: updated.doctorId, branchId: updated.branchId },
        },
        tx,
      );

      await doctorEventsService.publish(
        {
          organizationId: auth.organizationId,
          eventType: 'DOCTOR_SCHEDULE_PUBLISHED',
          entityType: 'DoctorSchedule',
          entityId: updated.id,
          payload: { doctorId: updated.doctorId, branchId: updated.branchId, dayOfWeek: updated.dayOfWeek },
          notifyUserIds: [sched.doctor.employee.userId],
          notificationTitle: 'Consultation Schedule Published',
          notificationMessage: `A consultation schedule (${updated.startTime}–${updated.endTime}) has been published.`,
        },
        tx,
      );

      return this.formatSchedule(updated);
    });
  }

  public async listSchedules(
    auth: AdminAuthorizationContext,
    filters: { doctorId?: string; branchId?: string; status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; dayOfWeek?: HrWeekday },
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ', filters.branchId);
    const rows = await prisma.doctorSchedule.findMany({
      where: {
        organizationId: auth.organizationId,
        archivedAt: null,
        ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.dayOfWeek ? { dayOfWeek: filters.dayOfWeek } : {}),
      },
      include: {
        breaks: true,
        exceptions: { orderBy: { exceptionDate: 'asc' } },
        branch: { select: { id: true, branchCode: true, branchName: true } },
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });
    return rows.map((r) => this.formatSchedule(r));
  }

  public async addException(
    auth: AdminAuthorizationContext,
    scheduleId: string,
    input: {
      exceptionType: 'BLOCKED_DATE' | 'EMERGENCY_UNAVAILABLE' | 'SPECIAL_WORKING_DAY' | 'CUSTOM_HOURS';
      exceptionDate: string;
      startTime?: string;
      endTime?: string;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const sched = await prisma.doctorSchedule.findFirst({
      where: { id: scheduleId, organizationId: auth.organizationId },
    });
    if (!sched) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SCHEDULE_MANAGE', 'WRITE', sched.branchId);

    const created = await prisma.doctorScheduleException.create({
      data: {
        scheduleId,
        exceptionType: input.exceptionType,
        exceptionDate: parseIsoDateOnly(input.exceptionDate),
        startTime: input.startTime ?? null,
        endTime: input.endTime ?? null,
        reason: input.reason?.trim() ?? null,
        sourceType: 'MANUAL',
        createdBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_SCHEDULE_EXCEPTION_CREATED',
      entityType: 'DoctorScheduleException',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { scheduleId, exceptionDate: input.exceptionDate, type: input.exceptionType },
    });
    return created;
  }

  public async archiveSchedule(auth: AdminAuthorizationContext, scheduleId: string, meta: RequestAuditMeta) {
    const sched = await prisma.doctorSchedule.findFirst({
      where: { id: scheduleId, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!sched) throw ApiError.notFound('Schedule not found', 'SCHEDULE_NOT_FOUND');
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SCHEDULE_MANAGE', 'WRITE', sched.branchId);

    const updated = await prisma.doctorSchedule.update({
      where: { id: scheduleId },
      data: { status: 'ARCHIVED', archivedAt: new Date(), updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_SCHEDULE_ARCHIVED',
      entityType: 'DoctorSchedule',
      entityId: scheduleId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return this.formatSchedule(updated);
  }

  private formatSchedule<T extends { effectiveFrom: Date; effectiveTo: Date | null; scheduleDate: Date | null }>(s: T) {
    return {
      ...s,
      effectiveFrom: formatDateOnly(s.effectiveFrom),
      effectiveTo: s.effectiveTo ? formatDateOnly(s.effectiveTo) : null,
      scheduleDate: s.scheduleDate ? formatDateOnly(s.scheduleDate) : null,
    };
  }
}

export const doctorSchedulesService = new DoctorSchedulesService();
