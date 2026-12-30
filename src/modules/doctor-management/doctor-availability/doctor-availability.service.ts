import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { doctorEventsService } from '../doctor-events.service.js';
import {
  DEFAULT_DOCTOR_TIMEZONE,
  formatDateOnly,
  localDateTimeToUtc,
  parseIsoDateOnly,
} from '../doctor.constants.js';

export class DoctorAvailabilityService {
  public async createBlock(
    auth: AdminAuthorizationContext,
    input: {
      doctorId: string;
      branchId?: string;
      blockType: 'MANUAL' | 'EMERGENCY';
      startAt: string;
      endAt: string;
      reason: string;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_AVAILABILITY_MANAGE', 'WRITE', input.branchId);
    const startAt = new Date(input.startAt);
    const endAt = new Date(input.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) {
      throw ApiError.validation([{ field: 'endAt', message: 'endAt must be a valid timestamp after startAt' }]);
    }

    return prisma.$transaction(async (tx) => {
      const doc = await tx.doctorProfile.findFirst({
        where: { id: input.doctorId, organizationId: auth.organizationId },
        select: { id: true, employee: { select: { userId: true } } },
      });
      if (!doc) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      const block = await tx.doctorAvailabilityBlock.create({
        data: {
          organizationId: auth.organizationId,
          doctorId: input.doctorId,
          branchId: input.branchId ?? null,
          blockType: input.blockType,
          startAt,
          endAt,
          reason: input.reason.trim(),
          isActive: true,
          createdBy: auth.userId,
        },
      });

      // Mark overlapping AVAILABLE slots UNAVAILABLE; NEVER silently delete BOOKED/HELD slots
      const marked = await tx.doctorSlot.updateMany({
        where: {
          organizationId: auth.organizationId,
          doctorId: input.doctorId,
          ...(input.branchId ? { branchId: input.branchId } : {}),
          status: 'AVAILABLE',
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
        data: { status: 'UNAVAILABLE', blockReason: input.reason.trim() },
      });

      const affectedBookedOrHeld = await tx.doctorSlot.findMany({
        where: {
          organizationId: auth.organizationId,
          doctorId: input.doctorId,
          ...(input.branchId ? { branchId: input.branchId } : {}),
          status: { in: ['HELD', 'BOOKED'] },
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
        select: { id: true, branchId: true, startAt: true, endAt: true, status: true, appointmentRefId: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_AVAILABILITY_BLOCKED',
          entityType: 'DoctorAvailabilityBlock',
          entityId: block.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            doctorId: input.doctorId,
            unavailableSlots: marked.count,
            affectedBookedOrHeld: affectedBookedOrHeld.length,
          },
        },
        tx,
      );

      await doctorEventsService.publish(
        {
          organizationId: auth.organizationId,
          eventType: 'DOCTOR_UNAVAILABLE',
          entityType: 'DoctorAvailabilityBlock',
          entityId: block.id,
          payload: {
            doctorId: input.doctorId,
            blockType: input.blockType,
            affectedBookedOrHeldCount: affectedBookedOrHeld.length,
          },
          notifyUserIds: [doc.employee.userId],
          notificationTitle: 'Doctor Availability Blocked',
          notificationMessage: `Availability blocked (${input.blockType}) from ${startAt.toISOString()} to ${endAt.toISOString()}.`,
        },
        tx,
      );

      return {
        block,
        slotsMarkedUnavailable: marked.count,
        affectedBookedOrHeldSlots: affectedBookedOrHeld,
      };
    });
  }

  public async unblock(auth: AdminAuthorizationContext, blockId: string, meta: RequestAuditMeta) {
    const existing = await prisma.doctorAvailabilityBlock.findFirst({
      where: { id: blockId, organizationId: auth.organizationId, isActive: true },
    });
    if (!existing) throw ApiError.notFound('Active availability block not found', 'BLOCK_NOT_FOUND');
    await doctorAccessService.assertCapability(
      auth,
      'DOCTOR_AVAILABILITY_MANAGE',
      'WRITE',
      existing.branchId ?? undefined,
    );

    const updated = await prisma.doctorAvailabilityBlock.update({
      where: { id: blockId },
      data: { isActive: false, unblockedBy: auth.userId, unblockedAt: new Date() },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_AVAILABILITY_UNBLOCKED',
      entityType: 'DoctorAvailabilityBlock',
      entityId: blockId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async listBlocks(
    auth: AdminAuthorizationContext,
    filters: { doctorId: string; fromDate?: string; toDate?: string },
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
    return prisma.doctorAvailabilityBlock.findMany({
      where: {
        organizationId: auth.organizationId,
        doctorId: filters.doctorId,
        isActive: true,
        ...(filters.fromDate ? { endAt: { gte: parseIsoDateOnly(filters.fromDate) } } : {}),
        ...(filters.toDate ? { startAt: { lte: parseIsoDateOnly(filters.toDate) } } : {}),
      },
      orderBy: { startAt: 'asc' },
    });
  }

  /**
   * Read-only HRMS integration: fetches approved leaves & published branch holidays
   * directly from existing Phase 10 HRMS tables without circular service dependencies.
   */
  public async getHrmsConstraintsForDoctor(
    organizationId: string,
    doctorId: string,
    fromDate: string,
    toDate: string,
    branchId?: string,
  ) {
    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, organizationId },
      select: {
        id: true,
        employeeId: true,
        profileStatus: true,
        employee: { select: { user: { select: { isActive: true } } } },
      },
    });
    if (!doctor) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

    const start = parseIsoDateOnly(fromDate);
    const end = parseIsoDateOnly(toDate);

    const [approvedLeaves, holidays] = await Promise.all([
      prisma.leaveRequest.findMany({
        where: {
          organizationId,
          employeeProfileId: doctor.employeeId,
          status: 'APPROVED',
          fromDate: { lte: end },
          toDate: { gte: start },
        },
        select: { id: true, fromDate: true, toDate: true, durationType: true, branchId: true },
        orderBy: { fromDate: 'asc' },
      }),
      prisma.holiday.findMany({
        where: {
          organizationId,
          status: 'PUBLISHED',
          deletedAt: null,
          startDate: { lte: end },
          endDate: { gte: start },
          ...(branchId
            ? {
                OR: [
                  { isOrgWide: true },
                  { branches: { some: { branchId } } },
                ],
              }
            : {}),
        },
        select: { id: true, holidayName: true, startDate: true, endDate: true, isOrgWide: true },
        orderBy: { startDate: 'asc' },
      }),
    ]);

    return {
      doctorId,
      employeeActive: doctor.employee.user.isActive,
      doctorActive: doctor.profileStatus === 'ACTIVE',
      approvedLeaves: approvedLeaves.map((l) => ({
        leaveRequestId: l.id,
        fromDate: formatDateOnly(l.fromDate),
        toDate: formatDateOnly(l.toDate),
        durationType: l.durationType,
        branchId: l.branchId,
      })),
      holidays: holidays.map((h) => ({
        holidayId: h.id,
        holidayName: h.holidayName,
        startDate: formatDateOnly(h.startDate),
        endDate: formatDateOnly(h.endDate),
        isOrgWide: h.isOrgWide,
      })),
    };
  }

  /**
   * Synchronizes HRMS approved leaves into DoctorAvailabilityBlock records idempotently.
   * Cancelled leaves automatically deactivate their corresponding LEAVE block!
   */
  public async syncApprovedLeavesForOrganization(
    organizationId: string,
    actorId: string,
    fromDate: string,
    toDate: string,
    timezone = DEFAULT_DOCTOR_TIMEZONE,
  ) {
    const doctors = await prisma.doctorProfile.findMany({
      where: { organizationId, archivedAt: null },
      select: { id: true, employeeId: true, employee: { select: { userId: true } } },
    });

    const empToDoc = new Map(doctors.map((d) => [d.employeeId, d]));
    const start = parseIsoDateOnly(fromDate);
    const end = parseIsoDateOnly(toDate);

    const leaves = await prisma.leaveRequest.findMany({
      where: {
        organizationId,
        employeeProfileId: { in: Array.from(empToDoc.keys()) },
        fromDate: { lte: end },
        toDate: { gte: start },
      },
      select: { id: true, employeeProfileId: true, branchId: true, fromDate: true, toDate: true, status: true },
    });

    let blocksCreated = 0;
    let blocksReleased = 0;
    let affectedBookedSlots = 0;

    for (const leave of leaves) {
      const doc = empToDoc.get(leave.employeeProfileId);
      if (!doc) continue;

      const existingBlock = await prisma.doctorAvailabilityBlock.findFirst({
        where: {
          organizationId,
          doctorId: doc.id,
          blockType: 'LEAVE',
          sourceRefId: leave.id,
        },
      });

      if (leave.status === 'APPROVED') {
        const leaveStart = localDateTimeToUtc(formatDateOnly(leave.fromDate), '00:00', timezone);
        const leaveEnd = localDateTimeToUtc(formatDateOnly(leave.toDate), '23:59', timezone);

        if (!existingBlock) {
          await prisma.doctorAvailabilityBlock.create({
            data: {
              organizationId,
              doctorId: doc.id,
              branchId: leave.branchId,
              blockType: 'LEAVE',
              startAt: leaveStart,
              endAt: leaveEnd,
              reason: 'HRMS Approved Leave',
              sourceRefId: leave.id,
              isActive: true,
              createdBy: actorId,
            },
          });
          blocksCreated++;
        } else if (!existingBlock.isActive) {
          await prisma.doctorAvailabilityBlock.update({
            where: { id: existingBlock.id },
            data: { isActive: true, unblockedAt: null, unblockedBy: null },
          });
          blocksCreated++;
        }

        // Block AVAILABLE slots; report HELD/BOOKED without deleting
        await prisma.doctorSlot.updateMany({
          where: {
            organizationId,
            doctorId: doc.id,
            status: 'AVAILABLE',
            startAt: { lt: leaveEnd },
            endAt: { gt: leaveStart },
          },
          data: { status: 'UNAVAILABLE', blockReason: 'HRMS Approved Leave' },
        });

        const bookedCount = await prisma.doctorSlot.count({
          where: {
            organizationId,
            doctorId: doc.id,
            status: { in: ['HELD', 'BOOKED'] },
            startAt: { lt: leaveEnd },
            endAt: { gt: leaveStart },
          },
        });
        affectedBookedSlots += bookedCount;

        if (bookedCount > 0) {
          await doctorEventsService.publish({
            organizationId,
            eventType: 'DOCTOR_LEAVE_AFFECTING_SLOTS',
            entityType: 'LeaveRequest',
            entityId: leave.id,
            eventKey: `LEAVE_AFFECTING_SLOTS:${leave.id}`,
            payload: { doctorId: doc.id, affectedBookedSlots: bookedCount },
            notifyUserIds: [doc.employee.userId],
            notificationTitle: 'Approved Leave Affects Existing Slots',
            notificationMessage: `${bookedCount} booked/held slot(s) overlap with approved leave.`,
          });
        }
      } else if (existingBlock && existingBlock.isActive && (leave.status === 'CANCELLED' || leave.status === 'WITHDRAWN' || leave.status === 'REJECTED')) {
        // Cancelled leave automatically releases its availability block
        await prisma.doctorAvailabilityBlock.update({
          where: { id: existingBlock.id },
          data: { isActive: false, unblockedAt: new Date(), unblockedBy: actorId },
        });
        await prisma.doctorSlot.updateMany({
          where: {
            organizationId,
            doctorId: doc.id,
            status: 'UNAVAILABLE',
            blockReason: 'HRMS Approved Leave',
            startAt: { lt: existingBlock.endAt },
            endAt: { gt: existingBlock.startAt },
          },
          data: { status: 'AVAILABLE', blockReason: null },
        });
        blocksReleased++;
      }
    }

    return { blocksCreated, blocksReleased, affectedBookedSlots };
  }
}

export const doctorAvailabilityService = new DoctorAvailabilityService();
