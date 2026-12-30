import crypto from 'node:crypto';
import type { DoctorAdvancePaymentType, DoctorConsultationMode } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import {
  formatDateOnly,
  getTodayIsoDateInTimezone,
  parseIsoDateOnly,
  toDecimal,
} from '../doctor.constants.js';

export interface CreateFeeInput {
  doctorId: string;
  branchId: string;
  consultationTypeId: string;
  consultationMode: DoctorConsultationMode;
  consultationFee: string | number;
  currency?: string;
  durationMinutes?: number;
  bufferBeforeMinutes?: number;
  bufferAfterMinutes?: number;
  advancePaymentType?: DoctorAdvancePaymentType;
  advancePaymentAmount?: string | number;
  followUpValidityDays?: number;
  freeFollowUpCount?: number;
  discountedFollowUpFee?: string | number;
  effectiveFrom: string;
  effectiveTo?: string;
}

export class ConsultationFeesService {
  public async createFee(
    auth: AdminAuthorizationContext,
    input: CreateFeeInput,
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_FEE_MANAGE', 'WRITE', input.branchId);

    const fee = toDecimal(input.consultationFee);
    if (fee.lt(0)) {
      throw ApiError.validation([{ field: 'consultationFee', message: 'Consultation fee must be non-negative' }]);
    }
    const advType = input.advancePaymentType ?? 'NO_ADVANCE';
    const advAmount = toDecimal(input.advancePaymentAmount ?? 0);
    if (advType === 'PERCENTAGE_ADVANCE' && (advAmount.lt(0) || advAmount.gt(100))) {
      throw ApiError.validation([
        { field: 'advancePaymentAmount', message: 'Percentage advance must be between 0 and 100' },
      ]);
    }
    if (advType === 'FIXED_ADVANCE' && advAmount.gt(fee)) {
      throw ApiError.validation([
        { field: 'advancePaymentAmount', message: 'Fixed advance cannot exceed consultation fee' },
      ]);
    }
    if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
      throw ApiError.validation([
        { field: 'effectiveTo', message: 'Effective end date cannot precede effective start date' },
      ]);
    }

