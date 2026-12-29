import ExcelJS from 'exceljs';
import type { HolidayType, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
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

export class HolidayService {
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
      metadata: { year: cal.year },
    });
    return cal;
  }

  public async listCalendars(auth: AdminAuthorizationContext, year?: number) {
    return prisma.holidayCalendar.findMany({
      where: { organizationId: auth.organizationId, ...(year ? { year } : {}) },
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

      const todayIso = getTodayIsoDateUtc();
      if (holiday.calendar.optionalDeadline && formatDateOnly(holiday.calendar.optionalDeadline) < todayIso) {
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
      if (holiday.calendar.maxOptionalHolidays > 0 && usedCount >= holiday.calendar.maxOptionalHolidays) {
        throw ApiError.conflict(
          `Optional holiday quota of ${holiday.calendar.maxOptionalHolidays} exceeded`,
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
