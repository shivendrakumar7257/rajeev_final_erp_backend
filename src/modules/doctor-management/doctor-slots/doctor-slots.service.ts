import crypto from 'node:crypto';
import type { DoctorConsultationMode, DoctorSlotStatus, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import {
  addDaysIso,
  diffDaysIso,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  getWeekdayForIsoDate,
  isPgExclusionError,
  isTimeRangeOverlap,
  localDateTimeToUtc,
  parseIsoDateOnly,
  timeToMinutes,
} from '../doctor.constants.js';

export class DoctorSlotsService {
  /**
   * Concurrency-safe automatic slot generation engine.
   * Respects: active doctor status, active employee status, published schedules,
   * breaks, schedule exceptions, manual/emergency blocks, HRMS approved leave,
   * published branch holidays, existing slots, and PostgreSQL GiST exclusion constraint.
   */
  public async generateSlots(
    auth: AdminAuthorizationContext,
    input: {
      doctorId: string;
      branchId?: string;
      fromDate: string;
      toDate: string;
      consultationTypeId?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SLOT_MANAGE', 'WRITE', input.branchId);
    const config = await doctorAccessService.requireConfiguration(auth.organizationId);

    const span = diffDaysIso(input.fromDate, input.toDate);
    if (span < 0 || span > 62) {
      throw ApiError.validation([{ field: 'toDate', message: 'Date range must be between 0 and 62 days' }]);
    }

    const todayIso = getTodayIsoDateInTimezone(config.defaultTimezone);
    if (input.toDate < todayIso) {
      throw ApiError.validation([{ field: 'toDate', message: 'Cannot generate slots solely in the past' }]);
    }

    return prisma.$transaction(async (tx) => {
      // Lock doctor row to prevent concurrent slot generation races
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "doctor_profiles"
        WHERE "id" = ${input.doctorId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      const doctor = await tx.doctorProfile.findUniqueOrThrow({
        where: { id: input.doctorId },
        include: { employee: { select: { id: true, user: { select: { isActive: true } } } } },
      });

      if (doctor.profileStatus !== 'ACTIVE' || !doctor.employee.user.isActive) {
        throw ApiError.conflict(
          'Slots can only be generated for an ACTIVE doctor linked to an active employee.',
          'DOCTOR_NOT_ACTIVE',
        );
      }

      const startIso = input.fromDate < todayIso ? todayIso : input.fromDate;
      const startD = parseIsoDateOnly(startIso);
      const endD = parseIsoDateOnly(input.toDate);

      const [schedules, approvedLeaves, holidays, blocks, existingSlots] = await Promise.all([
        tx.doctorSchedule.findMany({
          where: {
            organizationId: auth.organizationId,
            doctorId: input.doctorId,
            status: 'PUBLISHED',
            archivedAt: null,
            ...(input.branchId ? { branchId: input.branchId } : {}),
            effectiveFrom: { lte: endD },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: startD } }],
          },
          include: { breaks: true, exceptions: true },
        }),
        tx.leaveRequest.findMany({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: doctor.employee.id,
            status: 'APPROVED',
            fromDate: { lte: endD },
            toDate: { gte: startD },
          },
          select: { fromDate: true, toDate: true },
        }),
        config.blockOnBranchHoliday
          ? tx.holiday.findMany({
              where: {
                organizationId: auth.organizationId,
                status: 'PUBLISHED',
                deletedAt: null,
                startDate: { lte: endD },
                endDate: { gte: startD },
              },
              include: { branches: { select: { branchId: true } } },
            })
          : Promise.resolve([]),
        tx.doctorAvailabilityBlock.findMany({
          where: {
            organizationId: auth.organizationId,
            doctorId: input.doctorId,
            isActive: true,
            startAt: { lte: localDateTimeToUtc(input.toDate, '23:59', config.defaultTimezone) },
            endAt: { gte: localDateTimeToUtc(startIso, '00:00', config.defaultTimezone) },
          },
        }),
        tx.doctorSlot.findMany({
          where: {
            organizationId: auth.organizationId,
            doctorId: input.doctorId,
            status: { in: ['AVAILABLE', 'HELD', 'BOOKED', 'BLOCKED'] },
            businessDate: { gte: startD, lte: endD },
          },
          select: { startAt: true, endAt: true },
        }),
      ]);

      const now = new Date();
      let createdCount = 0;
      let skippedCount = 0;
      const toCreate: Prisma.DoctorSlotCreateManyInput[] = [];

      const effectiveExistingRanges: Array<{ start: number; end: number }> = existingSlots.map((s) => ({
        start: s.startAt.getTime(),
        end: s.endAt.getTime(),
      }));

      for (let d = 0; d <= diffDaysIso(startIso, input.toDate); d++) {
        const isoDate = addDaysIso(startIso, d);
        const dayDate = parseIsoDateOnly(isoDate);

        // Skip entire day if on approved HRMS leave
        const onLeave = approvedLeaves.some(
          (l) => isoDate >= formatDateOnly(l.fromDate) && isoDate <= formatDateOnly(l.toDate),
        );
        if (onLeave) {
          skippedCount++;
          continue;
        }

        for (const sched of schedules) {
          const effFrom = formatDateOnly(sched.effectiveFrom);
          const effTo = sched.effectiveTo ? formatDateOnly(sched.effectiveTo) : '9999-12-31';
          if (isoDate < effFrom || isoDate > effTo) continue;

          const dayWeekday = getWeekdayForIsoDate(isoDate, sched.timezone);
          const matchesDay = sched.isRecurring
            ? sched.dayOfWeek === dayWeekday
            : sched.scheduleDate !== null && formatDateOnly(sched.scheduleDate) === isoDate;
          if (!matchesDay) continue;

          // Check branch holiday
          const isHoliday = holidays.some(
            (h) =>
              isoDate >= formatDateOnly(h.startDate) &&
              isoDate <= formatDateOnly(h.endDate) &&
              (h.isOrgWide || h.branches.some((b) => b.branchId === sched.branchId)),
          );
          if (isHoliday) {
            skippedCount++;
            continue;
          }

          // Check blocked-date exceptions
          const blockedDay = sched.exceptions.some(
            (ex) =>
              formatDateOnly(ex.exceptionDate) === isoDate &&
              (ex.exceptionType === 'BLOCKED_DATE' || ex.exceptionType === 'EMERGENCY_UNAVAILABLE') &&
              !ex.startTime,
          );
          if (blockedDay) {
            skippedCount++;
            continue;
          }

          const step = sched.slotDurationMinutes + sched.bufferMinutes;
          const startMin = timeToMinutes(sched.startTime);
          const endMin = timeToMinutes(sched.endTime);
          const mode: DoctorConsultationMode = sched.consultationModes[0] ?? 'IN_CLINIC';

          for (let cur = startMin; cur + sched.slotDurationMinutes <= endMin; cur += step) {
            const slotStartHH = `${String(Math.floor(cur / 60)).padStart(2, '0')}:${String(cur % 60).padStart(2, '0')}`;
            const endCur = cur + sched.slotDurationMinutes;
            const slotEndHH = `${String(Math.floor(endCur / 60)).padStart(2, '0')}:${String(endCur % 60).padStart(2, '0')}`;

            // Skip breaks
            const inBreak = sched.breaks.some((b) => isTimeRangeOverlap(slotStartHH, slotEndHH, b.startTime, b.endTime));
            if (inBreak) {
              skippedCount++;
              continue;
            }

            const startAt = localDateTimeToUtc(isoDate, slotStartHH, sched.timezone);
            const endAt = localDateTimeToUtc(isoDate, slotEndHH, sched.timezone);

            // Skip past timestamps
            if (startAt <= now) {
              skippedCount++;
              continue;
            }

            // Skip active availability blocks
            const blocked = blocks.some(
              (b) => startAt < b.endAt && endAt > b.startAt && (!b.branchId || b.branchId === sched.branchId),
            );
            if (blocked) {
              skippedCount++;
              continue;
            }

            // Skip overlapping existing/pending slots
            const sMs = startAt.getTime();
            const eMs = endAt.getTime();
            const overlaps = effectiveExistingRanges.some((r) => sMs < r.end && eMs > r.start);
            if (overlaps) {
              skippedCount++;
              continue;
            }

            effectiveExistingRanges.push({ start: sMs, end: eMs });
            toCreate.push({
              organizationId: auth.organizationId,
              doctorId: input.doctorId,
              branchId: sched.branchId,
              scheduleId: sched.id,
              consultationTypeId: input.consultationTypeId ?? sched.consultationTypeId ?? null,
              consultationMode: mode,
              businessDate: dayDate,
              timezone: sched.timezone,
              startAt,
              endAt,
              capacity: sched.maxPatients,
              bookedCount: 0,
              heldCount: 0,
              status: 'AVAILABLE',
            });
          }
        }
      }

      if (toCreate.length > 0) {
        try {
          const res = await tx.doctorSlot.createMany({ data: toCreate });
          createdCount = res.count;
        } catch (err) {
          if (isPgExclusionError(err)) {
            throw ApiError.conflict(
              'Concurrent slot generation caused an overlap conflict. Retry.',
              'SLOT_OVERLAP_CONFLICT',
            );
          }
          throw err;
        }
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_SLOTS_GENERATED',
          entityType: 'DoctorSlot',
          entityId: input.doctorId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { fromDate: startIso, toDate: input.toDate, createdCount, skippedCount },
        },
        tx,
      );

      return { createdCount, skippedCount, fromDate: startIso, toDate: input.toDate };
    });
  }

  public async listSlots(
    organizationId: string,
    filters: {
      doctorId?: string;
      branchId?: string;
      consultationTypeId?: string;
      date?: string;
      fromDate?: string;
      toDate?: string;
      status?: DoctorSlotStatus;
      onlyAvailable?: boolean;
    },
  ) {
    const where: Prisma.DoctorSlotWhereInput = {
      organizationId,
      ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.consultationTypeId ? { consultationTypeId: filters.consultationTypeId } : {}),
      ...(filters.date
        ? { businessDate: parseIsoDateOnly(filters.date) }
        : {
            ...(filters.fromDate || filters.toDate
              ? {
                  businessDate: {
                    ...(filters.fromDate ? { gte: parseIsoDateOnly(filters.fromDate) } : {}),
                    ...(filters.toDate ? { lte: parseIsoDateOnly(filters.toDate) } : {}),
                  },
                }
              : {}),
          }),
      ...(filters.onlyAvailable ? { status: 'AVAILABLE', startAt: { gt: new Date() } } : filters.status ? { status: filters.status } : {}),
    };

    const rows = await prisma.doctorSlot.findMany({
      where,
      include: {
        branch: { select: { id: true, branchCode: true, branchName: true } },
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
      },
      orderBy: { startAt: 'asc' },
      take: 500,
    });

    return rows.map((s) => ({
      ...s,
      businessDate: formatDateOnly(s.businessDate),
      startAt: s.startAt.toISOString(),
      endAt: s.endAt.toISOString(),
    }));
  }

  /**
   * Concurrency-safe slot hold using PostgreSQL row lock (`FOR UPDATE`).
   * Rejects expired, past, blocked, leave-conflicting, or full slots.
   */
  public async holdSlot(
    auth: AdminAuthorizationContext,
    slotId: string,
    options: { holdMinutes?: number; holderRef?: string },
    meta: RequestAuditMeta,
  ) {
    const config = await doctorAccessService.requireConfiguration(auth.organizationId);
    const holdMinutes = Math.min(Math.max(options.holdMinutes ?? config.defaultSlotHoldMinutes, 1), 60);

    return prisma.$transaction(async (tx) => {
      // Lock slot row first to prevent simultaneous reservations of the same capacity
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "doctor_slots"
        WHERE "id" = ${slotId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw ApiError.notFound('Slot not found', 'SLOT_NOT_FOUND');

      const slot = await tx.doctorSlot.findUniqueOrThrow({
        where: { id: slotId },
        include: { doctor: { select: { id: true, employeeId: true, profileStatus: true, employee: { select: { user: { select: { isActive: true } } } } } } },
      });

      const now = new Date();
      if (slot.doctor.profileStatus !== 'ACTIVE' || !slot.doctor.employee.user.isActive) {
        throw ApiError.conflict('Doctor is not active for booking', 'DOCTOR_NOT_ACTIVE');
      }
      if (slot.startAt <= now) {
        throw ApiError.conflict('Cannot hold a past slot', 'SLOT_IN_PAST');
      }

      // First expire any stale holds on this slot atomically inside the lock
      const expiredHolds = await tx.doctorSlotHold.findMany({
        where: { slotId, status: 'ACTIVE', expiresAt: { lte: now } },
      });
      if (expiredHolds.length > 0) {
        await tx.doctorSlotHold.updateMany({
          where: { id: { in: expiredHolds.map((h) => h.id) } },
          data: { status: 'EXPIRED', releasedAt: now },
        });
      }
      const effectiveHeldCount = Math.max(0, slot.heldCount - expiredHolds.length);

      // Re-verify HRMS approved leave live at reservation time
      const activeLeave = await tx.leaveRequest.findFirst({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: slot.doctor.employeeId,
          status: 'APPROVED',
          fromDate: { lte: slot.businessDate },
          toDate: { gte: slot.businessDate },
        },
        select: { id: true },
      });
      if (activeLeave) {
        throw ApiError.conflict('Doctor is on approved leave for this slot date', 'DOCTOR_ON_LEAVE');
      }

      if (slot.status === 'BLOCKED' || slot.status === 'UNAVAILABLE' || slot.status === 'EXPIRED') {
        throw ApiError.conflict(`Slot is not available (status: ${slot.status})`, 'SLOT_UNAVAILABLE');
      }
      if (slot.bookedCount + effectiveHeldCount >= slot.capacity) {
        throw ApiError.conflict('Slot capacity is fully held or booked', 'SLOT_ALREADY_RESERVED');
      }

      const newHeldCount = effectiveHeldCount + 1;
      const newStatus: DoctorSlotStatus = slot.bookedCount + newHeldCount >= slot.capacity ? 'HELD' : 'AVAILABLE';
      const expiresAt = new Date(now.getTime() + holdMinutes * 60 * 1000);
      const holdToken = crypto.randomBytes(24).toString('hex');

      const hold = await tx.doctorSlotHold.create({
        data: {
          organizationId: auth.organizationId,
          slotId,
          doctorId: slot.doctorId,
          holdToken,
          heldByUserId: auth.userId,
          holderRef: options.holderRef ?? null,
          status: 'ACTIVE',
          expiresAt,
        },
      });

      await tx.doctorSlot.update({
        where: { id: slotId },
        data: { heldCount: newHeldCount, status: newStatus, version: { increment: 1 } },
      });

      await tx.doctorSlotHistory.create({
        data: {
          slotId,
          previousStatus: slot.status,
          newStatus,
          action: 'HELD',
          actorId: auth.userId,
          metadata: { holdId: hold.id, expiresAt: expiresAt.toISOString() },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_SLOT_HELD',
          entityType: 'DoctorSlot',
          entityId: slotId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { holdId: hold.id, expiresAt: expiresAt.toISOString() },
        },
        tx,
      );

      return {
        holdId: hold.id,
        holdToken,
        slotId,
        status: newStatus,
        expiresAt: expiresAt.toISOString(),
      };
    });
  }

  public async releaseSlotHold(
    auth: AdminAuthorizationContext,
    holdToken: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const hold = await tx.doctorSlotHold.findFirst({
        where: { holdToken, organizationId: auth.organizationId },
      });
      if (!hold) throw ApiError.notFound('Slot hold not found', 'SLOT_HOLD_NOT_FOUND');

      await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${hold.slotId}::uuid FOR UPDATE`;

      if (hold.status !== 'ACTIVE') {
        return { released: false, status: hold.status };
      }

      const now = new Date();
      await tx.doctorSlotHold.update({
        where: { id: hold.id },
        data: { status: 'RELEASED', releasedAt: now },
      });

      const slot = await tx.doctorSlot.findUniqueOrThrow({ where: { id: hold.slotId } });
      const newHeldCount = Math.max(0, slot.heldCount - 1);
      const newStatus: DoctorSlotStatus =
        slot.status === 'BLOCKED' || slot.status === 'UNAVAILABLE'
          ? slot.status
          : slot.bookedCount >= slot.capacity
            ? 'BOOKED'
            : slot.bookedCount + newHeldCount >= slot.capacity
              ? 'HELD'
              : 'AVAILABLE';

      await tx.doctorSlot.update({
        where: { id: slot.id },
        data: { heldCount: newHeldCount, status: newStatus, version: { increment: 1 } },
      });

      await tx.doctorSlotHistory.create({
        data: {
          slotId: slot.id,
          previousStatus: slot.status,
          newStatus,
          action: 'RELEASED',
          actorId: auth.userId,
          metadata: { holdId: hold.id },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_SLOT_RELEASED',
          entityType: 'DoctorSlot',
          entityId: slot.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { holdId: hold.id },
        },
        tx,
      );

      return { released: true, slotId: slot.id, status: newStatus };
    });
  }

  /**
   * Called by the central Appointment Module (or isolated test adapter) to atomically
   * convert an ACTIVE non-expired hold into a BOOKED slot.
   */
  public async confirmHoldForAppointment(
    organizationId: string,
    holdToken: string,
    appointmentRefId: string,
    actorId: string,
  ) {
    return prisma.$transaction(async (tx) => {
      const hold = await tx.doctorSlotHold.findFirst({
        where: { holdToken, organizationId },
      });
      if (!hold) throw ApiError.notFound('Slot hold not found', 'SLOT_HOLD_NOT_FOUND');

      await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${hold.slotId}::uuid FOR UPDATE`;

      const now = new Date();
      if (hold.status !== 'ACTIVE' || hold.expiresAt <= now) {
        if (hold.status === 'ACTIVE' && hold.expiresAt <= now) {
          await tx.doctorSlotHold.update({
            where: { id: hold.id },
            data: { status: 'EXPIRED', releasedAt: now },
          });
          const s = await tx.doctorSlot.findUniqueOrThrow({ where: { id: hold.slotId } });
          const nextHeld = Math.max(0, s.heldCount - 1);
          await tx.doctorSlot.update({
            where: { id: s.id },
            data: {
              heldCount: nextHeld,
              status: s.bookedCount + nextHeld >= s.capacity ? 'BOOKED' : 'AVAILABLE',
            },
          });
        }
        throw ApiError.conflict('Slot hold has expired or is no longer active', 'SLOT_HOLD_EXPIRED');
      }

      const slot = await tx.doctorSlot.findUniqueOrThrow({
        where: { id: hold.slotId },
        include: { doctor: { select: { employeeId: true, profileStatus: true } } },
      });

      const activeLeave = await tx.leaveRequest.findFirst({
        where: {
          organizationId,
          employeeProfileId: slot.doctor.employeeId,
          status: 'APPROVED',
          fromDate: { lte: slot.businessDate },
          toDate: { gte: slot.businessDate },
        },
        select: { id: true },
      });
      if (activeLeave) {
        throw ApiError.conflict(
          'Doctor leave was approved for this date; cannot confirm booking.',
          'DOCTOR_ON_LEAVE',
        );
      }

      await tx.doctorSlotHold.update({
        where: { id: hold.id },
        data: { status: 'CONFIRMED', confirmedAt: now, appointmentId: appointmentRefId },
      });

      const newHeld = Math.max(0, slot.heldCount - 1);
      const newBooked = slot.bookedCount + 1;
      const newStatus: DoctorSlotStatus = newBooked >= slot.capacity ? 'BOOKED' : 'AVAILABLE';

      await tx.doctorSlot.update({
        where: { id: slot.id },
        data: {
          heldCount: newHeld,
          bookedCount: newBooked,
          status: newStatus,
          appointmentRefId,
          version: { increment: 1 },
        },
      });

      await tx.doctorSlotHistory.create({
        data: {
          slotId: slot.id,
          previousStatus: slot.status,
          newStatus,
          action: 'BOOKED',
          actorId,
          metadata: { appointmentRefId, holdId: hold.id },
        },
      });

      return { confirmed: true, slotId: slot.id, status: newStatus, appointmentRefId };
    });
  }

  public async blockOrUnblockSlot(
    auth: AdminAuthorizationContext,
    slotId: string,
    block: boolean,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.doctorSlot.findFirst({
      where: { id: slotId, organizationId: auth.organizationId },
    });
    if (!pre) throw ApiError.notFound('Slot not found', 'SLOT_NOT_FOUND');
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SLOT_MANAGE', 'WRITE', pre.branchId);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${slotId}::uuid FOR UPDATE`;
      const slot = await tx.doctorSlot.findUniqueOrThrow({ where: { id: slotId } });

      if (block && slot.bookedCount > 0) {
        throw ApiError.conflict('Cannot block a slot that already has confirmed bookings', 'SLOT_HAS_BOOKINGS');
      }

      const newStatus: DoctorSlotStatus = block ? 'BLOCKED' : 'AVAILABLE';
      const updated = await tx.doctorSlot.update({
        where: { id: slotId },
        data: { status: newStatus, blockReason: block ? reason ?? 'Manually blocked' : null, version: { increment: 1 } },
      });
      await tx.doctorSlotHistory.create({
        data: {
          slotId,
          previousStatus: slot.status,
          newStatus,
          action: block ? 'BLOCKED' : 'UNBLOCKED',
          actorId: auth.userId,
          reason: reason ?? null,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: block ? 'DOCTOR_SLOT_BLOCKED' : 'DOCTOR_SLOT_UNBLOCKED',
          entityType: 'DoctorSlot',
          entityId: slotId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { reason: reason ?? null },
        },
        tx,
      );
      return updated;
    });
  }

  public async expireStaleHolds(organizationId?: string): Promise<{ expiredHolds: number; slotsUpdated: number }> {
    const now = new Date();
    const expired = await prisma.doctorSlotHold.findMany({
      where: {
        ...(organizationId ? { organizationId } : {}),
        status: 'ACTIVE',
        expiresAt: { lte: now },
      },
      take: 500,
    });

    let slotsUpdated = 0;
    for (const h of expired) {
      await prisma.$transaction(async (tx) => {
        const res = await tx.doctorSlotHold.updateMany({
          where: { id: h.id, status: 'ACTIVE' },
          data: { status: 'EXPIRED', releasedAt: now },
        });
        if (res.count === 0) return;

        await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${h.slotId}::uuid FOR UPDATE`;
        const slot = await tx.doctorSlot.findUnique({ where: { id: h.slotId } });
        if (!slot) return;
        const nextHeld = Math.max(0, slot.heldCount - 1);
        const nextStatus: DoctorSlotStatus =
          slot.status === 'BLOCKED' || slot.status === 'UNAVAILABLE'
            ? slot.status
            : slot.bookedCount >= slot.capacity
              ? 'BOOKED'
              : 'AVAILABLE';
        await tx.doctorSlot.update({
          where: { id: slot.id },
          data: { heldCount: nextHeld, status: nextStatus, version: { increment: 1 } },
        });
        await tx.doctorSlotHistory.create({
          data: {
            slotId: slot.id,
            previousStatus: slot.status,
            newStatus: nextStatus,
            action: 'HOLD_EXPIRED',
            metadata: { holdId: h.id },
          },
        });
        slotsUpdated++;
      });
    }

    return { expiredHolds: expired.length, slotsUpdated };
  }

  public async getSlotHistory(auth: AdminAuthorizationContext, slotId: string) {
    const slot = await prisma.doctorSlot.findFirst({
      where: { id: slotId, organizationId: auth.organizationId },
      select: { id: true, branchId: true },
    });
    if (!slot) throw ApiError.notFound('Slot not found', 'SLOT_NOT_FOUND');
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ', slot.branchId);
    return prisma.doctorSlotHistory.findMany({ where: { slotId }, orderBy: { createdAt: 'desc' } });
  }
}

export const doctorSlotsService = new DoctorSlotsService();