    return prisma.$transaction(async (tx) => {
      const [doctor, branch, ctype] = await Promise.all([
        tx.doctorProfile.findFirst({ where: { id: input.doctorId, organizationId: auth.organizationId }, select: { id: true } }),
        tx.branch.findFirst({ where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null }, select: { id: true } }),
        tx.consultationType.findFirst({ where: { id: input.consultationTypeId, organizationId: auth.organizationId, archivedAt: null }, select: { id: true, defaultDurationMinutes: true } }),
      ]);
      if (!doctor) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');
      if (!branch) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
      if (!ctype) throw ApiError.notFound('Consultation type not found', 'CONSULTATION_TYPE_NOT_FOUND');

      const start = parseIsoDateOnly(input.effectiveFrom);
      const end = input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null;

      // Prevent overlapping active fee versions for exact (doctor, branch, type, mode)
      const activeFees = await tx.doctorConsultationFee.findMany({
        where: {
          organizationId: auth.organizationId,
          doctorId: input.doctorId,
          branchId: input.branchId,
          consultationTypeId: input.consultationTypeId,
          consultationMode: input.consultationMode,
          status: 'ACTIVE',
        },
      });
      for (const f of activeFees) {
        const fStart = f.effectiveFrom.getTime();
        const fEnd = f.effectiveTo ? f.effectiveTo.getTime() : Number.POSITIVE_INFINITY;
        const nStart = start.getTime();
        const nEnd = end ? end.getTime() : Number.POSITIVE_INFINITY;
        if (nStart <= fEnd && fStart <= nEnd) {
          throw ApiError.conflict(
            'An active fee version already overlaps with the specified effective date range. Use the new-version endpoint to supersede it safely.',
            'FEE_VERSION_OVERLAP',
          );
        }
      }

      const created = await tx.doctorConsultationFee.create({
        data: {
          organizationId: auth.organizationId,
          feeGroupId: crypto.randomUUID(),
          doctorId: input.doctorId,
          branchId: input.branchId,
          consultationTypeId: input.consultationTypeId,
          consultationMode: input.consultationMode,
          consultationFee: fee.toDecimalPlaces(2),
          currency: (input.currency ?? 'INR').toUpperCase(),
          durationMinutes: input.durationMinutes ?? ctype.defaultDurationMinutes,
          bufferBeforeMinutes: input.bufferBeforeMinutes ?? 0,
          bufferAfterMinutes: input.bufferAfterMinutes ?? 0,
          advancePaymentType: advType,
          advancePaymentAmount: advType === 'NO_ADVANCE' ? new Prisma.Decimal(0) : advAmount.toDecimalPlaces(2),
          followUpValidityDays: input.followUpValidityDays ?? 0,
          freeFollowUpCount: input.freeFollowUpCount ?? 0,
          discountedFollowUpFee:
            input.discountedFollowUpFee !== undefined
              ? toDecimal(input.discountedFollowUpFee).toDecimalPlaces(2)
              : null,
          effectiveFrom: start,
          effectiveTo: end,
          status: 'ACTIVE',
          version: 1,
          createdBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_CONSULTATION_FEE_CREATED',
          entityType: 'DoctorConsultationFee',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            doctorId: input.doctorId,
            branchId: input.branchId,
            consultationFee: created.consultationFee.toFixed(2),
            currency: created.currency,
          },
        },
        tx,
      );

      return this.formatFee(created);
    });
  }

  public async createNewFeeVersion(
    auth: AdminAuthorizationContext,
    existingFeeId: string,
    input: {
      consultationFee: string | number;
      advancePaymentType?: DoctorAdvancePaymentType;
      advancePaymentAmount?: string | number;
      followUpValidityDays?: number;
      freeFollowUpCount?: number;
      discountedFollowUpFee?: string | number | null;
      durationMinutes?: number;
      effectiveFrom: string;
    },
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const prev = await tx.doctorConsultationFee.findFirst({
        where: { id: existingFeeId, organizationId: auth.organizationId, status: 'ACTIVE' },
      });
      if (!prev) throw ApiError.notFound('Active consultation fee not found', 'FEE_NOT_FOUND');

      await doctorAccessService.assertCapability(auth, 'DOCTOR_FEE_MANAGE', 'WRITE', prev.branchId, tx);

      const newStart = parseIsoDateOnly(input.effectiveFrom);
      const prevStart = prev.effectiveFrom;
      if (newStart <= prevStart) {
        throw ApiError.validation([
          { field: 'effectiveFrom', message: 'New version effectiveFrom must be after current version effectiveFrom' },
        ]);
      }

      // Close previous version on day before new version starts (preserves historical pricing)
      const dayBefore = new Date(newStart.getTime() - 24 * 60 * 60 * 1000);
      await tx.doctorConsultationFee.update({
        where: { id: prev.id },
        data: { effectiveTo: dayBefore },
      });

      const nextFee = toDecimal(input.consultationFee).toDecimalPlaces(2);
      if (nextFee.lt(0)) {
        throw ApiError.validation([{ field: 'consultationFee', message: 'Fee must be non-negative' }]);
      }

      const advType = input.advancePaymentType ?? prev.advancePaymentType;
      const advAmt =
        input.advancePaymentAmount !== undefined
          ? toDecimal(input.advancePaymentAmount).toDecimalPlaces(2)
          : prev.advancePaymentAmount;

      const created = await tx.doctorConsultationFee.create({
        data: {
          organizationId: prev.organizationId,
          feeGroupId: prev.feeGroupId,
          doctorId: prev.doctorId,
          branchId: prev.branchId,
          consultationTypeId: prev.consultationTypeId,
          consultationMode: prev.consultationMode,
          consultationFee: nextFee,
          currency: prev.currency,
          durationMinutes: input.durationMinutes ?? prev.durationMinutes,
          bufferBeforeMinutes: prev.bufferBeforeMinutes,
          bufferAfterMinutes: prev.bufferAfterMinutes,
          advancePaymentType: advType,
          advancePaymentAmount: advType === 'NO_ADVANCE' ? new Prisma.Decimal(0) : advAmt,
          followUpValidityDays: input.followUpValidityDays ?? prev.followUpValidityDays,
          freeFollowUpCount: input.freeFollowUpCount ?? prev.freeFollowUpCount,
          discountedFollowUpFee:
            input.discountedFollowUpFee === null
              ? null
              : input.discountedFollowUpFee !== undefined
                ? toDecimal(input.discountedFollowUpFee).toDecimalPlaces(2)
                : prev.discountedFollowUpFee,
          effectiveFrom: newStart,
          effectiveTo: null,
          status: 'ACTIVE',
          version: prev.version + 1,
          createdBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_CONSULTATION_FEE_VERSIONED',
          entityType: 'DoctorConsultationFee',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { previousFeeId: prev.id, newVersion: created.version, fee: nextFee.toFixed(2) },
        },
        tx,
      );

      return this.formatFee(created);
    });
  }

  public async listFees(
    auth: AdminAuthorizationContext,
    filters: { doctorId?: string; branchId?: string; consultationTypeId?: string; includeHistory?: boolean },
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ', filters.branchId);
    const rows = await prisma.doctorConsultationFee.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
        ...(filters.consultationTypeId ? { consultationTypeId: filters.consultationTypeId } : {}),
        ...(filters.includeHistory ? {} : { status: 'ACTIVE' }),
      },
      include: {
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
        branch: { select: { id: true, branchCode: true, branchName: true } },
        consultationType: { select: { id: true, consultationTypeCode: true, name: true } },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    });
    return rows.map((r) => ({ ...this.formatFee(r), doctor: r.doctor, branch: r.branch, consultationType: r.consultationType }));
  }

  /**
   * Precise decimal fee resolution + advance calculation + follow-up eligibility preview.
   */
  public async resolveApplicableFee(
    organizationId: string,
    params: {
      doctorId: string;
      branchId: string;
      consultationTypeId: string;
      consultationMode: DoctorConsultationMode;
      asOfDate?: string;
      patientId?: string;
    },
  ) {
    const asOfIso = params.asOfDate ?? getTodayIsoDateInTimezone();
    const asOf = parseIsoDateOnly(asOfIso);

    const feeRow = await prisma.doctorConsultationFee.findFirst({
      where: {
        organizationId,
        doctorId: params.doctorId,
        branchId: params.branchId,
        consultationTypeId: params.consultationTypeId,
        consultationMode: params.consultationMode,
        status: 'ACTIVE',
        effectiveFrom: { lte: asOf },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
      },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    });

    if (!feeRow) {
      throw ApiError.notFound(
        'No active consultation fee configured for the specified doctor, branch, type, mode, and date',
        'FEE_NOT_CONFIGURED',
      );
    }

    let finalPayable = feeRow.consultationFee;
    let followUpEligibility: {
      status: 'FREE_ELIGIBLE' | 'DISCOUNTED_ELIGIBLE' | 'STANDARD';
      entitlementId?: string;
      remainingFreeCount?: number;
      validUntil?: string;
    } = { status: 'STANDARD' };

    if (params.patientId) {
      const entitlement = await prisma.doctorFollowUpEntitlement.findFirst({
        where: {
          organizationId,
          doctorId: params.doctorId,
          patientId: params.patientId,
          validUntil: { gte: asOf },
        },
        orderBy: { validUntil: 'desc' },
      });
      if (entitlement) {
        const remaining = entitlement.totalFreeAllowed - entitlement.freeConsumedCount;
        if (remaining > 0) {
          finalPayable = new Prisma.Decimal(0);
          followUpEligibility = {
            status: 'FREE_ELIGIBLE',
            entitlementId: entitlement.id,
            remainingFreeCount: remaining,
            validUntil: formatDateOnly(entitlement.validUntil),
          };
        } else if (entitlement.discountedFee !== null && entitlement.discountedFee.lt(finalPayable)) {
          finalPayable = entitlement.discountedFee;
          followUpEligibility = {
            status: 'DISCOUNTED_ELIGIBLE',
            entitlementId: entitlement.id,
            remainingFreeCount: 0,
            validUntil: formatDateOnly(entitlement.validUntil),
          };
        }
      }
    }

    let advanceRequired = new Prisma.Decimal(0);
    if (finalPayable.gt(0)) {
      switch (feeRow.advancePaymentType) {
        case 'FULL_PAYMENT':
          advanceRequired = finalPayable;
          break;
        case 'FIXED_ADVANCE':
          advanceRequired = Prisma.Decimal.min(finalPayable, feeRow.advancePaymentAmount);
          break;
        case 'PERCENTAGE_ADVANCE':
          advanceRequired = finalPayable
            .mul(feeRow.advancePaymentAmount)
            .div(100)
            .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
          break;
        default:
          advanceRequired = new Prisma.Decimal(0);
      }
    }

    return {
      feeId: feeRow.id,
      version: feeRow.version,
      currency: feeRow.currency,
      baseConsultationFee: feeRow.consultationFee.toFixed(2),
      payableFee: finalPayable.toFixed(2),
      advancePaymentType: feeRow.advancePaymentType,
      advanceRequired: advanceRequired.toFixed(2),
      durationMinutes: feeRow.durationMinutes,
      bufferBeforeMinutes: feeRow.bufferBeforeMinutes,
      bufferAfterMinutes: feeRow.bufferAfterMinutes,
      followUpValidityDays: feeRow.followUpValidityDays,
      freeFollowUpCount: feeRow.freeFollowUpCount,
      discountedFollowUpFee: feeRow.discountedFollowUpFee?.toFixed(2) ?? null,
      followUpEligibility,
      resolvedAsOf: asOfIso,
      effectiveFrom: formatDateOnly(feeRow.effectiveFrom),
      effectiveTo: feeRow.effectiveTo ? formatDateOnly(feeRow.effectiveTo) : null,
    };
  }

  /**
   * Concurrency-safe atomic consumption of a single free follow-up entitlement.
   * Uses conditional SQL UPDATE so simultaneous requests can NEVER double-consume!
   */
  public async consumeFreeFollowUpEntitlement(
    organizationId: string,
    entitlementId: string,
  ): Promise<{ consumed: boolean; remaining: number }> {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.$queryRaw<Array<{ total_free_allowed: number; free_consumed_count: number }>>`
        UPDATE "doctor_follow_up_entitlements"
        SET "free_consumed_count" = "free_consumed_count" + 1,
            "version" = "version" + 1,
            "updated_at" = NOW()
        WHERE "id" = ${entitlementId}::uuid
          AND "organization_id" = ${organizationId}::uuid
          AND "free_consumed_count" < "total_free_allowed"
          AND "valid_until" >= CURRENT_DATE
        RETURNING "total_free_allowed", "free_consumed_count"
      `;
      if (updated.length === 0) {
        throw ApiError.conflict(
          'Free follow-up entitlement is already exhausted, expired, or unavailable.',
          'FREE_FOLLOWUP_EXHAUSTED',
        );
      }
      const row = updated[0]!;
      return { consumed: true, remaining: row.total_free_allowed - row.free_consumed_count };
    });
  }

  private formatFee(f: {
    id: string;
    feeGroupId: string;
    doctorId: string;
    branchId: string;
    consultationTypeId: string;
    consultationMode: DoctorConsultationMode;
    consultationFee: Prisma.Decimal;
    currency: string;
    durationMinutes: number;
    bufferBeforeMinutes: number;
    bufferAfterMinutes: number;
    advancePaymentType: DoctorAdvancePaymentType;
    advancePaymentAmount: Prisma.Decimal;
    followUpValidityDays: number;
    freeFollowUpCount: number;
    discountedFollowUpFee: Prisma.Decimal | null;
    effectiveFrom: Date;
    effectiveTo: Date | null;
    status: string;
    version: number;
  }) {
    return {
      ...f,
      consultationFee: f.consultationFee.toFixed(2),
      advancePaymentAmount: f.advancePaymentAmount.toFixed(2),
      discountedFollowUpFee: f.discountedFollowUpFee?.toFixed(2) ?? null,
      effectiveFrom: formatDateOnly(f.effectiveFrom),
      effectiveTo: f.effectiveTo ? formatDateOnly(f.effectiveTo) : null,
    };
  }
}

export const consultationFeesService = new ConsultationFeesService();
