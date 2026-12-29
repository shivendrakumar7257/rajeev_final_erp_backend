import type { DutyType, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { emailService } from '../../../services/email/email.service.js';
import {
  buildRosterNotificationEmail,
  buildShiftSwapNotificationEmail,
} from '../../../services/email/templates/hrms-phase9.template.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getTrustedServerNow } from '../attendance/clock.js';
import {
  getDutyDateInTimezone,
  listIsoDatesInRange,
  resolveLocalDateTimeToUtc,
} from '../attendance/timezone.utils.js';
import {
  diffDaysBetweenIsoDates,
  formatDateOnly,
  isPgErrorCode,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { policyResolverService } from '../policies/policy-resolver.service.js';

interface ResolvedSegmentSpec {
  segmentOrder: number;
  label: string | null;
  scheduledStartAt: Date;
  scheduledEndAt: Date;
}

export class RosterService {
  private async resolveBranchTimezone(
    organizationId: string,
    branchId: string,
    dateIso: string,
    db: PrismaDbClient = prisma,
  ): Promise<{ timezone: string; policySnapshot: Record<string, unknown> }> {
    const policy = await policyResolverService.resolveEffectivePolicy(
      organizationId,
      branchId,
      dateIso,
      db,
    );
    const org = await db.organization.findUnique({
      where: { id: organizationId },
      select: { timezone: true },
    });
    const timezone = policy.effectiveSettings?.timezone ?? org?.timezone ?? 'Asia/Kolkata';

    return {
      timezone,
      policySnapshot: {
        policyVersionId: policy.branchPolicy?.versionId ?? policy.organizationPolicy?.versionId ?? null,
        organizationPolicyVersionId: policy.organizationPolicy?.versionId ?? null,
        branchPolicyVersionId: policy.branchPolicy?.versionId ?? null,
        timezone,
        gracePeriodMinutes: policy.effectiveSettings?.gracePeriodMinutes ?? 0,
        defaultWorkingMinutes: policy.effectiveSettings?.defaultWorkingMinutes ?? 480,
        defaultBreakMinutes: policy.effectiveSettings?.defaultBreakMinutes ?? 60,
        minimumHalfDayMinutes: policy.effectiveSettings?.minimumHalfDayMinutes ?? 240,
        minimumFullDayMinutes: policy.effectiveSettings?.minimumFullDayMinutes ?? 420,
        earlyCheckoutToleranceMinutes: policy.effectiveSettings?.earlyCheckoutToleranceMinutes ?? 0,
        multipleBreaksAllowed: policy.effectiveSettings?.multipleBreaksAllowed ?? true,
        overtimeEnabled: policy.effectiveSettings?.overtimeEnabled ?? false,
        gpsAttendanceEnabled: policy.effectiveSettings?.gpsAttendanceEnabled ?? false,
        geofenceEnabled: policy.effectiveSettings?.geofenceEnabled ?? false,
        geofenceRadiusMeters: policy.effectiveSettings?.geofenceRadiusMeters ?? null,
        selfieAttendanceEnabled: policy.effectiveSettings?.selfieAttendanceEnabled ?? false,
        manualAttendanceAllowed: policy.effectiveSettings?.manualAttendanceAllowed ?? true,
      },
    };
  }

  private async resolveShiftScheduleForDate(
    organizationId: string,
    branchId: string,
    shiftId: string,
    dutyDateIso: string,
    timezone: string,
    db: PrismaDbClient = prisma,
  ) {
    const shift = await db.shift.findFirst({
      where: {
        id: shiftId,
        organizationId,
        deletedAt: null,
        isActive: true,
        branches: { some: { branchId } },
      },
      include: {
        versions: {
          orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
          include: { segments: { orderBy: { segmentOrder: 'asc' } } },
        },
      },
    });
    if (!shift) {
      throw ApiError.validation([
        {
          field: 'shiftId',
          message: 'Shift must be active and assigned to the roster branch',
        },
      ]);
    }

    const version = shift.versions.find((v) => {
      const from = formatDateOnly(v.effectiveFrom);
      const to = v.effectiveTo ? formatDateOnly(v.effectiveTo) : null;
      return from <= dutyDateIso && (!to || to >= dutyDateIso);
    });
    if (!version) {
      throw ApiError.validation([
        {
          field: 'shiftId',
          message: `No effective version of shift "${shift.shiftName}" exists for date ${dutyDateIso}`,
        },
      ]);
    }

    const segments: ResolvedSegmentSpec[] = [];
    if (shift.shiftType === 'SPLIT' && version.segments.length > 0) {
      for (const seg of version.segments) {
        segments.push({
          segmentOrder: seg.segmentOrder,
          label: seg.label,
          scheduledStartAt: resolveLocalDateTimeToUtc(dutyDateIso, seg.startTime, timezone, 0),
          scheduledEndAt: resolveLocalDateTimeToUtc(
            dutyDateIso,
            seg.endTime,
            timezone,
            seg.endsNextDay ? 1 : 0,
          ),
        });
      }
    } else if (version.startTime && version.endTime) {
      segments.push({
        segmentOrder: 1,
        label: null,
        scheduledStartAt: resolveLocalDateTimeToUtc(dutyDateIso, version.startTime, timezone, 0),
        scheduledEndAt: resolveLocalDateTimeToUtc(
          dutyDateIso,
          version.endTime,
          timezone,
          version.endsNextDay ? 1 : 0,
        ),
      });
    } else if (shift.shiftType === 'FLEXIBLE') {
      // Flexible shift: anchor full-day UTC window for conflict detection
      segments.push({
        segmentOrder: 1,
        label: 'Flexible',
        scheduledStartAt: resolveLocalDateTimeToUtc(dutyDateIso, '00:00', timezone, 0),
        scheduledEndAt: resolveLocalDateTimeToUtc(
          dutyDateIso,
          '00:00',
          timezone,
          1,
        ),
      });
    }

    const scheduledStartAt = segments.length > 0 ? segments[0]!.scheduledStartAt : null;
    const scheduledEndAt =
      segments.length > 0 ? segments[segments.length - 1]!.scheduledEndAt : null;

    const shiftSnapshot = {
      shiftId: shift.id,
      shiftCode: shift.shiftCode,
      shiftName: shift.shiftName,
      shiftType: shift.shiftType,
      shiftVersionId: version.id,
      versionNumber: version.versionNumber,
      startTime: version.startTime,
      endTime: version.endTime,
      endsNextDay: version.endsNextDay,
      gracePeriodMinutes: version.gracePeriodMinutes,
      defaultBreakMinutes: version.defaultBreakMinutes,
      minimumFullDayMinutes: version.minimumFullDayMinutes,
      minimumHalfDayMinutes: version.minimumHalfDayMinutes,
      earlyExitToleranceMinutes: version.earlyExitToleranceMinutes,
      earlyCheckInWindowMinutes: version.earlyCheckInWindowMinutes,
      maximumLateCheckInMinutes: version.maximumLateCheckInMinutes,
      maximumCheckoutDelayMinutes: version.maximumCheckoutDelayMinutes,
      multipleBreaksAllowed: version.multipleBreaksAllowed,
      breakPaid: version.breakPaid,
      overtimeEligible: version.overtimeEligible,
      flexibleRequiredWorkingMinutes: version.flexibleRequiredWorkingMinutes,
      segments: segments.map((s) => ({
        segmentOrder: s.segmentOrder,
        label: s.label,
        scheduledStartAt: s.scheduledStartAt.toISOString(),
        scheduledEndAt: s.scheduledEndAt.toISOString(),
      })),
    };

    return {
      shift,
      version,
      segments,
      scheduledStartAt,
      scheduledEndAt,
      shiftSnapshot,
    };
  }

  private async verifyEligibleEmployee(
    organizationId: string,
    employeeProfileId: string,
    db: PrismaDbClient = prisma,
  ) {
    const emp = await db.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId },
      include: { user: { select: { id: true, fullName: true, email: true, isActive: true } } },
    });
    if (!emp) {
      throw ApiError.notFound('Employee not found in this organization', 'EMPLOYEE_NOT_FOUND');
    }
    if (!emp.user.isActive) {
      throw ApiError.validation([
        { field: 'employeeProfileId', message: 'Cannot assign duties to an inactive employee' },
      ]);
    }
    return emp;
  }

  private async notifyEmployeeRosterChange(
    employee: { user: { fullName: string; email: string } },
    branchName: string,
    rosterName: string,
    periodStart: string,
    periodEnd: string,
    actionLabel: string,
  ): Promise<void> {
    const tpl = buildRosterNotificationEmail({
      employeeName: employee.user.fullName,
      branchName,
      rosterName,
      periodStart,
      periodEnd,
      actionLabel,
    });
    await emailService
      .sendEmail({ to: employee.user.email, ...tpl })
      .catch(() => undefined);
  }

  public async createRoster(
    auth: AdminAuthorizationContext,
    input: { branchId: string; rosterName: string; periodStart: string; periodEnd: string },
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_DUTY_ROSTER',
      'WRITE',
      input.branchId,
    );

    const roster = await prisma.$transaction(async (tx) => {
      const created = await tx.dutyRoster.create({
        data: {
          organizationId: auth.organizationId,
          branchId: input.branchId,
          rosterName: input.rosterName,
          periodStart: parseIsoDateOnly(input.periodStart),
          periodEnd: parseIsoDateOnly(input.periodEnd),
          status: 'DRAFT',
          createdBy: auth.userId,
        },
        include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
      });

      await tx.dutyRosterChangeHistory.create({
        data: {
          organizationId: auth.organizationId,
          rosterId: created.id,
          action: 'ROSTER_CREATED',
          changedBy: auth.userId,
          newData: {
            rosterName: created.rosterName,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
            status: 'DRAFT',
          },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ROSTER_CREATED',
          entityType: 'DutyRoster',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { branchId: input.branchId, periodStart: input.periodStart, periodEnd: input.periodEnd },
        },
        tx,
      );

      return created;
    });

    return {
      ...roster,
      periodStart: formatDateOnly(roster.periodStart),
      periodEnd: formatDateOnly(roster.periodEnd),
      createdAt: roster.createdAt.toISOString(),
      updatedAt: roster.updatedAt.toISOString(),
    };
  }

  public async listRosters(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      branchId?: string;
      status?: 'DRAFT' | 'PUBLISHED' | 'CANCELLED' | 'ARCHIVED';
      startDate?: string;
      endDate?: string;
      search?: string;
    },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DUTY_ROSTER',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DUTY_ROSTER READ permission', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('Branch access denied', 'FORBIDDEN');
    }

    const where: Prisma.DutyRosterWhereInput = {
      organizationId: auth.organizationId,
      ...(query.branchId
        ? { branchId: query.branchId }
        : scope.isSuperAdmin
          ? {}
          : { branchId: { in: scope.branchIds } }),
      ...(query.status ? { status: query.status } : {}),
      ...(query.startDate ? { periodEnd: { gte: parseIsoDateOnly(query.startDate) } } : {}),
      ...(query.endDate ? { periodStart: { lte: parseIsoDateOnly(query.endDate) } } : {}),
      ...(query.search
        ? { rosterName: { contains: query.search, mode: 'insensitive' } }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.dutyRoster.count({ where }),
      prisma.dutyRoster.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }],
        include: {
          branch: { select: { id: true, branchCode: true, branchName: true } },
          _count: { select: { entries: true } },
        },
      }),
    ]);

    return {
      items: items.map((r) => ({
        id: r.id,
        rosterName: r.rosterName,
        branch: r.branch,
        periodStart: formatDateOnly(r.periodStart),
        periodEnd: formatDateOnly(r.periodEnd),
        status: r.status,
        versionNumber: r.versionNumber,
        entryCount: r._count.entries,
        publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  public async getRosterById(auth: AdminAuthorizationContext, rosterId: string) {
    const roster = await prisma.dutyRoster.findFirst({
      where: { id: rosterId, organizationId: auth.organizationId },
      include: {
        branch: { select: { id: true, branchCode: true, branchName: true } },
        entries: {
          orderBy: [{ dutyDate: 'asc' }, { scheduledStartAt: 'asc' }],
          include: {
            employeeProfile: {
              select: {
                id: true,
                employeeCode: true,
                user: { select: { fullName: true } },
              },
            },
            shift: { select: { id: true, shiftCode: true, shiftName: true, shiftType: true } },
            department: { select: { id: true, departmentName: true } },
            segments: { orderBy: { segmentOrder: 'asc' } },
          },
        },
      },
    });
    if (!roster) {
      throw ApiError.notFound('Duty roster not found', 'ROSTER_NOT_FOUND');
    }
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_DUTY_ROSTER',
      'READ',
      roster.branchId,
    );

    return {
      ...roster,
      periodStart: formatDateOnly(roster.periodStart),
      periodEnd: formatDateOnly(roster.periodEnd),
      publishedAt: roster.publishedAt ? roster.publishedAt.toISOString() : null,
      cancelledAt: roster.cancelledAt ? roster.cancelledAt.toISOString() : null,
      createdAt: roster.createdAt.toISOString(),
      updatedAt: roster.updatedAt.toISOString(),
      entries: roster.entries.map((e) => ({
        ...e,
        dutyDate: formatDateOnly(e.dutyDate),
        scheduledStartAt: e.scheduledStartAt ? e.scheduledStartAt.toISOString() : null,
        scheduledEndAt: e.scheduledEndAt ? e.scheduledEndAt.toISOString() : null,
        segments: e.segments.map((s) => ({
          id: s.id,
          segmentOrder: s.segmentOrder,
          label: s.label,
          scheduledStartAt: s.scheduledStartAt.toISOString(),
          scheduledEndAt: s.scheduledEndAt.toISOString(),
        })),
      })),
    };
  }

  public async updateRoster(
    auth: AdminAuthorizationContext,
    rosterId: string,
    input: { rosterName?: string; periodStart?: string; periodEnd?: string },
    meta: RequestAuditMeta,
  ) {
    const roster = await prisma.dutyRoster.findFirst({
      where: { id: rosterId, organizationId: auth.organizationId },
    });
    if (!roster) throw ApiError.notFound('Duty roster not found', 'ROSTER_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_DUTY_ROSTER', 'WRITE', roster.branchId);
    if (roster.status !== 'DRAFT') {
      throw ApiError.conflict('Only DRAFT rosters can be edited directly', 'ROSTER_NOT_DRAFT');
    }

    const nextStart = input.periodStart ?? formatDateOnly(roster.periodStart);
    const nextEnd = input.periodEnd ?? formatDateOnly(roster.periodEnd);
    if (nextEnd < nextStart) {
      throw ApiError.validation([{ field: 'periodEnd', message: 'periodEnd must be >= periodStart' }]);
    }

    await prisma.$transaction(async (tx) => {
      await tx.dutyRoster.update({
        where: { id: rosterId },
        data: {
          ...(input.rosterName ? { rosterName: input.rosterName } : {}),
          periodStart: parseIsoDateOnly(nextStart),
          periodEnd: parseIsoDateOnly(nextEnd),
        },
      });
      await tx.dutyRosterChangeHistory.create({
        data: {
          organizationId: auth.organizationId,
          rosterId,
          action: 'ROSTER_UPDATED',
          changedBy: auth.userId,
          previousData: {
            rosterName: roster.rosterName,
            periodStart: formatDateOnly(roster.periodStart),
            periodEnd: formatDateOnly(roster.periodEnd),
          },
          newData: { rosterName: input.rosterName ?? roster.rosterName, periodStart: nextStart, periodEnd: nextEnd },
        },
      });
      void meta;
    });

    return this.getRosterById(auth, rosterId);
  }

  public async addRosterEntry(
    auth: AdminAuthorizationContext,
    rosterId: string,
    input: {
      employeeProfileId: string;
      departmentId?: string | null;
      shiftId?: string | null;
      dutyDate: string;
      dutyType: DutyType;
      notes?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    const roster = await prisma.dutyRoster.findFirst({
      where: { id: rosterId, organizationId: auth.organizationId },
    });
    if (!roster) throw ApiError.notFound('Duty roster not found', 'ROSTER_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_DUTY_ROSTER', 'WRITE', roster.branchId);
    if (roster.status === 'CANCELLED' || roster.status === 'ARCHIVED') {
      throw ApiError.conflict('Cannot add entries to a cancelled or archived roster', 'ROSTER_CLOSED');
    }

    const startIso = formatDateOnly(roster.periodStart);
    const endIso = formatDateOnly(roster.periodEnd);
    if (input.dutyDate < startIso || input.dutyDate > endIso) {
      throw ApiError.validation([
        {
          field: 'dutyDate',
          message: `dutyDate must fall within roster period (${startIso} to ${endIso})`,
        },
      ]);
    }

    await this.verifyEligibleEmployee(auth.organizationId, input.employeeProfileId);

    const { timezone, policySnapshot } = await this.resolveBranchTimezone(
      auth.organizationId,
      roster.branchId,
      input.dutyDate,
    );

    const resolved =
      input.dutyType === 'WEEKLY_OFF'
        ? null
        : await this.resolveShiftScheduleForDate(
            auth.organizationId,
            roster.branchId,
            input.shiftId!,
            input.dutyDate,
            timezone,
          );

    // Check duplicate assignment in same roster on same date & shift
    const existingDup = await prisma.dutyRosterEntry.findFirst({
      where: {
        rosterId,
        employeeProfileId: input.employeeProfileId,
        dutyDate: parseIsoDateOnly(input.dutyDate),
        shiftId: resolved ? resolved.shift.id : null,
        dutyType: input.dutyType,
        status: 'SCHEDULED',
      },
    });
    if (existingDup) {
      throw ApiError.conflict(
        'Duplicate duty assignment already exists for this employee on the selected date',
        'DUPLICATE_ROSTER_ENTRY',
      );
    }

    // If roster is already PUBLISHED, reject overlapping entries immediately
    if (roster.status === 'PUBLISHED' && resolved && resolved.segments.length > 0) {
      for (const seg of resolved.segments) {
        const overlap = await prisma.dutyRosterSegment.findFirst({
          where: {
            employeeProfileId: input.employeeProfileId,
            isPublishedActive: true,
            scheduledStartAt: { lt: seg.scheduledEndAt },
            scheduledEndAt: { gt: seg.scheduledStartAt },
          },
        });
        if (overlap) {
          throw ApiError.conflict(
            'Duty overlaps an existing published assignment for this employee',
            'ROSTER_CONFLICT',
          );
        }
      }
    }

    try {
      const entry = await prisma.$transaction(async (tx) => {
        const created = await tx.dutyRosterEntry.create({
          data: {
            organizationId: auth.organizationId,
            rosterId,
            employeeProfileId: input.employeeProfileId,
            branchId: roster.branchId,
            departmentId: input.departmentId ?? null,
            shiftId: resolved?.shift.id ?? null,
            shiftVersionId: resolved?.version.id ?? null,
            dutyDate: parseIsoDateOnly(input.dutyDate),
            scheduledStartAt: resolved?.scheduledStartAt ?? null,
            scheduledEndAt: resolved?.scheduledEndAt ?? null,
            timezone,
            dutyType: input.dutyType,
            status: 'SCHEDULED',
            isPublishedActive: roster.status === 'PUBLISHED',
            shiftSnapshot: resolved ? (resolved.shiftSnapshot as Prisma.InputJsonValue) : undefined,
            policySnapshot: policySnapshot as Prisma.InputJsonValue,
            notes: input.notes ?? null,
            assignedBy: auth.userId,
            ...(resolved && resolved.segments.length > 0
              ? {
                  segments: {
                    create: resolved.segments.map((s) => ({
                      organizationId: auth.organizationId,
                      employeeProfileId: input.employeeProfileId,
                      segmentOrder: s.segmentOrder,
                      label: s.label,
                      scheduledStartAt: s.scheduledStartAt,
                      scheduledEndAt: s.scheduledEndAt,
                      isPublishedActive: roster.status === 'PUBLISHED',
                    })),
                  },
                }
              : {}),
          },
          include: { segments: { orderBy: { segmentOrder: 'asc' } } },
        });

        await tx.dutyRosterChangeHistory.create({
          data: {
            organizationId: auth.organizationId,
            rosterId,
            entryId: created.id,
            action: 'ENTRY_ASSIGNED',
            changedBy: auth.userId,
            newData: {
              employeeProfileId: input.employeeProfileId,
              dutyDate: input.dutyDate,
              dutyType: input.dutyType,
              shiftId: resolved?.shift.id ?? null,
            },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ROSTER_ENTRY_ASSIGNED',
            entityType: 'DutyRosterEntry',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              rosterId,
              branchId: roster.branchId,
              employeeProfileId: input.employeeProfileId,
              dutyDate: input.dutyDate,
            },
          },
          tx,
        );

        return created;
      });

      return {
        ...entry,
        dutyDate: formatDateOnly(entry.dutyDate),
        scheduledStartAt: entry.scheduledStartAt ? entry.scheduledStartAt.toISOString() : null,
        scheduledEndAt: entry.scheduledEndAt ? entry.scheduledEndAt.toISOString() : null,
      };
    } catch (err) {
      if (isPgErrorCode(err, '23P01')) {
        throw ApiError.conflict(
          'Duty overlaps an existing published assignment for this employee',
          'ROSTER_CONFLICT',
        );
      }
      throw err;
    }
  }

  public async addBulkRosterEntries(
    auth: AdminAuthorizationContext,
    rosterId: string,
    input: {
      entries?: Array<{
        employeeProfileId: string;
        departmentId?: string | null;
        shiftId?: string | null;
        dutyDate: string;
        dutyType: DutyType;
        notes?: string | null;
      }>;
      employeeProfileIds?: string[];
      departmentId?: string;
      shiftId?: string;
      rotationPatternId?: string;
      startDate?: string;
      endDate?: string;
      dutyType: DutyType;
    },
    meta: RequestAuditMeta,
  ) {
    const itemsToCreate: Array<{
      employeeProfileId: string;
      departmentId?: string | null;
      shiftId?: string | null;
      dutyDate: string;
      dutyType: DutyType;
      notes?: string | null;
    }> = [];

    if (input.entries && input.entries.length > 0) {
      itemsToCreate.push(...input.entries);
    } else if (input.employeeProfileIds && input.startDate && input.endDate) {
      const dates = listIsoDatesInRange(input.startDate, input.endDate);
      if (input.rotationPatternId) {
        const pattern = await prisma.shiftRotationPattern.findFirst({
          where: { id: input.rotationPatternId, organizationId: auth.organizationId, isActive: true },
          include: { days: true },
        });
        if (!pattern) {
          throw ApiError.notFound('Rotation pattern not found', 'ROTATION_PATTERN_NOT_FOUND');
        }
        const dayMap = new Map(pattern.days.map((d) => [d.dayIndex, d]));
        const anchorIso = formatDateOnly(pattern.anchorDate);
        for (const empId of input.employeeProfileIds) {
          for (const dateIso of dates) {
            const offset = diffDaysBetweenIsoDates(anchorIso, dateIso);
            const idx = ((offset % pattern.cycleLengthDays) + pattern.cycleLengthDays) % pattern.cycleLengthDays;
            const rule = dayMap.get(idx);
            if (!rule || rule.isWeeklyOff) {
              itemsToCreate.push({
                employeeProfileId: empId,
                departmentId: input.departmentId ?? null,
                shiftId: null,
                dutyDate: dateIso,
                dutyType: 'WEEKLY_OFF',
              });
            } else {
              itemsToCreate.push({
                employeeProfileId: empId,
                departmentId: input.departmentId ?? null,
                shiftId: rule.targetShiftId,
                dutyDate: dateIso,
                dutyType: input.dutyType,
              });
            }
          }
        }
      } else {
        for (const empId of input.employeeProfileIds) {
          for (const dateIso of dates) {
            itemsToCreate.push({
              employeeProfileId: empId,
              departmentId: input.departmentId ?? null,
              shiftId: input.dutyType === 'WEEKLY_OFF' ? null : input.shiftId ?? null,
              dutyDate: dateIso,
              dutyType: input.dutyType,
            });
          }
        }
      }
    }

    const created = [];
    for (const item of itemsToCreate) {
      created.push(await this.addRosterEntry(auth, rosterId, item, meta));
    }
    return { createdCount: created.length, entries: created };
  }

  public async updateRosterEntry(
    auth: AdminAuthorizationContext,
    rosterId: string,
    entryId: string,
    input: {
      shiftId?: string | null;
      dutyType?: DutyType;
      departmentId?: string | null;
      notes?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    const entry = await prisma.dutyRosterEntry.findFirst({
      where: { id: entryId, rosterId, organizationId: auth.organizationId },
      include: { roster: true, attendanceSessions: { select: { id: true } } },
    });
    if (!entry) throw ApiError.notFound('Roster entry not found', 'ROSTER_ENTRY_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_DUTY_ROSTER',
      'WRITE',
      entry.branchId,
    );

    if (entry.attendanceSessions.length > 0) {
      throw ApiError.conflict(
        'Cannot modify a duty entry that already has started or completed attendance sessions',
        'DUTY_ALREADY_STARTED',
      );
    }

    const nextDutyType = input.dutyType ?? entry.dutyType;
    const dutyDateIso = formatDateOnly(entry.dutyDate);
    const { timezone, policySnapshot } = await this.resolveBranchTimezone(
      auth.organizationId,
      entry.branchId,
      dutyDateIso,
    );
    const nextShiftId = input.shiftId !== undefined ? input.shiftId : entry.shiftId;
    const resolved =
      nextDutyType === 'WEEKLY_OFF'
        ? null
        : nextShiftId
          ? await this.resolveShiftScheduleForDate(
              auth.organizationId,
              entry.branchId,
              nextShiftId,
              dutyDateIso,
              timezone,
            )
          : null;

    await prisma.$transaction(async (tx) => {
      await tx.dutyRosterSegment.deleteMany({ where: { rosterEntryId: entryId } });
      await tx.dutyRosterEntry.update({
        where: { id: entryId },
        data: {
          dutyType: nextDutyType,
          departmentId: input.departmentId !== undefined ? input.departmentId : entry.departmentId,
          shiftId: resolved?.shift.id ?? null,
          shiftVersionId: resolved?.version.id ?? null,
          scheduledStartAt: resolved?.scheduledStartAt ?? null,
          scheduledEndAt: resolved?.scheduledEndAt ?? null,
          timezone,
          shiftSnapshot: resolved ? (resolved.shiftSnapshot as Prisma.InputJsonValue) : undefined,
          policySnapshot: policySnapshot as Prisma.InputJsonValue,
          notes: input.notes !== undefined ? input.notes : entry.notes,
        },
      });
      if (resolved && resolved.segments.length > 0) {
        await tx.dutyRosterSegment.createMany({
          data: resolved.segments.map((s) => ({
            organizationId: auth.organizationId,
            rosterEntryId: entryId,
            employeeProfileId: entry.employeeProfileId,
            segmentOrder: s.segmentOrder,
            label: s.label,
            scheduledStartAt: s.scheduledStartAt,
            scheduledEndAt: s.scheduledEndAt,
            isPublishedActive: entry.isPublishedActive,
          })),
        });
      }
      await tx.dutyRosterChangeHistory.create({
        data: {
          organizationId: auth.organizationId,
          rosterId,
          entryId,
          action: 'ENTRY_UPDATED',
          changedBy: auth.userId,
          previousData: { dutyType: entry.dutyType, shiftId: entry.shiftId },
          newData: { dutyType: nextDutyType, shiftId: resolved?.shift.id ?? null },
        },
      });
      void meta;
    });

    return this.getRosterById(auth, rosterId);
  }

  public async deleteRosterEntry(
    auth: AdminAuthorizationContext,
    rosterId: string,
    entryId: string,
  ) {
    const entry = await prisma.dutyRosterEntry.findFirst({
      where: { id: entryId, rosterId, organizationId: auth.organizationId },
      include: { attendanceSessions: { select: { id: true } } },
    });
    if (!entry) throw ApiError.notFound('Roster entry not found', 'ROSTER_ENTRY_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_DUTY_ROSTER',
      'WRITE',
      entry.branchId,
    );
    if (entry.attendanceSessions.length > 0) {
      throw ApiError.conflict(
        'Cannot delete a duty entry with recorded attendance sessions',
        'DUTY_ALREADY_STARTED',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.dutyRosterEntry.delete({ where: { id: entryId } });
      await tx.dutyRosterChangeHistory.create({
        data: {
          organizationId: auth.organizationId,
          rosterId,
          entryId,
          action: 'ENTRY_DELETED',
          changedBy: auth.userId,
          previousData: {
            employeeProfileId: entry.employeeProfileId,
            dutyDate: formatDateOnly(entry.dutyDate),
          },
        },
      });
    });

    return { entryId, deleted: true };
  }

  public async checkConflicts(auth: AdminAuthorizationContext, rosterId: string) {
    const roster = await prisma.dutyRoster.findFirst({
      where: { id: rosterId, organizationId: auth.organizationId },
      include: {
        entries: {
          where: { status: 'SCHEDULED' },
          include: {
            segments: true,
            employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
          },
        },
      },
    });
    if (!roster) throw ApiError.notFound('Duty roster not found', 'ROSTER_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_DUTY_ROSTER', 'READ', roster.branchId);

    const conflicts: Array<{
      type: 'INTERNAL_OVERLAP' | 'CROSS_BRANCH_OVERLAP' | 'DUPLICATE_ASSIGNMENT';
      employeeProfileId: string;
      employeeCode: string;
      entryId: string;
      conflictingEntryId: string;
      message: string;
    }> = [];

    const allSegs = roster.entries.flatMap((e) =>
      e.segments.map((s) => ({
        entryId: e.id,
        employeeProfileId: e.employeeProfileId,
        employeeCode: e.employeeProfile.employeeCode,
        start: s.scheduledStartAt,
        end: s.scheduledEndAt,
      })),
    );

    // 1. Intra-roster overlaps (half-open intervals [start, end) allow adjacent duties!)
    for (let i = 0; i < allSegs.length; i += 1) {
      for (let j = i + 1; j < allSegs.length; j += 1) {
        const a = allSegs[i]!;
        const b = allSegs[j]!;
        if (a.employeeProfileId !== b.employeeProfileId || a.entryId === b.entryId) continue;
        if (a.start < b.end && b.start < a.end) {
          conflicts.push({
            type: 'INTERNAL_OVERLAP',
            employeeProfileId: a.employeeProfileId,
            employeeCode: a.employeeCode,
            entryId: a.entryId,
            conflictingEntryId: b.entryId,
            message: `Employee ${a.employeeCode} has overlapping shifts inside this roster`,
          });
        }
      }
    }

    // 2. Cross-roster / cross-branch overlaps against existing published active segments
    for (const seg of allSegs) {
      const ext = await prisma.dutyRosterSegment.findFirst({
        where: {
          employeeProfileId: seg.employeeProfileId,
          isPublishedActive: true,
          rosterEntry: { rosterId: { not: rosterId } },
          scheduledStartAt: { lt: seg.end },
          scheduledEndAt: { gt: seg.start },
        },
        include: { rosterEntry: { select: { id: true, branchId: true } } },
      });
      if (ext) {
        conflicts.push({
          type: 'CROSS_BRANCH_OVERLAP',
          employeeProfileId: seg.employeeProfileId,
          employeeCode: seg.employeeCode,
          entryId: seg.entryId,
          conflictingEntryId: ext.rosterEntryId,
          message: `Employee ${seg.employeeCode} overlaps a published duty in another roster`,
        });
      }
    }

    return {
      rosterId,
      hasConflicts: conflicts.length > 0,
      conflictCount: conflicts.length,
      conflicts,
    };
  }

  public async publishRoster(
    auth: AdminAuthorizationContext,
    rosterId: string,
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.dutyRoster.findFirst({
      where: { id: rosterId, organizationId: auth.organizationId },
      include: { branch: { select: { branchName: true, isActive: true, deletedAt: true } } },
    });
    if (!pre) throw ApiError.notFound('Duty roster not found', 'ROSTER_NOT_FOUND');

    // Requires explicit HR_ROSTER_APPROVAL WRITE (or Super Admin)
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ROSTER_APPROVAL',
      'WRITE',
      pre.branchId,
    );

    if (pre.status !== 'DRAFT') {
      throw ApiError.conflict(`Cannot publish roster in status ${pre.status}`, 'ROSTER_INVALID_STATE');
    }

    let notifyEmployees: Array<{ user: { fullName: string; email: string } }> = [];

    try {
      await prisma.$transaction(async (tx) => {
        // Serialize concurrent publish attempts on the same roster row
        const locked = await tx.$queryRaw<Array<{ status: string }>>`
          SELECT "status"::text FROM "duty_rosters" WHERE "id" = ${rosterId}::uuid FOR UPDATE
        `;
        if (locked[0]?.status !== 'DRAFT') {
          throw ApiError.conflict('Roster is no longer in DRAFT status', 'ROSTER_INVALID_STATE');
        }

        const entries = await tx.dutyRosterEntry.findMany({
          where: { rosterId, status: 'SCHEDULED' },
          include: {
            segments: true,
            employeeProfile: {
              include: { user: { select: { fullName: true, email: true, isActive: true } } },
            },
          },
        });
        if (entries.length === 0) {
          throw ApiError.validation([
            { field: 'entries', message: 'Cannot publish an empty roster with no duty entries' },
          ]);
        }

        // Verify all employees still active and serialize by sorted employee IDs
        const empIds = Array.from(new Set(entries.map((e) => e.employeeProfileId))).sort();
        for (const empId of empIds) {
          await tx.$queryRaw`
            SELECT "id" FROM "employee_profiles" WHERE "id" = ${empId}::uuid FOR UPDATE
          `;
        }

        const inactive = entries.find((e) => !e.employeeProfile.user.isActive);
        if (inactive) {
          throw ApiError.conflict(
            `Cannot publish roster containing inactive employee ${inactive.employeeProfile.employeeCode}`,
            'INACTIVE_EMPLOYEE_IN_ROSTER',
          );
        }

        // Check intra-roster conflicts before activating segments
        const allSegs = entries.flatMap((e) =>
          e.segments.map((s) => ({
            entryId: e.id,
            empId: e.employeeProfileId,
            start: s.scheduledStartAt,
            end: s.scheduledEndAt,
          })),
        );
        for (let i = 0; i < allSegs.length; i += 1) {
          for (let j = i + 1; j < allSegs.length; j += 1) {
            const a = allSegs[i]!;
            const b = allSegs[j]!;
            if (a.empId === b.empId && a.entryId !== b.entryId && a.start < b.end && b.start < a.end) {
              throw ApiError.conflict(
                'Cannot publish roster with overlapping duties for the same employee',
                'ROSTER_CONFLICT',
              );
            }
          }
        }

        // Flip segments & entries to published active (PostgreSQL btree_gist enforces no overlaps!)
        for (const entry of entries) {
          await tx.dutyRosterEntry.update({
            where: { id: entry.id },
            data: { isPublishedActive: true },
          });
          await tx.dutyRosterSegment.updateMany({
            where: { rosterEntryId: entry.id },
            data: { isPublishedActive: true },
          });
        }

        await tx.dutyRoster.update({
          where: { id: rosterId },
          data: {
            status: 'PUBLISHED',
            publishedBy: auth.userId,
            publishedAt: getTrustedServerNow(),
          },
        });

        await tx.dutyRosterChangeHistory.create({
          data: {
            organizationId: auth.organizationId,
            rosterId,
            action: 'ROSTER_PUBLISHED',
            changedBy: auth.userId,
            newData: { entryCount: entries.length },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ROSTER_PUBLISHED',
            entityType: 'DutyRoster',
            entityId: rosterId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { branchId: pre.branchId, entryCount: entries.length },
          },
          tx,
        );

        const uniqueEmps = new Map<string, { user: { fullName: string; email: string } }>();
        for (const e of entries) uniqueEmps.set(e.employeeProfileId, e.employeeProfile);
        notifyEmployees = Array.from(uniqueEmps.values());
      });
    } catch (err) {
      if (isPgErrorCode(err, '23P01')) {
        throw ApiError.conflict(
          'Cannot publish roster because one or more duties overlap an already published assignment across branches',
          'ROSTER_CONFLICT',
        );
      }
      throw err;
    }

    // Best-effort schedule notifications
    for (const emp of notifyEmployees) {
      void this.notifyEmployeeRosterChange(
        emp,
        pre.branch.branchName,
        pre.rosterName,
        formatDateOnly(pre.periodStart),
        formatDateOnly(pre.periodEnd),
        'Published',
      );
    }

    return this.getRosterById(auth, rosterId);
  }

  public async cancelRoster(
    auth: AdminAuthorizationContext,
    rosterId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const roster = await prisma.dutyRoster.findFirst({
      where: { id: rosterId, organizationId: auth.organizationId },
    });
    if (!roster) throw ApiError.notFound('Duty roster not found', 'ROSTER_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ROSTER_APPROVAL',
      'WRITE',
      roster.branchId,
    );
    if (roster.status === 'CANCELLED') {
      throw ApiError.conflict('Roster is already cancelled', 'ROSTER_ALREADY_CANCELLED');
    }

    const startedSessions = await prisma.attendanceSession.count({
      where: { rosterEntry: { rosterId } },
    });
    if (startedSessions > 0) {
      throw ApiError.conflict(
        'Cannot cancel a roster that already has recorded attendance sessions',
        'DUTY_ALREADY_STARTED',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.dutyRosterSegment.updateMany({
        where: { rosterEntry: { rosterId } },
        data: { isPublishedActive: false },
      });
      await tx.dutyRosterEntry.updateMany({
        where: { rosterId },
        data: { isPublishedActive: false, status: 'CANCELLED' },
      });
      await tx.dutyRoster.update({
        where: { id: rosterId },
        data: {
          status: 'CANCELLED',
          cancelledAt: getTrustedServerNow(),
          cancelReason: reason,
        },
      });
      await tx.dutyRosterChangeHistory.create({
        data: {
          organizationId: auth.organizationId,
          rosterId,
          action: 'ROSTER_CANCELLED',
          changedBy: auth.userId,
          reason,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ROSTER_CANCELLED',
          entityType: 'DutyRoster',
          entityId: rosterId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { branchId: roster.branchId, reason },
        },
        tx,
      );
    });

    return this.getRosterById(auth, rosterId);
  }

  public async getRosterHistory(auth: AdminAuthorizationContext, rosterId: string) {
    const roster = await prisma.dutyRoster.findFirst({
      where: { id: rosterId, organizationId: auth.organizationId },
      select: { id: true, branchId: true },
    });
    if (!roster) throw ApiError.notFound('Duty roster not found', 'ROSTER_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_DUTY_ROSTER', 'READ', roster.branchId);

    const history = await prisma.dutyRosterChangeHistory.findMany({
      where: { rosterId },
      orderBy: { createdAt: 'desc' },
      include: { changer: { select: { id: true, fullName: true } } },
    });
    return { rosterId, history };
  }

  public async getRosterCalendar(
    auth: AdminAuthorizationContext,
    query: {
      startDate: string;
      endDate: string;
      branchId?: string;
      departmentId?: string;
      employeeId?: string;
      shiftId?: string;
      status?: 'DRAFT' | 'PUBLISHED' | 'CANCELLED' | 'ARCHIVED';
    },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DUTY_ROSTER',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DUTY_ROSTER READ permission', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('Branch access denied', 'FORBIDDEN');
    }

    const entries = await prisma.dutyRosterEntry.findMany({
      where: {
        organizationId: auth.organizationId,
        dutyDate: {
          gte: parseIsoDateOnly(query.startDate),
          lte: parseIsoDateOnly(query.endDate),
        },
        ...(query.branchId
          ? { branchId: query.branchId }
          : scope.isSuperAdmin
            ? {}
            : { branchId: { in: scope.branchIds } }),
        ...(query.departmentId ? { departmentId: query.departmentId } : {}),
        ...(query.employeeId ? { employeeProfileId: query.employeeId } : {}),
        ...(query.shiftId ? { shiftId: query.shiftId } : {}),
        ...(query.status ? { roster: { status: query.status } } : {}),
      },
      orderBy: [{ dutyDate: 'asc' }, { scheduledStartAt: 'asc' }],
      include: {
        employeeProfile: {
          select: { id: true, employeeCode: true, user: { select: { fullName: true } } },
        },
        branch: { select: { id: true, branchName: true, branchCode: true } },
        shift: { select: { id: true, shiftName: true, shiftCode: true, shiftType: true } },
        department: { select: { id: true, departmentName: true } },
        roster: { select: { id: true, rosterName: true, status: true } },
      },
    });

    return {
      startDate: query.startDate,
      endDate: query.endDate,
      entries: entries.map((e) => ({
        ...e,
        dutyDate: formatDateOnly(e.dutyDate),
        scheduledStartAt: e.scheduledStartAt ? e.scheduledStartAt.toISOString() : null,
        scheduledEndAt: e.scheduledEndAt ? e.scheduledEndAt.toISOString() : null,
      })),
    };
  }

  public async replaceEntry(
    auth: AdminAuthorizationContext,
    rosterId: string,
    entryId: string,
    input: { newEmployeeProfileId: string; reason: string; shiftId?: string },
    meta: RequestAuditMeta,
  ) {
    const orig = await prisma.dutyRosterEntry.findFirst({
      where: { id: entryId, rosterId, organizationId: auth.organizationId },
      include: {
        roster: { include: { branch: { select: { branchName: true } } } },
        segments: { orderBy: { segmentOrder: 'asc' } },
        attendanceSessions: { select: { id: true } },
        employeeProfile: { include: { user: { select: { fullName: true, email: true } } } },
      },
    });
    if (!orig) throw ApiError.notFound('Roster entry not found', 'ROSTER_ENTRY_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ROSTER_APPROVAL',
      'WRITE',
      orig.branchId,
    );
    if (orig.attendanceSessions.length > 0) {
      throw ApiError.conflict(
        'Cannot replace a duty that has already started',
        'DUTY_ALREADY_STARTED',
      );
    }
    if (orig.status === 'REPLACED') {
      throw ApiError.conflict('This duty entry has already been replaced', 'ALREADY_REPLACED');
    }
    if (orig.employeeProfileId === input.newEmployeeProfileId) {
      throw ApiError.validation([
        { field: 'newEmployeeProfileId', message: 'Replacement employee must be different' },
      ]);
    }

    const newEmp = await this.verifyEligibleEmployee(
      auth.organizationId,
      input.newEmployeeProfileId,
    );

    const dutyDateIso = formatDateOnly(orig.dutyDate);
    const { timezone, policySnapshot } = await this.resolveBranchTimezone(
      auth.organizationId,
      orig.branchId,
      dutyDateIso,
    );
    const shiftIdToUse = input.shiftId ?? orig.shiftId;
    const resolved = shiftIdToUse
      ? await this.resolveShiftScheduleForDate(
          auth.organizationId,
          orig.branchId,
          shiftIdToUse,
          dutyDateIso,
          timezone,
        )
      : null;

    try {
      const replacement = await prisma.$transaction(async (tx) => {
        // Deactivate original entry without deleting history
        await tx.dutyRosterSegment.updateMany({
          where: { rosterEntryId: orig.id },
          data: { isPublishedActive: false },
        });
        await tx.dutyRosterEntry.update({
          where: { id: orig.id },
          data: { status: 'REPLACED', isPublishedActive: false },
        });

        const newEntry = await tx.dutyRosterEntry.create({
          data: {
            organizationId: auth.organizationId,
            rosterId: orig.rosterId,
            employeeProfileId: newEmp.id,
            branchId: orig.branchId,
            departmentId: orig.departmentId,
            shiftId: resolved?.shift.id ?? orig.shiftId,
            shiftVersionId: resolved?.version.id ?? orig.shiftVersionId,
            dutyDate: orig.dutyDate,
            scheduledStartAt: resolved?.scheduledStartAt ?? orig.scheduledStartAt,
            scheduledEndAt: resolved?.scheduledEndAt ?? orig.scheduledEndAt,
            timezone,
            dutyType: 'REPLACEMENT',
            status: 'SCHEDULED',
            isPublishedActive: orig.roster.status === 'PUBLISHED',
            shiftSnapshot: resolved
              ? (resolved.shiftSnapshot as Prisma.InputJsonValue)
              : orig.shiftSnapshot ?? undefined,
            policySnapshot: policySnapshot as Prisma.InputJsonValue,
            notes: `Replacement for ${orig.employeeProfile.employeeCode}: ${input.reason}`,
            assignedBy: auth.userId,
            ...(resolved && resolved.segments.length > 0
              ? {
                  segments: {
                    create: resolved.segments.map((s) => ({
                      organizationId: auth.organizationId,
                      employeeProfileId: newEmp.id,
                      segmentOrder: s.segmentOrder,
                      label: s.label,
                      scheduledStartAt: s.scheduledStartAt,
                      scheduledEndAt: s.scheduledEndAt,
                      isPublishedActive: orig.roster.status === 'PUBLISHED',
                    })),
                  },
                }
              : {}),
          },
        });

        const repRecord = await tx.dutyReplacement.create({
          data: {
            organizationId: auth.organizationId,
            originalEntryId: orig.id,
            replacementEntryId: newEntry.id,
            originalEmployeeProfileId: orig.employeeProfileId,
            newEmployeeProfileId: newEmp.id,
            reason: input.reason,
            isActive: true,
            replacedBy: auth.userId,
          },
        });

        await tx.dutyRosterChangeHistory.create({
          data: {
            organizationId: auth.organizationId,
            rosterId,
            entryId: orig.id,
            action: 'DUTY_REPLACED',
            changedBy: auth.userId,
            reason: input.reason,
            previousData: { employeeProfileId: orig.employeeProfileId },
            newData: { employeeProfileId: newEmp.id, replacementEntryId: newEntry.id },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DUTY_REPLACED',
            entityType: 'DutyReplacement',
            entityId: repRecord.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { rosterId, branchId: orig.branchId, originalEntryId: orig.id },
          },
          tx,
        );

        return { replacement: repRecord, newEntry };
      });

      void this.notifyEmployeeRosterChange(
        newEmp,
        orig.roster.branch.branchName,
        orig.roster.rosterName,
        dutyDateIso,
        dutyDateIso,
        'Assigned (Replacement)',
      );
      return replacement;
    } catch (err) {
      if (isPgErrorCode(err, '23P01')) {
        throw ApiError.conflict(
          'Replacement employee already has an overlapping published duty',
          'ROSTER_CONFLICT',
        );
      }
      throw err;
    }
  }

  // ============================================================================
  // Employee Self-Service Roster
  // ============================================================================

  private async requireEmployeeProfile(auth: AdminAuthorizationContext) {
    const emp = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      include: { user: { select: { isActive: true, mustChangePassword: true, fullName: true } } },
    });
    if (!emp) {
      throw ApiError.forbidden(
        'A valid linked EmployeeProfile is required for employee self-service',
        'EMPLOYEE_PROFILE_REQUIRED',
      );
    }
    if (!emp.user.isActive || emp.user.mustChangePassword) {
      throw ApiError.forbidden('Employee account is inactive or onboarding is incomplete', 'FORBIDDEN');
    }
    return emp;
  }

  public async getMyRoster(
    auth: AdminAuthorizationContext,
    query: { startDate?: string; endDate?: string },
  ) {
    const emp = await this.requireEmployeeProfile(auth);
    const entries = await prisma.dutyRosterEntry.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        isPublishedActive: true,
        ...(query.startDate || query.endDate
          ? {
              dutyDate: {
                ...(query.startDate ? { gte: parseIsoDateOnly(query.startDate) } : {}),
                ...(query.endDate ? { lte: parseIsoDateOnly(query.endDate) } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ dutyDate: 'asc' }, { scheduledStartAt: 'asc' }],
      include: {
        branch: { select: { id: true, branchCode: true, branchName: true } },
        shift: { select: { id: true, shiftCode: true, shiftName: true, shiftType: true } },
        segments: { orderBy: { segmentOrder: 'asc' } },
      },
    });

    return {
      employeeCode: emp.employeeCode,
      entries: entries.map((e) => ({
        ...e,
        dutyDate: formatDateOnly(e.dutyDate),
        scheduledStartAt: e.scheduledStartAt ? e.scheduledStartAt.toISOString() : null,
        scheduledEndAt: e.scheduledEndAt ? e.scheduledEndAt.toISOString() : null,
      })),
    };
  }

  public async getMyRosterToday(auth: AdminAuthorizationContext) {
    const emp = await this.requireEmployeeProfile(auth);
    const org = await prisma.organization.findUnique({
      where: { id: auth.organizationId },
      select: { timezone: true },
    });
    const now = getTrustedServerNow();
    const todayIso = getDutyDateInTimezone(now, org?.timezone ?? 'Asia/Kolkata');

    const entries = await prisma.dutyRosterEntry.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        isPublishedActive: true,
        OR: [
          { dutyDate: parseIsoDateOnly(todayIso) },
          // Also include active overnight shifts spanning `now`
          {
            scheduledStartAt: { lte: now },
            scheduledEndAt: { gte: now },
          },
        ],
      },
      orderBy: { scheduledStartAt: 'asc' },
      include: {
        branch: { select: { id: true, branchCode: true, branchName: true } },
        shift: { select: { id: true, shiftCode: true, shiftName: true, shiftType: true } },
        segments: { orderBy: { segmentOrder: 'asc' } },
      },
    });

    return {
      employeeCode: emp.employeeCode,
      serverTime: now.toISOString(),
      dutyDate: todayIso,
      entries: entries.map((e) => ({
        ...e,
        dutyDate: formatDateOnly(e.dutyDate),
        scheduledStartAt: e.scheduledStartAt ? e.scheduledStartAt.toISOString() : null,
        scheduledEndAt: e.scheduledEndAt ? e.scheduledEndAt.toISOString() : null,
      })),
    };
  }

  // ============================================================================
  // Shift Swap Workflow
  // ============================================================================

  public async createShiftSwapRequest(
    auth: AdminAuthorizationContext,
    input: {
      requesterEntryId: string;
      targetEmployeeId: string;
      targetEntryId: string;
      reason: string;
    },
    meta: RequestAuditMeta,
  ) {
    const requesterEmp = await this.requireEmployeeProfile(auth);

    if (requesterEmp.id === input.targetEmployeeId) {
      throw ApiError.validation([
        { field: 'targetEmployeeId', message: 'Cannot request a shift swap with yourself' },
      ]);
    }

    const [reqEntry, targetEmp, targetEntry] = await Promise.all([
      prisma.dutyRosterEntry.findFirst({
        where: {
          id: input.requesterEntryId,
          organizationId: auth.organizationId,
          employeeProfileId: requesterEmp.id,
          isPublishedActive: true,
          status: 'SCHEDULED',
        },
        include: { attendanceSessions: { select: { id: true } } },
      }),
      this.verifyEligibleEmployee(auth.organizationId, input.targetEmployeeId),
      prisma.dutyRosterEntry.findFirst({
        where: {
          id: input.targetEntryId,
          organizationId: auth.organizationId,
          employeeProfileId: input.targetEmployeeId,
          isPublishedActive: true,
          status: 'SCHEDULED',
        },
        include: { attendanceSessions: { select: { id: true } } },
      }),
    ]);

    if (!reqEntry) {
      throw ApiError.notFound('Your selected duty entry was not found or is not eligible', 'ROSTER_ENTRY_NOT_FOUND');
    }
    if (!targetEntry) {
      throw ApiError.notFound('Target employee duty entry was not found or is not eligible', 'ROSTER_ENTRY_NOT_FOUND');
    }
    if (reqEntry.attendanceSessions.length > 0 || targetEntry.attendanceSessions.length > 0) {
      throw ApiError.conflict('Cannot swap a duty that has already started', 'DUTY_ALREADY_STARTED');
    }
    if (reqEntry.branchId !== targetEntry.branchId) {
      throw ApiError.forbidden('Cross-branch shift swaps require manual HR reassignment', 'CROSS_BRANCH_SWAP_DENIED');
    }

    const swap = await prisma.$transaction(async (tx) => {
      const created = await tx.shiftSwapRequest.create({
        data: {
          organizationId: auth.organizationId,
          requesterEmployeeId: requesterEmp.id,
          requesterEntryId: reqEntry.id,
          targetEmployeeId: targetEmp.id,
          targetEntryId: targetEntry.id,
          reason: input.reason,
          status: 'PENDING_EMPLOYEE_RESPONSE',
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SHIFT_SWAP_REQUESTED',
          entityType: 'ShiftSwapRequest',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            branchId: reqEntry.branchId,
            requesterEntryId: reqEntry.id,
            targetEntryId: targetEntry.id,
          },
        },
        tx,
      );

      return created;
    });

    const tpl = buildShiftSwapNotificationEmail({
      recipientName: targetEmp.user.fullName,
      subjectLabel: 'New Swap Request',
      summaryText: `${requesterEmp.user.fullName} requested to swap duty on ${formatDateOnly(reqEntry.dutyDate)} with your duty on ${formatDateOnly(targetEntry.dutyDate)}.`,
    });
    void emailService.sendEmail({ to: targetEmp.user.email, ...tpl }).catch(() => undefined);

    return swap;
  }

  public async listMyShiftSwaps(auth: AdminAuthorizationContext) {
    const emp = await this.requireEmployeeProfile(auth);
    const items = await prisma.shiftSwapRequest.findMany({
      where: {
        organizationId: auth.organizationId,
        OR: [{ requesterEmployeeId: emp.id }, { targetEmployeeId: emp.id }],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        requesterEmployee: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
        targetEmployee: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
        requesterEntry: { select: { id: true, dutyDate: true, scheduledStartAt: true, scheduledEndAt: true } },
        targetEntry: { select: { id: true, dutyDate: true, scheduledStartAt: true, scheduledEndAt: true } },
      },
    });
    return { items };
  }

  public async respondToMyShiftSwap(
    auth: AdminAuthorizationContext,
    swapId: string,
    decision: 'ACCEPT' | 'REJECT' | 'CANCEL',
    note?: string,
  ) {
    const emp = await this.requireEmployeeProfile(auth);
    const swap = await prisma.shiftSwapRequest.findFirst({
      where: { id: swapId, organizationId: auth.organizationId },
    });
    if (!swap) throw ApiError.notFound('Shift swap request not found', 'SHIFT_SWAP_NOT_FOUND');

    if (decision === 'CANCEL') {
      if (swap.requesterEmployeeId !== emp.id) {
        throw ApiError.forbidden('Only the requester can cancel a shift swap', 'FORBIDDEN');
      }
      if (swap.status !== 'PENDING_EMPLOYEE_RESPONSE' && swap.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Cannot cancel swap in status ${swap.status}`, 'INVALID_SWAP_STATE');
      }
      return prisma.shiftSwapRequest.update({
        where: { id: swapId },
        data: { status: 'CANCELLED', cancelledAt: getTrustedServerNow() },
      });
    }

    if (swap.targetEmployeeId !== emp.id) {
      throw ApiError.forbidden('Only the requested employee can accept or reject this swap', 'FORBIDDEN');
    }
    if (swap.status !== 'PENDING_EMPLOYEE_RESPONSE') {
      throw ApiError.conflict(`Swap is no longer awaiting your response (${swap.status})`, 'INVALID_SWAP_STATE');
    }

    return prisma.shiftSwapRequest.update({
      where: { id: swapId },
      data: {
        status: decision === 'ACCEPT' ? 'PENDING_APPROVAL' : 'REJECTED',
        targetRespondedAt: getTrustedServerNow(),
        targetResponseNote: note ?? null,
      },
    });
  }

  public async listShiftSwapsForHr(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      branchId?: string;
      status?: 'PENDING_EMPLOYEE_RESPONSE' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED';
      employeeId?: string;
    },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_SHIFT_SWAP_APPROVAL',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_SHIFT_SWAP_APPROVAL READ permission', 'FORBIDDEN');
    }
    const where: Prisma.ShiftSwapRequestWhereInput = {
      organizationId: auth.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.employeeId
        ? { OR: [{ requesterEmployeeId: query.employeeId }, { targetEmployeeId: query.employeeId }] }
        : {}),
      requesterEntry: query.branchId
        ? { branchId: query.branchId }
        : scope.isSuperAdmin
          ? undefined
          : { branchId: { in: scope.branchIds } },
    };

    const [total, items] = await Promise.all([
      prisma.shiftSwapRequest.count({ where }),
      prisma.shiftSwapRequest.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          requesterEmployee: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
          targetEmployee: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
          requesterEntry: { select: { id: true, branchId: true, dutyDate: true, scheduledStartAt: true, scheduledEndAt: true } },
          targetEntry: { select: { id: true, branchId: true, dutyDate: true, scheduledStartAt: true, scheduledEndAt: true } },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  public async reviewShiftSwap(
    auth: AdminAuthorizationContext,
    swapId: string,
    decision: 'APPROVE' | 'REJECT',
    note: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.shiftSwapRequest.findFirst({
      where: { id: swapId, organizationId: auth.organizationId },
      include: {
        requesterEntry: { include: { segments: true, attendanceSessions: { select: { id: true } } } },
        targetEntry: { include: { segments: true, attendanceSessions: { select: { id: true } } } },
        requesterEmployee: { include: { user: { select: { fullName: true, email: true, isActive: true } } } },
        targetEmployee: { include: { user: { select: { fullName: true, email: true, isActive: true } } } },
      },
    });
    if (!pre) throw ApiError.notFound('Shift swap request not found', 'SHIFT_SWAP_NOT_FOUND');

    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_SHIFT_SWAP_APPROVAL',
      'WRITE',
      pre.requesterEntry.branchId,
    );

    if (decision === 'REJECT') {
      const updated = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ status: string }>>`
          SELECT "status"::text FROM "shift_swap_requests" WHERE "id" = ${swapId}::uuid FOR UPDATE
        `;
        if (locked[0]?.status !== 'PENDING_APPROVAL') {
          throw ApiError.conflict(`Cannot reject swap in status ${locked[0]?.status}`, 'INVALID_SWAP_STATE');
        }
        const row = await tx.shiftSwapRequest.update({
          where: { id: swapId },
          data: {
            status: 'REJECTED',
            reviewedBy: auth.userId,
            reviewedAt: getTrustedServerNow(),
            reviewNote: note ?? null,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SHIFT_SWAP_REJECTED',
            entityType: 'ShiftSwapRequest',
            entityId: swapId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { branchId: pre.requesterEntry.branchId },
          },
          tx,
        );
        return row;
      });
      return updated;
    }

    if (!pre.requesterEmployee.user.isActive || !pre.targetEmployee.user.isActive) {
      throw ApiError.conflict('Both employees must be active to approve swap', 'INACTIVE_EMPLOYEE');
    }
    if (
      pre.requesterEntry.attendanceSessions.length > 0 ||
      pre.targetEntry.attendanceSessions.length > 0
    ) {
      throw ApiError.conflict('Cannot swap a duty that has already started', 'DUTY_ALREADY_STARTED');
    }

    try {
      const approved = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ status: string }>>`
          SELECT "status"::text FROM "shift_swap_requests" WHERE "id" = ${swapId}::uuid FOR UPDATE
        `;
        if (locked[0]?.status !== 'PENDING_APPROVAL') {
          throw ApiError.conflict(
            `Swap request cannot be approved in status ${locked[0]?.status}`,
            'INVALID_SWAP_STATE',
          );
        }

        // Temporarily deactivate both segments before swapping ownership so exclusion constraint checks final state cleanly
        await tx.dutyRosterSegment.updateMany({
          where: { rosterEntryId: { in: [pre.requesterEntryId, pre.targetEntryId] } },
          data: { isPublishedActive: false },
        });

        await tx.dutyRosterEntry.update({
          where: { id: pre.requesterEntryId },
          data: { employeeProfileId: pre.targetEmployeeId },
        });
        await tx.dutyRosterSegment.updateMany({
          where: { rosterEntryId: pre.requesterEntryId },
          data: { employeeProfileId: pre.targetEmployeeId, isPublishedActive: true },
        });

        await tx.dutyRosterEntry.update({
          where: { id: pre.targetEntryId },
          data: { employeeProfileId: pre.requesterEmployeeId },
        });
        await tx.dutyRosterSegment.updateMany({
          where: { rosterEntryId: pre.targetEntryId },
          data: { employeeProfileId: pre.requesterEmployeeId, isPublishedActive: true },
        });

        const row = await tx.shiftSwapRequest.update({
          where: { id: swapId },
          data: {
            status: 'APPROVED',
            reviewedBy: auth.userId,
            reviewedAt: getTrustedServerNow(),
            reviewNote: note ?? null,
          },
        });

        await tx.dutyRosterChangeHistory.create({
          data: {
            organizationId: auth.organizationId,
            rosterId: pre.requesterEntry.rosterId,
            entryId: pre.requesterEntryId,
            action: 'SHIFT_SWAP_APPROVED',
            changedBy: auth.userId,
            reason: note ?? pre.reason,
            newData: { swapRequestId: swapId, targetEntryId: pre.targetEntryId },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SHIFT_SWAP_APPROVED',
            entityType: 'ShiftSwapRequest',
            entityId: swapId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              branchId: pre.requesterEntry.branchId,
              requesterEntryId: pre.requesterEntryId,
              targetEntryId: pre.targetEntryId,
            },
          },
          tx,
        );

        return row;
      });

      void emailService
        .sendEmail({
          to: pre.requesterEmployee.user.email,
          ...buildShiftSwapNotificationEmail({
            recipientName: pre.requesterEmployee.user.fullName,
            subjectLabel: 'Approved',
            summaryText: 'Your shift swap request has been approved and your roster has been updated.',
          }),
        })
        .catch(() => undefined);
      void emailService
        .sendEmail({
          to: pre.targetEmployee.user.email,
          ...buildShiftSwapNotificationEmail({
            recipientName: pre.targetEmployee.user.fullName,
            subjectLabel: 'Approved',
            summaryText: 'Your shift swap request has been approved and your roster has been updated.',
          }),
        })
        .catch(() => undefined);

      return approved;
    } catch (err) {
      if (isPgErrorCode(err, '23P01')) {
        throw ApiError.conflict(
          'Approving this shift swap would create an overlapping published duty',
          'ROSTER_CONFLICT',
        );
      }
      throw err;
    }
  }
}

export const rosterService = new RosterService();
