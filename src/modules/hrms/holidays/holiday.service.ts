import ExcelJS from 'exceljs';
import type { HolidayType, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { ApiError, type ValidationErrorDetail } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getTrustedServerNow } from '../attendance/clock.js';
import { formatDateOnly, getTodayIsoDateUtc, isValidIsoCalendarDate, parseIsoDateOnly } from '../hrms.constants.js';
import { effectiveAttendanceService } from '../phase10/effective-attendance.service.js';
import { phase10NotificationService } from '../phase10/phase10-notification.service.js';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  requireAuthenticatedEmployee,
  type ExportColumn,
} from '../phase10/phase10.helpers.js';

export interface OptionalHolidayQuotaDto {
  calendarId: string;
  calendarName: string;
  year: number;
  calendarIsActive: boolean;
  maxOptionalHolidays: number;
  totalAllowed: number | null;
  isUnlimited: boolean;
  selectedCount: number;
  pendingCount: number;
  usedCount: number;
  upcomingSelectedCount: number;
  remainingAllowance: number | null;
  optionalDeadline: string | null;
  isDeadlinePassed: boolean;
  canSelectMore: boolean;
}

export interface HolidayCalendarDependencyCounts {
  holidays: number;
  activeHolidays: number;
  softDeletedHolidays: number;
  optionalHolidaySelections: number;
  activeOptionalSelections: number;
  holidayDutyAssignments: number;
  holidayImportBatches: number;
  leaveRequestDays: number;
  effectiveAttendanceDays: number;
  payrollRunEmployees: number;
  doctorScheduleExceptions: number;
  doctorAvailabilityBlocks: number;
  appointmentAffectedBookings: number;
}

export class HolidayService {
  // ==========================================================================
  // Internal Authorization & Dependency Helpers
  // ==========================================================================

