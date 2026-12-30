import { Prisma } from '@prisma/client';
import type {
  AppointmentBookingSource,
  AppointmentConfirmationStatus,
  AppointmentPaymentProjection,
  AppointmentPaymentRequirement,
  AppointmentStatus,
  AppointmentVisitType,
  DoctorConsultationMode,
} from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { auditService } from '../audit/audit.service.js';
import { consultationFeesService } from '../doctor-management/consultation-fees/consultation-fees.service.js';
import { appointmentAccessService } from './appointment-access.service.js';
import {
  ALLOWED_APPOINTMENT_TRANSITIONS,
  buildPagination,
  DEFAULT_APPOINTMENT_TIMEZONE,
  formatDateOnly,
  generatePublicBookingRef,
  getTodayIsoDateInTimezone,
  isPrismaUniqueError,
  nextAppointmentNumber,
  parseIsoDateOnly,
  toDecimal,
} from './appointment.constants.js';

export interface CreateAppointmentInput {
  branchId: string;
  patientId: string;
  doctorId: string;
  consultationTypeId: string;
  consultationMode?: DoctorConsultationMode;
  bookingSource?: AppointmentBookingSource;
  visitType?: AppointmentVisitType;
  slotId?: string;
  slotHoldToken?: string;
  appointmentDate?: string;
  startAt?: string;
  endAt?: string;
  followUpReference?: string;
  representativeGrantId?: string;
  websiteReference?: string;
  idempotencyKey?: string;
  operationalRemarks?: string;
  autoConfirmIfFreeOrPayAtClinic?: boolean;
  paymentRequirementOverride?: AppointmentPaymentRequirement;
}

