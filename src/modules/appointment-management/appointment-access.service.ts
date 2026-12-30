import type { AppointmentCapability, ReceptionCapability } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { auditService } from '../audit/audit.service.js';
import { doctorAccessService } from '../doctor-management/doctor-access/doctor-access.service.js';
import { receptionAccessService } from '../receptionist-management/reception-access.service.js';
import {
  DEFAULT_APPOINTMENT_TIMEZONE,
  isValidIanaTimezone,
  UUID_REGEX,
} from './appointment.constants.js';

const RECEPTION_CAP_FALLBACK: Partial<Record<AppointmentCapability, ReceptionCapability>> = {
  APPOINTMENT_CREATE: 'RECEPTION_APPOINTMENT_CREATE',
  APPOINTMENT_READ: 'RECEPTION_APPOINTMENT_READ',
  APPOINTMENT_CONFIRM: 'RECEPTION_APPOINTMENT_CONFIRM',
  APPOINTMENT_RESCHEDULE: 'RECEPTION_APPOINTMENT_RESCHEDULE',
  APPOINTMENT_CANCEL: 'RECEPTION_APPOINTMENT_CANCEL',
  APPOINTMENT_CHECKIN: 'RECEPTION_APPOINTMENT_CHECKIN',
  APPOINTMENT_REASSIGN: 'RECEPTION_DOCTOR_REASSIGN',
  APPOINTMENT_TOKEN_GENERATE: 'RECEPTION_TOKEN_GENERATE',
  APPOINTMENT_QUEUE_MANAGE: 'RECEPTION_QUEUE_MANAGE',
  APPOINTMENT_PRIORITY_OVERRIDE: 'RECEPTION_PRIORITY_REQUEST',
  APPOINTMENT_REPORT_READ: 'RECEPTION_REPORT_READ',
  APPOINTMENT_REPORT_EXPORT: 'RECEPTION_REPORT_EXPORT',
};

