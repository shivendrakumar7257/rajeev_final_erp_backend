import type { DoctorConsultationMode, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { buildPagination, isPrismaUniqueError } from '../doctor.constants.js';

export class ConsultationTypesService {
  public async create(
    auth: AdminAuthorizationContext,
    input: {
      consultationTypeCode: string;
      name: string;
      description?: string;
      consultationCategory: string;
      defaultDurationMinutes?: number;
      allowedConsultationModes?: DoctorConsultationMode[];
      requiresAppointment?: boolean;
      requiresAdvancePayment?: boolean;
      requiresExistingConsultation?: boolean;
      requiresDoctorApproval?: boolean;
      isWebsiteVisible?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_TYPE_MANAGE', 'WRITE');
    const code = input.consultationTypeCode.trim().toUpperCase();
    try {
      const created = await prisma.consultationType.create({
        data: {
          organizationId: auth.organizationId,
          consultationTypeCode: code,
          name: input.name.trim(),
          description: input.description?.trim() ?? null,
          consultationCategory: input.consultationCategory.trim().toUpperCase(),
          defaultDurationMinutes: input.defaultDurationMinutes ?? 15,
          allowedConsultationModes: input.allowedConsultationModes ?? ['IN_CLINIC'],
          requiresAppointment: input.requiresAppointment ?? true,
          requiresAdvancePayment: input.requiresAdvancePayment ?? false,
          requiresExistingConsultation: input.requiresExistingConsultation ?? false,
          requiresDoctorApproval: input.requiresDoctorApproval ?? false,
          isWebsiteVisible: input.isWebsiteVisible ?? true,
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'DOCTOR_CONSULTATION_TYPE_CREATED',
        entityType: 'ConsultationType',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { code },
      });
      return created;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Consultation type code already exists', 'CONSULTATION_TYPE_DUPLICATE');
      }
      throw err;
    }
  }

  public async list(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; search?: string; includeArchived?: boolean },
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
    const where: Prisma.ConsultationTypeWhereInput = {
      organizationId: auth.organizationId,
      ...(query.includeArchived ? {} : { archivedAt: null }),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { consultationTypeCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.consultationType.count({ where }),
      prisma.consultationType.findMany({
        where,
        orderBy: [{ name: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { consultationTypes: rows, pagination: buildPagination(query.page, query.limit, total) };
  }

  public async update(
    auth: AdminAuthorizationContext,
    id: string,
    input: Partial<{
      name: string;
      description: string;
      consultationCategory: string;
      defaultDurationMinutes: number;
      allowedConsultationModes: DoctorConsultationMode[];
      requiresAppointment: boolean;
      requiresAdvancePayment: boolean;
      requiresExistingConsultation: boolean;
      requiresDoctorApproval: boolean;
      isWebsiteVisible: boolean;
    }>,
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_TYPE_MANAGE', 'WRITE');
    const existing = await prisma.consultationType.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Consultation type not found', 'CONSULTATION_TYPE_NOT_FOUND');

    const updated = await prisma.consultationType.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.consultationCategory !== undefined
          ? { consultationCategory: input.consultationCategory.trim().toUpperCase() }
          : {}),
        ...(input.defaultDurationMinutes !== undefined ? { defaultDurationMinutes: input.defaultDurationMinutes } : {}),
        ...(input.allowedConsultationModes !== undefined ? { allowedConsultationModes: input.allowedConsultationModes } : {}),
        ...(input.requiresAppointment !== undefined ? { requiresAppointment: input.requiresAppointment } : {}),
        ...(input.requiresAdvancePayment !== undefined ? { requiresAdvancePayment: input.requiresAdvancePayment } : {}),
        ...(input.requiresExistingConsultation !== undefined ? { requiresExistingConsultation: input.requiresExistingConsultation } : {}),
        ...(input.requiresDoctorApproval !== undefined ? { requiresDoctorApproval: input.requiresDoctorApproval } : {}),
        ...(input.isWebsiteVisible !== undefined ? { isWebsiteVisible: input.isWebsiteVisible } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_CONSULTATION_TYPE_UPDATED',
      entityType: 'ConsultationType',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async archive(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_TYPE_MANAGE', 'WRITE');
    const existing = await prisma.consultationType.findFirst({
      where: { id, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!existing) throw ApiError.notFound('Consultation type not found', 'CONSULTATION_TYPE_NOT_FOUND');
    const updated = await prisma.consultationType.update({
      where: { id },
      data: { status: 'ARCHIVED', archivedAt: new Date(), updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_CONSULTATION_TYPE_ARCHIVED',
      entityType: 'ConsultationType',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async restore(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_TYPE_MANAGE', 'WRITE');
    const existing = await prisma.consultationType.findFirst({
      where: { id, organizationId: auth.organizationId, archivedAt: { not: null } },
    });
    if (!existing) throw ApiError.notFound('Archived consultation type not found', 'CONSULTATION_TYPE_NOT_FOUND');
    const updated = await prisma.consultationType.update({
      where: { id },
      data: { status: 'ACTIVE', archivedAt: null, updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_CONSULTATION_TYPE_RESTORED',
      entityType: 'ConsultationType',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }
}

export const consultationTypesService = new ConsultationTypesService();
