import type { Prisma, RegularizationCorrectionType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { approvalWorkflowService, registerApprovalHooks } from '../approvals/approval.service.js';
import { calculateDailyAttendance } from '../attendance/attendance-calc.service.js';
import { getTrustedServerNow } from '../attendance/clock.js';
import {
  diffDaysBetweenIsoDates,
  formatDateOnly,
  getTodayIsoDateUtc,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { policyResolverService } from '../policies/policy-resolver.service.js';
import { effectiveAttendanceService } from '../phase10/effective-attendance.service.js';
import { phase10NotificationService } from '../phase10/phase10-notification.service.js';
import {
  assertEmployeeEligibleForBranch,
  readAttachmentBuffer,
  requireAuthenticatedEmployee,
  validateAndEncryptAttachment,
} from '../phase10/phase10.helpers.js';

interface RegularizationItemInput {
  itemType: 'SESSION' | 'BREAK';
  targetSessionId?: string | null;
  targetBreakId?: string | null;
  targetRosterSegId?: string | null;
  breakTypeId?: string | null;
  requestedStartAt: string;
  requestedEndAt: string;
  isPaidBreak?: boolean | null;
  notes?: string | null;
}

export class RegularizationService {
  constructor() {
    registerApprovalHooks('ATTENDANCE_REGULARIZATION', {
      onFinalApproved: async (tx, approvalReq, actor, _comment, meta) => {
        await this.applyApprovedAdjustmentTx(tx, approvalReq.entityId, actor, meta);
      },
      onRejected: async (tx, approvalReq, actor, comment, meta) => {
        await tx.attendanceRegularizationRequest.update({
          where: { id: approvalReq.entityId },
          data: {
            status: 'REJECTED',
            rejectedAt: getTrustedServerNow(),
            rejectionReason: comment ?? 'Rejected',
            rowVersion: { increment: 1 },
          },
        });
        await auditService.record(
          {
            organizationId: approvalReq.organizationId,
            actorId: actor.userId,
            action: 'REGULARIZATION_REJECTED',
            entityType: 'AttendanceRegularizationRequest',
            entityId: approvalReq.entityId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { reason: comment ?? null },
          },
          tx,
        );
      },
      onChangesRequested: async (tx, approvalReq, actor, comment, meta) => {
        await tx.attendanceRegularizationRequest.update({
          where: { id: approvalReq.entityId },
          data: { status: 'CHANGES_REQUESTED', rowVersion: { increment: 1 } },
        });
        await auditService.record(
          {
            organizationId: approvalReq.organizationId,
            actorId: actor.userId,
            action: 'REGULARIZATION_CHANGES_REQUESTED',
            entityType: 'AttendanceRegularizationRequest',
            entityId: approvalReq.entityId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { comment: comment ?? null },
          },
          tx,
        );
      },
    });
  }

  private async validateIntervalsAndPolicy(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      employeeProfileId: string;
      joiningDate: Date;
      branchId: string;
      dutyDateIso: string;
      correctionType: RegularizationCorrectionType;
      requestedCheckInAt?: Date | null;
      requestedCheckOutAt?: Date | null;
      exceptionReason?: string | null;
      items?: RegularizationItemInput[];
      excludeRequestId?: string;
    },
  ): Promise<{ isLateWindowException: boolean }> {
    const now = getTrustedServerNow();
    const joiningIso = formatDateOnly(params.joiningDate);
    if (params.dutyDateIso < joiningIso) {
      throw ApiError.badRequest(
        'Cannot request attendance regularization prior to employee joining date',
        'BEFORE_JOINING_DATE',
      );
    }

    if (params.requestedCheckInAt && params.requestedCheckInAt.getTime() > now.getTime()) {
      throw ApiError.badRequest('Future check-in timestamps are not allowed', 'FUTURE_PUNCH_FORBIDDEN');
    }
    if (params.requestedCheckOutAt && params.requestedCheckOutAt.getTime() > now.getTime()) {
      throw ApiError.badRequest('Future check-out timestamps are not allowed', 'FUTURE_PUNCH_FORBIDDEN');
    }
    if (
      params.requestedCheckInAt &&
      params.requestedCheckOutAt &&
      params.requestedCheckOutAt.getTime() <= params.requestedCheckInAt.getTime()
    ) {
      throw ApiError.badRequest(
        'Requested check-out must be after requested check-in',
        'INVALID_TIME_INTERVAL',
      );
    }

    // Validate item intervals (sessions non-overlapping, breaks inside session & non-future)
    const sessionIntervals: Array<{ start: number; end: number }> = [];
    for (const item of params.items ?? []) {
      const s = new Date(item.requestedStartAt);
      const e = new Date(item.requestedEndAt);
      if (s.getTime() > now.getTime() || e.getTime() > now.getTime()) {
        throw ApiError.badRequest('Future timestamps are not allowed in correction items', 'FUTURE_PUNCH_FORBIDDEN');
      }
      if (e.getTime() <= s.getTime()) {
        throw ApiError.badRequest('Correction item end time must be after start time', 'INVALID_TIME_INTERVAL');
      }
      if (item.itemType === 'SESSION') {
        sessionIntervals.push({ start: s.getTime(), end: e.getTime() });
      }
    }
    sessionIntervals.sort((a, b) => a.start - b.start);
    for (let i = 1; i < sessionIntervals.length; i += 1) {
      if (sessionIntervals[i]!.start < sessionIntervals[i - 1]!.end) {
        throw ApiError.conflict('Corrected sessions must not overlap', 'OVERLAPPING_CORRECTION_INTERVAL');
      }
    }

    // Check duplicate pending regularization for same employee + date + correctionType
    const dup = await tx.attendanceRegularizationRequest.findFirst({
      where: {
        organizationId: params.organizationId,
        employeeProfileId: params.employeeProfileId,
        dutyDate: parseIsoDateOnly(params.dutyDateIso),
        correctionType: params.correctionType,
        status: { in: ['SUBMITTED', 'IN_REVIEW'] },
        ...(params.excludeRequestId ? { id: { not: params.excludeRequestId } } : {}),
      },
      select: { id: true },
    });
    if (dup) {
      throw ApiError.conflict(
        'A pending regularization request of the same type already exists for this date',
        'DUPLICATE_PENDING_REGULARIZATION',
      );
    }

    // Validate Phase 7 correction window policy
    const policy = await policyResolverService.resolveEffectivePolicy(
      params.organizationId,
      params.branchId,
      params.dutyDateIso,
      tx,
    );
    const windowDays = policy.effectiveSettings?.attendanceCorrectionWindowDays ?? null;
    const todayIso = getTodayIsoDateUtc();
    const ageDays = diffDaysBetweenIsoDates(params.dutyDateIso, todayIso);
    let isLateWindowException = false;

    if (windowDays !== null && ageDays > windowDays) {
      if (params.exceptionReason && params.exceptionReason.trim().length >= 5) {
        isLateWindowException = true;
      } else {
        throw ApiError.badRequest(
          `Attendance correction window of ${windowDays} day(s) has expired for ${params.dutyDateIso}`,
          'CORRECTION_WINDOW_EXPIRED',
        );
      }
    }

    return { isLateWindowException };
  }

  public async createSelf(
    auth: AdminAuthorizationContext,
    input: {
      branchId?: string;
      attendanceDayId?: string | null;
      attendanceSessionId?: string | null;
      rosterEntryId?: string | null;
      dutyDate: string;
      correctionType: RegularizationCorrectionType;
      requestedCheckInAt?: string | null;
      requestedCheckOutAt?: string | null;
      reason: string;
      exceptionReason?: string | null;
      items?: RegularizationItemInput[];
      submitImmediately?: boolean;
    },
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ) {
    const employee = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const dutyDateObj = parseIsoDateOnly(input.dutyDate);

    // Resolve branch from attendanceDay / rosterEntry / input / primary department
    let attendanceDay = null;
    if (input.attendanceDayId) {
      attendanceDay = await prisma.attendanceDay.findFirst({
        where: {
          id: input.attendanceDayId,
          organizationId: auth.organizationId,
          employeeProfileId: employee.id,
        },
        include: { sessions: { include: { breaks: true } } },
      });
      if (!attendanceDay) {
        throw ApiError.notFound('Attendance day not found for employee', 'ATTENDANCE_NOT_FOUND');
      }
    } else {
      attendanceDay = await prisma.attendanceDay.findUnique({
        where: { employeeProfileId_dutyDate: { employeeProfileId: employee.id, dutyDate: dutyDateObj } },
        include: { sessions: { include: { breaks: true } } },
      });
    }

    let rosterEntry = null;
    if (input.rosterEntryId) {
      rosterEntry = await prisma.dutyRosterEntry.findFirst({
        where: {
          id: input.rosterEntryId,
          organizationId: auth.organizationId,
          employeeProfileId: employee.id,
        },
      });
      if (!rosterEntry) {
        throw ApiError.notFound('Duty roster entry not found for employee', 'ROSTER_ENTRY_NOT_FOUND');
      }
    }

    const branchId =
      input.branchId ??
      attendanceDay?.branchId ??
      rosterEntry?.branchId ??
      employee.departmentAssignments[0]?.branchId ??
      employee.assignments[0]?.branchId;

    if (!branchId) {
      throw ApiError.badRequest('branchId is required when no attendance or roster exists', 'BRANCH_REQUIRED');
    }

    await assertEmployeeEligibleForBranch(auth.organizationId, employee.id, branchId);

    const reqCheckIn = input.requestedCheckInAt ? new Date(input.requestedCheckInAt) : null;
    const reqCheckOut = input.requestedCheckOutAt ? new Date(input.requestedCheckOutAt) : null;

    // Validate break intervals reside inside existing session when correcting breaks
    if (
      (input.correctionType === 'MISSING_BREAK' || input.correctionType === 'INCORRECT_BREAK_TIMING') &&
      input.items &&
      input.items.some((i) => i.itemType === 'BREAK') &&
      attendanceDay &&
      attendanceDay.sessions.length > 0
    ) {
      const targetSession =
        (input.attendanceSessionId
          ? attendanceDay.sessions.find((s) => s.id === input.attendanceSessionId)
          : attendanceDay.sessions[0]) ?? null;
      if (targetSession) {
        for (const item of input.items.filter((i) => i.itemType === 'BREAK')) {
          const bs = new Date(item.requestedStartAt).getTime();
          const be = new Date(item.requestedEndAt).getTime();
          const ss = reqCheckIn?.getTime() ?? targetSession.checkInAt.getTime();
          const se = reqCheckOut?.getTime() ?? targetSession.checkOutAt?.getTime() ?? getTrustedServerNow().getTime();
          if (bs < ss || be > se) {
            throw ApiError.badRequest(
              'Break interval must reside inside the eligible session interval',
              'INVALID_BREAK_INTERVAL',
            );
          }
        }
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const { isLateWindowException } = await this.validateIntervalsAndPolicy(tx, {
        organizationId: auth.organizationId,
        employeeProfileId: employee.id,
        joiningDate: employee.joiningDate,
        branchId,
        dutyDateIso: input.dutyDate,
        correctionType: input.correctionType,
        requestedCheckInAt: reqCheckIn,
        requestedCheckOutAt: reqCheckOut,
        exceptionReason: input.exceptionReason,
        items: input.items,
      });

      const snapshot = attendanceDay
        ? {
            attendanceDayId: attendanceDay.id,
            updatedAt: attendanceDay.updatedAt.toISOString(),
            netWorkingSeconds: attendanceDay.netWorkingSeconds,
            attendanceStatus: attendanceDay.attendanceStatus,
            sessions: attendanceDay.sessions.map((s) => ({
              id: s.id,
              checkInAt: s.checkInAt.toISOString(),
              checkOutAt: s.checkOutAt?.toISOString() ?? null,
              breaks: s.breaks.map((b) => ({
                id: b.id,
                startedAt: b.startedAt.toISOString(),
                endedAt: b.endedAt?.toISOString() ?? null,
                isPaid: b.isPaid,
              })),
            })),
          }
        : null;

      const reqRow = await tx.attendanceRegularizationRequest.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: employee.id,
          branchId,
          attendanceDayId: attendanceDay?.id ?? null,
          attendanceSessionId: input.attendanceSessionId ?? null,
          rosterEntryId: rosterEntry?.id ?? null,
          dutyDate: dutyDateObj,
          correctionType: input.correctionType,
          requestedCheckInAt: reqCheckIn,
          requestedCheckOutAt: reqCheckOut,
          reason: input.reason,
          isLateWindowException,
          exceptionReason: input.exceptionReason ?? null,
          sourceAttendanceSnapshot: snapshot ?? undefined,
          sourceUpdatedAt: attendanceDay?.updatedAt ?? null,
          status: 'DRAFT',
          items: input.items?.length
            ? {
                create: input.items.map((it) => ({
                  itemType: it.itemType,
                  targetSessionId: it.targetSessionId ?? null,
                  targetBreakId: it.targetBreakId ?? null,
                  targetRosterSegId: it.targetRosterSegId ?? null,
                  breakTypeId: it.breakTypeId ?? null,
                  requestedStartAt: new Date(it.requestedStartAt),
                  requestedEndAt: new Date(it.requestedEndAt),
                  isPaidBreak: it.isPaidBreak ?? null,
                  notes: it.notes ?? null,
                })),
              }
            : undefined,
        },
        include: { items: true, attachments: true },
      });

      if (file) {
        const stored = await validateAndEncryptAttachment(
          file,
          `attendance-regularization/${employee.id}/${reqRow.id}`,
        );
        await tx.attendanceRegularizationAttachment.create({
          data: {
            requestId: reqRow.id,
            storageKey: stored.storageKey,
            originalFileName: stored.originalFileName,
            mimeType: stored.mimeType,
            fileSize: stored.fileSize,
            isEncrypted: stored.isEncrypted,
            uploadedBy: auth.userId,
          },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'REGULARIZATION_CREATED',
          entityType: 'AttendanceRegularizationRequest',
          entityId: reqRow.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { branchId, dutyDate: input.dutyDate, correctionType: input.correctionType },
        },
        tx,
      );

      if (input.submitImmediately) {
        const deptId = employee.departmentAssignments[0]?.departmentId ?? null;
        const approval = await approvalWorkflowService.submitForApproval(tx, {
          organizationId: auth.organizationId,
          requestType: 'ATTENDANCE_REGULARIZATION',
          entityType: 'AttendanceRegularizationRequest',
          entityId: reqRow.id,
          requesterUserId: auth.userId,
          requesterEmployeeId: employee.id,
          branchId,
          departmentId: deptId,
          summary: `Attendance regularization (${input.correctionType}) for ${input.dutyDate}`,
          asOfDateIso: getTodayIsoDateUtc(),
          meta,
        });

        await tx.attendanceRegularizationRequest.update({
          where: { id: reqRow.id },
          data: {
            status: 'IN_REVIEW',
            submittedAt: getTrustedServerNow(),
            approvalRequestId: approval.id,
            rowVersion: { increment: 1 },
          },
        });
      }

      return tx.attendanceRegularizationRequest.findUniqueOrThrow({
        where: { id: reqRow.id },
        include: { items: true, attachments: true },
      });
    });

    return created;
  }

  public async submitSelf(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const employee = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const updated = await prisma.$transaction(async (tx) => {
      const reqRow = await tx.attendanceRegularizationRequest.findFirst({
        where: { id, organizationId: auth.organizationId, employeeProfileId: employee.id },
      });
      if (!reqRow) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');
      if (reqRow.status !== 'DRAFT' && reqRow.status !== 'CHANGES_REQUESTED') {
        throw ApiError.conflict(`Cannot submit request in status ${reqRow.status}`, 'INVALID_STATE_TRANSITION');
      }

      const approval = await approvalWorkflowService.submitForApproval(tx, {
        organizationId: auth.organizationId,
        requestType: 'ATTENDANCE_REGULARIZATION',
        entityType: 'AttendanceRegularizationRequest',
        entityId: reqRow.id,
        requesterUserId: auth.userId,
        requesterEmployeeId: employee.id,
        branchId: reqRow.branchId,
        departmentId: employee.departmentAssignments[0]?.departmentId ?? null,
        summary: `Attendance regularization (${reqRow.correctionType}) for ${formatDateOnly(reqRow.dutyDate)}`,
        asOfDateIso: getTodayIsoDateUtc(),
        meta,
      });

      const res = await tx.attendanceRegularizationRequest.update({
        where: { id: reqRow.id },
        data: {
          status: 'IN_REVIEW',
          submittedAt: getTrustedServerNow(),
          approvalRequestId: approval.id,
          rowVersion: { increment: 1 },
        },
        include: { items: true, attachments: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: reqRow.status === 'CHANGES_REQUESTED' ? 'REGULARIZATION_RESUBMITTED' : 'REGULARIZATION_SUBMITTED',
          entityType: 'AttendanceRegularizationRequest',
          entityId: reqRow.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return { res, approval };
    });

    const firstApprover = updated.approval.steps[0]?.assignedUserId;
    if (firstApprover) {
      await phase10NotificationService.notifyPostCommit({
        organizationId: auth.organizationId,
        recipientUserId: firstApprover,
        eventType: 'REGULARIZATION_SUBMITTED',
        title: 'Attendance Regularization Submitted',
        message: `Employee submitted an attendance regularization request for ${formatDateOnly(updated.res.dutyDate)}.`,
        entityType: 'AttendanceRegularizationRequest',
        entityId: updated.res.id,
      });
    }

    return updated.res;
  }

  public async updateSelf(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      requestedCheckInAt?: string | null;
      requestedCheckOutAt?: string | null;
      reason?: string;
      exceptionReason?: string | null;
      items?: RegularizationItemInput[];
    },
    meta: RequestAuditMeta,
  ) {
    const employee = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const existing = await tx.attendanceRegularizationRequest.findFirst({
        where: { id, organizationId: auth.organizationId, employeeProfileId: employee.id },
      });
      if (!existing) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');
      if (existing.status !== 'DRAFT' && existing.status !== 'CHANGES_REQUESTED') {
        throw ApiError.conflict('Only DRAFT or CHANGES_REQUESTED requests can be edited', 'INVALID_STATE_TRANSITION');
      }

      const checkIn =
        input.requestedCheckInAt !== undefined
          ? input.requestedCheckInAt
            ? new Date(input.requestedCheckInAt)
            : null
          : existing.requestedCheckInAt;
      const checkOut =
        input.requestedCheckOutAt !== undefined
          ? input.requestedCheckOutAt
            ? new Date(input.requestedCheckOutAt)
            : null
          : existing.requestedCheckOutAt;

      await this.validateIntervalsAndPolicy(tx, {
        organizationId: auth.organizationId,
        employeeProfileId: employee.id,
        joiningDate: employee.joiningDate,
        branchId: existing.branchId,
        dutyDateIso: formatDateOnly(existing.dutyDate),
        correctionType: existing.correctionType,
        requestedCheckInAt: checkIn,
        requestedCheckOutAt: checkOut,
        exceptionReason: input.exceptionReason ?? existing.exceptionReason,
        items: input.items,
        excludeRequestId: existing.id,
      });

      if (input.items) {
        await tx.attendanceRegularizationItem.deleteMany({ where: { requestId: existing.id } });
        if (input.items.length > 0) {
          await tx.attendanceRegularizationItem.createMany({
            data: input.items.map((it) => ({
              requestId: existing.id,
              itemType: it.itemType,
              targetSessionId: it.targetSessionId ?? null,
              targetBreakId: it.targetBreakId ?? null,
              targetRosterSegId: it.targetRosterSegId ?? null,
              breakTypeId: it.breakTypeId ?? null,
              requestedStartAt: new Date(it.requestedStartAt),
              requestedEndAt: new Date(it.requestedEndAt),
              isPaidBreak: it.isPaidBreak ?? null,
              notes: it.notes ?? null,
            })),
          });
        }
      }

      const updated = await tx.attendanceRegularizationRequest.update({
        where: { id: existing.id },
        data: {
          requestedCheckInAt: checkIn,
          requestedCheckOutAt: checkOut,
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
          ...(input.exceptionReason !== undefined ? { exceptionReason: input.exceptionReason } : {}),
          rowVersion: { increment: 1 },
        },
        include: { items: true, attachments: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'REGULARIZATION_UPDATED',
          entityType: 'AttendanceRegularizationRequest',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return updated;
    });
  }

  public async withdrawSelf(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const employee = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const existing = await tx.attendanceRegularizationRequest.findFirst({
        where: { id, organizationId: auth.organizationId, employeeProfileId: employee.id },
      });
      if (!existing) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');
      if (existing.status !== 'DRAFT' && existing.status !== 'SUBMITTED' && existing.status !== 'IN_REVIEW' && existing.status !== 'CHANGES_REQUESTED') {
        throw ApiError.conflict(`Cannot withdraw request in status ${existing.status}`, 'INVALID_STATE_TRANSITION');
      }
      if (existing.approvalRequestId) {
        await approvalWorkflowService.withdraw(tx, existing.approvalRequestId, auth.userId);
      }
      const updated = await tx.attendanceRegularizationRequest.update({
        where: { id: existing.id },
        data: { status: 'WITHDRAWN', rowVersion: { increment: 1 } },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'REGULARIZATION_WITHDRAWN',
          entityType: 'AttendanceRegularizationRequest',
          entityId: updated.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return updated;
    });
  }

  /**
   * Core atomic adjustment application on final workflow approval.
   * NEVER mutates `attendance_punches`. Creates immutable AttendanceAdjustment & version.
   */
  public async applyApprovedAdjustmentTx(
    tx: PrismaDbClient,
    regularizationId: string,
    actor: AdminAuthorizationContext,
    meta: RequestAuditMeta,
  ): Promise<void> {
    // Lock regularization row
    await tx.$queryRaw`
      SELECT "id" FROM "attendance_regularization_requests"
      WHERE "id" = ${regularizationId}::uuid FOR UPDATE
    `;

    const reqRow = await tx.attendanceRegularizationRequest.findUnique({
      where: { id: regularizationId },
      include: { items: true, adjustment: true },
    });
    if (!reqRow) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');

    // Prevent duplicate adjustment application
    if (reqRow.adjustment || reqRow.status === 'APPROVED') {
      throw ApiError.conflict('Adjustment has already been applied for this request', 'DUPLICATE_ADJUSTMENT');
    }

    // Find or create AttendanceDay shell for missing attendance (without inserting fake punches!)
    let attendanceDay = reqRow.attendanceDayId
      ? await tx.attendanceDay.findUnique({
          where: { id: reqRow.attendanceDayId },
          include: { sessions: { include: { breaks: true }, orderBy: { checkInAt: 'asc' } } },
        })
      : await tx.attendanceDay.findUnique({
          where: { employeeProfileId_dutyDate: { employeeProfileId: reqRow.employeeProfileId, dutyDate: reqRow.dutyDate } },
          include: { sessions: { include: { breaks: true }, orderBy: { checkInAt: 'asc' } } },
        });

    // Stale approval check: verify source attendance has not changed since submission
    if (
      reqRow.sourceUpdatedAt &&
      attendanceDay &&
      attendanceDay.updatedAt.getTime() !== reqRow.sourceUpdatedAt.getTime()
    ) {
      throw ApiError.conflict(
        'Underlying attendance has changed since this correction was submitted. Please reject and resubmit.',
        'STALE_REGULARIZATION_APPROVAL',
      );
    }

    const rosterEntry = reqRow.rosterEntryId
      ? await tx.dutyRosterEntry.findUnique({
          where: { id: reqRow.rosterEntryId },
          include: { segments: { orderBy: { segmentOrder: 'asc' } } },
        })
      : await tx.dutyRosterEntry.findFirst({
          where: {
            organizationId: reqRow.organizationId,
            employeeProfileId: reqRow.employeeProfileId,
            dutyDate: reqRow.dutyDate,
            isPublishedActive: true,
          },
          include: { segments: { orderBy: { segmentOrder: 'asc' } } },
        });

    if (!attendanceDay) {
      const branch = await tx.branch.findUnique({
        where: { id: reqRow.branchId },
        include: { organization: { select: { timezone: true } } },
      });
      attendanceDay = await tx.attendanceDay.create({
        data: {
          organizationId: reqRow.organizationId,
          employeeProfileId: reqRow.employeeProfileId,
          branchId: reqRow.branchId,
          dutyDate: reqRow.dutyDate,
          timezone: rosterEntry?.timezone ?? branch?.organization.timezone ?? 'Asia/Kolkata',
          operationalState: 'FINALIZED',
          attendanceStatus: 'PENDING',
        },
        include: { sessions: { include: { breaks: true }, orderBy: { checkInAt: 'asc' } } },
      });
    }

    // Build effective intervals WITHOUT mutating attendance_punches
    const originalSessions = attendanceDay.sessions.map((s) => ({
      id: s.id,
      checkInAt: s.checkInAt.toISOString(),
      checkOutAt: s.checkOutAt?.toISOString() ?? null,
      breaks: s.breaks.map((b) => ({
        id: b.id,
        startedAt: b.startedAt.toISOString(),
        endedAt: b.endedAt?.toISOString() ?? null,
        isPaid: b.isPaid,
        allowedSeconds: b.allowedSeconds,
      })),
    }));

    const effectiveIntervals: Array<{
      checkInAt: string;
      checkOutAt: string | null;
      breaks: Array<{ startedAt: string; endedAt: string | null; isPaid: boolean; allowedSeconds: number | null }>;
    }> = [];

    const sessionItems = reqRow.items.filter((i) => i.itemType === 'SESSION');
    const breakItems = reqRow.items.filter((i) => i.itemType === 'BREAK');

    if (sessionItems.length > 0) {
      for (const si of sessionItems) {
        if (!si.requestedStartAt || !si.requestedEndAt) continue;
        effectiveIntervals.push({
          checkInAt: si.requestedStartAt.toISOString(),
          checkOutAt: si.requestedEndAt.toISOString(),
          breaks: breakItems
            .filter((bi) => bi.requestedStartAt && bi.requestedEndAt)
            .map((bi) => ({
              startedAt: bi.requestedStartAt!.toISOString(),
              endedAt: bi.requestedEndAt!.toISOString(),
              isPaid: Boolean(bi.isPaidBreak),
              allowedSeconds: null,
            })),
        });
      }
    } else if (attendanceDay.sessions.length > 0) {
      for (let i = 0; i < attendanceDay.sessions.length; i += 1) {
        const s = attendanceDay.sessions[i]!;
        const isTarget = reqRow.attendanceSessionId ? s.id === reqRow.attendanceSessionId : i === 0;
        const ci = isTarget && reqRow.requestedCheckInAt ? reqRow.requestedCheckInAt : s.checkInAt;
        const co = isTarget && reqRow.requestedCheckOutAt ? reqRow.requestedCheckOutAt : s.checkOutAt;
        const breaks = s.breaks.map((b) => {
          const matchingBreakItem = breakItems.find((bi) => bi.targetBreakId === b.id);
          if (matchingBreakItem?.requestedStartAt && matchingBreakItem?.requestedEndAt) {
            return {
              startedAt: matchingBreakItem.requestedStartAt.toISOString(),
              endedAt: matchingBreakItem.requestedEndAt.toISOString(),
              isPaid: matchingBreakItem.isPaidBreak ?? b.isPaid,
              allowedSeconds: b.allowedSeconds,
            };
          }
          return {
            startedAt: b.startedAt.toISOString(),
            endedAt: b.endedAt?.toISOString() ?? null,
            isPaid: b.isPaid,
            allowedSeconds: b.allowedSeconds,
          };
        });
        if (isTarget) {
          for (const bi of breakItems.filter((x) => !x.targetBreakId && x.requestedStartAt && x.requestedEndAt)) {
            breaks.push({
              startedAt: bi.requestedStartAt!.toISOString(),
              endedAt: bi.requestedEndAt!.toISOString(),
              isPaid: Boolean(bi.isPaidBreak),
              allowedSeconds: null,
            });
          }
        }
        effectiveIntervals.push({
          checkInAt: ci.toISOString(),
          checkOutAt: co?.toISOString() ?? null,
          breaks,
        });
      }
    } else if (reqRow.requestedCheckInAt && reqRow.requestedCheckOutAt) {
      effectiveIntervals.push({
        checkInAt: reqRow.requestedCheckInAt.toISOString(),
        checkOutAt: reqRow.requestedCheckOutAt.toISOString(),
        breaks: breakItems
          .filter((bi) => bi.requestedStartAt && bi.requestedEndAt)
          .map((bi) => ({
            startedAt: bi.requestedStartAt!.toISOString(),
            endedAt: bi.requestedEndAt!.toISOString(),
            isPaid: Boolean(bi.isPaidBreak),
            allowedSeconds: null,
          })),
      });
    }

    const shiftSnap = (rosterEntry?.shiftSnapshot ?? {}) as Record<string, unknown>;
    const policySnap = (rosterEntry?.policySnapshot ?? {}) as Record<string, unknown>;
    const shiftType = (shiftSnap.shiftType as 'FIXED' | 'FLEXIBLE' | 'ROTATIONAL' | 'SPLIT') ?? 'FIXED';
    const graceMin = Number(shiftSnap.gracePeriodMinutes ?? policySnap.gracePeriodMinutes ?? 0);
    const earlyTolMin = Number(shiftSnap.earlyExitToleranceMinutes ?? policySnap.earlyCheckoutToleranceMinutes ?? 0);
    const reqMin = Number(shiftSnap.flexibleRequiredWorkingMinutes ?? policySnap.defaultWorkingMinutes ?? 480);
    const fullMin = Number(shiftSnap.minimumFullDayMinutes ?? policySnap.minimumFullDayMinutes ?? 420);
    const halfMin = Number(shiftSnap.minimumHalfDayMinutes ?? policySnap.minimumHalfDayMinutes ?? 240);
    const breakMin = Number(shiftSnap.defaultBreakMinutes ?? policySnap.defaultBreakMinutes ?? 60);

    const calcAfter = calculateDailyAttendance({
      dutyType: rosterEntry?.dutyType ?? 'REGULAR',
      scheduledSegments:
        rosterEntry?.segments.map((seg) => ({
          scheduledStartAt: seg.scheduledStartAt,
          scheduledEndAt: seg.scheduledEndAt,
        })) ?? [],
      sessions: effectiveIntervals.map((iv) => ({
        checkInAt: new Date(iv.checkInAt),
        checkOutAt: iv.checkOutAt ? new Date(iv.checkOutAt) : null,
        breaks: iv.breaks.map((b) => ({
          startedAt: new Date(b.startedAt),
          endedAt: b.endedAt ? new Date(b.endedAt) : null,
          isPaid: b.isPaid,
          allowedSeconds: b.allowedSeconds,
        })),
      })),
      thresholds: {
        shiftType,
        gracePeriodSeconds: graceMin * 60,
        earlyExitToleranceSeconds: earlyTolMin * 60,
        requiredWorkingSeconds: attendanceDay.requiredWorkingSeconds || reqMin * 60,
        minimumFullDaySeconds: fullMin * 60,
        minimumHalfDaySeconds: halfMin * 60,
        defaultBreakSeconds: breakMin * 60,
        breakPaid: Boolean(shiftSnap.breakPaid ?? false),
      },
      isDutyWindowEnded: true,
      isMissedCheckout: false,
      requiresReview: false,
    });

    const prevRev = await tx.attendanceAdjustment.findFirst({
      where: { attendanceDayId: attendanceDay.id },
      orderBy: { revisionNumber: 'desc' },
      select: { revisionNumber: true },
    });
    const revisionNumber = (prevRev?.revisionNumber ?? 0) + 1;

    const adjustment = await tx.attendanceAdjustment.create({
      data: {
        organizationId: reqRow.organizationId,
        employeeProfileId: reqRow.employeeProfileId,
        attendanceDayId: attendanceDay.id,
        regularizationId: reqRow.id,
        dutyDate: reqRow.dutyDate,
        appliedBy: actor.userId,
        reason: reqRow.reason,
        revisionNumber,
        versions: {
          create: {
            versionNumber: 1,
            originalValues: { sessions: originalSessions },
            adjustedValues: {
              requestedCheckInAt: reqRow.requestedCheckInAt?.toISOString() ?? null,
              requestedCheckOutAt: reqRow.requestedCheckOutAt?.toISOString() ?? null,
              correctionType: reqRow.correctionType,
            },
            calculatedBefore: {
              netWorkingSeconds: attendanceDay.netWorkingSeconds,
              paidBreakSeconds: attendanceDay.paidBreakSeconds,
              unpaidBreakSeconds: attendanceDay.unpaidBreakSeconds,
              lateSeconds: attendanceDay.lateSeconds,
              earlyExitSeconds: attendanceDay.earlyExitSeconds,
              extraWorkingSeconds: attendanceDay.extraWorkingSeconds,
              attendanceStatus: attendanceDay.attendanceStatus,
            },
            calculatedAfter: {
              netWorkingSeconds: calcAfter.netWorkingSeconds,
              paidBreakSeconds: calcAfter.paidBreakSeconds,
              unpaidBreakSeconds: calcAfter.unpaidBreakSeconds,
              lateSeconds: calcAfter.lateSeconds,
              earlyExitSeconds: calcAfter.earlyExitSeconds,
              extraWorkingSeconds: calcAfter.extraWorkingSeconds,
              attendanceStatus: calcAfter.attendanceStatus,
            },
            effectiveIntervals,
          },
        },
      },
    });

    await tx.attendanceRegularizationRequest.update({
      where: { id: reqRow.id },
      data: {
        status: 'APPROVED',
        attendanceDayId: attendanceDay.id,
        approvedAt: getTrustedServerNow(),
        approvedBy: actor.userId,
        rowVersion: { increment: 1 },
      },
    });

    // Update AttendanceDay effective calculated summaries (raw AttendancePunch rows remain UNTOUCHED!)
    await tx.attendanceDay.update({
      where: { id: attendanceDay.id },
      data: {
        grossWorkingSeconds: calcAfter.grossWorkingSeconds,
        totalBreakSeconds: calcAfter.totalBreakSeconds,
        paidBreakSeconds: calcAfter.paidBreakSeconds,
        unpaidBreakSeconds: calcAfter.unpaidBreakSeconds,
        netWorkingSeconds: calcAfter.netWorkingSeconds,
        lateSeconds: calcAfter.lateSeconds,
        earlyExitSeconds: calcAfter.earlyExitSeconds,
        extraWorkingSeconds: calcAfter.extraWorkingSeconds,
        excessBreakSeconds: calcAfter.excessBreakSeconds,
        isLate: calcAfter.isLate,
        isEarlyExit: calcAfter.isEarlyExit,
        hasMissedPunch: calcAfter.hasMissedPunch,
        hasOpenSession: calcAfter.hasOpenSession,
        hasExtraWorkingTime: calcAfter.hasExtraWorkingTime,
        attendanceStatus: calcAfter.attendanceStatus,
        operationalState: 'FINALIZED',
        requiresReview: false,
        finalizedAt: attendanceDay.finalizedAt ?? getTrustedServerNow(),
      },
    });

    // Flag overtime/finalized re-evaluation if existing overtime records are affected
    const existingOt = await tx.overtimeRecord.findMany({
      where: { attendanceDayId: attendanceDay.id },
    });
    if (existingOt.length > 0) {
      await tx.attendanceReevaluationRecord.create({
        data: {
          organizationId: reqRow.organizationId,
          employeeProfileId: reqRow.employeeProfileId,
          attendanceDayId: attendanceDay.id,
          adjustmentId: adjustment.id,
          dutyDate: reqRow.dutyDate,
          reason: `Attendance adjustment rev ${revisionNumber} impacted existing overtime records`,
          affectedTypes: ['OVERTIME'],
        },
      });
      await tx.overtimeRecord.updateMany({
        where: { attendanceDayId: attendanceDay.id, status: { in: ['APPROVED', 'PARTIALLY_APPROVED', 'SETTLED_PAID', 'SETTLED_COMP_OFF'] } },
        data: { status: 'REEVALUATION_REQUIRED', payrollReady: false },
      });

      // Check if any consumed comp-off credit is linked
      const consumedCreditIds = existingOt.map((o) => o.id);
      const consumed = await tx.compOffCredit.findFirst({
        where: { overtimeRecordId: { in: consumedCreditIds }, status: { in: ['PARTIALLY_USED', 'FULLY_USED'] } },
      });
      if (consumed) {
        await tx.reconciliationConflict.create({
          data: {
            organizationId: reqRow.organizationId,
            employeeProfileId: reqRow.employeeProfileId,
            branchId: reqRow.branchId,
            dutyDate: reqRow.dutyDate,
            conflictType: 'COMP_OFF_CONSUMED_ADJUSTMENT',
            description: 'Attendance correction impacted an overtime record whose compensatory off credit has already been consumed.',
            metadata: { compOffCreditId: consumed.id, adjustmentId: adjustment.id },
          },
        });
      }
    }

    // Recompute centralized effective attendance day
    await effectiveAttendanceService.resolveEmployeeDay(
      reqRow.organizationId,
      reqRow.employeeProfileId,
      formatDateOnly(reqRow.dutyDate),
      tx,
    );

    await auditService.record(
      {
        organizationId: reqRow.organizationId,
        actorId: actor.userId,
        action: 'ATTENDANCE_ADJUSTMENT_APPLIED',
        entityType: 'AttendanceAdjustment',
        entityId: adjustment.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          regularizationId: reqRow.id,
          attendanceDayId: attendanceDay.id,
          revisionNumber,
          netWorkingSecondsAfter: calcAfter.netWorkingSeconds,
        },
      },
      tx,
    );
  }

  // ==========================================================================
  // HR Approval wrappers (delegate to shared approvalWorkflowService)
  // ==========================================================================

  public async approveByHr(auth: AdminAuthorizationContext, id: string, comment: string | undefined, meta: RequestAuditMeta) {
    const reqRow = await prisma.attendanceRegularizationRequest.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!reqRow) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');
    if (!reqRow.approvalRequestId) throw ApiError.conflict('Request has not been submitted for approval', 'NOT_SUBMITTED');

    const approval = await approvalWorkflowService.approve(auth, reqRow.approvalRequestId, comment, meta);
    const updated = await prisma.attendanceRegularizationRequest.findUnique({
      where: { id: reqRow.id },
      include: { items: true, adjustment: { include: { versions: true } } },
    });

    if (approval.status === 'APPROVED') {
      const emp = await prisma.employeeProfile.findUnique({ where: { id: reqRow.employeeProfileId }, select: { userId: true } });
      if (emp) {
        await phase10NotificationService.notifyPostCommit({
          organizationId: auth.organizationId,
          recipientUserId: emp.userId,
          eventType: 'REGULARIZATION_APPROVED',
          title: 'Attendance Regularization Approved',
          message: `Your attendance regularization for ${formatDateOnly(reqRow.dutyDate)} has been approved.`,
          entityType: 'AttendanceRegularizationRequest',
          entityId: reqRow.id,
        });
      }
    }
    return { request: updated, approval };
  }

  public async rejectByHr(auth: AdminAuthorizationContext, id: string, reason: string, meta: RequestAuditMeta) {
    const reqRow = await prisma.attendanceRegularizationRequest.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!reqRow) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');
    if (!reqRow.approvalRequestId) throw ApiError.conflict('Request has not been submitted', 'NOT_SUBMITTED');
    const approval = await approvalWorkflowService.reject(auth, reqRow.approvalRequestId, reason, meta);
    return { request: await prisma.attendanceRegularizationRequest.findUnique({ where: { id: reqRow.id } }), approval };
  }

  public async requestChangesByHr(auth: AdminAuthorizationContext, id: string, comment: string, meta: RequestAuditMeta) {
    const reqRow = await prisma.attendanceRegularizationRequest.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!reqRow) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');
    if (!reqRow.approvalRequestId) throw ApiError.conflict('Request has not been submitted', 'NOT_SUBMITTED');
    const approval = await approvalWorkflowService.requestChanges(auth, reqRow.approvalRequestId, comment, meta);
    return { request: await prisma.attendanceRegularizationRequest.findUnique({ where: { id: reqRow.id } }), approval };
  }

  public async listSelf(auth: AdminAuthorizationContext, page: number, limit: number) {
    const employee = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const where = { organizationId: auth.organizationId, employeeProfileId: employee.id };
    const [total, items] = await Promise.all([
      prisma.attendanceRegularizationRequest.count({ where }),
      prisma.attendanceRegularizationRequest.findMany({
        where,
        include: { items: true, attachments: { select: { id: true, originalFileName: true, mimeType: true, fileSize: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { total, page, limit, items };
  }

  public async getSelfById(auth: AdminAuthorizationContext, id: string) {
    const employee = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const row = await prisma.attendanceRegularizationRequest.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: employee.id },
      include: { items: true, attachments: true, adjustment: { include: { versions: true } } },
    });
    if (!row) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');
    return row;
  }

  public async listForHr(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; employeeProfileId?: string; status?: string; fromDate?: string; toDate?: string; page: number; limit: number },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_ATTENDANCE_REGULARIZATION', 'READ');
    const where: Prisma.AttendanceRegularizationRequestWhereInput = {
      organizationId: auth.organizationId,
      ...(query.employeeProfileId ? { employeeProfileId: query.employeeProfileId } : {}),
      ...(query.status ? { status: query.status as never } : {}),
      ...(query.fromDate || query.toDate
        ? {
            dutyDate: {
              ...(query.fromDate ? { gte: parseIsoDateOnly(query.fromDate) } : {}),
              ...(query.toDate ? { lte: parseIsoDateOnly(query.toDate) } : {}),
            },
          }
        : {}),
    };
    if (!scope.isSuperAdmin) {
      where.branchId = { in: scope.branchIds };
    }
    if (query.branchId) {
      if (!scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
        throw ApiError.forbidden('You do not have access to this branch', 'FORBIDDEN');
      }
      where.branchId = query.branchId;
    }

    const [total, items] = await Promise.all([
      prisma.attendanceRegularizationRequest.count({ where }),
      prisma.attendanceRegularizationRequest.findMany({
        where,
        include: {
          employeeProfile: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
          items: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { total, page: query.page, limit: query.limit, items };
  }

  public async getForHrById(auth: AdminAuthorizationContext, id: string) {
    const row = await prisma.attendanceRegularizationRequest.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { items: true, attachments: true, adjustment: { include: { versions: true } } },
    });
    if (!row) throw ApiError.notFound('Regularization request not found', 'REGULARIZATION_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_ATTENDANCE_REGULARIZATION', 'READ', row.branchId);
    return row;
  }

  public async getHistoryForHr(auth: AdminAuthorizationContext, id: string) {
    const row = await this.getForHrById(auth, id);
    if (!row.approvalRequestId) return [];
    return prisma.approvalActionHistory.findMany({
      where: { approvalRequestId: row.approvalRequestId },
      orderBy: { createdAt: 'asc' },
    });
  }

  public async downloadAttachment(
    auth: AdminAuthorizationContext,
    requestId: string,
    attachmentId: string,
    meta: RequestAuditMeta,
  ) {
    const reqRow = await prisma.attendanceRegularizationRequest.findFirst({
      where: { id: requestId, organizationId: auth.organizationId },
      include: {
        employeeProfile: { select: { userId: true } },
        attachments: { where: { id: attachmentId } },
      },
    });
    if (!reqRow || reqRow.attachments.length === 0) {
      throw ApiError.notFound('Attachment not found', 'ATTACHMENT_NOT_FOUND');
    }

    const isOwner = reqRow.employeeProfile.userId === auth.userId;
    if (!isOwner && !auth.isSuperAdmin) {
      const canRead = await hrmsAccessService.hasHrmsCapability(
        auth.userId,
        'HR_ATTENDANCE_REGULARIZATION',
        'READ',
        reqRow.branchId,
      );
      if (!canRead) {
        throw ApiError.forbidden('You are not authorized to download this attachment', 'FORBIDDEN');
      }
    }

    const att = reqRow.attachments[0]!;
    const buffer = await readAttachmentBuffer(att.storageKey, att.isEncrypted);
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'REGULARIZATION_ATTACHMENT_VIEWED',
      entityType: 'AttendanceRegularizationAttachment',
      entityId: att.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return { buffer, originalFileName: att.originalFileName, mimeType: att.mimeType };
  }

  public async getAdjustmentsForAttendance(auth: AdminAuthorizationContext, attendanceDayId: string) {
    const day = await prisma.attendanceDay.findFirst({
      where: { id: attendanceDayId, organizationId: auth.organizationId },
    });
    if (!day) throw ApiError.notFound('Attendance day not found', 'ATTENDANCE_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_ATTENDANCE_REGULARIZATION', 'READ', day.branchId);
    return prisma.attendanceAdjustment.findMany({
      where: { attendanceDayId: day.id },
      include: { versions: { orderBy: { versionNumber: 'asc' } } },
      orderBy: { revisionNumber: 'asc' },
    });
  }

  public async getEffectiveForAttendance(auth: AdminAuthorizationContext, attendanceDayId: string) {
    const day = await prisma.attendanceDay.findFirst({
      where: { id: attendanceDayId, organizationId: auth.organizationId },
      include: { sessions: { include: { punches: { orderBy: { occurredAt: 'asc' } }, breaks: true } } },
    });
    if (!day) throw ApiError.notFound('Attendance day not found', 'ATTENDANCE_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_ATTENDANCE_REGULARIZATION', 'READ', day.branchId);
    const effective = await effectiveAttendanceService.resolveEmployeeDay(
      auth.organizationId,
      day.employeeProfileId,
      formatDateOnly(day.dutyDate),
    );
    return { rawAttendanceDay: day, effectiveAttendanceDay: effective };
  }

  public async getDashboard(auth: AdminAuthorizationContext) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_ATTENDANCE_REGULARIZATION', 'READ');
    const baseWhere: Prisma.AttendanceRegularizationRequestWhereInput = {
      organizationId: auth.organizationId,
      ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
    };
    const [pending, approved, rejected, changesRequested] = await Promise.all([
      prisma.attendanceRegularizationRequest.count({ where: { ...baseWhere, status: { in: ['SUBMITTED', 'IN_REVIEW'] } } }),
      prisma.attendanceRegularizationRequest.count({ where: { ...baseWhere, status: 'APPROVED' } }),
      prisma.attendanceRegularizationRequest.count({ where: { ...baseWhere, status: 'REJECTED' } }),
      prisma.attendanceRegularizationRequest.count({ where: { ...baseWhere, status: 'CHANGES_REQUESTED' } }),
    ]);
    return { pending, approved, rejected, changesRequested };
  }
}

export const regularizationService = new RegularizationService();