export class AppointmentAccessService {
  public async getConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    if (!UUID_REGEX.test(organizationId)) return null;
    return db.appointmentConfiguration.findUnique({
      where: { organizationId },
      include: { erpModule: { select: { id: true, moduleName: true } } },
    });
  }

  public async requireConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    const config = await this.getConfiguration(organizationId, db);
    if (!config) {
      throw ApiError.conflict(
        'Appointment Management module is not configured for this organization. Bind an ERP module first.',
        'APPOINTMENT_MODULE_NOT_CONFIGURED',
      );
    }
    return config;
  }

  public async configureModule(
    auth: AdminAuthorizationContext,
    input: {
      erpModuleId: string;
      defaultTimezone?: string;
      appointmentNumberPrefix?: string;
      slotHoldDurationMinutes?: number;
      advanceBookingDays?: number;
      sameDayBookingAllowed?: boolean;
      minBookingNoticeMinutes?: number;
      bookingCutoffMinutes?: number;
      defaultWalkInCapacityPerDay?: number;
      maxDailyAppointmentsPerDoc?: number;
      bufferDurationMinutes?: number;
      maxReschedulesAllowed?: number;
      rescheduleCutoffMinutes?: number;
      earlyArrivalGraceMinutes?: number;
      lateArrivalGraceMinutes?: number;
      autoConfirmAfterFullPayment?: boolean;
      autoConfirmAfterAdvance?: boolean;
      allowPatientOverlap?: boolean;
      tokenSequenceScope?: 'BRANCH_DAILY' | 'DOCTOR_DAILY' | 'DEPARTMENT_DAILY' | 'COUNTER_DAILY';
      queuePolicyMode?: 'FCFS' | 'APPOINTMENT_TIME' | 'PRIORITY_WEIGHTED';
      waitlistOfferExpiryMinutes?: number;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
    if (input.defaultTimezone && !isValidIanaTimezone(input.defaultTimezone)) {
      throw ApiError.validation([{ field: 'defaultTimezone', message: 'Invalid IANA timezone' }]);
    }

    return prisma.$transaction(async (tx) => {
      const erpModule = await tx.erpModule.findFirst({
        where: { id: input.erpModuleId, organizationId: auth.organizationId },
        select: { id: true },
      });
      if (!erpModule) throw ApiError.notFound('ERP module not found', 'ERP_MODULE_NOT_FOUND');

      const existing = await tx.appointmentConfiguration.findUnique({
        where: { organizationId: auth.organizationId },
      });

      const data = {
        erpModuleId: input.erpModuleId,
        ...(input.defaultTimezone !== undefined ? { defaultTimezone: input.defaultTimezone } : {}),
        ...(input.appointmentNumberPrefix !== undefined
          ? { appointmentNumberPrefix: input.appointmentNumberPrefix.trim().toUpperCase() }
          : {}),
        ...(input.slotHoldDurationMinutes !== undefined ? { slotHoldDurationMinutes: input.slotHoldDurationMinutes } : {}),
        ...(input.advanceBookingDays !== undefined ? { advanceBookingDays: input.advanceBookingDays } : {}),
        ...(input.sameDayBookingAllowed !== undefined ? { sameDayBookingAllowed: input.sameDayBookingAllowed } : {}),
        ...(input.minBookingNoticeMinutes !== undefined ? { minBookingNoticeMinutes: input.minBookingNoticeMinutes } : {}),
        ...(input.bookingCutoffMinutes !== undefined ? { bookingCutoffMinutes: input.bookingCutoffMinutes } : {}),
        ...(input.defaultWalkInCapacityPerDay !== undefined ? { defaultWalkInCapacityPerDay: input.defaultWalkInCapacityPerDay } : {}),
        ...(input.maxDailyAppointmentsPerDoc !== undefined ? { maxDailyAppointmentsPerDoc: input.maxDailyAppointmentsPerDoc } : {}),
        ...(input.bufferDurationMinutes !== undefined ? { bufferDurationMinutes: input.bufferDurationMinutes } : {}),
        ...(input.maxReschedulesAllowed !== undefined ? { maxReschedulesAllowed: input.maxReschedulesAllowed } : {}),
        ...(input.rescheduleCutoffMinutes !== undefined ? { rescheduleCutoffMinutes: input.rescheduleCutoffMinutes } : {}),
        ...(input.earlyArrivalGraceMinutes !== undefined ? { earlyArrivalGraceMinutes: input.earlyArrivalGraceMinutes } : {}),
        ...(input.lateArrivalGraceMinutes !== undefined ? { lateArrivalGraceMinutes: input.lateArrivalGraceMinutes } : {}),
        ...(input.autoConfirmAfterFullPayment !== undefined ? { autoConfirmAfterFullPayment: input.autoConfirmAfterFullPayment } : {}),
        ...(input.autoConfirmAfterAdvance !== undefined ? { autoConfirmAfterAdvance: input.autoConfirmAfterAdvance } : {}),
        ...(input.allowPatientOverlap !== undefined ? { allowPatientOverlap: input.allowPatientOverlap } : {}),
        ...(input.tokenSequenceScope !== undefined ? { tokenSequenceScope: input.tokenSequenceScope } : {}),
        ...(input.queuePolicyMode !== undefined ? { queuePolicyMode: input.queuePolicyMode } : {}),
        ...(input.waitlistOfferExpiryMinutes !== undefined ? { waitlistOfferExpiryMinutes: input.waitlistOfferExpiryMinutes } : {}),
      };

      const cfg = existing
        ? await tx.appointmentConfiguration.update({
            where: { id: existing.id },
            data: { ...data, updatedBy: auth.userId },
          })
        : await tx.appointmentConfiguration.create({
            data: {
              organizationId: auth.organizationId,
              defaultTimezone: DEFAULT_APPOINTMENT_TIMEZONE,
              ...data,
              configuredBy: auth.userId,
            },
          });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: existing ? 'APPOINTMENT_CONFIGURATION_UPDATED' : 'APPOINTMENT_CONFIGURATION_CREATED',
          entityType: 'AppointmentConfiguration',
          entityId: cfg.id,
          requestId: meta.requestId,
        },
        tx,
      );
      return cfg;
    });
  }

  public async grantCapability(
    auth: AdminAuthorizationContext,
    input: {
      userId: string;
      branchId?: string | null;
      capability: AppointmentCapability;
      canRead: boolean;
      canWrite: boolean;
      isDeny?: boolean;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
    const grant = await prisma.appointmentPermissionGrant.create({
      data: {
        organizationId: auth.organizationId,
        userId: input.userId,
        branchId: input.branchId ?? null,
        capability: input.capability,
        canRead: input.isDeny ? false : input.canRead,
        canWrite: input.isDeny ? false : input.canWrite,
        isDeny: input.isDeny ?? false,
        grantedBy: auth.userId,
        reason: input.reason ?? null,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'APPOINTMENT_CAPABILITY_GRANTED',
      entityType: 'AppointmentPermissionGrant',
      entityId: grant.id,
      requestId: meta.requestId,
      metadata: { targetUserId: input.userId, capability: input.capability },
    });
    return grant;
  }

  /**
   * Checks explicit AppointmentPermissionGrant first, then mapped Reception capability,
   * and finally Doctor capability for doctor queue/appointment views (default-deny).
   */
  public async assertCapability(
    auth: AdminAuthorizationContext,
    capability: AppointmentCapability,
    action: 'READ' | 'WRITE' = 'READ',
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    if (auth.isSuperAdmin) return;

    const grants = await db.appointmentPermissionGrant.findMany({
      where: {
        organizationId: auth.organizationId,
        userId: auth.userId,
        capability,
        revokedAt: null,
        OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])],
      },
    });
    if (grants.some((g) => g.isDeny)) {
      throw ApiError.forbidden(`Explicitly denied appointment capability: ${capability}`, 'APPOINTMENT_FORBIDDEN');
    }
    if (grants.some((g) => (action === 'WRITE' ? g.canWrite : g.canRead || g.canWrite))) {
      return;
    }

    const mappedReception = RECEPTION_CAP_FALLBACK[capability];
    if (mappedReception) {
      const ok = await receptionAccessService.hasCapability(
        auth.userId,
        auth.organizationId,
        mappedReception,
        action,
        branchId,
        db,
      );
      if (ok) return;
    }

    if (capability === 'APPOINTMENT_READ') {
      const okDoc = await doctorAccessService.hasCapability(auth.userId, 'DOCTOR_APPOINTMENT_VIEW', 'READ', branchId, db);
      if (okDoc) return;
    }
    if (capability === 'APPOINTMENT_QUEUE_MANAGE') {
      const okDoc = await doctorAccessService.hasCapability(auth.userId, 'DOCTOR_QUEUE_MANAGE', action, branchId, db);
      if (okDoc) return;
    }

    throw ApiError.forbidden(
      `Missing required appointment capability: ${capability} (${action})`,
      'APPOINTMENT_FORBIDDEN',
    );
  }
}

export const appointmentAccessService = new AppointmentAccessService();
