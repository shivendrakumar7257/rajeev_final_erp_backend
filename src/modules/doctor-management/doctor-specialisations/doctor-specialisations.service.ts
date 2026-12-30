import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { buildPagination, isPrismaUniqueError, slugify } from '../doctor.constants.js';

export class DoctorSpecialisationsService {
  private async assertNoCycle(organizationId: string, nodeId: string, candidateParentId: string) {
    let cursor: string | null = candidateParentId;
    const visited = new Set<string>([nodeId]);
    while (cursor) {
      if (visited.has(cursor)) {
        throw ApiError.conflict(
          'Invalid specialisation hierarchy: circular parent relationship detected',
          'SPECIALISATION_CYCLE_DETECTED',
        );
      }
      visited.add(cursor);
      const row: { parentSpecializationId: string | null } | null =
        await prisma.doctorSpecialisation.findFirst({
          where: { id: cursor, organizationId },
          select: { parentSpecializationId: true },
        });
      if (!row) {
        throw ApiError.notFound('Parent specialisation not found in organization', 'SPECIALISATION_NOT_FOUND');
      }
      cursor = row.parentSpecializationId;
    }
  }

  public async create(
    auth: AdminAuthorizationContext,
    input: {
      specializationCode: string;
      name: string;
      slug?: string;
      description?: string;
      parentSpecializationId?: string;
      websiteVisibility?: boolean;
      displayOrder?: number;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SPECIALISATION_MANAGE', 'WRITE');

    if (input.parentSpecializationId) {
      const parent = await prisma.doctorSpecialisation.findFirst({
        where: { id: input.parentSpecializationId, organizationId: auth.organizationId, archivedAt: null },
        select: { id: true },
      });
      if (!parent) throw ApiError.notFound('Parent specialisation not found', 'SPECIALISATION_NOT_FOUND');
    }

    const code = input.specializationCode.trim().toUpperCase();
    const slug = slugify(input.slug || input.name);
    if (!slug) {
      throw ApiError.validation([{ field: 'name', message: 'Cannot derive valid URL slug from name' }]);
    }

    try {
      const created = await prisma.doctorSpecialisation.create({
        data: {
          organizationId: auth.organizationId,
          specializationCode: code,
          name: input.name.trim(),
          slug,
          description: input.description?.trim() ?? null,
          parentSpecializationId: input.parentSpecializationId ?? null,
          websiteVisibility: input.websiteVisibility ?? false,
          displayOrder: input.displayOrder ?? 0,
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'DOCTOR_SPECIALISATION_CREATED',
        entityType: 'DoctorSpecialisation',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { code, name: created.name },
      });
      return created;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A specialisation with this name, code, or slug already exists',
          'SPECIALISATION_DUPLICATE',
        );
      }
      throw err;
    }
  }