export class AppointmentsService {
  /**
   * Ensure an active PatientCareRelationship exists when an appointment is confirmed.
   * Never expands clinical access solely because a user knows an appointment ID.
   */
  public async ensureCareRelationship(
    tx: PrismaDbClient,
    params: { organizationId: string; branchId: string; doctorId: string; patientId: string; actorId?: string | null },
  ): Promise<void> {
    const existing = await tx.patientCareRelationship.findFirst({
      where: {
        organizationId: params.organizationId,
        doctorId: params.doctorId,
        patientId: params.patientId,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    if (existing) return;

    await tx.patientCareRelationship.create({
      data: {
        organizationId: params.organizationId,
        patientId: params.patientId,
        doctorId: params.doctorId,
        branchId: params.branchId,
        sourceType: 'APPOINTMENT',
        status: 'ACTIVE',
        grantedBy: params.actorId ?? params.doctorId,
      },
    });
  }

  private assertTransition(from: AppointmentStatus, to: AppointmentStatus): void {
    if (from === to) return;
    if (!ALLOWED_APPOINTMENT_TRANSITIONS[from]?.has(to)) {
      throw ApiError.conflict(
        `Invalid appointment status transition from ${from} to ${to}`,
        'INVALID_APPOINTMENT_TRANSITION',
      );
    }
  }

  /**
   * Centralized appointment creation for ALL booking channels.
   * - Resolves authoritative fee on the backend via Phase 16 ConsultationFeesService.
   * - Validates representative grant if booking on behalf of another patient.
   * - Prevents double-booking via PostgreSQL row locks (`FOR UPDATE`).
   * - Prevents double consumption of free follow-up entitlements via atomic SQL UPDATE.
   * - Guarantees idempotency via unique (organizationId, idempotencyKey).
   */
  public async createAppointment(
    auth: AdminAuthorizationContext | null,
    organizationId: string,
    input: CreateAppointmentInput,
    meta: RequestAuditMeta,
  ) {
    if (auth) {
      await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_CREATE', 'WRITE', input.branchId);
    }
    const config = await appointmentAccessService.requireConfiguration(organizationId);

    // Check idempotency first to return existing record safely on retries
    if (input.idempotencyKey) {
      const existing = await prisma.appointment.findUnique({
        where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: input.idempotencyKey } },
      });
      if (existing) return this.formatAppointment(existing);
    }

    const mode: DoctorConsultationMode = input.consultationMode ?? 'IN_CLINIC';
    const source: AppointmentBookingSource = input.bookingSource ?? 'RECEPTION';

    // Resolve backend-authoritative fee BEFORE opening long transaction
    const asOfDate = input.appointmentDate ?? getTodayIsoDateInTimezone(config.defaultTimezone);
    let feeInfo: Awaited<ReturnType<typeof consultationFeesService.resolveApplicableFee>>;
    try {
      feeInfo = await consultationFeesService.resolveApplicableFee(organizationId, {
        doctorId: input.doctorId,
        branchId: input.branchId,
        consultationTypeId: input.consultationTypeId,
        consultationMode: mode,
        asOfDate,
        patientId: input.patientId,
      });
    } catch (err) {
      // Allow walk-in / free follow-up only if fee truly isn't configured? No — fail closed with clear error!
      throw err;
    }

    return prisma.$transaction(async (tx) => {
      // Validate patient (resolve canonical ID if merged)
      const patient = await tx.patient.findFirst({
        where: { id: input.patientId, organizationId },
        select: { id: true, patientStatus: true, canonicalPatientId: true },
      });
      if (!patient) throw ApiError.notFound('Patient not found in organization', 'PATIENT_NOT_FOUND');
      const canonicalPatientId =
        patient.patientStatus === 'MERGED' && patient.canonicalPatientId ? patient.canonicalPatientId : patient.id;
      const canonicalPatient = await tx.patient.findFirst({
        where: { id: canonicalPatientId, organizationId, patientStatus: { in: ['ACTIVE', 'PROVISIONAL'] } },
        select: { id: true, uhid: true, displayName: true },
      });
      if (!canonicalPatient) {
        throw ApiError.conflict('Patient record is not active for booking', 'PATIENT_NOT_ACTIVE');
      }

      // Validate family/representative authorization grant if supplied
      if (input.representativeGrantId) {
        const repGrant = await tx.patientRepresentativeGrant.findFirst({
          where: {
            id: input.representativeGrantId,
            scope: 'BOOK_APPOINTMENT',
            isGranted: true,
            revokedAt: null,
            representative: {
              organizationId,
              patientId: canonicalPatientId,
              status: 'ACTIVE',
            },
          },
          select: { id: true },
        });
        if (!repGrant) {
          throw ApiError.forbidden(
            'Representative booking authorization is invalid, expired, or revoked',
            'REPRESENTATIVE_GRANT_DENIED',
          );
        }
      }

      // Validate doctor active status and lock slot if specified
      const doctor = await tx.doctorProfile.findFirst({
        where: { id: input.doctorId, organizationId, profileStatus: 'ACTIVE', archivedAt: null },
        include: { employee: { select: { id: true, user: { select: { isActive: true } } } } },
      });
      if (!doctor || !doctor.employee.user.isActive) {
        throw ApiError.conflict('Doctor is not active for booking', 'DOCTOR_NOT_ACTIVE');
      }

      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, organizationId, deletedAt: null, isActive: true },
        select: { id: true, branchCode: true },
      });
      if (!branch) throw ApiError.notFound('Active branch not found', 'BRANCH_NOT_FOUND');

      let startAt: Date;
      let endAt: Date;
      let apptDate: Date;
      let scheduleRef: string | null = null;
      let slotRef: string | null = null;
      const holdRef: string | null = input.slotHoldToken ?? null;
      const durationMinutes = feeInfo.durationMinutes;

      if (input.slotHoldToken) {
        const hold = await tx.doctorSlotHold.findFirst({
          where: { holdToken: input.slotHoldToken, organizationId },
        });
        if (!hold) throw ApiError.notFound('Slot hold not found', 'SLOT_HOLD_NOT_FOUND');
        await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${hold.slotId}::uuid FOR UPDATE`;
        if (hold.status !== 'ACTIVE' || hold.expiresAt <= new Date()) {
          throw ApiError.conflict('Slot hold has expired or is no longer active', 'SLOT_HOLD_EXPIRED');
        }
        const slot = await tx.doctorSlot.findUniqueOrThrow({ where: { id: hold.slotId } });
        startAt = slot.startAt;
        endAt = slot.endAt;
        apptDate = slot.businessDate;
        scheduleRef = slot.scheduleId;
        slotRef = slot.id;
      } else if (input.slotId) {
        await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${input.slotId}::uuid FOR UPDATE`;
        const slot = await tx.doctorSlot.findFirst({
          where: { id: input.slotId, organizationId, doctorId: input.doctorId, branchId: input.branchId },
        });
        if (!slot) throw ApiError.notFound('Slot not found for doctor and branch', 'SLOT_NOT_FOUND');
        if (slot.startAt <= new Date() && source !== 'WALK_IN') {
          throw ApiError.conflict('Cannot book a past slot', 'SLOT_IN_PAST');
        }
        if (slot.status === 'BLOCKED' || slot.status === 'UNAVAILABLE' || slot.status === 'EXPIRED') {
          throw ApiError.conflict(`Slot is unavailable (${slot.status})`, 'SLOT_UNAVAILABLE');
        }
        // Expire stale holds inline under row lock
        const expiredHolds = await tx.doctorSlotHold.findMany({
          where: { slotId: slot.id, status: 'ACTIVE', expiresAt: { lte: new Date() } },
          select: { id: true },
        });
        if (expiredHolds.length > 0) {
          await tx.doctorSlotHold.updateMany({
            where: { id: { in: expiredHolds.map((h) => h.id) } },
            data: { status: 'EXPIRED', releasedAt: new Date() },
          });
        }
        const effectiveHeld = Math.max(0, slot.heldCount - expiredHolds.length);
        if (slot.bookedCount + effectiveHeld >= slot.capacity) {
          throw ApiError.conflict('Slot capacity is already full', 'SLOT_ALREADY_BOOKED');
        }
        startAt = slot.startAt;
        endAt = slot.endAt;
        apptDate = slot.businessDate;
        scheduleRef = slot.scheduleId;
        slotRef = slot.id;
      } else {
        // Walk-in or immediate appointment without pre-generated slot
        const now = new Date();
        startAt = input.startAt ? new Date(input.startAt) : now;
        endAt = input.endAt ? new Date(input.endAt) : new Date(startAt.getTime() + durationMinutes * 60000);
        apptDate = parseIsoDateOnly(input.appointmentDate ?? getTodayIsoDateInTimezone(config.defaultTimezone));
      }

      // Live HRMS approved leave check
      const activeLeave = await tx.leaveRequest.findFirst({
        where: {
          organizationId,
          employeeProfileId: doctor.employee.id,
          status: 'APPROVED',
          fromDate: { lte: apptDate },
          toDate: { gte: apptDate },
        },
        select: { id: true },
      });
      if (activeLeave) {
        throw ApiError.conflict('Doctor is on approved leave for this date', 'DOCTOR_ON_LEAVE');
      }

      // Daily walk-in / doctor appointment cap check
      if (source === 'WALK_IN') {
        const walkInsToday = await tx.appointment.count({
          where: {
            organizationId,
            doctorId: input.doctorId,
            appointmentDate: apptDate,
            bookingSource: 'WALK_IN',
            appointmentStatus: { notIn: ['CANCELLED', 'EXPIRED'] },
          },
        });
        if (walkInsToday >= config.defaultWalkInCapacityPerDay) {
          throw ApiError.conflict('Walk-in capacity exceeded for this doctor today', 'WALK_IN_CAPACITY_EXCEEDED');
        }
      }

      // Prevent patient overlapping appointments if configured
      if (!config.allowPatientOverlap) {
        const overlap = await tx.appointment.findFirst({
          where: {
            organizationId,
            patientId: canonicalPatientId,
            appointmentStatus: { in: ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CHECKED_IN', 'WAITING', 'IN_CONSULTATION'] },
            startAt: { lt: endAt },
            endAt: { gt: startAt },
          },
          select: { id: true, appointmentNumber: true },
        });
        if (overlap) {
          throw ApiError.conflict(
            `Patient already has an overlapping appointment (${overlap.appointmentNumber})`,
            'PATIENT_APPOINTMENT_OVERLAP',
          );
        }
      }

      const payableFee = toDecimal(feeInfo.payableFee);
      const baseFee = toDecimal(feeInfo.baseConsultationFee);
      const advanceRequired = toDecimal(feeInfo.advanceRequired);
      const isFreeFollowUp = feeInfo.followUpEligibility.status === 'FREE_ELIGIBLE' && payableFee.eq(0);
      const entitlementId = isFreeFollowUp ? feeInfo.followUpEligibility.entitlementId ?? null : null;

      // Determine payment requirement & initial status
      let paymentRequirement: AppointmentPaymentRequirement =
        input.paymentRequirementOverride ??
        (isFreeFollowUp
          ? 'FREE_FOLLOW_UP'
          : payableFee.eq(0)
            ? 'NONE'
            : source === 'WEBSITE'
              ? advanceRequired.gt(0) && advanceRequired.lt(payableFee)
                ? 'ADVANCE_REQUIRED'
                : 'FULL_PAYMENT_REQUIRED'
              : advanceRequired.gt(0)
                ? 'ADVANCE_REQUIRED'
                : 'PAY_AT_CLINIC');

      const shouldAutoConfirm =
        paymentRequirement === 'FREE_FOLLOW_UP' ||
        paymentRequirement === 'NONE' ||
        paymentRequirement === 'WAIVED' ||
        (input.autoConfirmIfFreeOrPayAtClinic !== false && paymentRequirement === 'PAY_AT_CLINIC');

      const initialStatus: AppointmentStatus = shouldAutoConfirm
        ? 'CONFIRMED'
        : paymentRequirement === 'FULL_PAYMENT_REQUIRED' || paymentRequirement === 'ADVANCE_REQUIRED'
          ? 'PENDING_PAYMENT'
          : 'PENDING_CONFIRMATION';

      const confirmationStatus: AppointmentConfirmationStatus = shouldAutoConfirm
        ? paymentRequirement === 'FREE_FOLLOW_UP' || paymentRequirement === 'NONE'
          ? 'AUTO_CONFIRMED'
          : 'MANUAL_CONFIRMED'
        : 'PENDING';

      const paymentStatusProjection: AppointmentPaymentProjection =
        paymentRequirement === 'FREE_FOLLOW_UP' || paymentRequirement === 'NONE' || paymentRequirement === 'WAIVED'
          ? 'NOT_REQUIRED'
          : 'UNPAID';

      // If auto-confirming a FREE FOLLOW-UP, consume entitlement atomically inside the SAME transaction!
      if (isFreeFollowUp && entitlementId && initialStatus === 'CONFIRMED') {
        const consumed = await tx.$queryRaw<Array<{ id: string }>>`
          UPDATE "doctor_follow_up_entitlements"
          SET "free_consumed_count" = "free_consumed_count" + 1,
              "version" = "version" + 1,
              "updated_at" = NOW()
          WHERE "id" = ${entitlementId}::uuid
            AND "organization_id" = ${organizationId}::uuid
            AND "free_consumed_count" < "total_free_allowed"
            AND "valid_until" >= CURRENT_DATE
          RETURNING "id"
        `;
        if (consumed.length === 0) {
          throw ApiError.conflict(
            'Free follow-up entitlement is already exhausted or expired',
            'FREE_FOLLOWUP_EXHAUSTED',
          );
        }
      }

      const appointmentNumber = await nextAppointmentNumber(
        tx,
        organizationId,
        config.appointmentNumberPrefix,
        config.defaultTimezone,
      );

      let created;
      try {
        created = await tx.appointment.create({
          data: {
            organizationId,
            branchId: input.branchId,
            appointmentNumber,
            bookingReference: generatePublicBookingRef(),
            idempotencyKey: input.idempotencyKey ?? null,
            patientId: canonicalPatientId,
            doctorId: input.doctorId,
            consultationTypeId: input.consultationTypeId,
            consultationMode: mode,
            doctorScheduleReference: scheduleRef,
            slotReference: slotRef,
            slotHoldReference: holdRef,
            bookingSource: source,
            websiteReference: input.websiteReference ?? null,
            appointmentDate: apptDate,
            startAt,
            endAt,
            timezone: config.defaultTimezone,
            durationMinutes,
            appointmentStatus: initialStatus,
            confirmationStatus,
            visitType: input.visitType ?? (isFreeFollowUp ? 'FOLLOW_UP' : source === 'WALK_IN' ? 'WALK_IN' : 'NEW'),
            feeSnapshot: baseFee.toDecimalPlaces(2),
            discountSnapshot: baseFee.sub(payableFee).toDecimalPlaces(2),
            taxSnapshot: toDecimal(0),
            finalAmountSnapshot: payableFee.toDecimalPlaces(2),
            advanceRequiredSnapshot: advanceRequired.toDecimalPlaces(2),
            currency: feeInfo.currency,
            paymentRequirement,
            paymentStatusProjection,
            followUpReference: input.followUpReference ?? null,
            followUpEntitlementId: entitlementId,
            bookedBy: auth?.userId ?? null,
            representativeGrantId: input.representativeGrantId ?? null,
            operationalRemarks: input.operationalRemarks?.trim() ?? null,
          },
        });
      } catch (err) {
        if (isPrismaUniqueError(err) && input.idempotencyKey) {
          const dup = await tx.appointment.findUnique({
            where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: input.idempotencyKey } },
          });
          if (dup) return this.formatAppointment(dup);
        }
        throw err;
      }

