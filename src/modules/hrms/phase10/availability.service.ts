import { prisma } from '../../../config/database.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { formatDateOnly, parseIsoDateOnly } from '../hrms.constants.js';

/**
 * Reusable Employee Availability Service for hospital modules
 * (e.g., future Doctor Management & Appointment Booking).
 * Does NOT expose patient or appointment APIs.
 */
export class EmployeeAvailabilityService {
  public async getApprovedLeaveIntervals(
    employeeProfileId: string,
    fromDateIso: string,
    toDateIso: string,
    db: PrismaDbClient = prisma,
  ) {
    const days = await db.leaveRequestDay.findMany({
      where: {
        employeeProfileId,
        businessDate: { gte: parseIsoDateOnly(fromDateIso), lte: parseIsoDateOnly(toDateIso) },
        isCancelled: false,
        deductionUnits: { gt: 0 },
        leaveRequest: { status: { in: ['APPROVED', 'PARTIALLY_CANCELLED'] } },
      },
      include: {
        leaveRequest: { select: { id: true, leaveTypeId: true, status: true } },
      },
      orderBy: { businessDate: 'asc' },
    });

    return days.map((d) => ({
      leaveRequestId: d.leaveRequestId,
      businessDate: formatDateOnly(d.businessDate),
      durationType: d.durationType,
      intervalStartAt: d.intervalStartAt?.toISOString() ?? null,
      intervalEndAt: d.intervalEndAt?.toISOString() ?? null,
      deductionUnits: d.deductionUnits.toNumber(),
    }));
  }

  public async getHolidayCoverage(
    branchId: string,
    fromDateIso: string,
    toDateIso: string,
    db: PrismaDbClient = prisma,
  ) {
    const branch = await db.branch.findUnique({ where: { id: branchId }, select: { organizationId: true } });
    if (!branch) return [];

    return db.holiday.findMany({
      where: {
        organizationId: branch.organizationId,
        status: 'PUBLISHED',
        deletedAt: null,
        isOptional: false,
        startDate: { lte: parseIsoDateOnly(toDateIso) },
        endDate: { gte: parseIsoDateOnly(fromDateIso) },
        OR: [{ isOrgWide: true }, { branches: { some: { branchId } } }],
      },
      orderBy: { startDate: 'asc' },
    });
  }

  public async isEmployeeAvailable(
    employeeProfileId: string,
    interval: { startAt: Date; endAt: Date; branchId?: string },
    db: PrismaDbClient = prisma,
  ): Promise<{ available: boolean; reason: string | null }> {
    const fromIso = formatDateOnly(interval.startAt);
    const toIso = formatDateOnly(interval.endAt);

    const leaves = await this.getApprovedLeaveIntervals(employeeProfileId, fromIso, toIso, db);
    for (const lv of leaves) {
      if (lv.durationType === 'FULL_DAY') {
        return { available: false, reason: 'APPROVED_FULL_DAY_LEAVE' };
      }
      if (lv.intervalStartAt && lv.intervalEndAt) {
        const ls = new Date(lv.intervalStartAt).getTime();
        const le = new Date(lv.intervalEndAt).getTime();
        if (interval.startAt.getTime() < le && interval.endAt.getTime() > ls) {
          return { available: false, reason: 'APPROVED_PARTIAL_LEAVE' };
        }
      }
    }

    if (interval.branchId) {
      const holidays = await this.getHolidayCoverage(interval.branchId, fromIso, toIso, db);
      if (holidays.length > 0) {
        const duty = await db.holidayDutyAssignment.findFirst({
          where: {
            employeeProfileId,
            branchId: interval.branchId,
            dutyDate: { gte: parseIsoDateOnly(fromIso), lte: parseIsoDateOnly(toIso) },
            status: 'ASSIGNED',
          },
        });
        if (!duty) {
          return { available: false, reason: 'PUBLISHED_HOLIDAY' };
        }
      }
    }

    return { available: true, reason: null };
  }

  public async getEffectiveDutyAvailability(
    employeeProfileId: string,
    dateIso: string,
    db: PrismaDbClient = prisma,
  ) {
    const dutyDate = parseIsoDateOnly(dateIso);
    const [roster, leaves, emp] = await Promise.all([
      db.dutyRosterEntry.findFirst({
        where: { employeeProfileId, dutyDate, isPublishedActive: true },
      }),
      this.getApprovedLeaveIntervals(employeeProfileId, dateIso, dateIso, db),
      db.employeeProfile.findUnique({
        where: { id: employeeProfileId },
        include: { departmentAssignments: { where: { effectiveTo: null }, take: 1 } },
      }),
    ]);

    const branchId = roster?.branchId ?? emp?.departmentAssignments[0]?.branchId;
    const holidays = branchId ? await this.getHolidayCoverage(branchId, dateIso, dateIso, db) : [];
    const hasFullLeave = leaves.some((l) => l.durationType === 'FULL_DAY');
    const isAvailable = !hasFullLeave && roster?.dutyType !== 'WEEKLY_OFF' && holidays.length === 0;

    return {
      employeeProfileId,
      date: dateIso,
      isAvailable,
      hasRoster: Boolean(roster),
      dutyType: roster?.dutyType ?? null,
      approvedLeaves: leaves,
      holidays: holidays.map((h) => ({ id: h.id, holidayName: h.holidayName, holidayType: h.holidayType })),
    };
  }

  public async getUnavailableEmployeeIds(
    branchId: string,
    interval: { fromDateIso: string; toDateIso: string },
    db: PrismaDbClient = prisma,
  ): Promise<string[]> {
    const leaves = await db.leaveRequestDay.findMany({
      where: {
        businessDate: { gte: parseIsoDateOnly(interval.fromDateIso), lte: parseIsoDateOnly(interval.toDateIso) },
        isCancelled: false,
        deductionUnits: { gt: 0 },
        leaveRequest: { branchId, status: { in: ['APPROVED', 'PARTIALLY_CANCELLED'] } },
      },
      select: { employeeProfileId: true },
    });
    return Array.from(new Set(leaves.map((l) => l.employeeProfileId)));
  }
}

export const employeeAvailabilityService = new EmployeeAvailabilityService();