  private async assertCalendarBranchScope(
    auth: AdminAuthorizationContext,
    calendarId: string,
    action: 'READ' | 'WRITE',
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    if (auth.isSuperAdmin) return;
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_HOLIDAY_MANAGEMENT', action, db);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`You do not have HR_HOLIDAY_MANAGEMENT ${action} permission for any branch`, 'FORBIDDEN');
    }
    const branchHolidays = await db.holiday.findMany({
      where: {
        organizationId: auth.organizationId,
        calendarId,
        isOrgWide: false,
      },
      select: { branches: { select: { branchId: true } } },
    });
    const allowedSet = new Set(scope.branchIds);
    for (const holiday of branchHolidays) {
      for (const b of holiday.branches) {
        if (!allowedSet.has(b.branchId)) {
          throw ApiError.forbidden(
            'You do not have permission for all branches referenced by this holiday calendar',
            'CALENDAR_BRANCH_SCOPE_DENIED',
          );
        }
      }
    }
  }

  private async inspectCalendarDependencies(
    organizationId: string,
    calendarId: string,
    db: PrismaDbClient = prisma,
  ): Promise<HolidayCalendarDependencyCounts> {
    const holidays = await db.holiday.findMany({
      where: { organizationId, calendarId },
      select: { id: true, startDate: true, endDate: true, deletedAt: true },
    });
    const activeHolidays = holidays.filter((h) => h.deletedAt === null).length;
    const softDeletedHolidays = holidays.length - activeHolidays;
    const holidayIds = holidays.map((h) => h.id);

    const [
      optionalHolidaySelections,
      activeOptionalSelections,
      holidayDutyAssignments,
      holidayImportBatches,
    ] = await Promise.all([
      db.optionalHolidaySelection.count({ where: { organizationId, calendarId } }),
      db.optionalHolidaySelection.count({
        where: { organizationId, calendarId, status: { in: ['PENDING_APPROVAL', 'SELECTED'] } },
      }),
      db.holidayDutyAssignment.count({ where: { organizationId, holiday: { calendarId } } }),
      db.holidayImportBatch.count({ where: { organizationId, calendarId } }),
    ]);

    let leaveRequestDays = 0;
    let effectiveAttendanceDays = 0;
    let payrollRunEmployees = 0;
    let doctorScheduleExceptions = 0;
    let doctorAvailabilityBlocks = 0;
    let appointmentAffectedBookings = 0;

    if (holidays.length > 0) {
      const dateRanges = holidays.map((h) => ({ gte: h.startDate, lte: h.endDate }));

      [
        leaveRequestDays,
        effectiveAttendanceDays,
        payrollRunEmployees,
        doctorScheduleExceptions,
        doctorAvailabilityBlocks,
        appointmentAffectedBookings,
      ] = await Promise.all([
        db.leaveRequestDay.count({
          where: {
            isHoliday: true,
            leaveRequest: { organizationId },
            OR: dateRanges.map((r) => ({ businessDate: r })),
          },
        }),
        db.effectiveAttendanceDay.count({
          where: {
            organizationId,
            isHoliday: true,
            OR: dateRanges.map((r) => ({ dutyDate: r })),
          },
        }),
        db.payrollRunEmployee.count({
          where: {
            organizationId,
            paidHolidayUnits: { gt: 0 },
            payrollRun: {
              payrollPeriod: {
                OR: holidays.map((h) => ({
                  periodStart: { lte: h.endDate },
                  periodEnd: { gte: h.startDate },
                })),
              },
            },
          },
        }),
        db.doctorScheduleException.count({
          where: {
            sourceType: 'HRMS_HOLIDAY',
            sourceRefId: { in: holidayIds },
            schedule: { organizationId },
          },
        }),
        db.doctorAvailabilityBlock.count({
          where: {
            organizationId,
            blockType: 'HOLIDAY',
            sourceRefId: { in: holidayIds },
          },
        }),
        db.appointmentAffectedBooking.count({
          where: {
            organizationId,
            sourceType: 'BRANCH_HOLIDAY',
            sourceRefId: { in: holidayIds },
          },
        }),
      ]);
    }

    return {
      holidays: holidays.length,
      activeHolidays,
      softDeletedHolidays,
      optionalHolidaySelections,
      activeOptionalSelections,
      holidayDutyAssignments,
      holidayImportBatches,
      leaveRequestDays,
      effectiveAttendanceDays,
      payrollRunEmployees,
      doctorScheduleExceptions,
      doctorAvailabilityBlocks,
      appointmentAffectedBookings,
    };
  }

  private buildDependencyConflictErrors(deps: HolidayCalendarDependencyCounts): ValidationErrorDetail[] {
    const errors: ValidationErrorDetail[] = [];
    if (deps.holidays > 0) {
      errors.push({
        field: 'holidays',
        message: `${deps.holidays} holiday record(s) exist (${deps.activeHolidays} active, ${deps.softDeletedHolidays} deleted)`,
      });
    }
    if (deps.optionalHolidaySelections > 0) {
      errors.push({
        field: 'optionalHolidaySelections',
        message: `${deps.optionalHolidaySelections} employee optional holiday selection record(s) exist (${deps.activeOptionalSelections} active)`,
      });
    }
    if (deps.holidayDutyAssignments > 0) {
      errors.push({
        field: 'holidayDutyAssignments',
        message: `${deps.holidayDutyAssignments} holiday duty assignment record(s) exist`,
      });
    }
    if (deps.holidayImportBatches > 0) {
      errors.push({
        field: 'holidayImportBatches',
        message: `${deps.holidayImportBatches} holiday import batch record(s) exist`,
      });
    }
    if (deps.leaveRequestDays > 0) {
      errors.push({
        field: 'leaveRequestDays',
        message: `${deps.leaveRequestDays} leave request day record(s) reference holiday dates in this calendar`,
      });
    }
    if (deps.effectiveAttendanceDays > 0) {
      errors.push({
        field: 'effectiveAttendanceDays',
        message: `${deps.effectiveAttendanceDays} attendance reconciliation record(s) reference holiday dates in this calendar`,
      });
    }
    if (deps.payrollRunEmployees > 0) {
      errors.push({
        field: 'payrollRunEmployees',
        message: `${deps.payrollRunEmployees} payroll record(s) reference paid holiday units in overlapping period(s)`,
      });
    }
    if (deps.doctorScheduleExceptions > 0) {
      errors.push({
        field: 'doctorScheduleExceptions',
        message: `${deps.doctorScheduleExceptions} doctor schedule exception record(s) reference holidays in this calendar`,
      });
    }
    if (deps.doctorAvailabilityBlocks > 0) {
      errors.push({
        field: 'doctorAvailabilityBlocks',
        message: `${deps.doctorAvailabilityBlocks} doctor availability block record(s) reference holidays in this calendar`,
      });
    }
    if (deps.appointmentAffectedBookings > 0) {
      errors.push({
        field: 'appointmentAffectedBookings',
        message: `${deps.appointmentAffectedBookings} appointment impact record(s) reference holidays in this calendar`,
      });
    }
    return errors;
  }

  private buildQuotaDto(
    calendar: {
      id: string;
      calendarName: string;
      year: number;
      isActive: boolean;
      maxOptionalHolidays: number;
      optionalDeadline: Date | null;
    },
    selections: Array<{
      status: string;
      holiday: { endDate: Date };
    }>,
    todayIso: string,
  ): OptionalHolidayQuotaDto {
    const isUnlimited = calendar.maxOptionalHolidays === 0;
    const totalAllowed = isUnlimited ? null : calendar.maxOptionalHolidays;
    let pendingCount = 0;
    let usedCount = 0;
    let upcomingSelectedCount = 0;

    for (const sel of selections) {
      if (sel.status === 'PENDING_APPROVAL') {
        pendingCount += 1;
      } else if (sel.status === 'SELECTED') {
        if (formatDateOnly(sel.holiday.endDate) < todayIso) {
          usedCount += 1;
        } else {
          upcomingSelectedCount += 1;
        }
      }
    }

    const selectedCount = pendingCount + usedCount + upcomingSelectedCount;
    const remainingAllowance = totalAllowed === null ? null : Math.max(0, totalAllowed - selectedCount);
    const optionalDeadline = calendar.optionalDeadline ? formatDateOnly(calendar.optionalDeadline) : null;
    const isDeadlinePassed = optionalDeadline !== null && optionalDeadline < todayIso;
    const canSelectMore =
      calendar.isActive && !isDeadlinePassed && (totalAllowed === null || selectedCount < totalAllowed);

    return {
      calendarId: calendar.id,
      calendarName: calendar.calendarName,
      year: calendar.year,
      calendarIsActive: calendar.isActive,
      maxOptionalHolidays: calendar.maxOptionalHolidays,
      totalAllowed,
      isUnlimited,
      selectedCount,
      pendingCount,
      usedCount,
      upcomingSelectedCount,
      remainingAllowance,
      optionalDeadline,
      isDeadlinePassed,
      canSelectMore,
    };
  }

  // ==========================================================================
  // Holiday Calendars
  // ==========================================================================

  public async createCalendar(
    auth: AdminAuthorizationContext,
    input: {
      calendarName: string;
      year: number;
      description?: string | null;
      maxOptionalHolidays: number;
      optionalDeadline?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    const duplicate = await prisma.holidayCalendar.findFirst({
      where: {
        organizationId: auth.organizationId,
        year: input.year,
        calendarName: { equals: input.calendarName, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw ApiError.conflict(
        `A holiday calendar named "${input.calendarName}" already exists for year ${input.year}`,
        'DUPLICATE_HOLIDAY_CALENDAR',
      );
    }

    const cal = await prisma.holidayCalendar.create({
      data: {
        organizationId: auth.organizationId,
        calendarName: input.calendarName,
        year: input.year,
        description: input.description ?? null,
        maxOptionalHolidays: input.maxOptionalHolidays,
        optionalDeadline: input.optionalDeadline ? parseIsoDateOnly(input.optionalDeadline) : null,
        createdBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'HOLIDAY_CALENDAR_CREATED',
      entityType: 'HolidayCalendar',
      entityId: cal.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { year: cal.year, calendarName: cal.calendarName, maxOptionalHolidays: cal.maxOptionalHolidays },
    });
    return cal;
  }

  public async listCalendars(
    auth: AdminAuthorizationContext,
    filter?: number | { year?: number; isActive?: boolean; includeInactive?: boolean },
  ) {
    const opts = typeof filter === 'number' ? { year: filter } : (filter ?? {});
    const where: Prisma.HolidayCalendarWhereInput = {
      organizationId: auth.organizationId,
      ...(opts.year !== undefined ? { year: opts.year } : {}),
    };
    if (opts.isActive !== undefined) {
      where.isActive = opts.isActive;
    } else if (opts.includeInactive === false) {
      where.isActive = true;
    }

    return prisma.holidayCalendar.findMany({
      where,
      include: { _count: { select: { holidays: true } } },
      orderBy: [{ year: 'desc' }, { calendarName: 'asc' }],
    });
  }

  public async getCalendarById(auth: AdminAuthorizationContext, id: string) {
    const cal = await prisma.holidayCalendar.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { holidays: { where: { deletedAt: null }, include: { branches: true }, orderBy: { startDate: 'asc' } } },
    });
    if (!cal) throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');
    return cal;
  }

  public async updateCalendar(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      calendarName?: string;
      year?: number;
      description?: string | null;
      maxOptionalHolidays?: number;
      optionalDeadline?: string | null;
      isActive?: boolean;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "holiday_calendars"
        WHERE "id" = ${id}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');
      }

      const existing = await tx.holidayCalendar.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');

      await this.assertCalendarBranchScope(auth, existing.id, 'WRITE', tx);

      const nextName = input.calendarName ?? existing.calendarName;
      const nextYear = input.year ?? existing.year;

      if (
        nextName.toLowerCase() !== existing.calendarName.toLowerCase() ||
        nextYear !== existing.year
      ) {
        const duplicate = await tx.holidayCalendar.findFirst({
          where: {
            organizationId: auth.organizationId,
            id: { not: existing.id },
            year: nextYear,
            calendarName: { equals: nextName, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (duplicate) {
          throw ApiError.conflict(
            `A holiday calendar named "${nextName}" already exists for year ${nextYear}`,
            'DUPLICATE_HOLIDAY_CALENDAR',
          );
        }
      }

      if (input.year !== undefined && input.year !== existing.year) {
        const yearStart = parseIsoDateOnly(`${input.year}-01-01`);
        const yearEnd = parseIsoDateOnly(`${input.year}-12-31`);
        const outOfYearCount = await tx.holiday.count({
          where: {
            organizationId: auth.organizationId,
            calendarId: existing.id,
            OR: [{ startDate: { lt: yearStart } }, { endDate: { gt: yearEnd } }],
          },
        });
        if (outOfYearCount > 0) {
          throw ApiError.conflict(
            `Cannot change calendar year to ${input.year} because ${outOfYearCount} holiday record(s) fall outside ${input.year}`,
            'HOLIDAY_CALENDAR_YEAR_CONFLICT',
          );
        }
      }

      if (
        input.maxOptionalHolidays !== undefined &&
        input.maxOptionalHolidays > 0 &&
        input.maxOptionalHolidays !== existing.maxOptionalHolidays
      ) {
        const grouped = await tx.optionalHolidaySelection.groupBy({
          by: ['employeeProfileId'],
          where: {
            organizationId: auth.organizationId,
            calendarId: existing.id,
            status: { in: ['PENDING_APPROVAL', 'SELECTED'] },
          },
          _count: { _all: true },
        });
        const maxActiveHeld = grouped.reduce((max, row) => Math.max(max, row._count._all), 0);
        if (input.maxOptionalHolidays < maxActiveHeld) {
          throw ApiError.conflict(
            `Cannot reduce optional holiday quota to ${input.maxOptionalHolidays} because an employee already holds ${maxActiveHeld} active selection(s)`,
            'OPTIONAL_HOLIDAY_QUOTA_CONFLICT',
          );
        }
      }

      const updated = await tx.holidayCalendar.update({
        where: { id: existing.id },
        data: {
          ...(input.calendarName !== undefined ? { calendarName: input.calendarName } : {}),
          ...(input.year !== undefined ? { year: input.year } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.maxOptionalHolidays !== undefined ? { maxOptionalHolidays: input.maxOptionalHolidays } : {}),
          ...(input.optionalDeadline !== undefined
            ? { optionalDeadline: input.optionalDeadline ? parseIsoDateOnly(input.optionalDeadline) : null }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        include: { _count: { select: { holidays: true } } },
      });

      const isArchiveToggle = input.isActive === false && existing.isActive === true;
      const isRestoreToggle = input.isActive === true && existing.isActive === false;
      const auditAction = isArchiveToggle
        ? 'HOLIDAY_CANCELLED'
        : isRestoreToggle
          ? 'HOLIDAY_RESTORED'
          : 'HOLIDAY_UPDATED';

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: auditAction,
          entityType: 'HolidayCalendar',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            calendarAction: isArchiveToggle
              ? 'CALENDAR_ARCHIVED'
              : isRestoreToggle
                ? 'CALENDAR_RESTORED'
                : 'CALENDAR_UPDATED',
            reason: input.reason ?? null,
            previous: {
              calendarName: existing.calendarName,
              year: existing.year,
              description: existing.description,
              maxOptionalHolidays: existing.maxOptionalHolidays,
              optionalDeadline: existing.optionalDeadline ? formatDateOnly(existing.optionalDeadline) : null,
              isActive: existing.isActive,
            },
            updated: {
              calendarName: updated.calendarName,
              year: updated.year,
              description: updated.description,
              maxOptionalHolidays: updated.maxOptionalHolidays,
              optionalDeadline: updated.optionalDeadline ? formatDateOnly(updated.optionalDeadline) : null,
              isActive: updated.isActive,
            },
          },
        },
        tx,
      );

      return updated;
    });
  }

  public async archiveCalendar(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "holiday_calendars"
        WHERE "id" = ${id}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');
      }

      const existing = await tx.holidayCalendar.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');

      await this.assertCalendarBranchScope(auth, existing.id, 'WRITE', tx);

      const updated = existing.isActive
        ? await tx.holidayCalendar.update({
            where: { id: existing.id },
            data: { isActive: false },
            include: { _count: { select: { holidays: true } } },
          })
        : await tx.holidayCalendar.findUniqueOrThrow({
            where: { id: existing.id },
            include: { _count: { select: { holidays: true } } },
          });

      if (existing.isActive) {
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'HOLIDAY_CANCELLED',
            entityType: 'HolidayCalendar',
            entityId: updated.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              calendarAction: 'CALENDAR_ARCHIVED',
              calendarName: updated.calendarName,
              year: updated.year,
              reason: reason ?? null,
            },
          },
          tx,
        );
      }

      return updated;
    });
  }

  public async restoreCalendar(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "holiday_calendars"
        WHERE "id" = ${id}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');
      }

      const existing = await tx.holidayCalendar.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');

      await this.assertCalendarBranchScope(auth, existing.id, 'WRITE', tx);

      const updated = !existing.isActive
        ? await tx.holidayCalendar.update({
            where: { id: existing.id },
            data: { isActive: true },
            include: { _count: { select: { holidays: true } } },
          })
        : await tx.holidayCalendar.findUniqueOrThrow({
            where: { id: existing.id },
            include: { _count: { select: { holidays: true } } },
          });

      if (!existing.isActive) {
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'HOLIDAY_RESTORED',
            entityType: 'HolidayCalendar',
            entityId: updated.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              calendarAction: 'CALENDAR_RESTORED',
              calendarName: updated.calendarName,
              year: updated.year,
            },
          },
          tx,
        );
      }

      return updated;
    });
  }

  public async deleteCalendar(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "holiday_calendars"
        WHERE "id" = ${id}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');
      }

      const existing = await tx.holidayCalendar.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');

      await this.assertCalendarBranchScope(auth, existing.id, 'WRITE', tx);

      const dependencies = await this.inspectCalendarDependencies(auth.organizationId, existing.id, tx);
      const blockerErrors = this.buildDependencyConflictErrors(dependencies);
      if (blockerErrors.length > 0) {
        throw new ApiError({
          statusCode: 409,
          code: 'HOLIDAY_CALENDAR_HAS_DEPENDENCIES',
          message:
            'Holiday calendar cannot be deleted because dependent historical records exist. Archive it instead to preserve history.',
          errors: blockerErrors,
        });
      }

      await tx.holidayCalendar.delete({ where: { id: existing.id } });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HOLIDAY_DELETED',
          entityType: 'HolidayCalendar',
          entityId: existing.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            calendarAction: 'CALENDAR_DELETED',
            calendarName: existing.calendarName,
            year: existing.year,
            maxOptionalHolidays: existing.maxOptionalHolidays,
          },
        },
        tx,
      );

      return {
        id: existing.id,
        calendarName: existing.calendarName,
        year: existing.year,
        deleted: true,
      };
    });
  }

  // ==========================================================================
  // Holidays CRUD, Publish, Cancel, Restore
  // ==========================================================================

  public async createHoliday(
    auth: AdminAuthorizationContext,
    input: {
      calendarId: string;
      holidayName: string;
      holidayType: HolidayType;
      startDate: string;
      endDate: string;
      startTime?: string | null;
      endTime?: string | null;
      applicableState?: string | null;
      description?: string | null;
      isOrgWide: boolean;
      branchIds: string[];
      isPaid: boolean;
      isOptional: boolean;
      dutyAllowed: boolean;
      compensatoryOffEligible: boolean;
      overtimeEligible: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    if (input.endDate < input.startDate) {
      throw ApiError.validation([{ field: 'endDate', message: 'endDate must be >= startDate' }]);
    }
    if (input.holidayType === 'HALF_DAY' && (!input.startTime || !input.endTime)) {
      throw ApiError.validation([{ field: 'startTime', message: 'Half-day holiday requires startTime and endTime' }]);
    }
    if (!input.isOrgWide && input.branchIds.length === 0) {
      throw ApiError.validation([{ field: 'branchIds', message: 'Branch-specific holiday requires at least one branchId' }]);
    }

    for (const bid of input.branchIds) {
      await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_HOLIDAY_MANAGEMENT', 'WRITE', bid);
    }

    const cal = await prisma.holidayCalendar.findFirst({
      where: { id: input.calendarId, organizationId: auth.organizationId },
    });
    if (!cal) throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');

    const startD = parseIsoDateOnly(input.startDate);
    const endD = parseIsoDateOnly(input.endDate);

    // Check duplicate holiday name + date inside org
    const dup = await prisma.holiday.findFirst({
      where: {
        organizationId: auth.organizationId,
        calendarId: cal.id,
        startDate: startD,
        holidayName: { equals: input.holidayName, mode: 'insensitive' },
        deletedAt: null,
        status: { not: 'CANCELLED' },
      },
    });
    if (dup) {
      throw ApiError.conflict('Duplicate holiday already exists for this date and name', 'DUPLICATE_HOLIDAY');
    }

    return prisma.$transaction(async (tx) => {
      const holiday = await tx.holiday.create({
        data: {
          organizationId: auth.organizationId,
          calendarId: cal.id,
          holidayName: input.holidayName,
          holidayType: input.holidayType,
          startDate: startD,
          endDate: endD,
          startTime: input.startTime ?? null,
          endTime: input.endTime ?? null,
          applicableState: input.applicableState ?? null,
          description: input.description ?? null,
          isOrgWide: input.isOrgWide,
          isPaid: input.isPaid,
          isOptional: input.isOptional || input.holidayType === 'OPTIONAL',
          dutyAllowed: input.dutyAllowed,
          compensatoryOffEligible: input.compensatoryOffEligible,
          overtimeEligible: input.overtimeEligible,
          status: 'DRAFT',
          createdBy: auth.userId,
          branches: input.branchIds.length
            ? { create: input.branchIds.map((branchId) => ({ branchId })) }
            : undefined,
          revisionHistory: {
            create: {
              revisionNumber: 1,
              action: 'CREATED',
              changedBy: auth.userId,
              newData: { holidayName: input.holidayName, startDate: input.startDate, endDate: input.endDate },
            },
          },
        },
        include: { branches: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HOLIDAY_CREATED',
          entityType: 'Holiday',
          entityId: holiday.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { holidayType: holiday.holidayType, startDate: input.startDate, isOrgWide: holiday.isOrgWide },
        },
        tx,
      );
      return holiday;
    });
  }

  public async listHolidays(auth: AdminAuthorizationContext, query: { year?: number; branchId?: string; status?: string }) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_HOLIDAY_MANAGEMENT', 'READ');
    const where: Prisma.HolidayWhereInput = {
      organizationId: auth.organizationId,
      deletedAt: null,
      ...(query.status ? { status: query.status as never } : {}),
      ...(query.year ? { calendar: { year: query.year } } : {}),
    };
    if (!scope.isSuperAdmin) {
      where.OR = [{ isOrgWide: true }, { branches: { some: { branchId: { in: scope.branchIds } } } }];
    }
    if (query.branchId) {
      where.OR = [{ isOrgWide: true }, { branches: { some: { branchId: query.branchId } } }];
    }
    return prisma.holiday.findMany({
      where,
      include: { branches: true, calendar: { select: { id: true, calendarName: true, year: true } } },
      orderBy: { startDate: 'asc' },
    });
  }

  public async getHolidayById(auth: AdminAuthorizationContext, id: string) {
    const h = await prisma.holiday.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { branches: true, revisionHistory: { orderBy: { revisionNumber: 'desc' } }, dutyAssignments: true },
    });
    if (!h) throw ApiError.notFound('Holiday not found', 'HOLIDAY_NOT_FOUND');
    return h;
  }

  public async updateHoliday(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      holidayName?: string;
      startDate?: string;
      endDate?: string;
      startTime?: string | null;
      endTime?: string | null;
      description?: string | null;
      isPaid?: boolean;
      dutyAllowed?: boolean;
      compensatoryOffEligible?: boolean;
      overtimeEligible?: boolean;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const existing = await this.getHolidayById(auth, id);
    return prisma.$transaction(async (tx) => {
      const nextRev = existing.revisionNumber + 1;
      const updated = await tx.holiday.update({
        where: { id: existing.id },
        data: {
          ...(input.holidayName !== undefined ? { holidayName: input.holidayName } : {}),
          ...(input.startDate !== undefined ? { startDate: parseIsoDateOnly(input.startDate) } : {}),
          ...(input.endDate !== undefined ? { endDate: parseIsoDateOnly(input.endDate) } : {}),
          ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
          ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isPaid !== undefined ? { isPaid: input.isPaid } : {}),
          ...(input.dutyAllowed !== undefined ? { dutyAllowed: input.dutyAllowed } : {}),
          ...(input.compensatoryOffEligible !== undefined ? { compensatoryOffEligible: input.compensatoryOffEligible } : {}),
          ...(input.overtimeEligible !== undefined ? { overtimeEligible: input.overtimeEligible } : {}),
          revisionNumber: nextRev,
        },
      });
      await tx.holidayRevisionHistory.create({
        data: {
          holidayId: existing.id,
          revisionNumber: nextRev,
          action: 'UPDATED',
          changedBy: auth.userId,
          reason: input.reason ?? null,
          previousData: { holidayName: existing.holidayName, startDate: formatDateOnly(existing.startDate), endDate: formatDateOnly(existing.endDate) },
          newData: { holidayName: updated.holidayName, startDate: formatDateOnly(updated.startDate), endDate: formatDateOnly(updated.endDate) },
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HOLIDAY_UPDATED',
          entityType: 'Holiday',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { revisionNumber: nextRev },
        },
        tx,
      );
      return updated;
    });
  }

  public async getAffectedRosters(auth: AdminAuthorizationContext, holidayId: string) {
    const h = await this.getHolidayById(auth, holidayId);
    const branchIds = h.branches.map((b) => b.branchId);
    const entries = await prisma.dutyRosterEntry.findMany({
      where: {
        organizationId: auth.organizationId,
        isPublishedActive: true,
        dutyDate: { gte: h.startDate, lte: h.endDate },
        dutyType: { not: 'WEEKLY_OFF' },
        ...(h.isOrgWide ? {} : { branchId: { in: branchIds } }),
      },
      include: {
        employeeProfile: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
        branch: { select: { id: true, branchName: true } },
      },
      orderBy: { dutyDate: 'asc' },
    });
    return { holidayId: h.id, affectedCount: entries.length, entries };
  }

  public async publishHoliday(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const existing = await this.getHolidayById(auth, id);
    if (existing.status === 'PUBLISHED') return { holiday: existing, affectedRosterCount: 0 };

    const branchIds = existing.branches.map((b) => b.branchId);
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.holiday.update({
        where: { id: existing.id },
        data: { status: 'PUBLISHED', approvedBy: auth.userId, publishedAt: getTrustedServerNow(), revisionNumber: existing.revisionNumber + 1 },
      });

      // Detect conflicting published roster entries WITHOUT silently cancelling them!
      const affected = await tx.dutyRosterEntry.findMany({
        where: {
          organizationId: auth.organizationId,
          isPublishedActive: true,
          dutyDate: { gte: existing.startDate, lte: existing.endDate },
          dutyType: { not: 'WEEKLY_OFF' },
          ...(existing.isOrgWide ? {} : { branchId: { in: branchIds } }),
        },
      });

      for (const entry of affected) {
        await tx.reconciliationConflict.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: entry.employeeProfileId,
            branchId: entry.branchId,
            dutyDate: entry.dutyDate,
            conflictType: 'HOLIDAY_ROSTER_CONFLICT',
            description: `Published holiday "${existing.holidayName}" overlaps scheduled duty entry.`,
            metadata: { holidayId: existing.id, rosterEntryId: entry.id },
          },
        });
      }

      await tx.holidayRevisionHistory.create({
        data: {
          holidayId: existing.id,
          revisionNumber: updated.revisionNumber,
          action: 'PUBLISHED',
          changedBy: auth.userId,
          newData: { status: 'PUBLISHED', affectedRosterCount: affected.length },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HOLIDAY_PUBLISHED',
          entityType: 'Holiday',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { affectedRosterCount: affected.length },
        },
        tx,
      );

      return { holiday: updated, affectedRosterCount: affected.length };
    });

    return result;
  }

  public async cancelHoliday(auth: AdminAuthorizationContext, id: string, reason: string, meta: RequestAuditMeta) {
    const existing = await this.getHolidayById(auth, id);
    return prisma.$transaction(async (tx) => {
      const nextRev = existing.revisionNumber + 1;
      const updated = await tx.holiday.update({
        where: { id: existing.id },
        data: { status: 'CANCELLED', cancelledAt: getTrustedServerNow(), cancelReason: reason, revisionNumber: nextRev },
      });
      await tx.holidayRevisionHistory.create({
        data: {
          holidayId: existing.id,
          revisionNumber: nextRev,
          action: 'CANCELLED',
          changedBy: auth.userId,
          reason,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HOLIDAY_CANCELLED',
          entityType: 'Holiday',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { reason },
        },
        tx,
      );
      return updated;
    });
  }

  public async softDeleteHoliday(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const existing = await this.getHolidayById(auth, id);
    const updated = await prisma.holiday.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'HOLIDAY_DELETED',
      entityType: 'Holiday',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async restoreHoliday(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const existing = await this.getHolidayById(auth, id);
    const updated = await prisma.holiday.update({
      where: { id: existing.id },
      data: { deletedAt: null },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'HOLIDAY_RESTORED',
      entityType: 'Holiday',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  // ==========================================================================
  // Optional Holiday Selection (Quota-safe & Concurrency-safe)
  // ==========================================================================

  public async selectOptionalHolidaySelf(auth: AdminAuthorizationContext, holidayId: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      // Lock employee row to serialize concurrent optional holiday selections against quota!
      await tx.$queryRaw`
        SELECT "id" FROM "employee_profiles" WHERE "id" = ${emp.id}::uuid FOR UPDATE
      `;

      const holiday = await tx.holiday.findFirst({
        where: { id: holidayId, organizationId: auth.organizationId, status: 'PUBLISHED', deletedAt: null },
        include: { calendar: true, branches: true },
      });
      if (!holiday) throw ApiError.notFound('Published holiday not found', 'HOLIDAY_NOT_FOUND');
      if (!holiday.isOptional) throw ApiError.badRequest('This holiday is not an optional holiday', 'NOT_OPTIONAL_HOLIDAY');

      // Share-lock the calendar so concurrent updates/deletes cannot race quota checks
      await tx.$queryRaw`
        SELECT "id" FROM "holiday_calendars" WHERE "id" = ${holiday.calendarId}::uuid FOR SHARE
      `;

      const lockedCalendar = await tx.holidayCalendar.findUnique({
        where: { id: holiday.calendarId },
      });
      if (!lockedCalendar) throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');
      if (!lockedCalendar.isActive) {
        throw ApiError.conflict(
          'This holiday calendar is archived and no longer accepts optional holiday selections',
          'HOLIDAY_CALENDAR_ARCHIVED',
        );
      }

      if (!holiday.isOrgWide) {
        const empBranchIds = new Set([
          ...emp.departmentAssignments.map((d) => d.branchId),
          ...emp.assignments.map((a) => a.branchId),
        ]);
        const eligible = holiday.branches.some((b) => empBranchIds.has(b.branchId));
        if (!eligible) {
          throw ApiError.forbidden(
            'You are not eligible for this branch-specific optional holiday',
            'HOLIDAY_BRANCH_NOT_ELIGIBLE',
          );
        }
      }

      const todayIso = getTodayIsoDateUtc();
      if (lockedCalendar.optionalDeadline && formatDateOnly(lockedCalendar.optionalDeadline) < todayIso) {
        throw ApiError.badRequest('Optional holiday selection deadline has passed', 'OPTIONAL_DEADLINE_PASSED');
      }

      const dup = await tx.optionalHolidaySelection.findFirst({
        where: {
          holidayId: holiday.id,
          employeeProfileId: emp.id,
          status: { in: ['PENDING_APPROVAL', 'SELECTED'] },
        },
      });
      if (dup) {
        throw ApiError.conflict('You have already selected this optional holiday', 'DUPLICATE_OPTIONAL_SELECTION');
      }

      // Check conflicting approved leave
      const leaveConflict = await tx.leaveRequestDay.findFirst({
        where: {
          employeeProfileId: emp.id,
          businessDate: { gte: holiday.startDate, lte: holiday.endDate },
          isCancelled: false,
          isActiveBlock: true,
        },
      });
      if (leaveConflict) {
        throw ApiError.conflict('Conflicting leave exists on this optional holiday date', 'OPTIONAL_HOLIDAY_LEAVE_CONFLICT');
      }

      // Enforce calendar quota
      const usedCount = await tx.optionalHolidaySelection.count({
        where: {
          calendarId: holiday.calendarId,
          employeeProfileId: emp.id,
          status: { in: ['PENDING_APPROVAL', 'SELECTED'] },
        },
      });
      if (lockedCalendar.maxOptionalHolidays > 0 && usedCount >= lockedCalendar.maxOptionalHolidays) {
        throw ApiError.conflict(
          `Optional holiday quota of ${lockedCalendar.maxOptionalHolidays} exceeded`,
          'OPTIONAL_HOLIDAY_QUOTA_EXCEEDED',
        );
      }

      const selection = await tx.optionalHolidaySelection.create({
        data: {
          organizationId: auth.organizationId,
          holidayId: holiday.id,
          calendarId: holiday.calendarId,
          employeeProfileId: emp.id,
          status: 'SELECTED',
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OPTIONAL_HOLIDAY_SELECTED',
          entityType: 'OptionalHolidaySelection',
          entityId: selection.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return selection;
    });
  }

  public async cancelOptionalHolidaySelf(auth: AdminAuthorizationContext, holidayId: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const sel = await prisma.optionalHolidaySelection.findFirst({
      where: {
        holidayId,
        employeeProfileId: emp.id,
        organizationId: auth.organizationId,
        status: { in: ['PENDING_APPROVAL', 'SELECTED'] },
      },
    });
    if (!sel) throw ApiError.notFound('Optional holiday selection not found', 'SELECTION_NOT_FOUND');

    const updated = await prisma.optionalHolidaySelection.update({
      where: { id: sel.id },
      data: { status: 'CANCELLED', cancelledAt: getTrustedServerNow() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'OPTIONAL_HOLIDAY_CANCELLED',
      entityType: 'OptionalHolidaySelection',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  // ==========================================================================
  // Hospital Holiday Duty Assignments
  // ==========================================================================

  public async assignHolidayDuty(
    auth: AdminAuthorizationContext,
    holidayId: string,
    input: {
      employeeProfileId: string;
      branchId: string;
      rosterEntryId?: string | null;
      dutyDate: string;
      dutyRole?: string | null;
      overtimeEligible: boolean;
      compensatoryOffEligible: boolean;
      notes?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_HOLIDAY_MANAGEMENT', 'WRITE', input.branchId);
    const h = await this.getHolidayById(auth, holidayId);

    const assignment = await prisma.holidayDutyAssignment.create({
      data: {
        organizationId: auth.organizationId,
        holidayId: h.id,
        employeeProfileId: input.employeeProfileId,
        branchId: input.branchId,
        rosterEntryId: input.rosterEntryId ?? null,
        dutyDate: parseIsoDateOnly(input.dutyDate),
        dutyRole: input.dutyRole ?? null,
        overtimeEligible: input.overtimeEligible,
        compensatoryOffEligible: input.compensatoryOffEligible,
        notes: input.notes ?? null,
        assignedBy: auth.userId,
      },
    });

    await effectiveAttendanceService.resolveEmployeeDay(auth.organizationId, input.employeeProfileId, input.dutyDate);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'HOLIDAY_DUTY_ASSIGNED',
      entityType: 'HolidayDutyAssignment',
      entityId: assignment.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { holidayId: h.id, employeeProfileId: input.employeeProfileId, dutyDate: input.dutyDate },
    });

    const emp = await prisma.employeeProfile.findUnique({ where: { id: input.employeeProfileId }, select: { userId: true } });
    if (emp) {
      await phase10NotificationService.notifyPostCommit({
        organizationId: auth.organizationId,
        recipientUserId: emp.userId,
        eventType: 'HOLIDAY_DUTY_ASSIGNED',
        title: 'Holiday Duty Assigned',
        message: `You have been assigned holiday duty on ${input.dutyDate} (${h.holidayName}).`,
        entityType: 'HolidayDutyAssignment',
        entityId: assignment.id,
      });
    }

    return assignment;
  }

  // ==========================================================================
  // Holiday Bulk Import (Template -> Preview -> Confirm as DRAFT)
  // ==========================================================================

  public async buildImportTemplate(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Holidays');
    ws.columns = [
      { header: 'Holiday Name', key: 'holidayName', width: 26 },
      { header: 'Start Date', key: 'startDate', width: 14 },
      { header: 'End Date', key: 'endDate', width: 14 },
      { header: 'Holiday Type', key: 'holidayType', width: 18 },
      { header: 'Branch Code', key: 'branchCode', width: 16 },
      { header: 'Paid', key: 'isPaid', width: 10 },
      { header: 'Optional', key: 'isOptional', width: 10 },
      { header: 'Duty Allowed', key: 'dutyAllowed', width: 14 },
      { header: 'Description', key: 'description', width: 32 },
    ];
    ws.getRow(1).font = { bold: true };
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  public async previewImport(
    auth: AdminAuthorizationContext,
    calendarId: string,
    fileName: string,
    rawRows: Array<Record<string, unknown>>,
  ) {
    if (rawRows.length > env.HRMS_HOLIDAY_IMPORT_MAX_ROWS) {
      throw ApiError.badRequest(
        `Import exceeds maximum limit of ${env.HRMS_HOLIDAY_IMPORT_MAX_ROWS} rows`,
        'IMPORT_ROW_LIMIT_EXCEEDED',
      );
    }

    const cal = await prisma.holidayCalendar.findFirst({ where: { id: calendarId, organizationId: auth.organizationId } });
    if (!cal) throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');

    const branches = await prisma.branch.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null },
      select: { id: true, branchCode: true },
    });
    const branchByCode = new Map(branches.map((b) => [b.branchCode.toUpperCase(), b]));
    const allowedScope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_HOLIDAY_MANAGEMENT', 'WRITE');

    const validItems: Array<Record<string, unknown>> = [];
    const errors: Array<{ row: number; message: string }> = [];
    const seenKeys = new Set<string>();
    const validTypes = new Set(['PUBLIC_HOLIDAY', 'FESTIVAL', 'OPTIONAL', 'RESTRICTED', 'EMERGENCY_CLOSURE', 'HALF_DAY']);

    const cellStr = (v: unknown, fallback = ''): string =>
      typeof v === 'string' ? v.trim() : typeof v === 'number' || typeof v === 'boolean' ? String(v) : fallback;

    for (let i = 0; i < rawRows.length; i += 1) {
      const r = rawRows[i]!;
      const rowNum = i + 2;
      const name = cellStr(r['Holiday Name'] ?? r.holidayName);
      const startDate = cellStr(r['Start Date'] ?? r.startDate);
      const endDate = cellStr(r['End Date'] ?? r.endDate, startDate) || startDate;
      const holidayType = cellStr(r['Holiday Type'] ?? r.holidayType, 'PUBLIC_HOLIDAY').toUpperCase();
      const branchCode = cellStr(r['Branch Code'] ?? r.branchCode).toUpperCase();

      if (!name) {
        errors.push({ row: rowNum, message: 'Holiday Name is required' });
        continue;
      }
      if (!isValidIsoCalendarDate(startDate) || !isValidIsoCalendarDate(endDate) || endDate < startDate) {
        errors.push({ row: rowNum, message: 'Invalid Start Date / End Date' });
        continue;
      }
      if (!validTypes.has(holidayType)) {
        errors.push({ row: rowNum, message: `Invalid Holiday Type: ${holidayType}` });
        continue;
      }

      let branchId: string | null = null;
      if (branchCode) {
        const b = branchByCode.get(branchCode);
        if (!b) {
          errors.push({ row: rowNum, message: `Invalid branch code: ${branchCode}` });
          continue;
        }
        if (!allowedScope.isSuperAdmin && !allowedScope.branchIds.includes(b.id)) {
          errors.push({ row: rowNum, message: `Unauthorized branch code: ${branchCode}` });
          continue;
        }
        branchId = b.id;
      }

      const dupKey = `${name.toLowerCase()}|${startDate}|${branchId ?? 'ORG'}`;
      if (seenKeys.has(dupKey)) {
        errors.push({ row: rowNum, message: 'Duplicate row in upload' });
        continue;
      }
      seenKeys.add(dupKey);

      validItems.push({
        holidayName: name,
        startDate,
        endDate,
        holidayType,
        branchId,
        isOrgWide: !branchId,
        isPaid: cellStr(r['Paid'] ?? r.isPaid, 'true').toLowerCase() !== 'false',
        isOptional: cellStr(r['Optional'] ?? r.isOptional, 'false').toLowerCase() === 'true',
        dutyAllowed: cellStr(r['Duty Allowed'] ?? r.dutyAllowed, 'false').toLowerCase() === 'true',
        description: cellStr(r['Description'] ?? r.description) || null,
      });
    }

    const batch = await prisma.holidayImportBatch.create({
      data: {
        organizationId: auth.organizationId,
        calendarId: cal.id,
        uploadedBy: auth.userId,
        fileName,
        totalRows: rawRows.length,
        validRows: validItems.length,
        errorRows: errors.length,
        previewData: validItems as Prisma.InputJsonValue,
        errors,
        status: 'PREVIEWED',
      },
    });

    return batch;
  }

  public async confirmImport(auth: AdminAuthorizationContext, batchId: string, meta: RequestAuditMeta) {
    const batch = await prisma.holidayImportBatch.findFirst({
      where: { id: batchId, organizationId: auth.organizationId },
    });
    if (!batch) throw ApiError.notFound('Import batch not found', 'IMPORT_BATCH_NOT_FOUND');
    if (batch.status === 'CONFIRMED') return batch;

    const items = (batch.previewData as Array<Record<string, unknown>>) ?? [];
    let importedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const item of items) {
        const bId = item.branchId as string | null;
        await tx.holiday.create({
          data: {
            organizationId: auth.organizationId,
            calendarId: batch.calendarId,
            holidayName: String(item.holidayName),
            holidayType: item.holidayType as HolidayType,
            startDate: parseIsoDateOnly(String(item.startDate)),
            endDate: parseIsoDateOnly(String(item.endDate)),
            isOrgWide: Boolean(item.isOrgWide),
            isPaid: Boolean(item.isPaid),
            isOptional: Boolean(item.isOptional),
            dutyAllowed: Boolean(item.dutyAllowed),
            description: (item.description as string | null) ?? null,
            status: 'DRAFT', // NEVER auto-publish imported holidays!
            createdBy: auth.userId,
            branches: bId ? { create: [{ branchId: bId }] } : undefined,
          },
        });
        importedCount += 1;
      }

      await tx.holidayImportBatch.update({
        where: { id: batch.id },
        data: { status: 'CONFIRMED', importedRows: importedCount, confirmedAt: getTrustedServerNow() },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HOLIDAY_IMPORTED',
          entityType: 'HolidayImportBatch',
          entityId: batch.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { importedCount },
        },
        tx,
      );
    });

    return prisma.holidayImportBatch.findUnique({ where: { id: batch.id } });
  }

  // ==========================================================================
  // Employee Self-Service, Dashboards & Export
  // ==========================================================================

  public async listSelfHolidays(auth: AdminAuthorizationContext, upcomingOnly = false) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const branchIds = Array.from(
      new Set([
        ...emp.departmentAssignments.map((d) => d.branchId),
        ...emp.assignments.map((a) => a.branchId),
      ]),
    );
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    return prisma.holiday.findMany({
      where: {
        organizationId: auth.organizationId,
        status: 'PUBLISHED',
        deletedAt: null,
        ...(upcomingOnly ? { endDate: { gte: today } } : {}),
        OR: [{ isOrgWide: true }, { branches: { some: { branchId: { in: branchIds } } } }],
      },
      include: { branches: true },
      orderBy: { startDate: 'asc' },
    });
  }

  private async computeSelfOptionalContext(
    auth: AdminAuthorizationContext,
    query: { year?: number; calendarId?: string },
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const branchIds = Array.from(
      new Set([
        ...emp.departmentAssignments.map((d) => d.branchId),
        ...emp.assignments.map((a) => a.branchId),
      ]),
    );
    const todayIso = getTodayIsoDateUtc();

    if (query.calendarId) {
      const requestedCal = await prisma.holidayCalendar.findFirst({
        where: { id: query.calendarId, organizationId: auth.organizationId },
      });
      if (!requestedCal) {
        throw ApiError.notFound('Holiday calendar not found', 'HOLIDAY_CALENDAR_NOT_FOUND');
      }
    }

    const optionalHolidays = await prisma.holiday.findMany({
      where: {
        organizationId: auth.organizationId,
        status: 'PUBLISHED',
        deletedAt: null,
        isOptional: true,
        ...(query.calendarId ? { calendarId: query.calendarId } : {}),
        ...(query.year ? { calendar: { year: query.year } } : {}),
        OR: [{ isOrgWide: true }, { branches: { some: { branchId: { in: branchIds } } } }],
      },
      include: { branches: true },
      orderBy: { startDate: 'asc' },
    });

    const referencedCalendarIds = Array.from(new Set(optionalHolidays.map((h) => h.calendarId)));
    const calendarWhere: Prisma.HolidayCalendarWhereInput = {
      organizationId: auth.organizationId,
      ...(query.calendarId
        ? { id: query.calendarId }
        : query.year !== undefined
          ? { year: query.year }
          : referencedCalendarIds.length > 0
            ? { id: { in: referencedCalendarIds } }
            : { isActive: true }),
    };

    const calendars = await prisma.holidayCalendar.findMany({
      where: calendarWhere,
      orderBy: [{ isActive: 'desc' }, { year: 'desc' }, { calendarName: 'asc' }],
    });

    const targetCalendarIds = calendars.map((c) => c.id);
    const activeSelections = targetCalendarIds.length
      ? await prisma.optionalHolidaySelection.findMany({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            calendarId: { in: targetCalendarIds },
            status: { in: ['PENDING_APPROVAL', 'SELECTED'] },
          },
          include: {
            holiday: { select: { id: true, endDate: true } },
          },
        })
      : [];

    const selectionsByCalendar = new Map<string, typeof activeSelections>();
    const selectionByHolidayId = new Map<string, (typeof activeSelections)[number]>();
    for (const sel of activeSelections) {
      selectionByHolidayId.set(sel.holidayId, sel);
      const list = selectionsByCalendar.get(sel.calendarId) ?? [];
      list.push(sel);
      selectionsByCalendar.set(sel.calendarId, list);
    }

    const quotaByCalendarId = new Map<string, OptionalHolidayQuotaDto>();
    const quotas: OptionalHolidayQuotaDto[] = [];
    for (const cal of calendars) {
      const dto = this.buildQuotaDto(cal, selectionsByCalendar.get(cal.id) ?? [], todayIso);
      quotaByCalendarId.set(cal.id, dto);
      quotas.push(dto);
    }

    const primaryQuota: OptionalHolidayQuotaDto | null =
      (query.calendarId ? quotaByCalendarId.get(query.calendarId) : undefined) ??
      quotas.find((q) => q.calendarIsActive) ??
      quotas[0] ??
      null;

    return { optionalHolidays, selectionByHolidayId, quotaByCalendarId, quotas, primaryQuota };
  }

  public async listSelfOptionalHolidaysWithQuota(
    auth: AdminAuthorizationContext,
    query: { year?: number; calendarId?: string } = {},
  ) {
    const ctx = await this.computeSelfOptionalContext(auth, query);
    const items = ctx.optionalHolidays.map((h) => {
      const sel = ctx.selectionByHolidayId.get(h.id);
      return {
        ...h,
        isSelected: Boolean(sel),
        selectionStatus: sel?.status ?? null,
        quota: ctx.quotaByCalendarId.get(h.calendarId) ?? null,
      };
    });
    return {
      items,
      primaryQuota: ctx.primaryQuota,
      quotas: ctx.quotas,
    };
  }

  public async getSelfOptionalHolidayQuota(
    auth: AdminAuthorizationContext,
    query: { year?: number; calendarId?: string } = {},
  ) {
    const ctx = await this.computeSelfOptionalContext(auth, query);
    if (!ctx.primaryQuota) {
      return {
        calendarId: null,
        calendarName: null,
        year: query.year ?? null,
        calendarIsActive: false,
        maxOptionalHolidays: 0,
        totalAllowed: null,
        isUnlimited: false,
        selectedCount: 0,
        pendingCount: 0,
        usedCount: 0,
        upcomingSelectedCount: 0,
        remainingAllowance: null,
        optionalDeadline: null,
        isDeadlinePassed: false,
        canSelectMore: false,
        quotas: ctx.quotas,
      };
    }
    return {
      ...ctx.primaryQuota,
      quotas: ctx.quotas,
    };
  }

  public async getDashboard(auth: AdminAuthorizationContext) {
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const [upcomingHolidays, totalPublished, holidayDuties] = await Promise.all([
      prisma.holiday.count({ where: { organizationId: auth.organizationId, status: 'PUBLISHED', deletedAt: null, startDate: { gte: today } } }),
      prisma.holiday.count({ where: { organizationId: auth.organizationId, status: 'PUBLISHED', deletedAt: null } }),
      prisma.holidayDutyAssignment.count({ where: { organizationId: auth.organizationId, dutyDate: { gte: today } } }),
    ]);
    return { upcomingHolidays, totalPublished, holidayDuties };
  }

  public async exportHolidays(auth: AdminAuthorizationContext, format: 'csv' | 'xlsx', meta: RequestAuditMeta) {
    const items = await prisma.holiday.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null },
      orderBy: { startDate: 'asc' },
    });
    const rows = items.map((h) => ({
      holidayName: h.holidayName,
      holidayType: h.holidayType,
      startDate: formatDateOnly(h.startDate),
      endDate: formatDateOnly(h.endDate),
      isOrgWide: h.isOrgWide ? 'YES' : 'NO',
      isPaid: h.isPaid ? 'YES' : 'NO',
      isOptional: h.isOptional ? 'YES' : 'NO',
      status: h.status,
    }));
    const cols: Array<ExportColumn<(typeof rows)[number]>> = [
      { key: 'holidayName', header: 'Holiday Name', width: 26 },
      { key: 'holidayType', header: 'Type', width: 18 },
      { key: 'startDate', header: 'Start Date', width: 14 },
      { key: 'endDate', header: 'End Date', width: 14 },
      { key: 'isOrgWide', header: 'Org Wide', width: 10 },
      { key: 'isPaid', header: 'Paid', width: 10 },
      { key: 'isOptional', header: 'Optional', width: 10 },
      { key: 'status', header: 'Status', width: 14 },
    ];
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PHASE10_REPORT_EXPORTED',
      entityType: 'HolidayReport',
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { format, rowCount: rows.length },
    });
    if (format === 'xlsx') {
      return {
        buffer: await buildXlsxBuffer('Holiday Calendar', cols, rows),
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileName: `holidays-${getTodayIsoDateUtc()}.xlsx`,
      };
    }
    return {
      buffer: buildCsvBuffer(cols, rows),
      contentType: 'text/csv; charset=utf-8',
      fileName: `holidays-${getTodayIsoDateUtc()}.csv`,
    };
  }
}

export const holidayService = new HolidayService();
