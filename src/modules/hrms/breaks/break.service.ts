import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { calculateSessionDurations } from '../attendance/attendance-calc.service.js';
import { attendanceSettingsService } from '../attendance/attendance-settings.service.js';
import { getTrustedServerNow } from '../attendance/clock.js';
import {
  checkIdempotencyRecord,
  computeIdempotencyPayloadHash,
  saveIdempotencyRecord,
} from '../attendance/idempotency.service.js';
import { secondsBetween } from '../attendance/timezone.utils.js';
import { isPgErrorCode, isPrismaUniqueError } from '../hrms.constants.js';

export class BreakService {
  private async requireEligibleEmployee(auth: AdminAuthorizationContext) {
    const emp = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      include: { user: { select: { isActive: true, mustChangePassword: true } } },
    });
    if (!emp) {
      throw ApiError.forbidden(
        'A valid linked EmployeeProfile is required for break tracking',
        'EMPLOYEE_PROFILE_REQUIRED',
      );
    }
    if (!emp.user.isActive || emp.user.mustChangePassword) {
      throw ApiError.forbidden('Employee account is inactive or onboarding incomplete', 'FORBIDDEN');
    }
    return emp;
  }

  public async createBreakType(
    auth: AdminAuthorizationContext,
    input: {
      branchId?: string | null;
      breakName: string;
      defaultDurationMinutes: number;
      maximumDurationMinutes?: number | null;
      isPaid: boolean;
      requiresReason: boolean;
    },
  ) {
    if (input.branchId) {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_BREAK_MANAGEMENT',
        'WRITE',
        input.branchId,
      );
    } else if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_BREAK_MANAGEMENT',
        'WRITE',
      );
      if (scope.branchIds.length === 0) {
        throw ApiError.forbidden('You do not have HR_BREAK_MANAGEMENT WRITE permission', 'FORBIDDEN');
      }
    }

    try {
      return await prisma.breakType.create({
        data: {
          organizationId: auth.organizationId,
          branchId: input.branchId ?? null,
          breakName: input.breakName,
          defaultDurationMinutes: input.defaultDurationMinutes,
          maximumDurationMinutes: input.maximumDurationMinutes ?? null,
          isPaid: input.isPaid,
          requiresReason: input.requiresReason,
          isActive: true,
          createdBy: auth.userId,
        },
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          `Break type "${input.breakName}" already exists in this scope`,
          'DUPLICATE_BREAK_TYPE',
        );
      }
      throw err;
    }
  }

  public async listBreakTypes(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; isActive?: boolean },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_BREAK_MANAGEMENT',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_BREAK_MANAGEMENT READ permission', 'FORBIDDEN');
    }
    const items = await prisma.breakType.findMany({
      where: {
        organizationId: auth.organizationId,
        deletedAt: null,
        ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
        ...(query.branchId
          ? { OR: [{ branchId: query.branchId }, { branchId: null }] }
          : scope.isSuperAdmin
            ? {}
            : { OR: [{ branchId: null }, { branchId: { in: scope.branchIds } }] }),
      },
      orderBy: [{ breakName: 'asc' }],
    });
    return { items };
  }

  public async getBreakTypeById(auth: AdminAuthorizationContext, id: string) {
    const bt = await prisma.breakType.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!bt) throw ApiError.notFound('Break type not found', 'BREAK_TYPE_NOT_FOUND');
    if (bt.branchId) {
      await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_BREAK_MANAGEMENT', 'READ', bt.branchId);
    }
    return bt;
  }

  public async updateBreakType(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      breakName?: string;
      defaultDurationMinutes?: number;
      maximumDurationMinutes?: number | null;
      isPaid?: boolean;
      requiresReason?: boolean;
      isActive?: boolean;
    },
  ) {
    const existing = await prisma.breakType.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) throw ApiError.notFound('Break type not found', 'BREAK_TYPE_NOT_FOUND');
    if (existing.branchId) {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_BREAK_MANAGEMENT',
        'WRITE',
        existing.branchId,
      );
    } else if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Only Super Admin can edit organization default break types', 'FORBIDDEN');
    }

    const nextDef = input.defaultDurationMinutes ?? existing.defaultDurationMinutes;
    const nextMax =
      input.maximumDurationMinutes !== undefined
        ? input.maximumDurationMinutes
        : existing.maximumDurationMinutes;
    if (nextMax !== null && nextMax < nextDef) {
      throw ApiError.validation([
        { field: 'maximumDurationMinutes', message: 'maximumDurationMinutes must be >= defaultDurationMinutes' },
      ]);
    }

    return prisma.breakType.update({
      where: { id },
      data: { ...input, updatedBy: auth.userId },
    });
  }

  public async deleteBreakType(auth: AdminAuthorizationContext, id: string) {
    const existing = await prisma.breakType.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) throw ApiError.notFound('Break type not found', 'BREAK_TYPE_NOT_FOUND');
    if (existing.branchId) {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_BREAK_MANAGEMENT',
        'WRITE',
        existing.branchId,
      );
    } else if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Only Super Admin can delete organization default break types', 'FORBIDDEN');
    }

    await prisma.breakType.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date(), updatedBy: auth.userId },
    });
    return { id, deleted: true };
  }

  // ============================================================================
  // Employee Self-Service Break Tracking
  // ============================================================================

  public async getMyBreakTypes(auth: AdminAuthorizationContext) {
    const emp = await this.requireEligibleEmployee(auth);
    const openSession = await prisma.attendanceSession.findFirst({
      where: { employeeProfileId: emp.id, status: 'OPEN' },
      select: { branchId: true },
    });
    const items = await prisma.breakType.findMany({
      where: {
        organizationId: auth.organizationId,
        deletedAt: null,
        isActive: true,
        OR: openSession
          ? [{ branchId: null }, { branchId: openSession.branchId }]
          : [{ branchId: null }],
      },
      orderBy: { breakName: 'asc' },
    });
    return { items };
  }

  public async startBreak(
    auth: AdminAuthorizationContext,
    input: { breakTypeId: string; reason?: string },
    idempotencyKey: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await this.requireEligibleEmployee(auth);
    const now = getTrustedServerNow();

    const payloadHash = computeIdempotencyPayloadHash({
      breakTypeId: input.breakTypeId,
      reason: input.reason ?? null,
    });
    const cached = await checkIdempotencyRecord({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      endpoint: 'POST /me/breaks/start',
      idempotencyKey,
      payloadHash,
    });
    if (cached.hit) {
      return { statusCode: cached.responseStatus ?? 201, body: cached.responseBody! };
    }

    const openSession = await prisma.attendanceSession.findFirst({
      where: { employeeProfileId: emp.id, status: 'OPEN' },
      include: {
        breaks: true,
        attendanceDay: true,
        rosterEntry: { select: { shiftSnapshot: true, policySnapshot: true } },
      },
    });
    if (!openSession) {
      throw ApiError.conflict(
        'Cannot start a break without an active checked-in attendance session',
        'NO_OPEN_SESSION',
      );
    }

    const breakType = await prisma.breakType.findFirst({
      where: {
        id: input.breakTypeId,
        organizationId: auth.organizationId,
        deletedAt: null,
        isActive: true,
        OR: [{ branchId: null }, { branchId: openSession.branchId }],
      },
    });
    if (!breakType) {
      throw ApiError.notFound('Active break type not found for this branch', 'BREAK_TYPE_NOT_FOUND');
    }
    if (breakType.requiresReason && (!input.reason || input.reason.trim().length < 2)) {
      throw ApiError.validation([
        { field: 'reason', message: `Reason is required for break type "${breakType.breakName}"` },
      ]);
    }

    const branchConfig = await attendanceSettingsService.getResolvedBranchConfig(
      auth.organizationId,
      openSession.branchId,
    );
    const shiftSnap = (openSession.rosterEntry?.shiftSnapshot ?? {}) as Record<string, unknown>;
    const policySnap = (openSession.rosterEntry?.policySnapshot ?? {}) as Record<string, unknown>;
    const multipleAllowed =
      typeof shiftSnap.multipleBreaksAllowed === 'boolean'
        ? shiftSnap.multipleBreaksAllowed
        : typeof policySnap.multipleBreaksAllowed === 'boolean'
          ? policySnap.multipleBreaksAllowed
          : true;

    if (!multipleAllowed && openSession.breaks.length >= 1) {
      throw ApiError.conflict(
        'Multiple breaks are not allowed under your shift/policy configuration',
        'MULTIPLE_BREAKS_NOT_ALLOWED',
      );
    }
    if (
      branchConfig.maxBreaksPerShift !== null &&
      openSession.breaks.length >= branchConfig.maxBreaksPerShift
    ) {
      throw ApiError.conflict(
        `Maximum break count (${branchConfig.maxBreaksPerShift}) reached for this shift`,
        'BREAK_COUNT_LIMIT_REACHED',
      );
    }

    const allowedSeconds =
      (breakType.maximumDurationMinutes ?? breakType.defaultDurationMinutes) * 60;

    try {
      const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "attendance_sessions" WHERE "id" = ${openSession.id}::uuid FOR UPDATE
        `;
        const activeBreak = await tx.attendanceBreak.findFirst({
          where: { attendanceSessionId: openSession.id, endedAt: null },
        });
        if (activeBreak) {
          throw ApiError.conflict(
            'You already have an active break. End the current break before starting another.',
            'SIMULTANEOUS_BREAK_NOT_ALLOWED',
          );
        }

        const brk = await tx.attendanceBreak.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            attendanceSessionId: openSession.id,
            breakTypeId: breakType.id,
            startedAt: now,
            durationSeconds: 0,
            allowedSeconds,
            isPaid: breakType.isPaid, // Snapshot paid/unpaid at time of use
            reason: input.reason ?? null,
          },
        });

        await tx.attendancePunch.create({
          data: {
            organizationId: auth.organizationId,
            attendanceSessionId: openSession.id,
            employeeProfileId: emp.id,
            punchType: 'BREAK_START',
            occurredAt: now,
            recordedAt: now,
            source: 'WEB',
            recordedBy: auth.userId,
            idempotencyKey: idempotencyKey ? `${idempotencyKey}:break-start` : null,
          },
        });

        await tx.attendanceDay.update({
          where: { id: openSession.attendanceDayId },
          data: { operationalState: 'ON_BREAK' },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'BREAK_STARTED',
            entityType: 'AttendanceBreak',
            entityId: brk.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              branchId: openSession.branchId,
              employeeProfileId: emp.id,
              breakTypeId: breakType.id,
              isPaid: breakType.isPaid,
            },
          },
          tx,
        );

        const body = {
          breakId: brk.id,
          attendanceId: openSession.attendanceDayId,
          sessionId: openSession.id,
          breakTypeName: breakType.breakName,
          isPaid: brk.isPaid,
          startedAt: brk.startedAt.toISOString(),
          allowedSeconds: brk.allowedSeconds,
          attendanceState: 'ON_BREAK',
        };

        await saveIdempotencyRecord(
          {
            organizationId: auth.organizationId,
            actorUserId: auth.userId,
            endpoint: 'POST /me/breaks/start',
            idempotencyKey,
            payloadHash,
            responseStatus: 201,
            responseBody: body,
          },
          tx,
        );

        return body;
      });
      return { statusCode: 201, body: result };
    } catch (err) {
      if (isPgErrorCode(err, '23505')) {
        throw ApiError.conflict(
          'Duplicate or simultaneous break prevented by constraint',
          'SIMULTANEOUS_BREAK_NOT_ALLOWED',
        );
      }
      throw err;
    }
  }

  public async endBreak(
    auth: AdminAuthorizationContext,
    input: { breakId?: string },
    idempotencyKey: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await this.requireEligibleEmployee(auth);
    const now = getTrustedServerNow();

    const payloadHash = computeIdempotencyPayloadHash({ breakId: input.breakId ?? null });
    const cached = await checkIdempotencyRecord({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      endpoint: 'POST /me/breaks/end',
      idempotencyKey,
      payloadHash,
    });
    if (cached.hit) {
      return { statusCode: cached.responseStatus ?? 200, body: cached.responseBody! };
    }

    const activeBreak = await prisma.attendanceBreak.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        endedAt: null,
        ...(input.breakId ? { id: input.breakId } : {}),
      },
      include: {
        breakType: { select: { breakName: true } },
        attendanceSession: true,
      },
    });
    if (!activeBreak) {
      // Cross-employee protection: if breakId provided and belongs to someone else, still return 404/403
      throw ApiError.conflict('No active open break found to end', 'NO_OPEN_BREAK');
    }

    const result = await prisma.$transaction(async (tx) => {
      const durationSeconds = secondsBetween(activeBreak.startedAt, now);
      const excessSeconds =
        activeBreak.allowedSeconds !== null && durationSeconds > activeBreak.allowedSeconds
          ? durationSeconds - activeBreak.allowedSeconds
          : 0;
      const isExcess = excessSeconds > 0;

      const updatedBreak = await tx.attendanceBreak.update({
        where: { id: activeBreak.id },
        data: {
          endedAt: now,
          durationSeconds,
          isExcess,
          excessSeconds,
        },
      });

      await tx.attendancePunch.create({
        data: {
          organizationId: auth.organizationId,
          attendanceSessionId: activeBreak.attendanceSessionId,
          employeeProfileId: emp.id,
          punchType: 'BREAK_END',
          occurredAt: now,
          recordedAt: now,
          source: 'WEB',
          recordedBy: auth.userId,
          idempotencyKey: idempotencyKey ? `${idempotencyKey}:break-end` : null,
        },
      });

      const allBreaks = await tx.attendanceBreak.findMany({
        where: { attendanceSessionId: activeBreak.attendanceSessionId },
      });
      const sessionCalc = calculateSessionDurations(
        {
          checkInAt: activeBreak.attendanceSession.checkInAt,
          checkOutAt: activeBreak.attendanceSession.checkOutAt,
          breaks: allBreaks.map((b) => ({
            startedAt: b.startedAt,
            endedAt: b.endedAt,
            isPaid: b.isPaid,
            allowedSeconds: b.allowedSeconds,
          })),
        },
        now,
      );

      await tx.attendanceSession.update({
        where: { id: activeBreak.attendanceSessionId },
        data: {
          breakSeconds: sessionCalc.totalBreakSeconds,
          paidBreakSeconds: sessionCalc.paidBreakSeconds,
          unpaidBreakSeconds: sessionCalc.unpaidBreakSeconds,
          netWorkingSeconds: sessionCalc.netWorkingSeconds,
        },
      });

      await tx.attendanceDay.update({
        where: { id: activeBreak.attendanceSession.attendanceDayId },
        data: {
          operationalState: 'WORKING',
          totalBreakSeconds: sessionCalc.totalBreakSeconds,
          paidBreakSeconds: sessionCalc.paidBreakSeconds,
          unpaidBreakSeconds: sessionCalc.unpaidBreakSeconds,
          excessBreakSeconds: sessionCalc.excessBreakSeconds,
          hasExcessBreak: sessionCalc.hasExcessBreak,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isExcess ? 'BREAK_EXCESS_DETECTED' : 'BREAK_ENDED',
          entityType: 'AttendanceBreak',
          entityId: activeBreak.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            branchId: activeBreak.attendanceSession.branchId,
            employeeProfileId: emp.id,
            durationSeconds,
            isExcess,
            excessSeconds,
          },
        },
        tx,
      );

      const body = {
        breakId: updatedBreak.id,
        attendanceId: activeBreak.attendanceSession.attendanceDayId,
        breakTypeName: activeBreak.breakType.breakName,
        isPaid: updatedBreak.isPaid,
        startedAt: updatedBreak.startedAt.toISOString(),
        endedAt: now.toISOString(),
        durationSeconds: updatedBreak.durationSeconds,
        allowedSeconds: updatedBreak.allowedSeconds,
        isExcess: updatedBreak.isExcess,
        excessSeconds: updatedBreak.excessSeconds,
        attendanceState: 'WORKING',
        netWorkingSeconds: sessionCalc.netWorkingSeconds,
      };

      await saveIdempotencyRecord(
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          endpoint: 'POST /me/breaks/end',
          idempotencyKey,
          payloadHash,
          responseStatus: 200,
          responseBody: body,
        },
        tx,
      );

      return body;
    });

    return { statusCode: 200, body: result };
  }

  public async getMyCurrentBreak(auth: AdminAuthorizationContext) {
    const emp = await this.requireEligibleEmployee(auth);
    const activeBreak = await prisma.attendanceBreak.findFirst({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id, endedAt: null },
      include: { breakType: { select: { id: true, breakName: true, isPaid: true } } },
    });
    return { activeBreak };
  }

  public async getMyBreakHistory(auth: AdminAuthorizationContext) {
    const emp = await this.requireEligibleEmployee(auth);
    const items = await prisma.attendanceBreak.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      orderBy: { startedAt: 'desc' },
      take: 100,
      include: { breakType: { select: { id: true, breakName: true } } },
    });
    return { items };
  }

  // ============================================================================
  // HR Break Monitoring
  // ============================================================================

  public async listBreaksForHr(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      branchId?: string;
      employeeId?: string;
      isExcess?: boolean;
      activeOnly?: boolean;
    },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_BREAK_MANAGEMENT',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_BREAK_MANAGEMENT READ permission', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('Branch access denied', 'FORBIDDEN');
    }

    const where: Prisma.AttendanceBreakWhereInput = {
      organizationId: auth.organizationId,
      attendanceSession: {
        branchId: query.branchId
          ? query.branchId
          : scope.isSuperAdmin
            ? undefined
            : { in: scope.branchIds },
      },
      ...(query.employeeId ? { employeeProfileId: query.employeeId } : {}),
      ...(query.isExcess !== undefined ? { isExcess: query.isExcess } : {}),
      ...(query.activeOnly ? { endedAt: null } : {}),
    };

    const [total, items] = await Promise.all([
      prisma.attendanceBreak.count({ where }),
      prisma.attendanceBreak.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { startedAt: 'desc' },
        include: {
          breakType: { select: { id: true, breakName: true } },
          employeeProfile: {
            select: { id: true, employeeCode: true, user: { select: { fullName: true } } },
          },
          attendanceSession: {
            select: { branchId: true, branch: { select: { branchName: true } } },
          },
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
}

export const breakService = new BreakService();
