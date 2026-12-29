import type { Prisma, ShiftType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  formatDateOnly,
  getTodayIsoDateUtc,
  isPgErrorCode,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { policyResolverService } from '../policies/policy-resolver.service.js';
import {
  isValidSegmentOrderAndNonOverlapping,
  localTimeToMinutes,
} from '../attendance/timezone.utils.js';

export interface ShiftSettingSourceMap {
  gracePeriodMinutes: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
  defaultBreakMinutes: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
  minimumFullDayMinutes: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
  minimumHalfDayMinutes: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
  earlyExitToleranceMinutes: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
  multipleBreaksAllowed: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
  overtimeEligible: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
  workingDays: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
  weeklyOffDays: 'SHIFT' | 'POLICY' | 'UNSPECIFIED';
}

export class ShiftService {
  private async generateNextShiftCode(
    organizationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "shift_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "shift_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const nextVal = rows[0]?.last_value ?? 1;
    return `SH-${String(nextVal).padStart(4, '0')}`;
  }

  private async assertCanManageBranches(
    auth: AdminAuthorizationContext,
    branchIds: string[],
    action: 'READ' | 'WRITE',
  ): Promise<void> {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    const uniqueBranchIds = Array.from(new Set(branchIds));
    for (const branchId of uniqueBranchIds) {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_SHIFT_MANAGEMENT',
        action,
        branchId,
      );
    }
  }

  private async assertCanMutateSharedShift(
    auth: AdminAuthorizationContext,
    shiftBranchIds: string[],
  ): Promise<void> {
    if (auth.isSuperAdmin) return;
    // Prevent unauthorized modifications to shifts shared across multiple branches
    const access = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_SHIFT_MANAGEMENT',
      'WRITE',
    );
    const allowedSet = new Set(access.branchIds);
    const unauthorizedBranch = shiftBranchIds.find((bId) => !allowedSet.has(bId));
    if (unauthorizedBranch) {
      throw ApiError.forbidden(
        'Cannot modify a shift shared with branches outside your authorized HR_SHIFT_MANAGEMENT WRITE scope',
        'SHARED_SHIFT_SCOPE_DENIED',
      );
    }
  }

  private mapVersionDto(v: {
    id: string;
    versionNumber: number;
    startTime: string | null;
    endTime: string | null;
    endsNextDay: boolean;
    effectiveFrom: Date;
    effectiveTo: Date | null;
    gracePeriodMinutes: number | null;
    defaultBreakMinutes: number | null;
    minimumFullDayMinutes: number | null;
    minimumHalfDayMinutes: number | null;
    earlyExitToleranceMinutes: number | null;
    earlyCheckInWindowMinutes: number | null;
    maximumLateCheckInMinutes: number | null;
    maximumCheckoutDelayMinutes: number | null;
    multipleBreaksAllowed: boolean | null;
    breakPaid: boolean | null;
    overtimeEligible: boolean | null;
    flexibleRequiredWorkingMinutes: number | null;
    workingDaysConfigured: boolean;
    workingDays: string[];
    weeklyOffDaysConfigured: boolean;
    weeklyOffDays: string[];
    createdAt: Date;
    segments: Array<{
      id: string;
      segmentOrder: number;
      startTime: string;
      endTime: string;
      endsNextDay: boolean;
      label: string | null;
    }>;
  }) {
    return {
      id: v.id,
      versionNumber: v.versionNumber,
      startTime: v.startTime,
      endTime: v.endTime,
      endsNextDay: v.endsNextDay,
      effectiveFrom: formatDateOnly(v.effectiveFrom),
      effectiveTo: v.effectiveTo ? formatDateOnly(v.effectiveTo) : null,
      gracePeriodMinutes: v.gracePeriodMinutes,
      defaultBreakMinutes: v.defaultBreakMinutes,
      minimumFullDayMinutes: v.minimumFullDayMinutes,
      minimumHalfDayMinutes: v.minimumHalfDayMinutes,
      earlyExitToleranceMinutes: v.earlyExitToleranceMinutes,
      earlyCheckInWindowMinutes: v.earlyCheckInWindowMinutes,
      maximumLateCheckInMinutes: v.maximumLateCheckInMinutes,
      maximumCheckoutDelayMinutes: v.maximumCheckoutDelayMinutes,
      multipleBreaksAllowed: v.multipleBreaksAllowed,
      breakPaid: v.breakPaid,
      overtimeEligible: v.overtimeEligible,
      flexibleRequiredWorkingMinutes: v.flexibleRequiredWorkingMinutes,
      workingDays: v.workingDaysConfigured ? v.workingDays : null,
      weeklyOffDays: v.weeklyOffDaysConfigured ? v.weeklyOffDays : null,
      segments: [...v.segments].sort((a, b) => a.segmentOrder - b.segmentOrder),
      createdAt: v.createdAt.toISOString(),
    };
  }

  public async createShift(
    auth: AdminAuthorizationContext,
    input: {
      shiftName: string;
      shiftType: ShiftType;
      description?: string | null;
      branchIds: string[];
      startTime?: string | null;
      endTime?: string | null;
      endsNextDay?: boolean;
      segments?: Array<{ startTime: string; endTime: string; endsNextDay: boolean; label?: string | null }>;
      effectiveFrom?: string;
      effectiveTo?: string | null;
      gracePeriodMinutes?: number | null;
      defaultBreakMinutes?: number | null;
      minimumFullDayMinutes?: number | null;
      minimumHalfDayMinutes?: number | null;
      earlyExitToleranceMinutes?: number | null;
      earlyCheckInWindowMinutes?: number | null;
      maximumLateCheckInMinutes?: number | null;
      maximumCheckoutDelayMinutes?: number | null;
      multipleBreaksAllowed?: boolean | null;
      breakPaid?: boolean | null;
      overtimeEligible?: boolean | null;
      flexibleRequiredWorkingMinutes?: number | null;
      workingDays?: ('MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY')[] | null;
      weeklyOffDays?: ('MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY')[] | null;
    },
    meta: RequestAuditMeta,
  ) {
    const uniqueBranchIds = Array.from(new Set(input.branchIds));
    await this.assertCanManageBranches(auth, uniqueBranchIds, 'WRITE');

    const effectiveFromIso = input.effectiveFrom ?? getTodayIsoDateUtc();

    try {
      const created = await prisma.$transaction(async (tx) => {
        const shiftCode = await this.generateNextShiftCode(auth.organizationId, tx);

        const shift = await tx.shift.create({
          data: {
            organizationId: auth.organizationId,
            shiftCode,
            shiftName: input.shiftName,
            shiftType: input.shiftType,
            description: input.description ?? null,
            isActive: true,
            createdBy: auth.userId,
          },
        });

        await tx.shiftBranch.createMany({
          data: uniqueBranchIds.map((branchId) => ({
            organizationId: auth.organizationId,
            shiftId: shift.id,
            branchId,
            assignedBy: auth.userId,
          })),
        });

        const segmentsToCreate =
          input.shiftType === 'SPLIT' && input.segments
            ? input.segments.map((seg, idx) => ({
                segmentOrder: idx + 1,
                startTime: seg.startTime,
                endTime: seg.endTime,
                endsNextDay: seg.endsNextDay ?? false,
                label: seg.label ?? null,
              }))
            : input.startTime && input.endTime
              ? [
                  {
                    segmentOrder: 1,
                    startTime: input.startTime,
                    endTime: input.endTime,
                    endsNextDay: input.endsNextDay ?? false,
                    label: null,
                  },
                ]
              : [];

        const version = await tx.shiftVersion.create({
          data: {
            shiftId: shift.id,
            versionNumber: 1,
            startTime:
              input.shiftType === 'SPLIT'
                ? input.segments?.[0]?.startTime ?? null
                : input.startTime ?? null,
            endTime:
              input.shiftType === 'SPLIT'
                ? input.segments?.[input.segments.length - 1]?.endTime ?? null
                : input.endTime ?? null,
            endsNextDay:
              input.shiftType === 'SPLIT'
                ? Boolean(input.segments?.some((s) => s.endsNextDay))
                : input.endsNextDay ?? false,
            effectiveFrom: parseIsoDateOnly(effectiveFromIso),
            effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
            gracePeriodMinutes: input.gracePeriodMinutes ?? null,
            defaultBreakMinutes: input.defaultBreakMinutes ?? null,
            minimumFullDayMinutes: input.minimumFullDayMinutes ?? null,
            minimumHalfDayMinutes: input.minimumHalfDayMinutes ?? null,
            earlyExitToleranceMinutes: input.earlyExitToleranceMinutes ?? null,
            earlyCheckInWindowMinutes: input.earlyCheckInWindowMinutes ?? null,
            maximumLateCheckInMinutes: input.maximumLateCheckInMinutes ?? null,
            maximumCheckoutDelayMinutes: input.maximumCheckoutDelayMinutes ?? null,
            multipleBreaksAllowed: input.multipleBreaksAllowed ?? null,
            breakPaid: input.breakPaid ?? null,
            overtimeEligible: input.overtimeEligible ?? null,
            flexibleRequiredWorkingMinutes: input.flexibleRequiredWorkingMinutes ?? null,
            workingDaysConfigured: input.workingDays !== undefined && input.workingDays !== null,
            workingDays: input.workingDays ?? [],
            weeklyOffDaysConfigured: input.weeklyOffDays !== undefined && input.weeklyOffDays !== null,
            weeklyOffDays: input.weeklyOffDays ?? [],
            createdBy: auth.userId,
            ...(segmentsToCreate.length > 0
              ? { segments: { create: segmentsToCreate } }
              : {}),
          },
          include: { segments: true },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SHIFT_CREATED',
            entityType: 'Shift',
            entityId: shift.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              shiftCode: shift.shiftCode,
              shiftType: shift.shiftType,
              branchCount: uniqueBranchIds.length,
              versionId: version.id,
            },
          },
          tx,
        );

        return { shift, version };
      });

      return this.getShiftById(auth, created.shift.id);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          `A shift named "${input.shiftName}" already exists in this organization`,
          'DUPLICATE_SHIFT_NAME',
        );
      }
      throw err;
    }
  }

  public async listShifts(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      search?: string;
      branchId?: string;
      shiftType?: ShiftType;
      isActive?: boolean;
      includeDeleted?: boolean;
      sortBy: 'shiftName' | 'shiftCode' | 'createdAt' | 'shiftType';
      sortOrder: 'asc' | 'desc';
    },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_SHIFT_MANAGEMENT',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_SHIFT_MANAGEMENT READ permission', 'FORBIDDEN');
    }

    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('You do not have access to this branch', 'FORBIDDEN');
    }

    const where: Prisma.ShiftWhereInput = {
      organizationId: auth.organizationId,
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.shiftType ? { shiftType: query.shiftType } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { shiftName: { contains: query.search, mode: 'insensitive' } },
              { shiftCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.branchId
        ? { branches: { some: { branchId: query.branchId } } }
        : scope.isSuperAdmin
          ? {}
          : { branches: { some: { branchId: { in: scope.branchIds } } } }),
    };

    const [total, items] = await Promise.all([
      prisma.shift.count({ where }),
      prisma.shift.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { [query.sortBy]: query.sortOrder },
        include: {
          branches: {
            include: {
              branch: { select: { id: true, branchCode: true, branchName: true, isActive: true } },
            },
          },
          versions: {
            orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
            include: { segments: true },
          },
          _count: {
            select: {
              dutyRosterEntries: {
                where: { isPublishedActive: true, status: 'SCHEDULED' },
              },
            },
          },
        },
      }),
    ]);

    const todayIso = getTodayIsoDateUtc();
    return {
      items: items.map((s) => {
        const currentVersion =
          s.versions.find((v) => {
            const from = formatDateOnly(v.effectiveFrom);
            const to = v.effectiveTo ? formatDateOnly(v.effectiveTo) : null;
            return from <= todayIso && (!to || to >= todayIso);
          }) ?? s.versions[0] ?? null;
        const upcomingVersion =
          [...s.versions]
            .filter((v) => formatDateOnly(v.effectiveFrom) > todayIso)
            .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())[0] ?? null;

        return {
          id: s.id,
          shiftCode: s.shiftCode,
          shiftName: s.shiftName,
          shiftType: s.shiftType,
          description: s.description,
          isActive: s.isActive,
          deletedAt: s.deletedAt ? s.deletedAt.toISOString() : null,
          branches: s.branches.map((b) => b.branch),
          assignedEntryCount: s._count.dutyRosterEntries,
          currentVersion: currentVersion ? this.mapVersionDto(currentVersion) : null,
          upcomingVersion: upcomingVersion ? this.mapVersionDto(upcomingVersion) : null,
          createdAt: s.createdAt.toISOString(),
          updatedAt: s.updatedAt.toISOString(),
        };
      }),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  public async getShiftById(
    auth: AdminAuthorizationContext,
    shiftId: string,
    branchIdForPolicy?: string,
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_SHIFT_MANAGEMENT',
      'READ',
    );
    const shift = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId },
      include: {
        branches: {
          include: {
            branch: { select: { id: true, branchCode: true, branchName: true, isActive: true } },
          },
        },
        versions: {
          orderBy: [{ versionNumber: 'desc' }],
          include: { segments: true },
        },
        rotationPatterns: {
          include: { days: { orderBy: { dayIndex: 'asc' } } },
        },
        _count: {
          select: {
            dutyRosterEntries: { where: { isPublishedActive: true, status: 'SCHEDULED' } },
          },
        },
      },
    });
    if (!shift) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }

    if (!scope.isSuperAdmin) {
      const shiftBranchSet = shift.branches.map((b) => b.branchId);
      if (!shiftBranchSet.some((b) => scope.branchIds.includes(b))) {
        throw ApiError.forbidden('You do not have access to this shift', 'FORBIDDEN');
      }
    }

    const todayIso = getTodayIsoDateUtc();
    const currentVersion =
      shift.versions.find((v) => {
        const from = formatDateOnly(v.effectiveFrom);
        const to = v.effectiveTo ? formatDateOnly(v.effectiveTo) : null;
        return from <= todayIso && (!to || to >= todayIso);
      }) ?? shift.versions[0] ?? null;

    const effectiveBranchId = branchIdForPolicy ?? shift.branches[0]?.branchId;
    const policy = await policyResolverService.resolveEffectivePolicy(
      auth.organizationId,
      effectiveBranchId,
      todayIso,
    );
    const ps = policy.effectiveSettings;

    const resolvedDefaults = currentVersion
      ? {
          gracePeriodMinutes: currentVersion.gracePeriodMinutes ?? ps?.gracePeriodMinutes ?? null,
          defaultBreakMinutes: currentVersion.defaultBreakMinutes ?? ps?.defaultBreakMinutes ?? null,
          minimumFullDayMinutes:
            currentVersion.minimumFullDayMinutes ?? ps?.minimumFullDayMinutes ?? null,
          minimumHalfDayMinutes:
            currentVersion.minimumHalfDayMinutes ?? ps?.minimumHalfDayMinutes ?? null,
          earlyExitToleranceMinutes:
            currentVersion.earlyExitToleranceMinutes ?? ps?.earlyCheckoutToleranceMinutes ?? null,
          multipleBreaksAllowed:
            currentVersion.multipleBreaksAllowed ?? ps?.multipleBreaksAllowed ?? null,
          overtimeEligible: currentVersion.overtimeEligible ?? ps?.overtimeEnabled ?? null,
          workingDays: currentVersion.workingDaysConfigured
            ? currentVersion.workingDays
            : ps?.workingDays ?? null,
          weeklyOffDays: currentVersion.weeklyOffDaysConfigured
            ? currentVersion.weeklyOffDays
            : ps?.weeklyOffDays ?? null,
        }
      : null;

    const settingSources: ShiftSettingSourceMap | null = currentVersion
      ? {
          gracePeriodMinutes:
            currentVersion.gracePeriodMinutes !== null
              ? 'SHIFT'
              : ps?.gracePeriodMinutes !== null && ps?.gracePeriodMinutes !== undefined
                ? 'POLICY'
                : 'UNSPECIFIED',
          defaultBreakMinutes:
            currentVersion.defaultBreakMinutes !== null
              ? 'SHIFT'
              : ps?.defaultBreakMinutes !== null && ps?.defaultBreakMinutes !== undefined
                ? 'POLICY'
                : 'UNSPECIFIED',
          minimumFullDayMinutes:
            currentVersion.minimumFullDayMinutes !== null
              ? 'SHIFT'
              : ps?.minimumFullDayMinutes !== null && ps?.minimumFullDayMinutes !== undefined
                ? 'POLICY'
                : 'UNSPECIFIED',
          minimumHalfDayMinutes:
            currentVersion.minimumHalfDayMinutes !== null
              ? 'SHIFT'
              : ps?.minimumHalfDayMinutes !== null && ps?.minimumHalfDayMinutes !== undefined
                ? 'POLICY'
                : 'UNSPECIFIED',
          earlyExitToleranceMinutes:
            currentVersion.earlyExitToleranceMinutes !== null
              ? 'SHIFT'
              : ps?.earlyCheckoutToleranceMinutes !== null &&
                  ps?.earlyCheckoutToleranceMinutes !== undefined
                ? 'POLICY'
                : 'UNSPECIFIED',
          multipleBreaksAllowed:
            currentVersion.multipleBreaksAllowed !== null
              ? 'SHIFT'
              : ps?.multipleBreaksAllowed !== null && ps?.multipleBreaksAllowed !== undefined
                ? 'POLICY'
                : 'UNSPECIFIED',
          overtimeEligible:
            currentVersion.overtimeEligible !== null
              ? 'SHIFT'
              : ps?.overtimeEnabled !== null && ps?.overtimeEnabled !== undefined
                ? 'POLICY'
                : 'UNSPECIFIED',
          workingDays: currentVersion.workingDaysConfigured
            ? 'SHIFT'
            : ps?.workingDays
              ? 'POLICY'
              : 'UNSPECIFIED',
          weeklyOffDays: currentVersion.weeklyOffDaysConfigured
            ? 'SHIFT'
            : ps?.weeklyOffDays
              ? 'POLICY'
              : 'UNSPECIFIED',
        }
      : null;

    return {
      id: shift.id,
      shiftCode: shift.shiftCode,
      shiftName: shift.shiftName,
      shiftType: shift.shiftType,
      description: shift.description,
      isActive: shift.isActive,
      deletedAt: shift.deletedAt ? shift.deletedAt.toISOString() : null,
      branches: shift.branches.map((b) => b.branch),
      assignedEntryCount: shift._count.dutyRosterEntries,
      currentVersion: currentVersion ? this.mapVersionDto(currentVersion) : null,
      versions: shift.versions.map((v) => this.mapVersionDto(v)),
      rotationPatterns: shift.rotationPatterns.map((p) => ({
        id: p.id,
        patternName: p.patternName,
        cycleLengthDays: p.cycleLengthDays,
        anchorDate: formatDateOnly(p.anchorDate),
        isActive: p.isActive,
        days: p.days,
      })),
      effectiveResolvedSettings: resolvedDefaults,
      effectiveSettingSources: settingSources,
      createdAt: shift.createdAt.toISOString(),
      updatedAt: shift.updatedAt.toISOString(),
    };
  }

  public async updateShift(
    auth: AdminAuthorizationContext,
    shiftId: string,
    input: { shiftName?: string; description?: string | null },
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId, deletedAt: null },
      include: { branches: true },
    });
    if (!existing) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }
    await this.assertCanMutateSharedShift(
      auth,
      existing.branches.map((b) => b.branchId),
    );

    try {
      await prisma.$transaction(async (tx) => {
        await tx.shift.update({
          where: { id: shiftId },
          data: {
            ...(input.shiftName !== undefined ? { shiftName: input.shiftName } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            updatedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SHIFT_UPDATED',
            entityType: 'Shift',
            entityId: shiftId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { shiftCode: existing.shiftCode },
          },
          tx,
        );
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          `A shift named "${input.shiftName}" already exists`,
          'DUPLICATE_SHIFT_NAME',
        );
      }
      throw err;
    }

    return this.getShiftById(auth, shiftId);
  }

  public async updateShiftStatus(
    auth: AdminAuthorizationContext,
    shiftId: string,
    isActive: boolean,
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId, deletedAt: null },
      include: { branches: true },
    });
    if (!existing) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }
    await this.assertCanMutateSharedShift(
      auth,
      existing.branches.map((b) => b.branchId),
    );

    await prisma.$transaction(async (tx) => {
      await tx.shift.update({
        where: { id: shiftId },
        data: { isActive, updatedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isActive ? 'SHIFT_UPDATED' : 'SHIFT_DEACTIVATED',
          entityType: 'Shift',
          entityId: shiftId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { shiftCode: existing.shiftCode, isActive },
        },
        tx,
      );
    });

    return this.getShiftById(auth, shiftId);
  }

  public async softDeleteShift(
    auth: AdminAuthorizationContext,
    shiftId: string,
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId, deletedAt: null },
      include: { branches: true },
    });
    if (!existing) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }
    await this.assertCanMutateSharedShift(
      auth,
      existing.branches.map((b) => b.branchId),
    );

    const activeRefs = await prisma.dutyRosterEntry.count({
      where: { shiftId, isPublishedActive: true, status: 'SCHEDULED' },
    });
    if (activeRefs > 0) {
      throw ApiError.conflict(
        'Cannot delete shift with active published roster assignments. Deactivate it instead.',
        'SHIFT_IN_USE',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.shift.update({
        where: { id: shiftId },
        data: {
          isActive: false,
          deletedAt: new Date(),
          deletedBy: auth.userId,
          updatedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SHIFT_DEACTIVATED',
          entityType: 'Shift',
          entityId: shiftId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { shiftCode: existing.shiftCode, softDeleted: true },
        },
        tx,
      );
    });

    return { id: shiftId, deleted: true };
  }

  public async restoreShift(
    auth: AdminAuthorizationContext,
    shiftId: string,
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId },
      include: { branches: true },
    });
    if (!existing) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }
    if (!existing.deletedAt) {
      throw ApiError.conflict('Shift is not deleted', 'SHIFT_NOT_DELETED');
    }
    await this.assertCanMutateSharedShift(
      auth,
      existing.branches.map((b) => b.branchId),
    );

    try {
      await prisma.$transaction(async (tx) => {
        await tx.shift.update({
          where: { id: shiftId },
          data: {
            isActive: true,
            deletedAt: null,
            deletedBy: null,
            updatedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SHIFT_RESTORED',
            entityType: 'Shift',
            entityId: shiftId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { shiftCode: existing.shiftCode },
          },
          tx,
        );
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Cannot restore shift because another active shift uses the same name',
          'DUPLICATE_SHIFT_NAME',
        );
      }
      throw err;
    }

    return this.getShiftById(auth, shiftId);
  }

  public async createShiftVersion(
    auth: AdminAuthorizationContext,
    shiftId: string,
    input: {
      effectiveFrom: string;
      effectiveTo?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      endsNextDay?: boolean;
      segments?: Array<{ startTime: string; endTime: string; endsNextDay: boolean; label?: string | null }>;
      gracePeriodMinutes?: number | null;
      defaultBreakMinutes?: number | null;
      minimumFullDayMinutes?: number | null;
      minimumHalfDayMinutes?: number | null;
      earlyExitToleranceMinutes?: number | null;
      earlyCheckInWindowMinutes?: number | null;
      maximumLateCheckInMinutes?: number | null;
      maximumCheckoutDelayMinutes?: number | null;
      multipleBreaksAllowed?: boolean | null;
      breakPaid?: boolean | null;
      overtimeEligible?: boolean | null;
      flexibleRequiredWorkingMinutes?: number | null;
      workingDays?: ('MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY')[] | null;
      weeklyOffDays?: ('MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY')[] | null;
    },
    meta: RequestAuditMeta,
  ) {
    const shift = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId, deletedAt: null },
      include: { branches: true, versions: { orderBy: { versionNumber: 'desc' } } },
    });
    if (!shift) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }
    await this.assertCanMutateSharedShift(
      auth,
      shift.branches.map((b) => b.branchId),
    );

    if (shift.shiftType === 'SPLIT') {
      if (!input.segments || input.segments.length < 2) {
        throw ApiError.validation([
          { field: 'segments', message: 'SPLIT shifts require at least 2 segments' },
        ]);
      }
      const segCheck = isValidSegmentOrderAndNonOverlapping(input.segments);
      if (!segCheck.valid) {
        throw ApiError.validation([{ field: 'segments', message: segCheck.reason ?? 'Invalid segments' }]);
      }
    } else if (shift.shiftType === 'FIXED' || shift.shiftType === 'ROTATIONAL') {
      if (!input.startTime || !input.endTime) {
        throw ApiError.validation([
          { field: 'startTime', message: 'startTime and endTime are required for this shift type' },
        ]);
      }
      const dur = input.endsNextDay
        ? localTimeToMinutes(input.endTime) + 1440 - localTimeToMinutes(input.startTime)
        : localTimeToMinutes(input.endTime) - localTimeToMinutes(input.startTime);
      if (dur <= 0 || dur > 1440) {
        throw ApiError.validation([
          { field: 'endTime', message: 'Shift duration must be positive (set endsNextDay for overnight)' },
        ]);
      }
    } else if (shift.shiftType === 'FLEXIBLE' && !input.flexibleRequiredWorkingMinutes) {
      throw ApiError.validation([
        {
          field: 'flexibleRequiredWorkingMinutes',
          message: 'flexibleRequiredWorkingMinutes is required for FLEXIBLE shifts',
        },
      ]);
    }

    try {
      const created = await prisma.$transaction(async (tx) => {
        const lastVersion = shift.versions[0];
        const nextVersionNumber = (lastVersion?.versionNumber ?? 0) + 1;
        const newEffectiveFrom = parseIsoDateOnly(input.effectiveFrom);

        // If the previous latest version has an open effectiveTo before newEffectiveFrom, close it day before
        if (lastVersion && lastVersion.effectiveTo === null && lastVersion.effectiveFrom < newEffectiveFrom) {
          const dayBefore = new Date(newEffectiveFrom.getTime() - 24 * 60 * 60 * 1000);
          await tx.shiftVersion.update({
            where: { id: lastVersion.id },
            data: { effectiveTo: dayBefore },
          });
        }

        const segmentsToCreate =
          shift.shiftType === 'SPLIT' && input.segments
            ? input.segments.map((seg, idx) => ({
                segmentOrder: idx + 1,
                startTime: seg.startTime,
                endTime: seg.endTime,
                endsNextDay: seg.endsNextDay ?? false,
                label: seg.label ?? null,
              }))
            : input.startTime && input.endTime
              ? [
                  {
                    segmentOrder: 1,
                    startTime: input.startTime,
                    endTime: input.endTime,
                    endsNextDay: input.endsNextDay ?? false,
                    label: null,
                  },
                ]
              : [];

        const version = await tx.shiftVersion.create({
          data: {
            shiftId: shift.id,
            versionNumber: nextVersionNumber,
            startTime:
              shift.shiftType === 'SPLIT'
                ? input.segments?.[0]?.startTime ?? null
                : input.startTime ?? null,
            endTime:
              shift.shiftType === 'SPLIT'
                ? input.segments?.[input.segments.length - 1]?.endTime ?? null
                : input.endTime ?? null,
            endsNextDay:
              shift.shiftType === 'SPLIT'
                ? Boolean(input.segments?.some((s) => s.endsNextDay))
                : input.endsNextDay ?? false,
            effectiveFrom: newEffectiveFrom,
            effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
            gracePeriodMinutes: input.gracePeriodMinutes ?? null,
            defaultBreakMinutes: input.defaultBreakMinutes ?? null,
            minimumFullDayMinutes: input.minimumFullDayMinutes ?? null,
            minimumHalfDayMinutes: input.minimumHalfDayMinutes ?? null,
            earlyExitToleranceMinutes: input.earlyExitToleranceMinutes ?? null,
            earlyCheckInWindowMinutes: input.earlyCheckInWindowMinutes ?? null,
            maximumLateCheckInMinutes: input.maximumLateCheckInMinutes ?? null,
            maximumCheckoutDelayMinutes: input.maximumCheckoutDelayMinutes ?? null,
            multipleBreaksAllowed: input.multipleBreaksAllowed ?? null,
            breakPaid: input.breakPaid ?? null,
            overtimeEligible: input.overtimeEligible ?? null,
            flexibleRequiredWorkingMinutes: input.flexibleRequiredWorkingMinutes ?? null,
            workingDaysConfigured: input.workingDays !== undefined && input.workingDays !== null,
            workingDays: input.workingDays ?? [],
            weeklyOffDaysConfigured: input.weeklyOffDays !== undefined && input.weeklyOffDays !== null,
            weeklyOffDays: input.weeklyOffDays ?? [],
            createdBy: auth.userId,
            ...(segmentsToCreate.length > 0 ? { segments: { create: segmentsToCreate } } : {}),
          },
          include: { segments: true },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SHIFT_VERSION_CREATED',
            entityType: 'ShiftVersion',
            entityId: version.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { shiftId, versionNumber: version.versionNumber, effectiveFrom: input.effectiveFrom },
          },
          tx,
        );

        return version;
      });

      return this.mapVersionDto(created);
    } catch (err) {
      if (isPgErrorCode(err, '23P01')) {
        throw ApiError.conflict(
          'Shift version effective date range overlaps an existing version',
          'SHIFT_VERSION_OVERLAP',
        );
      }
      throw err;
    }
  }

  public async listShiftVersions(auth: AdminAuthorizationContext, shiftId: string) {
    const detail = await this.getShiftById(auth, shiftId);
    return { shiftId: detail.id, shiftCode: detail.shiftCode, versions: detail.versions };
  }

  public async assignBranches(
    auth: AdminAuthorizationContext,
    shiftId: string,
    branchIds: string[],
    meta: RequestAuditMeta,
  ) {
    const uniqueBranchIds = Array.from(new Set(branchIds));
    await this.assertCanManageBranches(auth, uniqueBranchIds, 'WRITE');

    const shift = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId, deletedAt: null },
      include: { branches: true },
    });
    if (!shift) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }
    await this.assertCanMutateSharedShift(
      auth,
      shift.branches.map((b) => b.branchId),
    );

    await prisma.$transaction(async (tx) => {
      for (const branchId of uniqueBranchIds) {
        await tx.shiftBranch.upsert({
          where: { shiftId_branchId: { shiftId, branchId } },
          create: {
            organizationId: auth.organizationId,
            shiftId,
            branchId,
            assignedBy: auth.userId,
          },
          update: {},
        });
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SHIFT_UPDATED',
          entityType: 'Shift',
          entityId: shiftId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { assignedBranches: uniqueBranchIds },
        },
        tx,
      );
    });

    return this.getShiftById(auth, shiftId);
  }

  public async removeBranch(
    auth: AdminAuthorizationContext,
    shiftId: string,
    branchId: string,
    meta: RequestAuditMeta,
  ) {
    await this.assertCanManageBranches(auth, [branchId], 'WRITE');

    const shift = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId, deletedAt: null },
      include: { branches: true },
    });
    if (!shift) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }
    await this.assertCanMutateSharedShift(
      auth,
      shift.branches.map((b) => b.branchId),
    );

    if (shift.branches.length <= 1) {
      throw ApiError.conflict(
        'Cannot remove the last branch assigned to a shift',
        'LAST_SHIFT_BRANCH',
      );
    }

    const activeEntries = await prisma.dutyRosterEntry.count({
      where: { shiftId, branchId, isPublishedActive: true, status: 'SCHEDULED' },
    });
    if (activeEntries > 0) {
      throw ApiError.conflict(
        'Cannot unassign branch with active published duties using this shift',
        'SHIFT_BRANCH_IN_USE',
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.shiftBranch.deleteMany({ where: { shiftId, branchId } });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SHIFT_UPDATED',
          entityType: 'Shift',
          entityId: shiftId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { removedBranchId: branchId },
        },
        tx,
      );
    });

    return { shiftId, branchId, removed: true };
  }

  public async createRotationPattern(
    auth: AdminAuthorizationContext,
    shiftId: string,
    input: {
      patternName: string;
      cycleLengthDays: number;
      anchorDate: string;
      days: Array<{ dayIndex: number; targetShiftId?: string | null; isWeeklyOff: boolean }>;
    },
    meta: RequestAuditMeta,
  ) {
    const shift = await prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.organizationId, deletedAt: null },
      include: { branches: true },
    });
    if (!shift) {
      throw ApiError.notFound('Shift not found', 'SHIFT_NOT_FOUND');
    }
    if (shift.shiftType !== 'ROTATIONAL') {
      throw ApiError.validation([
        { field: 'shiftId', message: 'Rotation patterns can only be configured on ROTATIONAL shifts' },
      ]);
    }
    await this.assertCanMutateSharedShift(
      auth,
      shift.branches.map((b) => b.branchId),
    );

    const targetShiftIds = Array.from(
      new Set(input.days.map((d) => d.targetShiftId).filter((id): id is string => Boolean(id))),
    );
    if (targetShiftIds.length > 0) {
      const validTargets = await prisma.shift.findMany({
        where: {
          id: { in: targetShiftIds },
          organizationId: auth.organizationId,
          isActive: true,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (validTargets.length !== targetShiftIds.length) {
        throw ApiError.validation([
          { field: 'days', message: 'All targetShiftId values must reference active shifts in this organization' },
        ]);
      }
    }

    const pattern = await prisma.$transaction(async (tx) => {
      const created = await tx.shiftRotationPattern.create({
        data: {
          organizationId: auth.organizationId,
          shiftId,
          patternName: input.patternName,
          cycleLengthDays: input.cycleLengthDays,
          anchorDate: parseIsoDateOnly(input.anchorDate),
          createdBy: auth.userId,
          days: {
            create: input.days.map((d) => ({
              dayIndex: d.dayIndex,
              targetShiftId: d.isWeeklyOff ? null : d.targetShiftId ?? null,
              isWeeklyOff: d.isWeeklyOff,
            })),
          },
        },
        include: { days: { orderBy: { dayIndex: 'asc' } } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SHIFT_UPDATED',
          entityType: 'ShiftRotationPattern',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { shiftId, cycleLengthDays: input.cycleLengthDays },
        },
        tx,
      );

      return created;
    });

    return {
      id: pattern.id,
      shiftId: pattern.shiftId,
      patternName: pattern.patternName,
      cycleLengthDays: pattern.cycleLengthDays,
      anchorDate: formatDateOnly(pattern.anchorDate),
      isActive: pattern.isActive,
      days: pattern.days,
    };
  }

  public async listRotationPatterns(auth: AdminAuthorizationContext, shiftId: string) {
    const detail = await this.getShiftById(auth, shiftId);
    return { shiftId: detail.id, patterns: detail.rotationPatterns };
  }
}

export const shiftService = new ShiftService();