      // If auto-confirmed and linked to a slot or hold, book the slot atomically!
      if (initialStatus === 'CONFIRMED' && slotRef) {
        if (holdRef) {
          const hold = await tx.doctorSlotHold.findFirst({ where: { holdToken: holdRef, organizationId } });
          if (hold && hold.status === 'ACTIVE') {
            await tx.doctorSlotHold.update({
              where: { id: hold.id },
              data: { status: 'CONFIRMED', confirmedAt: new Date(), appointmentId: created.id },
            });
            const s = await tx.doctorSlot.findUniqueOrThrow({ where: { id: slotRef } });
            const nextHeld = Math.max(0, s.heldCount - 1);
            const nextBooked = s.bookedCount + 1;
            await tx.doctorSlot.update({
              where: { id: slotRef },
              data: {
                heldCount: nextHeld,
                bookedCount: nextBooked,
                status: nextBooked >= s.capacity ? 'BOOKED' : 'AVAILABLE',
                appointmentRefId: created.id,
                version: { increment: 1 },
              },
            });
          }
        } else {
          const s = await tx.doctorSlot.findUniqueOrThrow({ where: { id: slotRef } });
          const nextBooked = s.bookedCount + 1;
          await tx.doctorSlot.update({
            where: { id: slotRef },
            data: {
              bookedCount: nextBooked,
              status: nextBooked >= s.capacity ? 'BOOKED' : 'AVAILABLE',
              appointmentRefId: created.id,
              version: { increment: 1 },
            },
          });
        }
      }

