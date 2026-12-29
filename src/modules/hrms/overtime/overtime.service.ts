import type {
  Prisma,
  OvertimeCategory,
  OvertimeRoundingMode,
  OvertimeSettlementMethod,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { approvalWorkflowService, registerApprovalHooks } from '../approvals/approval.service.js';
import { getTrustedServerNow } from '../attendance/clock.js';
import { addDaysToIsoDate, formatDateOnly, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { phase10NotificationService } from '../phase10/phase10-notification.service.js';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  dec,
  decAdd,
  decMin,
  decSub,
  requireAuthenticatedEmployee,
  type ExportColumn,
} from '../phase10/phase10.helpers.js';

function applyRounding(seconds: number, mode: OvertimeRoundingMode, intervalMinutes: number): number {
  const interval = Math.max(1, intervalMinutes) * 60;
  if (mode === 'NONE' || interval <= 60 && intervalMinutes === 1) return seconds;
  if (mode === 'FLOOR') return Math.floor(seconds / interval) * interval;
  if (mode === 'CEIL') return Math.ceil(seconds / interval) * interval;
  return Math.round(seconds / interval) * interval;
}

export class OvertimeService {
  constructor() {
    registerApprovalHooks('OVERTIME', {
      onFinalApproved: async (tx, approvalReq, actor, comment, meta) => {
        const otReq = await tx.overtimeRequest.findUnique({
          where: { id: approvalReq.entityId },
          include: { overtimeRecord: { include: { policyVersion: true } } },
        });
        if (otReq && otReq.status === 'PENDING_APPROVAL') {
          await this.finalizeOvertimeDecisionTx(tx, otReq.id, actor, {
            approvedSeconds: otReq.requestedSeconds,
            reason: comment,
            settlementMethod: otReq.settlementMethod,
            allowExceedEligibleException: false,
          }, meta);
        }
      },
      onRejected: async (tx, approvalReq, actor, comment, meta) => {
        const otReq = await tx.overtimeRequest.findUnique({ where: { id: approvalReq.entityId } });
        if (!otReq) return;
        await tx.overtimeRequest.update({
          where: { id: otReq.id },
          data: { status: 'REJECTED', rejectionReason: comment ?? 'Rejected', decidedAt: getTrustedServerNow() },
        });
        await tx.overtimeRecord.update({
          where: { id: otReq.overtimeRecordId },
          data: { status: 'REJECTED', rejectedOvertimeSeconds: otReq.requestedSeconds, payrollReady: false },
        });
        await auditService.record(
          {
            organizationId: approvalReq.organizationId,
            actorId: actor.userId,
            action: 'OVERTIME_REJECTED',
            entityType: 'OvertimeRequest',
            entityId: otReq.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      },
    });
  }

  // ==========================================================================
  // Overtime Policy Management
  // ==========================================================================

  public async createPolicy(
    auth: AdminAuthorizationContext,
    input: {
      branchId?: string | null;
      policyName: string;
      description?: string | null;
      isActive?: boolean;
      eligibilityRules?: Array<{
        branchId?: string | null;
        departmentId?: string | null;
        designationId?: string | null;
        employmentType?: string | null;
        shiftId?: string | null;
        employeeProfileId?: string | null;
        isEligible: boolean;
        priority: number;
      }>;
      version?: {
        effectiveFrom: string;
        effectiveTo?: string | null;
        minimumOvertimeMinutes: number;
        maximumDailyOvertimeMinutes?: number | null;
        maximumWeeklyOvertimeMinutes?: number | null;
        maximumMonthlyOvertimeMinutes?: number | null;
        approvalRequired: boolean;
        roundingMode: OvertimeRoundingMode;
        roundingIntervalMinutes: number;
        settlementMethod: OvertimeSettlementMethod;
        weekdayMultiplier?: string | number | null;
        weeklyOffMultiplier?: string | number | null;
        holidayMultiplier?: string | number | null;
        nightDutyMultiplier?: string | number | null;
        categoryPrecedence?: OvertimeCategory[];
        compOffConversionRules?: Record<string, unknown> | null;
        compOffExpiryDays?: number | null;
      };
    },
    meta: RequestAuditMeta,
  ) {
    if (input.branchId) {
      await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_OVERTIME_POLICY', 'WRITE', input.branchId);
    }

    return prisma.$transaction(async (tx) => {
      const policy = await tx.overtimePolicy.create({
        data: {
          organizationId: auth.organizationId,
          branchId: input.branchId ?? null,
          policyName: input.policyName,
          description: input.description ?? null,
          isActive: input.isActive ?? true,
          createdBy: auth.userId,
          eligibilityRules: input.eligibilityRules?.length
            ? {
                create: input.eligibilityRules.map((r) => ({
                  branchId: r.branchId ?? null,
                  departmentId: r.departmentId ?? null,
                  designationId: r.designationId ?? null,
                  employmentType: (r.employmentType as never) ?? null,
                  shiftId: r.shiftId ?? null,
                  employeeProfileId: r.employeeProfileId ?? null,
                  isEligible: r.isEligible,
                  priority: r.priority,
                })),
              }
            : undefined,
        },
      });

      if (input.version) {
        await tx.overtimePolicyVersion.create({
          data: {
            policyId: policy.id,
            versionNumber: 1,
            status: 'DRAFT',
            effectiveFrom: parseIsoDateOnly(input.version.effectiveFrom),
            effectiveTo: input.version.effectiveTo ? parseIsoDateOnly(input.version.effectiveTo) : null,
            minimumOvertimeMinutes: input.version.minimumOvertimeMinutes,
            maximumDailyOvertimeMinutes: input.version.maximumDailyOvertimeMinutes ?? null,
            maximumWeeklyOvertimeMinutes: input.version.maximumWeeklyOvertimeMinutes ?? null,
            maximumMonthlyOvertimeMinutes: input.version.maximumMonthlyOvertimeMinutes ?? null,
            approvalRequired: input.version.approvalRequired,
            roundingMode: input.version.roundingMode,
            roundingIntervalMinutes: input.version.roundingIntervalMinutes,
            settlementMethod: input.version.settlementMethod,
            weekdayMultiplier:
              input.version.weekdayMultiplier !== undefined && input.version.weekdayMultiplier !== null
                ? dec(input.version.weekdayMultiplier)
                : null,
            weeklyOffMultiplier:
              input.version.weeklyOffMultiplier !== undefined && input.version.weeklyOffMultiplier !== null
                ? dec(input.version.weeklyOffMultiplier)
                : null,
            holidayMultiplier:
              input.version.holidayMultiplier !== undefined && input.version.holidayMultiplier !== null
                ? dec(input.version.holidayMultiplier)
                : null,
            nightDutyMultiplier:
              input.version.nightDutyMultiplier !== undefined && input.version.nightDutyMultiplier !== null
                ? dec(input.version.nightDutyMultiplier)
                : null,
            categoryPrecedence: input.version.categoryPrecedence ?? [
              'PUBLIC_HOLIDAY',
              'WEEKLY_OFF',
              'NIGHT_DUTY',
              'REGULAR_DAY',
            ],
            compOffConversionRules: (input.version.compOffConversionRules ?? undefined) as Prisma.InputJsonValue | undefined,
            compOffExpiryDays: input.version.compOffExpiryDays ?? null,
            createdBy: auth.userId,
          },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OVERTIME_POLICY_CREATED',
          entityType: 'OvertimePolicy',
          entityId: policy.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return tx.overtimePolicy.findUnique({
        where: { id: policy.id },
        include: { versions: { orderBy: { versionNumber: 'desc' } }, eligibilityRules: true },
      });
    });
  }

  public async listPolicies(auth: AdminAuthorizationContext) {
    return prisma.overtimePolicy.findMany({
      where: { organizationId: auth.organizationId },
      include: { versions: { orderBy: { versionNumber: 'desc' } }, eligibilityRules: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getPolicyById(auth: AdminAuthorizationContext, id: string) {
    const p = await prisma.overtimePolicy.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { versions: { orderBy: { versionNumber: 'desc' } }, eligibilityRules: true },
    });
    if (!p) throw ApiError.notFound('Overtime policy not found', 'OVERTIME_POLICY_NOT_FOUND');
    return p;
  }

  public async updatePolicy(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      policyName?: string;
      description?: string | null;
      isActive?: boolean;
      eligibilityRules?: Array<{
        branchId?: string | null;
        departmentId?: string | null;
        designationId?: string | null;
        employmentType?: string | null;
        shiftId?: string | null;
        employeeProfileId?: string | null;
        isEligible: boolean;
        priority: number;
      }>;
    },
    meta: RequestAuditMeta,
  ) {
    const existing = await this.getPolicyById(auth, id);
    return prisma.$transaction(async (tx) => {
      if (input.eligibilityRules) {
        await tx.overtimeEligibilityRule.deleteMany({ where: { policyId: existing.id } });
        if (input.eligibilityRules.length > 0) {
          await tx.overtimeEligibilityRule.createMany({
            data: input.eligibilityRules.map((r) => ({
              policyId: existing.id,
              branchId: r.branchId ?? null,
              departmentId: r.departmentId ?? null,
              designationId: r.designationId ?? null,
              employmentType: (r.employmentType as never) ?? null,
              shiftId: r.shiftId ?? null,
              employeeProfileId: r.employeeProfileId ?? null,
              isEligible: r.isEligible,
              priority: r.priority,
            })),
          });
        }
      }
      const updated = await tx.overtimePolicy.update({
        where: { id: existing.id },
        data: {
          ...(input.policyName !== undefined ? { policyName: input.policyName } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedBy: auth.userId,
        },
        include: { versions: { orderBy: { versionNumber: 'desc' } }, eligibilityRules: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OVERTIME_POLICY_UPDATED',
          entityType: 'OvertimePolicy',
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

  public async createPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    input: {
      effectiveFrom: string;
      effectiveTo?: string | null;
      minimumOvertimeMinutes: number;
      maximumDailyOvertimeMinutes?: number | null;
      maximumWeeklyOvertimeMinutes?: number | null;
      maximumMonthlyOvertimeMinutes?: number | null;
      approvalRequired: boolean;
      roundingMode: OvertimeRoundingMode;
      roundingIntervalMinutes: number;
      settlementMethod: OvertimeSettlementMethod;
      weekdayMultiplier?: string | number | null;
      weeklyOffMultiplier?: string | number | null;
      holidayMultiplier?: string | number | null;
      nightDutyMultiplier?: string | number | null;
      categoryPrecedence?: OvertimeCategory[];
      compOffConversionRules?: Record<string, unknown> | null;
      compOffExpiryDays?: number | null;
    },
    meta: RequestAuditMeta,
  ) {
    const policy = await this.getPolicyById(auth, policyId);
    return prisma.$transaction(async (tx) => {
      const latest = await tx.overtimePolicyVersion.findFirst({
        where: { policyId: policy.id },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true },
      });
      const versionNumber = (latest?.versionNumber ?? 0) + 1;
      const version = await tx.overtimePolicyVersion.create({
        data: {
          policyId: policy.id,
          versionNumber,
          status: 'DRAFT',
          effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
          minimumOvertimeMinutes: input.minimumOvertimeMinutes,
          maximumDailyOvertimeMinutes: input.maximumDailyOvertimeMinutes ?? null,
          maximumWeeklyOvertimeMinutes: input.maximumWeeklyOvertimeMinutes ?? null,
          maximumMonthlyOvertimeMinutes: input.maximumMonthlyOvertimeMinutes ?? null,
          approvalRequired: input.approvalRequired,
          roundingMode: input.roundingMode,
          roundingIntervalMinutes: input.roundingIntervalMinutes,
          settlementMethod: input.settlementMethod,
          weekdayMultiplier: input.weekdayMultiplier != null ? dec(input.weekdayMultiplier) : null,
          weeklyOffMultiplier: input.weeklyOffMultiplier != null ? dec(input.weeklyOffMultiplier) : null,
          holidayMultiplier: input.holidayMultiplier != null ? dec(input.holidayMultiplier) : null,
          nightDutyMultiplier: input.nightDutyMultiplier != null ? dec(input.nightDutyMultiplier) : null,
          categoryPrecedence: input.categoryPrecedence ?? [
            'PUBLIC_HOLIDAY',
            'WEEKLY_OFF',
            'NIGHT_DUTY',
            'REGULAR_DAY',
          ],
          compOffConversionRules: (input.compOffConversionRules ?? undefined) as Prisma.InputJsonValue | undefined,
          compOffExpiryDays: input.compOffExpiryDays ?? null,
          createdBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OVERTIME_POLICY_VERSION_CREATED',
          entityType: 'OvertimePolicyVersion',
          entityId: version.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return version;
    });
  }

  public async publishPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    const policy = await this.getPolicyById(auth, policyId);
    return prisma.$transaction(async (tx) => {
      const version = await tx.overtimePolicyVersion.findFirst({
        where: { id: versionId, policyId: policy.id },
      });
      if (!version) throw ApiError.notFound('Overtime policy version not found', 'OVERTIME_VERSION_NOT_FOUND');
      if (version.status === 'PUBLISHED') return version;

      const published = await tx.overtimePolicyVersion.update({
        where: { id: version.id },
        data: { status: 'PUBLISHED', publishedAt: getTrustedServerNow(), publishedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OVERTIME_POLICY_PUBLISHED',
          entityType: 'OvertimePolicyVersion',
          entityId: published.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return published;
    });
  }

  // ==========================================================================
  // Overtime Eligibility & Detection Engine (idempotent!)
  // ==========================================================================

  private evaluateEligibility(
    rules: Array<{
      branchId: string | null;
      departmentId: string | null;
      designationId: string | null;
      employmentType: string | null;
      shiftId: string | null;
      employeeProfileId: string | null;
      isEligible: boolean;
      priority: number;
    }>,
    ctx: {
      branchId: string;
      departmentId?: string | null;
      designationId?: string | null;
      employmentType?: string | null;
      shiftId?: string | null;
      employeeProfileId: string;
    },
  ): boolean {
    if (rules.length === 0) return true;
    const sorted = [...rules].sort((a, b) => b.priority - a.priority);
    for (const r of sorted) {
      if (r.employeeProfileId && r.employeeProfileId !== ctx.employeeProfileId) continue;
      if (r.branchId && r.branchId !== ctx.branchId) continue;
      if (r.departmentId && r.departmentId !== ctx.departmentId) continue;
      if (r.designationId && r.designationId !== ctx.designationId) continue;
      if (r.employmentType && r.employmentType !== ctx.employmentType) continue;
      if (r.shiftId && r.shiftId !== ctx.shiftId) continue;
      return r.isEligible;
    }
    return false;
  }

  public async detectForAttendanceDay(
    organizationId: string,
    attendanceDayId: string,
    db: PrismaDbClient = prisma,
  ) {
    const day = await db.attendanceDay.findFirst({
      where: { id: attendanceDayId, organizationId },
      include: {
        employeeProfile: {
          include: { departmentAssignments: { where: { effectiveTo: null }, orderBy: { isPrimary: 'desc' }, take: 1 } },
        },
        policySnapshot: true,
      },
    });
    if (!day) return null;

    const dutyDateIso = formatDateOnly(day.dutyDate);
    const empDept = day.employeeProfile.departmentAssignments[0] ?? null;
    const rosterEntry = await db.dutyRosterEntry.findFirst({
      where: { organizationId, employeeProfileId: day.employeeProfileId, dutyDate: day.dutyDate, isPublishedActive: true },
      include: { shiftVersion: true },
    });

    // Resolve published overtime policy (branch override > org default)
    const policies = await db.overtimePolicy.findMany({
      where: {
        organizationId,
        isActive: true,
        OR: [{ branchId: day.branchId }, { branchId: null }],
        versions: {
          some: {
            status: 'PUBLISHED',
            effectiveFrom: { lte: day.dutyDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: day.dutyDate } }],
          },
        },
      },
      include: {
        eligibilityRules: true,
        versions: {
          where: {
            status: 'PUBLISHED',
            effectiveFrom: { lte: day.dutyDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: day.dutyDate } }],
          },
          orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
          take: 1,
        },
      },
      orderBy: [{ branchId: 'desc' }],
    });

    const selectedPolicy =
      policies.find((p) => p.branchId === day.branchId) ?? policies.find((p) => p.branchId === null);
    if (!selectedPolicy || !selectedPolicy.versions[0]) return null;
    const pv = selectedPolicy.versions[0];

    // Determine eligible status (rule-based + shift-level check if configured)
    const ruleEligible = this.evaluateEligibility(selectedPolicy.eligibilityRules, {
      branchId: day.branchId,
      departmentId: empDept?.departmentId ?? null,
      designationId: empDept?.designationId ?? null,
      employmentType: day.employeeProfile.employmentType,
      shiftId: rosterEntry?.shiftId ?? null,
      employeeProfileId: day.employeeProfileId,
    });
    const shiftOtFlag = rosterEntry?.shiftVersion?.overtimeEligible;
    const isEmployeeEligible = ruleEligible && shiftOtFlag !== false;

    // Determine category candidates (public holiday, weekly off, night duty, regular day)
    const holidayMatch = await db.holiday.findFirst({
      where: {
        organizationId,
        status: 'PUBLISHED',
        deletedAt: null,
        isOptional: false,
        startDate: { lte: day.dutyDate },
        endDate: { gte: day.dutyDate },
        OR: [{ isOrgWide: true }, { branches: { some: { branchId: day.branchId } } }],
      },
    });
    const isHoliday = Boolean(holidayMatch);
    const isWeeklyOff = rosterEntry?.dutyType === 'WEEKLY_OFF';
    const isNightDuty = Boolean(rosterEntry?.shiftVersion?.endsNextDay);

    const matchedCategories: OvertimeCategory[] = [];
    if (isHoliday && day.netWorkingSeconds > 0) matchedCategories.push('PUBLIC_HOLIDAY');
    if (isWeeklyOff && day.netWorkingSeconds > 0) matchedCategories.push('WEEKLY_OFF');
    if (isNightDuty && day.extraWorkingSeconds > 0) matchedCategories.push('NIGHT_DUTY');
    if (day.extraWorkingSeconds > 0) matchedCategories.push('REGULAR_DAY');

    if (matchedCategories.length === 0) return null;

    // Apply explicit category precedence to prevent double-counting the same seconds
    const precedence = pv.categoryPrecedence.length
      ? pv.categoryPrecedence
      : (['PUBLIC_HOLIDAY', 'WEEKLY_OFF', 'NIGHT_DUTY', 'REGULAR_DAY'] as OvertimeCategory[]);
    const chosenCategory =
      precedence.find((c) => matchedCategories.includes(c)) ?? matchedCategories[0]!;

    // On holiday or weekly off, ALL worked net seconds count even if extraWorkingSeconds === 0
    const observedExtraSeconds =
      chosenCategory === 'PUBLIC_HOLIDAY' || chosenCategory === 'WEEKLY_OFF'
        ? Math.max(day.netWorkingSeconds, day.extraWorkingSeconds)
        : day.extraWorkingSeconds;

    const minSeconds = pv.minimumOvertimeMinutes * 60;
    let eligibleOvertimeSeconds = 0;
    if (isEmployeeEligible && observedExtraSeconds >= minSeconds) {
      eligibleOvertimeSeconds = applyRounding(
        observedExtraSeconds,
        pv.roundingMode,
        pv.roundingIntervalMinutes,
      );
      if (pv.maximumDailyOvertimeMinutes !== null) {
        eligibleOvertimeSeconds = Math.min(eligibleOvertimeSeconds, pv.maximumDailyOvertimeMinutes * 60);
      }
    }

    const multiplier =
      chosenCategory === 'PUBLIC_HOLIDAY'
        ? pv.holidayMultiplier
        : chosenCategory === 'WEEKLY_OFF'
          ? pv.weeklyOffMultiplier
          : chosenCategory === 'NIGHT_DUTY'
            ? pv.nightDutyMultiplier
            : pv.weekdayMultiplier;

    const record = await db.overtimeRecord.upsert({
      where: {
        attendanceDayId_overtimeCategory: {
          attendanceDayId: day.id,
          overtimeCategory: chosenCategory,
        },
      },
      create: {
        organizationId,
        employeeProfileId: day.employeeProfileId,
        branchId: day.branchId,
        attendanceDayId: day.id,
        dutyDate: day.dutyDate,
        overtimeCategory: chosenCategory,
        observedExtraSeconds,
        eligibleOvertimeSeconds,
        settlementMethod: pv.settlementMethod,
        applicableMultiplier: multiplier,
        policyVersionId: pv.id,
        status: 'DETECTED',
        payrollReady: false,
      },
      update: {
        observedExtraSeconds,
        eligibleOvertimeSeconds,
        applicableMultiplier: multiplier,
      },
    });

    return { record, isEmployeeEligible, dutyDateIso };
  }

  // ==========================================================================
  // Overtime Request & Approval
  // ==========================================================================

  public async submitRequest(
    auth: AdminAuthorizationContext,
    input: {
      overtimeRecordId?: string;
      attendanceDayId?: string;
      employeeProfileId?: string;
      requestedSeconds: number;
      settlementMethod?: OvertimeSettlementMethod;
      reason: string;
    },
    isSelfService: boolean,
    meta: RequestAuditMeta,
  ) {
    let empId: string;
    if (isSelfService) {
      const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
      empId = emp.id;
    } else if (input.employeeProfileId) {
      empId = input.employeeProfileId;
    } else if (input.overtimeRecordId) {
      const rec = await prisma.overtimeRecord.findFirst({
        where: { id: input.overtimeRecordId, organizationId: auth.organizationId },
      });
      if (!rec) throw ApiError.notFound('Overtime record not found', 'OVERTIME_NOT_FOUND');
      empId = rec.employeeProfileId;
    } else {
      throw ApiError.validation([{ field: 'employeeProfileId', message: 'employeeProfileId or overtimeRecordId is required' }]);
    }

    const result = await prisma.$transaction(async (tx) => {
      let record = input.overtimeRecordId
        ? await tx.overtimeRecord.findFirst({
            where: { id: input.overtimeRecordId, organizationId: auth.organizationId, employeeProfileId: empId },
            include: { policyVersion: true },
          })
        : null;

      if (!record && input.attendanceDayId) {
        const detected = await this.detectForAttendanceDay(auth.organizationId, input.attendanceDayId, tx);
        if (!detected) {
          throw ApiError.conflict('No eligible overtime policy or extra working time found for this day', 'OVERTIME_NOT_ELIGIBLE');
        }
        record = await tx.overtimeRecord.findUnique({
          where: { id: detected.record.id },
          include: { policyVersion: true },
        });
      }

      if (!record) throw ApiError.notFound('Overtime record not found', 'OVERTIME_NOT_FOUND');

      if (!isSelfService) {
        await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_OVERTIME_MANAGEMENT', 'WRITE', record.branchId, tx);
      }

      if (record.eligibleOvertimeSeconds <= 0) {
        throw ApiError.forbidden(
          'Employee is not eligible for overtime under the effective policy for this date',
          'OVERTIME_INELIGIBLE',
        );
      }

      if (input.requestedSeconds > record.eligibleOvertimeSeconds) {
        throw ApiError.badRequest(
          `Requested overtime (${input.requestedSeconds}s) exceeds eligible overtime (${record.eligibleOvertimeSeconds}s)`,
          'OVERTIME_EXCEEDS_ELIGIBLE',
        );
      }

      const existingAllocation = await tx.overtimeSettlementAllocation.findUnique({
        where: { overtimeRecordId: record.id },
      });
      if (existingAllocation) {
        throw ApiError.conflict('This overtime record has already been settled', 'DUPLICATE_OVERTIME_SETTLEMENT');
      }

      const method = input.settlementMethod ?? record.settlementMethod;
      const otReq = await tx.overtimeRequest.create({
        data: {
          organizationId: auth.organizationId,
          overtimeRecordId: record.id,
          employeeProfileId: empId,
          requestedSeconds: input.requestedSeconds,
          settlementMethod: method,
          reason: input.reason,
          status: 'PENDING_APPROVAL',
          submittedBy: auth.userId,
        },
      });

      await tx.overtimeRecord.update({
        where: { id: record.id },
        data: {
          requestedOvertimeSeconds: input.requestedSeconds,
          settlementMethod: method,
          status: 'PENDING_APPROVAL',
        },
      });

      const empDept = await tx.employeeDepartmentAssignment.findFirst({
        where: { organizationId: auth.organizationId, employeeProfileId: empId, effectiveTo: null },
        orderBy: { isPrimary: 'desc' },
      });

      if (record.policyVersion.approvalRequired) {
        const wf = await approvalWorkflowService.resolveWorkflowVersion(
          auth.organizationId,
          'OVERTIME',
          record.branchId,
          empDept?.departmentId ?? null,
          getTodayIsoDateUtc(),
          null,
          tx,
        );
        if (wf) {
          const approval = await approvalWorkflowService.submitForApproval(tx, {
            organizationId: auth.organizationId,
            requestType: 'OVERTIME',
            entityType: 'OvertimeRequest',
            entityId: otReq.id,
            requesterUserId: auth.userId,
            requesterEmployeeId: empId,
            branchId: record.branchId,
            departmentId: empDept?.departmentId ?? null,
            summary: `Overtime request (${input.requestedSeconds}s, ${record.overtimeCategory}) for ${formatDateOnly(record.dutyDate)}`,
            asOfDateIso: getTodayIsoDateUtc(),
            meta,
          });
          await tx.overtimeRequest.update({
            where: { id: otReq.id },
            data: { approvalRequestId: approval.id },
          });
          await tx.overtimeRecord.update({
            where: { id: record.id },
            data: { approvalRequestId: approval.id },
          });
        }
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OVERTIME_REQUESTED',
          entityType: 'OvertimeRequest',
          entityId: otReq.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { requestedSeconds: input.requestedSeconds, settlementMethod: method },
        },
        tx,
      );

      return tx.overtimeRequest.findUnique({ where: { id: otReq.id }, include: { overtimeRecord: true } });
    });

    return result;
  }

  public async finalizeOvertimeDecisionTx(
    tx: PrismaDbClient,
    overtimeRequestId: string,
    actor: AdminAuthorizationContext,
    decision: {
      approvedSeconds?: number;
      reason?: string;
      settlementMethod?: OvertimeSettlementMethod;
      allowExceedEligibleException?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await tx.$queryRaw`
      SELECT "id" FROM "overtime_requests" WHERE "id" = ${overtimeRequestId}::uuid FOR UPDATE
    `;

    const otReq = await tx.overtimeRequest.findUnique({
      where: { id: overtimeRequestId },
      include: {
        employeeProfile: { select: { userId: true } },
        overtimeRecord: { include: { policyVersion: true, allocations: true } },
      },
    });
    if (!otReq) throw ApiError.notFound('Overtime request not found', 'OVERTIME_REQUEST_NOT_FOUND');

    if (otReq.employeeProfile.userId === actor.userId) {
      throw ApiError.forbidden('You cannot approve your own overtime request', 'SELF_APPROVAL_FORBIDDEN');
    }

    if (otReq.overtimeRecord.allocations.length > 0 || otReq.status === 'APPROVED' || otReq.status === 'PARTIALLY_APPROVED' || otReq.status === 'SETTLED_PAID' || otReq.status === 'SETTLED_COMP_OFF') {
      throw ApiError.conflict('Overtime has already been approved or settled', 'DUPLICATE_OVERTIME_SETTLEMENT');
    }

    const approvedSeconds = decision.approvedSeconds ?? otReq.requestedSeconds;
    const isPartial = approvedSeconds < otReq.requestedSeconds;
    if (isPartial && (!decision.reason || decision.reason.trim().length < 3)) {
      throw ApiError.validation([
        { field: 'reason', message: 'A reason is required when partially approving overtime' },
      ]);
    }
    if (
      approvedSeconds > otReq.overtimeRecord.eligibleOvertimeSeconds &&
      !decision.allowExceedEligibleException
    ) {
      throw ApiError.badRequest(
        `Approved overtime (${approvedSeconds}s) exceeds eligible overtime (${otReq.overtimeRecord.eligibleOvertimeSeconds}s)`,
        'OVERTIME_EXCEEDS_ELIGIBLE',
      );
    }

    const rejectedSeconds = Math.max(0, otReq.requestedSeconds - approvedSeconds);
    const method = decision.settlementMethod ?? otReq.settlementMethod;
    const now = getTrustedServerNow();

    let compOffCreditId: string | null = null;
    if (method === 'COMPENSATORY_OFF' && approvedSeconds > 0) {
      const existingCredit = await tx.compOffCredit.findUnique({
        where: { overtimeRecordId: otReq.overtimeRecordId },
      });
      if (existingCredit) {
        throw ApiError.conflict('Compensatory off credit already exists for this overtime record', 'DUPLICATE_COMP_OFF_CREDIT');
      }
      // Convert seconds to fractional days (default 8h = 28800s unless policy configures secondsPerDay)
      const rules = (otReq.overtimeRecord.policyVersion.compOffConversionRules ?? {}) as Record<string, unknown>;
      const secondsPerDay = Number(rules.secondsPerDay ?? 28800);
      const creditedUnits = dec(approvedSeconds).div(dec(secondsPerDay)).toDecimalPlaces(4);
      const expiryDays = otReq.overtimeRecord.policyVersion.compOffExpiryDays ?? 90;
      const dutyIso = formatDateOnly(otReq.overtimeRecord.dutyDate);

      const credit = await tx.compOffCredit.create({
        data: {
          organizationId: otReq.organizationId,
          employeeProfileId: otReq.employeeProfileId,
          branchId: otReq.overtimeRecord.branchId,
          overtimeRecordId: otReq.overtimeRecordId,
          sourceDutyDate: otReq.overtimeRecord.dutyDate,
          creditedUnits,
          remainingUnits: creditedUnits,
          unitType: 'DAYS',
          availableFrom: otReq.overtimeRecord.dutyDate,
          expiresOn: parseIsoDateOnly(addDaysToIsoDate(dutyIso, expiryDays)),
          status: 'ACTIVE',
          approvedBy: actor.userId,
          approvedAt: now,
        },
      });
      compOffCreditId = credit.id;

      await auditService.record(
        {
          organizationId: otReq.organizationId,
          actorId: actor.userId,
          action: 'COMP_OFF_CREDIT_CREATED',
          entityType: 'CompOffCredit',
          entityId: credit.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { creditedUnits: creditedUnits.toString(), overtimeRecordId: otReq.overtimeRecordId },
        },
        tx,
      );
    }

    // Create exclusive settlement allocation (prevents double settlement as BOTH paid OT and comp-off!)
    await tx.overtimeSettlementAllocation.create({
      data: {
        overtimeRecordId: otReq.overtimeRecordId,
        settlementMethod: method,
        allocatedSeconds: approvedSeconds,
        compOffCreditId,
        status: 'ACTIVE',
      },
    });

    await tx.overtimeApproval.create({
      data: {
        overtimeRecordId: otReq.overtimeRecordId,
        approverUserId: actor.userId,
        decision: isPartial ? 'PARTIALLY_APPROVED' : 'APPROVED',
        approvedSeconds,
        rejectedSeconds,
        reason: decision.reason ?? null,
      },
    });

    const recordStatus = method === 'COMPENSATORY_OFF' ? 'SETTLED_COMP_OFF' : 'SETTLED_PAID';
    await tx.overtimeRecord.update({
      where: { id: otReq.overtimeRecordId },
      data: {
        approvedOvertimeSeconds: approvedSeconds,
        rejectedOvertimeSeconds: rejectedSeconds,
        settlementMethod: method,
        status: recordStatus,
        payrollReady: method === 'PAID_OVERTIME' && approvedSeconds > 0,
      },
    });

    const updatedReq = await tx.overtimeRequest.update({
      where: { id: otReq.id },
      data: {
        approvedSeconds,
        rejectedSeconds,
        settlementMethod: method,
        partialApprovalReason: isPartial ? decision.reason ?? null : null,
        exceedsEligibleException: Boolean(decision.allowExceedEligibleException && approvedSeconds > otReq.overtimeRecord.eligibleOvertimeSeconds),
        status: isPartial ? 'PARTIALLY_APPROVED' : 'APPROVED',
        decidedAt: now,
        rowVersion: { increment: 1 },
      },
      include: { overtimeRecord: { include: { compOffCredit: true } } },
    });

    await auditService.record(
      {
        organizationId: otReq.organizationId,
        actorId: actor.userId,
        action: 'OVERTIME_APPROVED',
        entityType: 'OvertimeRequest',
        entityId: otReq.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { approvedSeconds, rejectedSeconds, settlementMethod: method, isPartial },
      },
      tx,
    );

    return updatedReq;
  }

  public async approveByHr(
    auth: AdminAuthorizationContext,
    requestId: string,
    input: {
      approvedSeconds?: number;
      reason?: string;
      settlementMethod?: OvertimeSettlementMethod;
      allowExceedEligibleException?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.overtimeRequest.findFirst({
      where: { id: requestId, organizationId: auth.organizationId },
      include: { overtimeRecord: true },
    });
    if (!existing) throw ApiError.notFound('Overtime request not found', 'OVERTIME_REQUEST_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_OVERTIME_APPROVAL', 'WRITE', existing.overtimeRecord.branchId);

    const result = await prisma.$transaction(async (tx) => {
      return this.finalizeOvertimeDecisionTx(tx, existing.id, auth, input, meta);
    });

    const emp = await prisma.employeeProfile.findUnique({ where: { id: existing.employeeProfileId }, select: { userId: true } });
    if (emp) {
      await phase10NotificationService.notifyPostCommit({
        organizationId: auth.organizationId,
        recipientUserId: emp.userId,
        eventType: 'OVERTIME_APPROVED',
        title: 'Overtime Request Approved',
        message: `Your overtime request was approved for ${result.approvedSeconds} seconds (${result.settlementMethod}).`,
        entityType: 'OvertimeRequest',
        entityId: result.id,
      });
    }
    return result;
  }

  public async rejectByHr(auth: AdminAuthorizationContext, requestId: string, reason: string, meta: RequestAuditMeta) {
    const existing = await prisma.overtimeRequest.findFirst({
      where: { id: requestId, organizationId: auth.organizationId },
      include: { overtimeRecord: true },
    });
    if (!existing) throw ApiError.notFound('Overtime request not found', 'OVERTIME_REQUEST_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_OVERTIME_APPROVAL', 'WRITE', existing.overtimeRecord.branchId);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.overtimeRequest.update({
        where: { id: existing.id },
        data: {
          status: 'REJECTED',
          rejectedSeconds: existing.requestedSeconds,
          rejectionReason: reason,
          decidedAt: getTrustedServerNow(),
        },
      });
      await tx.overtimeRecord.update({
        where: { id: existing.overtimeRecordId },
        data: { status: 'REJECTED', rejectedOvertimeSeconds: existing.requestedSeconds, payrollReady: false },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OVERTIME_REJECTED',
          entityType: 'OvertimeRequest',
          entityId: existing.id,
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

  public async withdrawSelf(auth: AdminAuthorizationContext, requestId: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const req = await tx.overtimeRequest.findFirst({
        where: { id: requestId, organizationId: auth.organizationId, employeeProfileId: emp.id },
      });
      if (!req) throw ApiError.notFound('Overtime request not found', 'OVERTIME_REQUEST_NOT_FOUND');
      if (req.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Cannot withdraw overtime request in status ${req.status}`, 'INVALID_STATE_TRANSITION');
      }
      if (req.approvalRequestId) {
        await approvalWorkflowService.withdraw(tx, req.approvalRequestId, auth.userId);
      }
      const updated = await tx.overtimeRequest.update({ where: { id: req.id }, data: { status: 'WITHDRAWN' } });
      await tx.overtimeRecord.update({ where: { id: req.overtimeRecordId }, data: { status: 'WITHDRAWN' } });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OVERTIME_WITHDRAWN',
          entityType: 'OvertimeRequest',
          entityId: req.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return updated;
    });
  }

  // ==========================================================================
  // Compensatory Off Credit Management (Earliest-Expiry-First)
  // ==========================================================================

  public async consumeCompOffCreditsTx(
    tx: PrismaDbClient,
    organizationId: string,
    employeeProfileId: string,
    leaveRequestId: string,
    unitsToConsume: Prisma.Decimal,
    asOfDateIso: string,
  ): Promise<void> {
    const asOfDate = parseIsoDateOnly(asOfDateIso);
    const credits = await tx.compOffCredit.findMany({
      where: {
        organizationId,
        employeeProfileId,
        status: { in: ['ACTIVE', 'PARTIALLY_USED'] },
        availableFrom: { lte: asOfDate },
        OR: [{ expiresOn: null }, { expiresOn: { gte: asOfDate } }],
      },
      orderBy: [{ expiresOn: 'asc' }, { createdAt: 'asc' }],
    });

    let remaining = dec(unitsToConsume);
    for (const c of credits) {
      if (remaining.lte(0)) break;
      const take = decMin(c.remainingUnits, remaining);
      if (take.lte(0)) continue;
      const newRem = decSub(c.remainingUnits, take);
      await tx.compOffCredit.update({
        where: { id: c.id },
        data: {
          remainingUnits: newRem,
          status: newRem.eq(0) ? 'FULLY_USED' : 'PARTIALLY_USED',
        },
      });
      await tx.compOffConsumption.create({
        data: { compOffCreditId: c.id, leaveRequestId, units: take },
      });
      remaining = decSub(remaining, take);
    }

    if (remaining.gt(0)) {
      throw ApiError.conflict('Insufficient valid compensatory off credits', 'INSUFFICIENT_COMP_OFF_BALANCE');
    }
  }

  public async expireCompOffCredits(organizationId?: string, asOfDateIso?: string) {
    const refIso = asOfDateIso ?? getTodayIsoDateUtc();
    const refDate = parseIsoDateOnly(refIso);
    const expiring = await prisma.compOffCredit.findMany({
      where: {
        ...(organizationId ? { organizationId } : {}),
        status: { in: ['ACTIVE', 'PARTIALLY_USED'] },
        expiresOn: { lt: refDate },
      },
    });
    let expiredCount = 0;
    for (const c of expiring) {
      await prisma.$transaction(async (tx) => {
        await tx.compOffCredit.update({
          where: { id: c.id },
          data: { status: 'EXPIRED' },
        });
        await auditService.record(
          {
            organizationId: c.organizationId,
            actorId: null,
            action: 'COMP_OFF_CREDIT_EXPIRED',
            entityType: 'CompOffCredit',
            entityId: c.id,
            metadata: { remainingUnits: c.remainingUnits.toString(), expiredOn: refIso },
          },
          tx,
        );
      });
      expiredCount += 1;
    }
    return { expiredCount, asOfDate: refIso };
  }

  public async getMyCompOffBalance(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const credits = await prisma.compOffCredit.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        status: { in: ['ACTIVE', 'PARTIALLY_USED'] },
        OR: [{ expiresOn: null }, { expiresOn: { gte: today } }],
      },
      orderBy: [{ expiresOn: 'asc' }],
    });
    const availableUnits = credits.reduce((acc, c) => decAdd(acc, c.remainingUnits), dec(0));
    return { availableUnits: availableUnits.toString(), credits };
  }

  public async getMyCompOffHistory(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.compOffCredit.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { consumptions: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async listCompOffHr(auth: AdminAuthorizationContext, branchId?: string) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_COMP_OFF_MANAGEMENT', 'READ');
    const where: Prisma.CompOffCreditWhereInput = {
      organizationId: auth.organizationId,
      ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
      ...(branchId ? { branchId } : {}),
    };
    return prisma.compOffCredit.findMany({
      where,
      include: { employeeProfile: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async approveCompOff(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const credit = await prisma.compOffCredit.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!credit) throw ApiError.notFound('Comp-off credit not found', 'COMP_OFF_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_COMP_OFF_APPROVAL', 'WRITE', credit.branchId);
    const emp = await prisma.employeeProfile.findUnique({ where: { id: credit.employeeProfileId }, select: { userId: true } });
    if (emp?.userId === auth.userId) {
      throw ApiError.forbidden('Cannot approve your own compensatory off', 'SELF_APPROVAL_FORBIDDEN');
    }
    const updated = await prisma.compOffCredit.update({
      where: { id: credit.id },
      data: { status: 'ACTIVE', approvedBy: auth.userId, approvedAt: getTrustedServerNow() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'COMP_OFF_CREDIT_APPROVED',
      entityType: 'CompOffCredit',
      entityId: credit.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async rejectCompOff(auth: AdminAuthorizationContext, id: string, reason: string, meta: RequestAuditMeta) {
    const credit = await prisma.compOffCredit.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!credit) throw ApiError.notFound('Comp-off credit not found', 'COMP_OFF_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_COMP_OFF_APPROVAL', 'WRITE', credit.branchId);
    const updated = await prisma.compOffCredit.update({
      where: { id: credit.id },
      data: { status: 'REJECTED', rejectionReason: reason },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'COMP_OFF_CREDIT_REJECTED',
      entityType: 'CompOffCredit',
      entityId: credit.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }

  public async getExpiringCompOff(auth: AdminAuthorizationContext, days = 30) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_COMP_OFF_MANAGEMENT', 'READ');
    const todayIso = getTodayIsoDateUtc();
    const limitDate = parseIsoDateOnly(addDaysToIsoDate(todayIso, days));
    return prisma.compOffCredit.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
        status: { in: ['ACTIVE', 'PARTIALLY_USED'] },
        expiresOn: { gte: parseIsoDateOnly(todayIso), lte: limitDate },
      },
      orderBy: { expiresOn: 'asc' },
    });
  }

  // ==========================================================================
  // Listings, Summaries, Dashboards & Export
  // ==========================================================================

  public async listSelf(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.overtimeRecord.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { requests: true, compOffCredit: true },
      orderBy: { dutyDate: 'desc' },
    });
  }

  public async listSelfRequests(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.overtimeRequest.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { overtimeRecord: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getSelfMonthlySummary(auth: AdminAuthorizationContext, year: number, month: number) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const start = parseIsoDateOnly(`${year}-${String(month).padStart(2, '0')}-01`);
    const end = new Date(Date.UTC(year, month, 0));
    const records = await prisma.overtimeRecord.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        dutyDate: { gte: start, lte: end },
      },
    });
    return {
      year,
      month,
      observedExtraSeconds: records.reduce((s, r) => s + r.observedExtraSeconds, 0),
      eligibleOvertimeSeconds: records.reduce((s, r) => s + r.eligibleOvertimeSeconds, 0),
      approvedOvertimeSeconds: records.reduce((s, r) => s + r.approvedOvertimeSeconds, 0),
      rejectedOvertimeSeconds: records.reduce((s, r) => s + r.rejectedOvertimeSeconds, 0),
      recordCount: records.length,
    };
  }

  public async listForHr(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; employeeProfileId?: string; status?: string; fromDate?: string; toDate?: string; page: number; limit: number },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_OVERTIME_MANAGEMENT', 'READ');
    const where: Prisma.OvertimeRecordWhereInput = {
      organizationId: auth.organizationId,
      ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
      ...(query.branchId ? { branchId: query.branchId } : {}),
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
    const [total, items] = await Promise.all([
      prisma.overtimeRecord.count({ where }),
      prisma.overtimeRecord.findMany({
        where,
        include: {
          employeeProfile: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } },
          requests: true,
          compOffCredit: true,
        },
        orderBy: { dutyDate: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { total, page: query.page, limit: query.limit, items };
  }

  public async getForHrById(auth: AdminAuthorizationContext, id: string) {
    const rec = await prisma.overtimeRecord.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { requests: true, approvals: true, allocations: true, compOffCredit: true },
    });
    if (!rec) throw ApiError.notFound('Overtime record not found', 'OVERTIME_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_OVERTIME_MANAGEMENT', 'READ', rec.branchId);
    return rec;
  }

  public async getDashboard(auth: AdminAuthorizationContext) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_OVERTIME_MANAGEMENT', 'READ');
    const where: Prisma.OvertimeRecordWhereInput = {
      organizationId: auth.organizationId,
      ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
    };
    const [pendingCount, approvedAgg, rejectedCount] = await Promise.all([
      prisma.overtimeRecord.count({ where: { ...where, status: 'PENDING_APPROVAL' } }),
      prisma.overtimeRecord.aggregate({
        where: { ...where, status: { in: ['APPROVED', 'PARTIALLY_APPROVED', 'SETTLED_PAID', 'SETTLED_COMP_OFF'] } },
        _sum: { approvedOvertimeSeconds: true },
      }),
      prisma.overtimeRecord.count({ where: { ...where, status: 'REJECTED' } }),
    ]);
    return {
      pendingOvertimeCount: pendingCount,
      approvedOvertimeSeconds: approvedAgg._sum.approvedOvertimeSeconds ?? 0,
      rejectedOvertimeCount: rejectedCount,
    };
  }

  public async exportOvertime(
    auth: AdminAuthorizationContext,
    format: 'csv' | 'xlsx',
    branchId: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_PHASE10_REPORT_EXPORT', 'READ');
    const records = await prisma.overtimeRecord.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(scope.isSuperAdmin ? {} : { branchId: { in: scope.branchIds } }),
        ...(branchId ? { branchId } : {}),
      },
      include: { employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } } },
      orderBy: { dutyDate: 'desc' },
    });

    const rows = records.map((r) => ({
      employeeCode: r.employeeProfile.employeeCode,
      employeeName: r.employeeProfile.user.fullName,
      dutyDate: formatDateOnly(r.dutyDate),
      category: r.overtimeCategory,
      observedExtraSeconds: r.observedExtraSeconds,
      eligibleOvertimeSeconds: r.eligibleOvertimeSeconds,
      approvedOvertimeSeconds: r.approvedOvertimeSeconds,
      settlementMethod: r.settlementMethod,
      status: r.status,
      payrollReady: r.payrollReady ? 'YES' : 'NO',
    }));

    const cols: Array<ExportColumn<(typeof rows)[number]>> = [
      { key: 'employeeCode', header: 'Employee Code', width: 16 },
      { key: 'employeeName', header: 'Employee Name', width: 24 },
      { key: 'dutyDate', header: 'Duty Date', width: 14 },
      { key: 'category', header: 'Category', width: 16 },
      { key: 'observedExtraSeconds', header: 'Observed Extra (s)', width: 18 },
      { key: 'eligibleOvertimeSeconds', header: 'Eligible OT (s)', width: 16 },
      { key: 'approvedOvertimeSeconds', header: 'Approved OT (s)', width: 16 },
      { key: 'settlementMethod', header: 'Settlement', width: 18 },
      { key: 'status', header: 'Status', width: 18 },
      { key: 'payrollReady', header: 'Payroll Ready', width: 14 },
    ];

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PHASE10_REPORT_EXPORTED',
      entityType: 'OvertimeReport',
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { format, rowCount: rows.length },
    });

    if (format === 'xlsx') {
      return {
        buffer: await buildXlsxBuffer('Overtime Report', cols, rows),
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileName: `overtime-report-${getTodayIsoDateUtc()}.xlsx`,
      };
    }
    return {
      buffer: buildCsvBuffer(cols, rows),
      contentType: 'text/csv; charset=utf-8',
      fileName: `overtime-report-${getTodayIsoDateUtc()}.csv`,
    };
  }
}

export const overtimeService = new OvertimeService();
