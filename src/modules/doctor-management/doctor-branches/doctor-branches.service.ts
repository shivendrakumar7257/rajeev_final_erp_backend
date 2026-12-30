import type { DoctorBranchAssignmentType, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { formatDateOnly, parseIsoDateOnly } from '../doctor.constants.js';
import { doctorIntegrations } from '../integrations/doctor-integrations.registry.js';

export class DoctorBranchesService {
  public async assignBranch(
    auth: AdminAuthorizationContext,
    doctorId: string,
    input: {
      branchId: string;
      assignmentType?: DoctorBranchAssignmentType;
      isPrimaryBranch?: boolean;
      cabinNumber?: string;
      roomNumber?: string;
      consultationLocation?: string;
      assignmentStartDate: string;
      assignmentEndDate?: string;
      onlineBookingEnabled?: boolean;
      walkInBookingEnabled?: boolean;
      consultationEnabled?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_BRANCH_ASSIGN', 'WRITE', input.branchId);

    if (input.assignmentEndDate && input.assignmentEndDate < input.assignmentStartDate) {
      throw ApiError.validation([
        { field: 'assignmentEndDate', message: 'End date cannot precede start date' },
      ]);
    }

    return prisma.$transaction(async (tx) => {
      const doctor = await tx.doctorProfile.findFirst({
        where: { id: doctorId, organizationId: auth.organizationId, archivedAt: null },
        select: { id: true, primaryBranchId: true },
      });
      if (!doctor) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, organizationId: auth.organizationId, isActive: true, deletedAt: null },
        select: { id: true, branchCode: true, branchName: true },
      });
      if (!branch) throw ApiError.notFound('Active branch not found in organization', 'BRANCH_NOT_FOUND');

      const start = parseIsoDateOnly(input.assignmentStartDate);
      const end = input.assignmentEndDate ? parseIsoDateOnly(input.assignmentEndDate) : null;

      // Prevent duplicate overlapping active assignments for the same doctor & branch
      const existingActive = await tx.doctorBranchAssignment.findMany({
        where: {
          organizationId: auth.organizationId,
          doctorId,
          branchId: input.branchId,
          status: 'ACTIVE',
        },
      });
      for (const a of existingActive) {
        const aStart = a.assignmentStartDate.getTime();
        const aEnd = a.assignmentEndDate ? a.assignmentEndDate.getTime() : Number.POSITIVE_INFINITY;
        const nStart = start.getTime();
        const nEnd = end ? end.getTime() : Number.POSITIVE_INFINITY;
        if (nStart <= aEnd && aStart <= nEnd) {
          throw ApiError.conflict(
            'Overlapping active branch assignment already exists for this doctor and branch',
            'BRANCH_ASSIGNMENT_OVERLAP',
          );
        }
      }

      if (input.isPrimaryBranch) {
        await tx.doctorBranchAssignment.updateMany({
          where: { doctorId, isPrimaryBranch: true, status: 'ACTIVE' },
          data: { isPrimaryBranch: false, updatedBy: auth.userId },
        });
      }

      const created = await tx.doctorBranchAssignment.create({
        data: {
          organizationId: auth.organizationId,
          doctorId,
          branchId: input.branchId,
          assignmentType: input.assignmentType ?? 'REGULAR',
          isPrimaryBranch: input.isPrimaryBranch ?? false,
          cabinNumber: input.cabinNumber?.trim() ?? null,
          roomNumber: input.roomNumber?.trim() ?? null,
          consultationLocation: input.consultationLocation?.trim() ?? null,
          assignmentStartDate: start,
          assignmentEndDate: end,
          onlineBookingEnabled: input.onlineBookingEnabled ?? true,
          walkInBookingEnabled: input.walkInBookingEnabled ?? true,
          consultationEnabled: input.consultationEnabled ?? true,
          status: 'ACTIVE',
          assignedBy: auth.userId,
        },
        include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
      });

      if (input.isPrimaryBranch || !doctor.primaryBranchId) {
        await tx.doctorProfile.update({
          where: { id: doctorId },
          data: { primaryBranchId: input.branchId, updatedBy: auth.userId },
        });
      }

      await tx.doctorBranchAssignmentHistory.create({
        data: {
          organizationId: auth.organizationId,
          assignmentId: created.id,
          action: 'ASSIGNED',
          snapshot: {
            branchId: input.branchId,
            assignmentType: created.assignmentType,
            isPrimaryBranch: created.isPrimaryBranch,
            startDate: input.assignmentStartDate,
            endDate: input.assignmentEndDate ?? null,
          } as Prisma.InputJsonValue,
          changedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_BRANCH_ASSIGNED',
          entityType: 'DoctorBranchAssignment',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { doctorId, branchId: input.branchId, isPrimaryBranch: created.isPrimaryBranch },
        },
        tx,
      );

      return {
        ...created,
        assignmentStartDate: formatDateOnly(created.assignmentStartDate),
        assignmentEndDate: created.assignmentEndDate ? formatDateOnly(created.assignmentEndDate) : null,
      };
    });
  }

  public async listAssignments(auth: AdminAuthorizationContext, doctorId: string) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!doctor) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

    const rows = await prisma.doctorBranchAssignment.findMany({
      where: { doctorId, organizationId: auth.organizationId },
      include: {
        branch: { select: { id: true, branchCode: true, branchName: true, isActive: true } },
        history: { orderBy: { changedAt: 'desc' }, take: 20 },
      },
      orderBy: [{ status: 'asc' }, { isPrimaryBranch: 'desc' }, { assignmentStartDate: 'desc' }],
    });
    return rows.map((r) => ({
      ...r,
      assignmentStartDate: formatDateOnly(r.assignmentStartDate),
      assignmentEndDate: r.assignmentEndDate ? formatDateOnly(r.assignmentEndDate) : null,
    }));
  }

  public async updateAssignment(
    auth: AdminAuthorizationContext,
    doctorId: string,
    assignmentId: string,
    input: {
      assignmentType?: DoctorBranchAssignmentType;
      isPrimaryBranch?: boolean;
      cabinNumber?: string;
      roomNumber?: string;
      consultationLocation?: string;
      assignmentEndDate?: string | null;
      onlineBookingEnabled?: boolean;
      walkInBookingEnabled?: boolean;
      consultationEnabled?: boolean;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.doctorBranchAssignment.findFirst({
      where: { id: assignmentId, doctorId, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Branch assignment not found', 'ASSIGNMENT_NOT_FOUND');
    await doctorAccessService.assertCapability(auth, 'DOCTOR_BRANCH_ASSIGN', 'WRITE', existing.branchId);

    return prisma.$transaction(async (tx) => {
      if (input.isPrimaryBranch && existing.status === 'ACTIVE') {
        await tx.doctorBranchAssignment.updateMany({
          where: { doctorId, isPrimaryBranch: true, status: 'ACTIVE', id: { not: assignmentId } },
          data: { isPrimaryBranch: false, updatedBy: auth.userId },
        });
        await tx.doctorProfile.update({
          where: { id: doctorId },
          data: { primaryBranchId: existing.branchId, updatedBy: auth.userId },
        });
      }

      const updated = await tx.doctorBranchAssignment.update({
        where: { id: assignmentId },
        data: {
          ...(input.assignmentType !== undefined ? { assignmentType: input.assignmentType } : {}),
          ...(input.isPrimaryBranch !== undefined ? { isPrimaryBranch: input.isPrimaryBranch } : {}),
          ...(input.cabinNumber !== undefined ? { cabinNumber: input.cabinNumber.trim() } : {}),
          ...(input.roomNumber !== undefined ? { roomNumber: input.roomNumber.trim() } : {}),
          ...(input.consultationLocation !== undefined
            ? { consultationLocation: input.consultationLocation.trim() }
            : {}),
          ...(input.assignmentEndDate !== undefined
            ? {
                assignmentEndDate: input.assignmentEndDate
                  ? parseIsoDateOnly(input.assignmentEndDate)
                  : null,
              }
            : {}),
          ...(input.onlineBookingEnabled !== undefined ? { onlineBookingEnabled: input.onlineBookingEnabled } : {}),
          ...(input.walkInBookingEnabled !== undefined ? { walkInBookingEnabled: input.walkInBookingEnabled } : {}),
          ...(input.consultationEnabled !== undefined ? { consultationEnabled: input.consultationEnabled } : {}),
          updatedBy: auth.userId,
        },
      });

      await tx.doctorBranchAssignmentHistory.create({
        data: {
          organizationId: auth.organizationId,
          assignmentId,
          action: input.isPrimaryBranch ? 'PRIMARY_CHANGED' : 'UPDATED',
          snapshot: input as unknown as Prisma.InputJsonValue,
          reason: input.reason ?? null,
          changedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: input.isPrimaryBranch ? 'DOCTOR_BRANCH_PRIMARY_CHANGED' : 'DOCTOR_BRANCH_UPDATED',
          entityType: 'DoctorBranchAssignment',
          entityId: assignmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { doctorId, branchId: existing.branchId },
        },
        tx,
      );

      return updated;
    });
  }

  public async removeAssignment(
    auth: AdminAuthorizationContext,
    doctorId: string,
    assignmentId: string,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.doctorBranchAssignment.findFirst({
      where: { id: assignmentId, doctorId, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Branch assignment not found', 'ASSIGNMENT_NOT_FOUND');
    await doctorAccessService.assertCapability(auth, 'DOCTOR_BRANCH_ASSIGN', 'WRITE', existing.branchId);

    // Identify affected future slots & appointments without deleting historical consultations/prescriptions
    const affectedSlots = await prisma.doctorSlot.count({
      where: {
        organizationId: auth.organizationId,
        doctorId,
        branchId: existing.branchId,
        status: { in: ['HELD', 'BOOKED'] },
        startAt: { gt: new Date() },
      },
    });
    const affectedAppointments = await doctorIntegrations.appointment.listFutureAppointmentsForDoctor(
      auth.organizationId,
      doctorId,
      { branchId: existing.branchId },
    );

    const ended = await prisma.$transaction(async (tx) => {
      const updated = await tx.doctorBranchAssignment.update({
        where: { id: assignmentId },
        data: {
          status: 'ENDED',
          isPrimaryBranch: false,
          assignmentEndDate: existing.assignmentEndDate ?? new Date(),
          updatedBy: auth.userId,
        },
      });

      await tx.doctorSlot.updateMany({
        where: {
          organizationId: auth.organizationId,
          doctorId,
          branchId: existing.branchId,
          status: 'AVAILABLE',
          startAt: { gt: new Date() },
        },
        data: { status: 'UNAVAILABLE', blockReason: 'Doctor branch assignment ended' },
      });

      await tx.doctorBranchAssignmentHistory.create({
        data: {
          organizationId: auth.organizationId,
          assignmentId,
          action: 'ENDED',
          snapshot: { affectedBookedOrHeldSlots: affectedSlots, affectedAppointmentsCount: affectedAppointments.length },
          reason: reason ?? null,
          changedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_BRANCH_REMOVED',
          entityType: 'DoctorBranchAssignment',
          entityId: assignmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { doctorId, branchId: existing.branchId, affectedSlots },
        },
        tx,
      );
      return updated;
    });

    return {
      assignment: ended,
      affectedFutureSlots: affectedSlots,
      affectedFutureAppointments: affectedAppointments,
      note: 'Historical consultations, prescriptions, and appointments are preserved.',
    };
  }
}

export const doctorBranchesService = new DoctorBranchesService();