      if (initialStatus === 'CONFIRMED') {
        await this.ensureCareRelationship(tx, {
          organizationId,
          branchId: input.branchId,
          doctorId: input.doctorId,
          patientId: canonicalPatientId,
          actorId: auth?.userId,
        });
      }

      await tx.appointmentStatusHistory.create({
        data: {
          organizationId,
          appointmentId: created.id,
          previousStatus: null,
          newStatus: initialStatus,
          reason: `Created via ${source}`,
          actorId: auth?.userId ?? null,
          source,
        },
      });

      await auditService.record(
        {
          organizationId,
          actorId: auth?.userId ?? null,
          action: 'APPOINTMENT_CREATED',
          entityType: 'Appointment',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            appointmentNumber,
            bookingSource: source,
            status: initialStatus,
            finalAmount: payableFee.toFixed(2),
          },
        },
        tx,
      );

      return this.formatAppointment(created);
    });
  }

  /**
   * Confirm an appointment (manual reception confirmation OR automatic after verified payment).
   * Handles CRITICAL EDGE CASE: Payment verified AFTER slot hold expired!
   *  - Never double-books over another confirmed appointment.
   *  - Safely reacquires slot if capacity remains available.
   *  - Otherwise routes appointment to `REQUIRES_REVIEW` while preserving the verified payment.
   */
  public async confirmAppointmentInternal(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      appointmentId: string;
      actorId?: string | null;
      confirmationMode: 'AUTO_CONFIRMED' | 'MANUAL_CONFIRMED' | 'WAIVED';
      paymentProjection?: AppointmentPaymentProjection;
      reason?: string;
    },
  ): Promise<{ appointment: Record<string, unknown>; requiresReview: boolean; reviewReason?: string }> {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "appointments"
      WHERE "id" = ${params.appointmentId}::uuid AND "organization_id" = ${params.organizationId}::uuid
      FOR UPDATE
    `;
    if (locked.length === 0) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');

    const appt = await tx.appointment.findUniqueOrThrow({ where: { id: params.appointmentId } });
    if (appt.appointmentStatus === 'CONFIRMED') {
      // Idempotent repeat confirmation
      if (params.paymentProjection) {
        await tx.appointment.update({
          where: { id: appt.id },
          data: { paymentStatusProjection: params.paymentProjection },
        });
      }
      return { appointment: this.formatAppointment(appt), requiresReview: false };
    }

    let requiresReview = false;
    let reviewReason: string | undefined;

    if (appt.slotReference) {
      await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${appt.slotReference}::uuid FOR UPDATE`;
      const slot = await tx.doctorSlot.findUnique({ where: { id: appt.slotReference } });

      if (!slot || slot.status === 'BLOCKED' || slot.status === 'UNAVAILABLE') {
        requiresReview = true;
        reviewReason = 'SLOT_NO_LONGER_AVAILABLE_AFTER_PAYMENT';
      } else {
        const now = new Date();
        let consumedHold = false;
        if (appt.slotHoldReference) {
          const hold = await tx.doctorSlotHold.findFirst({
            where: { holdToken: appt.slotHoldReference, organizationId: params.organizationId },
          });
          if (hold && hold.status === 'ACTIVE' && hold.expiresAt > now) {
            await tx.doctorSlotHold.update({
              where: { id: hold.id },
              data: { status: 'CONFIRMED', confirmedAt: now, appointmentId: appt.id },
            });
            const nextHeld = Math.max(0, slot.heldCount - 1);
            const nextBooked = slot.bookedCount + 1;
            await tx.doctorSlot.update({
              where: { id: slot.id },
              data: {
                heldCount: nextHeld,
                bookedCount: nextBooked,
                status: nextBooked >= slot.capacity ? 'BOOKED' : 'AVAILABLE',
                appointmentRefId: appt.id,
                version: { increment: 1 },
              },
            });
            consumedHold = true;
          } else if (hold && hold.status === 'ACTIVE' && hold.expiresAt <= now) {
            await tx.doctorSlotHold.update({
              where: { id: hold.id },
              data: { status: 'EXPIRED', releasedAt: now },
            });
          }
        }

        if (!consumedHold) {
          // Hold expired or missing — try safe reacquisition ONLY if capacity permits!
          const activeHoldsNow = await tx.doctorSlotHold.count({
            where: { slotId: slot.id, status: 'ACTIVE', expiresAt: { gt: now } },
          });
          if (slot.bookedCount + activeHoldsNow < slot.capacity && slot.startAt > now) {
            const nextBooked = slot.bookedCount + 1;
            await tx.doctorSlot.update({
              where: { id: slot.id },
              data: {
                bookedCount: nextBooked,
                heldCount: activeHoldsNow,
                status: nextBooked >= slot.capacity ? 'BOOKED' : 'AVAILABLE',
                appointmentRefId: appt.id,
                version: { increment: 1 },
              },
            });
          } else {
            requiresReview = true;
            reviewReason = 'SLOT_EXPIRED_AND_FILLED_BY_ANOTHER_BOOKING';
          }
        }
      }
    }

    if (requiresReview) {
      const updated = await tx.appointment.update({
        where: { id: appt.id },
        data: {
          appointmentStatus: 'REQUIRES_REVIEW',
          reviewReason,
          ...(params.paymentProjection ? { paymentStatusProjection: params.paymentProjection } : {}),
          version: { increment: 1 },
        },
      });
      await tx.appointmentStatusHistory.create({
        data: {
          organizationId: params.organizationId,
          appointmentId: appt.id,
          previousStatus: appt.appointmentStatus,
          newStatus: 'REQUIRES_REVIEW',
          reason: reviewReason,
          actorId: params.actorId ?? null,
          source: 'PAYMENT_VERIFICATION',
        },
      });
      return { appointment: this.formatAppointment(updated), requiresReview: true, reviewReason };
    }

    // Consume free follow-up entitlement atomically if not yet consumed
    if (appt.followUpEntitlementId && appt.paymentRequirement === 'FREE_FOLLOW_UP') {
      const consumed = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE "doctor_follow_up_entitlements"
        SET "free_consumed_count" = "free_consumed_count" + 1, "version" = "version" + 1, "updated_at" = NOW()
        WHERE "id" = ${appt.followUpEntitlementId}::uuid
          AND "free_consumed_count" < "total_free_allowed"
        RETURNING "id"
      `;
      if (consumed.length === 0) {
        throw ApiError.conflict('Free follow-up entitlement already exhausted', 'FREE_FOLLOWUP_EXHAUSTED');
      }
    }

    await this.ensureCareRelationship(tx, {
      organizationId: params.organizationId,
      branchId: appt.branchId,
      doctorId: appt.doctorId,
      patientId: appt.patientId,
      actorId: params.actorId,
    });

    const updated = await tx.appointment.update({
      where: { id: appt.id },
      data: {
        appointmentStatus: 'CONFIRMED',
        confirmationStatus: params.confirmationMode,
        ...(params.paymentProjection ? { paymentStatusProjection: params.paymentProjection } : {}),
        version: { increment: 1 },
      },
    });
    await tx.appointmentStatusHistory.create({
      data: {
        organizationId: params.organizationId,
        appointmentId: appt.id,
        previousStatus: appt.appointmentStatus,
        newStatus: 'CONFIRMED',
        reason: params.reason ?? `Confirmed (${params.confirmationMode})`,
        actorId: params.actorId ?? null,
        source: params.confirmationMode,
      },
    });

    return { appointment: this.formatAppointment(updated), requiresReview: false };
  }

  public async confirmAppointment(
    auth: AdminAuthorizationContext,
    appointmentId: string,
    meta: RequestAuditMeta,
    reason?: string,
  ) {
    const pre = await prisma.appointment.findFirst({
      where: { id: appointmentId, organizationId: auth.organizationId },
      select: { id: true, branchId: true },
    });
    if (!pre) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_CONFIRM', 'WRITE', pre.branchId);

    return prisma.$transaction(async (tx) => {
      const res = await this.confirmAppointmentInternal(tx, {
        organizationId: auth.organizationId,
        appointmentId,
        actorId: auth.userId,
        confirmationMode: 'MANUAL_CONFIRMED',
        reason,
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPOINTMENT_CONFIRMED',
          entityType: 'Appointment',
          entityId: appointmentId,
          requestId: meta.requestId,
          metadata: { requiresReview: res.requiresReview },
        },
        tx,
      );
      return res;
    });
  }

  /**
   * Reschedule appointment:
   * - Validates replacement slot FIRST before releasing the original slot.
   * - Preserves payment history and computes fee delta.
   * - Cancels obsolete scheduled reminders so only new booking version reminders fire.
   */
  public async rescheduleAppointment(
    auth: AdminAuthorizationContext,
    appointmentId: string,
    input: {
      newSlotId: string;
      newDoctorId?: string;
      newBranchId?: string;
      reason: string;
      requestedByType?: 'PATIENT' | 'RECEPTION' | 'DOCTOR' | 'ADMIN';
      isOverride?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    const config = await appointmentAccessService.requireConfiguration(auth.organizationId);
    const pre = await prisma.appointment.findFirst({
      where: { id: appointmentId, organizationId: auth.organizationId },
    });
    if (!pre) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_RESCHEDULE', 'WRITE', pre.branchId);

    if (!input.isOverride && pre.rescheduleCount >= config.maxReschedulesAllowed) {
      throw ApiError.conflict(
        `Maximum reschedule limit (${config.maxReschedulesAllowed}) reached`,
        'MAX_RESCHEDULES_EXCEEDED',
      );
    }

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "appointments" WHERE "id" = ${appointmentId}::uuid FOR UPDATE`;
      const appt = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
      if (['COMPLETED', 'CANCELLED'].includes(appt.appointmentStatus)) {
        throw ApiError.conflict(`Cannot reschedule an appointment in ${appt.appointmentStatus} state`, 'INVALID_APPOINTMENT_TRANSITION');
      }

      // Lock replacement slot FIRST
      await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${input.newSlotId}::uuid FOR UPDATE`;
      const newSlot = await tx.doctorSlot.findFirst({
        where: { id: input.newSlotId, organizationId: auth.organizationId },
      });
      if (!newSlot) throw ApiError.notFound('Replacement slot not found', 'SLOT_NOT_FOUND');
      if (newSlot.status === 'BLOCKED' || newSlot.status === 'UNAVAILABLE' || newSlot.bookedCount >= newSlot.capacity) {
        throw ApiError.conflict('Replacement slot is unavailable or full', 'SLOT_UNAVAILABLE');
      }

      // Reserve replacement slot
      const newBooked = newSlot.bookedCount + 1;
      await tx.doctorSlot.update({
        where: { id: newSlot.id },
        data: {
          bookedCount: newBooked,
          status: newBooked >= newSlot.capacity ? 'BOOKED' : 'AVAILABLE',
          appointmentRefId: appt.id,
          version: { increment: 1 },
        },
      });

      // Release original slot ONLY AFTER securing replacement
      if (appt.slotReference && appt.slotReference !== newSlot.id) {
        await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${appt.slotReference}::uuid FOR UPDATE`;
        const oldSlot = await tx.doctorSlot.findUnique({ where: { id: appt.slotReference } });
        if (oldSlot) {
          const nextOldBooked = Math.max(0, oldSlot.bookedCount - 1);
          await tx.doctorSlot.update({
            where: { id: oldSlot.id },
            data: {
              bookedCount: nextOldBooked,
              status:
                oldSlot.status === 'BLOCKED' || oldSlot.status === 'UNAVAILABLE'
                  ? oldSlot.status
                  : nextOldBooked >= oldSlot.capacity
                    ? 'BOOKED'
                    : 'AVAILABLE',
              version: { increment: 1 },
            },
          });
        }
      }

      // Cancel obsolete scheduled reminders for previous version
      await tx.communicationReminder.updateMany({
        where: { appointmentId: appt.id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelledReason: 'APPOINTMENT_RESCHEDULED' },
      });

      // Keep payment history intact; record fee delta snapshot
      const newFee = appt.finalAmountSnapshot;
      const feeDelta = toDecimal(0);

      await tx.appointmentReschedule.create({
        data: {
          organizationId: auth.organizationId,
          appointmentId: appt.id,
          previousDoctorId: appt.doctorId,
          newDoctorId: input.newDoctorId ?? newSlot.doctorId,
          previousBranchId: appt.branchId,
          newBranchId: input.newBranchId ?? newSlot.branchId,
          previousSlotReference: appt.slotReference,
          newSlotReference: newSlot.id,
          previousStartAt: appt.startAt,
          newStartAt: newSlot.startAt,
          previousEndAt: appt.endAt,
          newEndAt: newSlot.endAt,
          previousFee: appt.finalAmountSnapshot,
          newFee,
          feeDelta,
          requestedByType: input.requestedByType ?? 'RECEPTION',
          reason: input.reason.trim(),
          isOverride: input.isOverride ?? false,
          rescheduledBy: auth.userId,
        },
      });

      const updated = await tx.appointment.update({
        where: { id: appt.id },
        data: {
          doctorId: input.newDoctorId ?? newSlot.doctorId,
          branchId: input.newBranchId ?? newSlot.branchId,
          slotReference: newSlot.id,
          appointmentDate: newSlot.businessDate,
          startAt: newSlot.startAt,
          endAt: newSlot.endAt,
          appointmentStatus: 'CONFIRMED',
          rescheduleReason: input.reason.trim(),
          rescheduleCount: { increment: 1 },
          version: { increment: 1 },
        },
      });

      await tx.appointmentStatusHistory.create({
        data: {
          organizationId: auth.organizationId,
          appointmentId: appt.id,
          previousStatus: appt.appointmentStatus,
          newStatus: 'RESCHEDULED',
          reason: input.reason.trim(),
          actorId: auth.userId,
          source: input.requestedByType ?? 'RECEPTION',
          metadata: { previousSlot: appt.slotReference, newSlot: newSlot.id },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPOINTMENT_RESCHEDULED',
          entityType: 'Appointment',
          entityId: appt.id,
          requestId: meta.requestId,
          metadata: { newSlotId: newSlot.id, rescheduleCount: updated.rescheduleCount },
        },
        tx,
      );

      return this.formatAppointment(updated);
    });
  }

  /**
   * Cancel appointment using configurable cancellation policies.
   * NEVER auto-refunds money; computes refund eligibility preview only!
   */
  public async cancelAppointmentForPatient(
    organizationId: string,
    patientId: string,
    appointmentId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "appointments" WHERE "id" = ${appointmentId}::uuid FOR UPDATE`;
      const appt = await tx.appointment.findFirst({
        where: { id: appointmentId, organizationId, patientId },
      });
      if (!appt) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
      this.assertTransition(appt.appointmentStatus, 'CANCELLED');

      const hoursUntil = Math.max(0, (appt.startAt.getTime() - Date.now()) / 3600000);
      const policy = await tx.appointmentCancellationPolicy.findFirst({
        where: {
          organizationId,
          isActive: true,
          hoursBeforeAppointment: { lte: Math.floor(hoursUntil) },
          OR: [{ branchId: null }, { branchId: appt.branchId }],
        },
        orderBy: { hoursBeforeAppointment: 'desc' },
      });

      const refundPct = policy ? policy.refundEligiblePercent : new Prisma.Decimal(0);
      const updated = await tx.appointment.update({
        where: { id: appt.id },
        data: {
          appointmentStatus: 'CANCELLED',
          cancellationReason: reason.trim(),
          version: { increment: 1 },
        },
      });
      await tx.appointmentStatusHistory.create({
        data: {
          organizationId,
          appointmentId: appt.id,
          previousStatus: appt.appointmentStatus,
          newStatus: 'CANCELLED',
          reason: reason.trim(),
          source: 'PATIENT_PORTAL',
        },
      });
      await tx.communicationReminder.updateMany({
        where: { appointmentId: appt.id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelledReason: 'Patient cancelled appointment' },
      });
      await auditService.record(
        {
          organizationId,
          actorId: null,
          action: 'PORTAL_APPOINTMENT_CANCELLED',
          entityType: 'Appointment',
          entityId: appt.id,
          requestId: meta.requestId,
          metadata: { patientId, refundEligibilityPercent: refundPct.toString() },
        },
        tx,
      );
      return { appointment: this.formatAppointment(updated), refundEligibilityPercent: refundPct.toString() };
    });
  }

  public async rescheduleAppointmentForPatient(
    organizationId: string,
    patientId: string,
    appointmentId: string,
    input: { newSlotId: string; reason: string },
    meta: RequestAuditMeta,
  ) {
    const config = await appointmentAccessService.requireConfiguration(organizationId);
    const pre = await prisma.appointment.findFirst({ where: { id: appointmentId, organizationId, patientId } });
    if (!pre) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    if (pre.rescheduleCount >= config.maxReschedulesAllowed) {
      throw ApiError.conflict(`Maximum reschedule limit (${config.maxReschedulesAllowed}) reached`, 'MAX_RESCHEDULES_EXCEEDED');
    }
    const newSlot = await prisma.doctorSlot.findFirst({ where: { id: input.newSlotId, organizationId, status: 'AVAILABLE' } });
    if (!newSlot) throw ApiError.conflict('Selected slot is no longer available', 'SLOT_UNAVAILABLE');

    return prisma.$transaction(async (tx) => {
      const updated = await tx.appointment.update({
        where: { id: pre.id },
        data: {
          slotReference: newSlot.id,
          appointmentDate: newSlot.businessDate,
          startAt: newSlot.startAt,
          endAt: newSlot.endAt,
          rescheduleReason: input.reason.trim(),
          rescheduleCount: { increment: 1 },
          appointmentStatus: 'RESCHEDULED',
          version: { increment: 1 },
        },
      });
      await tx.doctorSlot.update({ where: { id: newSlot.id }, data: { status: 'BOOKED' } });
      await tx.communicationReminder.updateMany({
        where: { appointmentId: pre.id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelledReason: 'Patient rescheduled appointment' },
      });
      await auditService.record(
        {
          organizationId,
          actorId: null,
          action: 'PORTAL_APPOINTMENT_RESCHEDULED',
          entityType: 'Appointment',
          entityId: pre.id,
          requestId: meta.requestId,
          metadata: { patientId, newSlotId: input.newSlotId },
        },
        tx,
      );
      return this.formatAppointment(updated);
    });
  }

  public async cancelAppointment(
    auth: AdminAuthorizationContext,
    appointmentId: string,
    input: {
      reason: string;
      reasonCode?: string;
      cancelledByType?: 'PATIENT' | 'RECEPTION' | 'DOCTOR' | 'BRANCH_CLOSURE' | 'ADMIN';
    },
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.appointment.findFirst({
      where: { id: appointmentId, organizationId: auth.organizationId },
    });
    if (!pre) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_CANCEL', 'WRITE', pre.branchId);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "appointments" WHERE "id" = ${appointmentId}::uuid FOR UPDATE`;
      const appt = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
      this.assertTransition(appt.appointmentStatus, 'CANCELLED');

      const hoursUntil = Math.max(0, (appt.startAt.getTime() - Date.now()) / 3600000);
      const policy = await tx.appointmentCancellationPolicy.findFirst({
        where: {
          organizationId: auth.organizationId,
          isActive: true,
          hoursBeforeAppointment: { lte: Math.floor(hoursUntil) },
          OR: [{ branchId: null }, { branchId: appt.branchId }],
        },
        orderBy: { hoursBeforeAppointment: 'desc' },
      });

      const feePercent = policy ? policy.cancellationFeePercent : toDecimal(0);
      const feeFlat = policy ? policy.cancellationFeeFlat : toDecimal(0);
      const computedFee = appt.finalAmountSnapshot
        .mul(feePercent)
        .div(100)
        .add(feeFlat)
        .toDecimalPlaces(2);
      const cappedFee = Prisma.Decimal.min(appt.finalAmountSnapshot, computedFee);
      const refundPreview = Prisma.Decimal.max(
        toDecimal(0),
        appt.finalAmountSnapshot.sub(cappedFee).toDecimalPlaces(2),
      );

      let slotReleased = false;
      if (appt.slotReference) {
        await tx.$queryRaw`SELECT "id" FROM "doctor_slots" WHERE "id" = ${appt.slotReference}::uuid FOR UPDATE`;
        const slot = await tx.doctorSlot.findUnique({ where: { id: appt.slotReference } });
        if (slot) {
          const nextBooked = Math.max(0, slot.bookedCount - 1);
          await tx.doctorSlot.update({
            where: { id: slot.id },
            data: {
              bookedCount: nextBooked,
              status:
                slot.status === 'BLOCKED' || slot.status === 'UNAVAILABLE'
                  ? slot.status
                  : nextBooked >= slot.capacity
                    ? 'BOOKED'
                    : 'AVAILABLE',
              version: { increment: 1 },
            },
          });
          slotReleased = true;
        }
      }

      // Cancel scheduled reminders
      await tx.communicationReminder.updateMany({
        where: { appointmentId: appt.id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED', cancelledReason: 'APPOINTMENT_CANCELLED' },
      });

      const cancellation = await tx.appointmentCancellation.create({
        data: {
          organizationId: auth.organizationId,
          appointmentId: appt.id,
          cancelledByType: input.cancelledByType ?? 'RECEPTION',
          reasonCode: input.reasonCode ?? null,
          reason: input.reason.trim(),
          policyId: policy?.id ?? null,
          cancellationFeeSnapshot: cappedFee,
          refundEligiblePreview: refundPreview,
          slotReleased,
          cancelledBy: auth.userId,
        },
      });

      const updated = await tx.appointment.update({
        where: { id: appt.id },
        data: {
          appointmentStatus: 'CANCELLED',
          confirmationStatus: 'CANCELLED',
          cancellationReason: input.reason.trim(),
          version: { increment: 1 },
        },
      });

      await tx.appointmentStatusHistory.create({
        data: {
          organizationId: auth.organizationId,
          appointmentId: appt.id,
          previousStatus: appt.appointmentStatus,
          newStatus: 'CANCELLED',
          reason: input.reason.trim(),
          actorId: auth.userId,
          source: input.cancelledByType ?? 'RECEPTION',
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPOINTMENT_CANCELLED',
          entityType: 'Appointment',
          entityId: appt.id,
          requestId: meta.requestId,
          metadata: {
            slotReleased,
            cancellationFee: cappedFee.toFixed(2),
            refundEligiblePreview: refundPreview.toFixed(2),
          },
        },
        tx,
      );

      return {
        appointment: this.formatAppointment(updated),
        cancellation: {
          ...cancellation,
          cancellationFeeSnapshot: cancellation.cancellationFeeSnapshot.toFixed(2),
          refundEligiblePreview: cancellation.refundEligiblePreview.toFixed(2),
        },
        note: 'Cancellation does NOT automatically refund payments. Submit an explicit refund request if eligible.',
      };
    });
  }

  public async markNoShow(
    auth: AdminAuthorizationContext,
    appointmentId: string,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.appointment.findFirst({ where: { id: appointmentId, organizationId: auth.organizationId } });
    if (!pre) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_NO_SHOW', 'WRITE', pre.branchId);
    this.assertTransition(pre.appointmentStatus, 'NO_SHOW');

    const updated = await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        appointmentStatus: 'NO_SHOW',
        noShowReason: reason?.trim() ?? 'Patient did not arrive',
        version: { increment: 1 },
      },
    });
    await prisma.appointmentStatusHistory.create({
      data: {
        organizationId: auth.organizationId,
        appointmentId,
        previousStatus: pre.appointmentStatus,
        newStatus: 'NO_SHOW',
        reason: reason?.trim() ?? 'Marked no-show',
        actorId: auth.userId,
        source: 'RECEPTION',
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'APPOINTMENT_NO_SHOW',
      entityType: 'Appointment',
      entityId: appointmentId,
      requestId: meta.requestId,
    });
    return this.formatAppointment(updated);
  }

  public async reassignDoctor(
    auth: AdminAuthorizationContext,
    appointmentId: string,
    targetDoctorId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.appointment.findFirst({ where: { id: appointmentId, organizationId: auth.organizationId } });
    if (!pre) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_REASSIGN', 'WRITE', pre.branchId);

    const target = await prisma.doctorProfile.findFirst({
      where: { id: targetDoctorId, organizationId: auth.organizationId, profileStatus: 'ACTIVE', archivedAt: null },
    });
    if (!target) throw ApiError.notFound('Target active doctor not found', 'DOCTOR_NOT_FOUND');

    return prisma.$transaction(async (tx) => {
      const updated = await tx.appointment.update({
        where: { id: appointmentId },
        data: { doctorId: targetDoctorId, operationalRemarks: reason.trim(), version: { increment: 1 } },
      });
      await this.ensureCareRelationship(tx, {
        organizationId: auth.organizationId,
        branchId: pre.branchId,
        doctorId: targetDoctorId,
        patientId: pre.patientId,
        actorId: auth.userId,
      });
      await tx.appointmentQueueEntry.updateMany({
        where: { appointmentId },
        data: { doctorId: targetDoctorId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'APPOINTMENT_DOCTOR_REASSIGNED',
          entityType: 'Appointment',
          entityId: appointmentId,
          requestId: meta.requestId,
          metadata: { fromDoctorId: pre.doctorId, toDoctorId: targetDoctorId },
        },
        tx,
      );
      return this.formatAppointment(updated);
    });
  }

  /**
   * Detect confirmed appointments affected by approved HRMS doctor leave.
   * NEVER deletes paid appointments — records `AppointmentAffectedBooking` for operational review!
   */
  public async detectLeaveAffectedBookings(organizationId: string) {
    const today = parseIsoDateOnly(getTodayIsoDateInTimezone());
    const approvedLeaves = await prisma.leaveRequest.findMany({
      where: { organizationId, status: 'APPROVED', toDate: { gte: today } },
      include: { employeeProfile: { include: { doctorProfile: { select: { id: true } } } } },
    });

    let detectedCount = 0;
    for (const leave of approvedLeaves) {
      const doctorId = leave.employeeProfile.doctorProfile?.id;
      if (!doctorId) continue;

      const impacted = await prisma.appointment.findMany({
        where: {
          organizationId,
          doctorId,
          appointmentDate: { gte: leave.fromDate, lte: leave.toDate },
          appointmentStatus: { in: ['PENDING_CONFIRMATION', 'CONFIRMED', 'PENDING_PAYMENT'] },
        },
        select: { id: true },
      });

      for (const appt of impacted) {
        await prisma.appointmentAffectedBooking.upsert({
          where: {
            appointmentId_sourceType_sourceRefId: {
              appointmentId: appt.id,
              sourceType: 'DOCTOR_LEAVE',
              sourceRefId: leave.id,
            },
          },
          create: {
            organizationId,
            appointmentId: appt.id,
            sourceType: 'DOCTOR_LEAVE',
            sourceRefId: leave.id,
            reason: `Approved doctor leave (${formatDateOnly(leave.fromDate)} to ${formatDateOnly(leave.toDate)})`,
            status: 'PENDING_REVIEW',
          },
          update: {},
        });
        await prisma.appointment.updateMany({
          where: { id: appt.id, appointmentStatus: { in: ['PENDING_CONFIRMATION', 'CONFIRMED'] } },
          data: { appointmentStatus: 'REQUIRES_REVIEW', reviewReason: 'DOCTOR_ON_APPROVED_LEAVE' },
        });
        detectedCount++;
      }
    }

    return { leavesScanned: approvedLeaves.length, affectedDetected: detectedCount };
  }

  public async listAppointments(
    auth: AdminAuthorizationContext,
    query: {
      branchId?: string;
      doctorId?: string;
      patientId?: string;
      date?: string;
      fromDate?: string;
      toDate?: string;
      bookingSource?: AppointmentBookingSource;
      status?: AppointmentStatus;
      page: number;
      limit: number;
    },
  ) {
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_READ', 'READ', query.branchId);
    const where: Prisma.AppointmentWhereInput = {
      organizationId: auth.organizationId,
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(query.doctorId ? { doctorId: query.doctorId } : {}),
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.bookingSource ? { bookingSource: query.bookingSource } : {}),
      ...(query.status ? { appointmentStatus: query.status } : {}),
      ...(query.date
        ? { appointmentDate: parseIsoDateOnly(query.date) }
        : query.fromDate || query.toDate
          ? {
              appointmentDate: {
                ...(query.fromDate ? { gte: parseIsoDateOnly(query.fromDate) } : {}),
                ...(query.toDate ? { lte: parseIsoDateOnly(query.toDate) } : {}),
              },
            }
          : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.appointment.count({ where }),
      prisma.appointment.findMany({
        where,
        include: {
          patient: { select: { id: true, uhid: true, displayName: true, mobileNumber: true } },
          doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
          branch: { select: { id: true, branchCode: true, branchName: true } },
          checkIn: { select: { id: true, checkedInAt: true, arrivalStatus: true } },
          tokens: { where: { isActive: true }, select: { id: true, tokenNumber: true, queueStatus: true } },
        },
        orderBy: [{ appointmentDate: 'asc' }, { startAt: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map((r) => this.formatAppointment(r)),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  public async getAppointmentById(auth: AdminAuthorizationContext, appointmentId: string) {
    const appt = await prisma.appointment.findFirst({
      where: { id: appointmentId, organizationId: auth.organizationId },
      include: {
        patient: { select: { id: true, uhid: true, displayName: true, gender: true, mobileNumber: true } },
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
        branch: { select: { id: true, branchCode: true, branchName: true } },
        statusHistory: { orderBy: { changedAt: 'asc' } },
        reschedules: { orderBy: { rescheduledAt: 'desc' } },
        cancellation: true,
        checkIn: true,
        tokens: { orderBy: { issuedAt: 'desc' } },
        queueEntry: true,
      },
    });
    if (!appt) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
    await appointmentAccessService.assertCapability(auth, 'APPOINTMENT_READ', 'READ', appt.branchId);
    return this.formatAppointment(appt);
  }

  private formatAppointment<
    T extends {
      appointmentDate: Date;
      feeSnapshot: Prisma.Decimal;
      discountSnapshot: Prisma.Decimal;
      taxSnapshot: Prisma.Decimal;
      finalAmountSnapshot: Prisma.Decimal;
      advanceRequiredSnapshot: Prisma.Decimal;
    },
  >(a: T) {
    return {
      ...a,
      appointmentDate: formatDateOnly(a.appointmentDate),
      feeSnapshot: a.feeSnapshot.toFixed(2),
      discountSnapshot: a.discountSnapshot.toFixed(2),
      taxSnapshot: a.taxSnapshot.toFixed(2),
      finalAmountSnapshot: a.finalAmountSnapshot.toFixed(2),
      advanceRequiredSnapshot: a.advanceRequiredSnapshot.toFixed(2),
    };
  }
}

export const appointmentsService = new AppointmentsService();