  public async list(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; search?: string; includeArchived?: boolean; websiteVisibility?: boolean },
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PROFILE_READ', 'READ');
    const where: Prisma.DoctorSpecialisationWhereInput = {
      organizationId: auth.organizationId,
      ...(query.includeArchived ? {} : { archivedAt: null }),
      ...(query.websiteVisibility !== undefined ? { websiteVisibility: query.websiteVisibility } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { specializationCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.doctorSpecialisation.count({ where }),
      prisma.doctorSpecialisation.findMany({
        where,
        include: {
          parent: { select: { id: true, name: true, specializationCode: true } },
          _count: { select: { assignments: true } },
        },
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { specialisations: rows, pagination: buildPagination(query.page, query.limit, total) };
  }

  public async update(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      name?: string;
      slug?: string;
      description?: string;
      parentSpecializationId?: string | null;
      websiteVisibility?: boolean;
      displayOrder?: number;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SPECIALISATION_MANAGE', 'WRITE');
    const existing = await prisma.doctorSpecialisation.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Specialisation not found', 'SPECIALISATION_NOT_FOUND');

    if (input.parentSpecializationId) {
      await this.assertNoCycle(auth.organizationId, id, input.parentSpecializationId);
    }

    try {
      const updated = await prisma.doctorSpecialisation.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.slug !== undefined ? { slug: slugify(input.slug) } : {}),
          ...(input.description !== undefined ? { description: input.description.trim() } : {}),
          ...(input.parentSpecializationId !== undefined
            ? { parentSpecializationId: input.parentSpecializationId }
            : {}),
          ...(input.websiteVisibility !== undefined ? { websiteVisibility: input.websiteVisibility } : {}),
          ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
          updatedBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'DOCTOR_SPECIALISATION_UPDATED',
        entityType: 'DoctorSpecialisation',
        entityId: id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return updated;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Specialisation name or slug already exists', 'SPECIALISATION_DUPLICATE');
      }
      throw err;
    }
  }

  public async archive(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SPECIALISATION_MANAGE', 'WRITE');
    const existing = await prisma.doctorSpecialisation.findFirst({
      where: { id, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!existing) throw ApiError.notFound('Specialisation not found', 'SPECIALISATION_NOT_FOUND');

    const activeAssignments = await prisma.doctorSpecialisationAssignment.count({
      where: {
        specialisationId: id,
        doctor: { archivedAt: null, profileStatus: { in: ['ACTIVE', 'PENDING_VERIFICATION', 'DRAFT'] } },
      },
    });
    if (activeAssignments > 0) {
      throw ApiError.conflict(
        'Cannot archive specialisation assigned to active doctor profiles. Reassign doctors first.',
        'SPECIALISATION_IN_USE',
      );
    }

    const updated = await prisma.doctorSpecialisation.update({
      where: { id },
      data: { status: 'ARCHIVED', archivedAt: new Date(), updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_SPECIALISATION_ARCHIVED',
      entityType: 'DoctorSpecialisation',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async restore(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SPECIALISATION_MANAGE', 'WRITE');
    const existing = await prisma.doctorSpecialisation.findFirst({
      where: { id, organizationId: auth.organizationId, archivedAt: { not: null } },
    });
    if (!existing) throw ApiError.notFound('Archived specialisation not found', 'SPECIALISATION_NOT_FOUND');

    const updated = await prisma.doctorSpecialisation.update({
      where: { id },
      data: { status: 'ACTIVE', archivedAt: null, updatedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_SPECIALISATION_RESTORED',
      entityType: 'DoctorSpecialisation',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return updated;
  }

  public async assignToDoctor(
    auth: AdminAuthorizationContext,
    doctorId: string,
    specialisations: Array<{ specialisationId: string; isPrimary: boolean }>,
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_SPECIALISATION_MANAGE', 'WRITE');
    const primaryCount = specialisations.filter((s) => s.isPrimary).length;
    if (primaryCount > 1) {
      throw ApiError.validation([
        { field: 'specialisations', message: 'At most one primary specialisation may be selected' },
      ]);
    }

    return prisma.$transaction(async (tx) => {
      const doctor = await tx.doctorProfile.findFirst({
        where: { id: doctorId, organizationId: auth.organizationId },
        select: { id: true },
      });
      if (!doctor) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

      const ids = Array.from(new Set(specialisations.map((s) => s.specialisationId)));
      if (ids.length > 0) {
        const found = await tx.doctorSpecialisation.findMany({
          where: { id: { in: ids }, organizationId: auth.organizationId, archivedAt: null },
          select: { id: true },
        });
        if (found.length !== ids.length) {
          throw ApiError.notFound('One or more specialisations not found or archived', 'SPECIALISATION_NOT_FOUND');
        }
      }

      await tx.doctorSpecialisationAssignment.deleteMany({ where: { doctorId } });
      if (ids.length > 0) {
        const uniqueMap = new Map<string, boolean>();
        for (const s of specialisations) {
          uniqueMap.set(s.specialisationId, s.isPrimary || (uniqueMap.get(s.specialisationId) ?? false));
        }
        await tx.doctorSpecialisationAssignment.createMany({
          data: Array.from(uniqueMap.entries()).map(([specialisationId, isPrimary]) => ({
            organizationId: auth.organizationId,
            doctorId,
            specialisationId,
            isPrimary,
            assignedBy: auth.userId,
          })),
        });
      }

      const primary = specialisations.find((s) => s.isPrimary);
      await tx.doctorProfile.update({
        where: { id: doctorId },
        data: { primarySpecialisationId: primary?.specialisationId ?? null, updatedBy: auth.userId },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_SPECIALISATION_ASSIGNED',
          entityType: 'DoctorProfile',
          entityId: doctorId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { count: ids.length, primarySpecialisationId: primary?.specialisationId ?? null },
        },
        tx,
      );

      return tx.doctorSpecialisationAssignment.findMany({
        where: { doctorId },
        include: { specialisation: true },
        orderBy: [{ isPrimary: 'desc' }],
      });
    });
  }
}

export const doctorSpecialisationsService = new DoctorSpecialisationsService();
