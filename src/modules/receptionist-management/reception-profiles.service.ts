import type { Prisma, ReceptionCounterStatus, ReceptionStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { auditService } from '../audit/audit.service.js';
import { receptionAccessService } from './reception-access.service.js';
import {
  buildPagination,
  formatDateOnly,
  formatReceptionistCode,
  getTodayIsoDateInTimezone,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from './reception.constants.js';

async function nextReceptionistCode(tx: PrismaDbClient, organizationId: string): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "receptionist_code_counters" ("organization_id", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, 1, NOW())
    ON CONFLICT ("organization_id")
    DO UPDATE SET "last_value" = "receptionist_code_counters"."last_value" + 1, "updated_at" = NOW()
    RETURNING "last_value"
  `;
  return formatReceptionistCode(rows[0]?.last_value ?? 1);
}

export class ReceptionProfilesService {
  public async createReceptionist(
    auth: AdminAuthorizationContext,
    input: {
      employeeId: string;
      primaryBranchId?: string;
      branchIds?: string[];
      canCollectCash?: boolean;
      canCollectOnline?: boolean;
      canPrintReceipts?: boolean;
      canPerformHandover?: boolean;
      effectiveFrom?: string;
      effectiveTo?: string;
      notes?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_COUNTER_MANAGE', 'WRITE');
    }
    const config = await receptionAccessService.requireConfiguration(auth.organizationId);
    const effectiveFromIso = input.effectiveFrom ?? getTodayIsoDateInTimezone(config.defaultTimezone);

    return prisma.$transaction(async (tx) => {
      const employee = await tx.employeeProfile.findFirst({
        where: { id: input.employeeId, organizationId: auth.organizationId },
        include: { user: { select: { id: true, fullName: true, email: true, isActive: true } } },
      });
      if (!employee) {
        throw ApiError.notFound('Existing employee not found in organization', 'EMPLOYEE_NOT_FOUND');
      }
      if (!employee.user.isActive) {
        throw ApiError.conflict('Cannot create receptionist profile for an inactive employee', 'EMPLOYEE_INACTIVE');
      }

      const existing = await tx.receptionistProfile.findUnique({ where: { employeeId: input.employeeId } });
      if (existing) {
        throw ApiError.conflict('Employee already has a receptionist profile', 'RECEPTIONIST_EXISTS');
      }

      const uniqueBranches = Array.from(
        new Set([...(input.primaryBranchId ? [input.primaryBranchId] : []), ...(input.branchIds ?? [])]),
      );
      if (uniqueBranches.length > 0) {
        const validBranches = await tx.branch.count({
          where: { id: { in: uniqueBranches }, organizationId: auth.organizationId, deletedAt: null },
        });
        if (validBranches !== uniqueBranches.length) {
          throw ApiError.notFound('One or more branches not found in organization', 'BRANCH_NOT_FOUND');
        }
      }

      const receptionistCode = await nextReceptionistCode(tx, auth.organizationId);
      const profile = await tx.receptionistProfile.create({
        data: {
          organizationId: auth.organizationId,
          employeeId: input.employeeId,
          receptionistCode,
          primaryBranchId: input.primaryBranchId ?? uniqueBranches[0] ?? null,
          status: 'ACTIVE',
          canCollectCash: input.canCollectCash ?? false,
          canCollectOnline: input.canCollectOnline ?? false,
          canPrintReceipts: input.canPrintReceipts ?? true,
          canPerformHandover: input.canPerformHandover ?? true,
          effectiveFrom: parseIsoDateOnly(effectiveFromIso),
          effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
          notes: input.notes?.trim() ?? null,
          createdBy: auth.userId,
        },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              user: { select: { id: true, fullName: true, email: true, mobile: true, isActive: true } },
            },
          },
          primaryBranch: { select: { id: true, branchCode: true, branchName: true } },
        },
      });

      if (uniqueBranches.length > 0) {
        await tx.receptionistBranchAssignment.createMany({
          data: uniqueBranches.map((branchId) => ({
            organizationId: auth.organizationId,
            receptionistId: profile.id,
            branchId,
            isPrimary: branchId === profile.primaryBranchId,
            status: 'ACTIVE',
            effectiveFrom: parseIsoDateOnly(effectiveFromIso),
            assignedBy: auth.userId,
          })),
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'RECEPTIONIST_CREATED',
          entityType: 'ReceptionistProfile',
          entityId: profile.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { receptionistCode, employeeId: input.employeeId, branchCount: uniqueBranches.length },
        },
        tx,
      );

      return this.formatReceptionist(profile);
    });
  }

  public async listReceptionists(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; status?: ReceptionStatus; search?: string; page: number; limit: number },
  ) {
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_COUNTER_MANAGE', 'READ', query.branchId);
    }
    const where: Prisma.ReceptionistProfileWhereInput = {
      organizationId: auth.organizationId,
      archivedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.branchId
        ? {
            OR: [
              { primaryBranchId: query.branchId },
              { branchAssignments: { some: { branchId: query.branchId, status: 'ACTIVE' } } },
            ],
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { receptionistCode: { contains: query.search, mode: 'insensitive' } },
              { employee: { employeeCode: { contains: query.search, mode: 'insensitive' } } },
              { employee: { user: { fullName: { contains: query.search, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.receptionistProfile.count({ where }),
      prisma.receptionistProfile.findMany({
        where,
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              user: { select: { id: true, fullName: true, email: true, isActive: true } },
            },
          },
          primaryBranch: { select: { id: true, branchCode: true, branchName: true } },
          branchAssignments: {
            where: { status: 'ACTIVE' },
            include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
          },
          counterAssignments: {
            where: { status: 'ACTIVE' },
            include: { counter: { select: { id: true, counterCode: true, counterName: true, branchId: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map((r) => this.formatReceptionist(r)),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  public async getReceptionistById(auth: AdminAuthorizationContext, id: string) {
    const profile = await prisma.receptionistProfile.findFirst({
      where: { id, organizationId: auth.organizationId, archivedAt: null },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: { id: true, fullName: true, email: true, mobile: true, isActive: true } },
          },
        },
        primaryBranch: { select: { id: true, branchCode: true, branchName: true } },
        branchAssignments: {
          include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
        },
        counterAssignments: {
          include: { counter: { select: { id: true, counterCode: true, counterName: true, branchId: true } } },
        },
      },
    });
    if (!profile) throw ApiError.notFound('Receptionist profile not found', 'RECEPTIONIST_NOT_FOUND');
    if (!auth.isSuperAdmin && profile.employee.user.id !== auth.userId) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_COUNTER_MANAGE', 'READ');
    }
    return this.formatReceptionist(profile);
  }

  public async updateReceptionist(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      primaryBranchId?: string | null;
      status?: ReceptionStatus;
      canCollectCash?: boolean;
      canCollectOnline?: boolean;
      canPrintReceipts?: boolean;
      canPerformHandover?: boolean;
      effectiveTo?: string | null;
      notes?: string | null;
      version?: number;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_COUNTER_MANAGE', 'WRITE');
    }
    const existing = await prisma.receptionistProfile.findFirst({
      where: { id, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!existing) throw ApiError.notFound('Receptionist profile not found', 'RECEPTIONIST_NOT_FOUND');
    if (input.version !== undefined && input.version !== existing.version) {
      throw ApiError.conflict('Receptionist profile was modified concurrently', 'VERSION_CONFLICT');
    }

    const updated = await prisma.receptionistProfile.update({
      where: { id },
      data: {
        ...(input.primaryBranchId !== undefined ? { primaryBranchId: input.primaryBranchId } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.canCollectCash !== undefined ? { canCollectCash: input.canCollectCash } : {}),
        ...(input.canCollectOnline !== undefined ? { canCollectOnline: input.canCollectOnline } : {}),
        ...(input.canPrintReceipts !== undefined ? { canPrintReceipts: input.canPrintReceipts } : {}),
        ...(input.canPerformHandover !== undefined ? { canPerformHandover: input.canPerformHandover } : {}),
        ...(input.effectiveTo !== undefined
          ? { effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        updatedBy: auth.userId,
        version: { increment: 1 },
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: { id: true, fullName: true, email: true, isActive: true } },
          },
        },
        primaryBranch: { select: { id: true, branchCode: true, branchName: true } },
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RECEPTIONIST_UPDATED',
      entityType: 'ReceptionistProfile',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { status: updated.status, version: updated.version },
    });
    return this.formatReceptionist(updated);
  }

  public async assignBranch(
    auth: AdminAuthorizationContext,
    receptionistId: string,
    input: { branchId: string; isPrimary?: boolean; effectiveFrom?: string },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_COUNTER_MANAGE', 'WRITE', input.branchId);
    }
    const [rec, branch] = await Promise.all([
      prisma.receptionistProfile.findFirst({ where: { id: receptionistId, organizationId: auth.organizationId } }),
      prisma.branch.findFirst({ where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null } }),
    ]);
    if (!rec) throw ApiError.notFound('Receptionist profile not found', 'RECEPTIONIST_NOT_FOUND');
    if (!branch) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');

    const effectiveFrom = parseIsoDateOnly(input.effectiveFrom ?? getTodayIsoDateInTimezone());
    const assignment = await prisma.receptionistBranchAssignment.upsert({
      where: { receptionistId_branchId: { receptionistId, branchId: input.branchId } },
      create: {
        organizationId: auth.organizationId,
        receptionistId,
        branchId: input.branchId,
        isPrimary: input.isPrimary ?? false,
        status: 'ACTIVE',
        effectiveFrom,
        assignedBy: auth.userId,
      },
      update: { status: 'ACTIVE', isPrimary: input.isPrimary ?? false, effectiveFrom },
    });

    if (input.isPrimary) {
      await prisma.receptionistProfile.update({
        where: { id: receptionistId },
        data: { primaryBranchId: input.branchId },
      });
    }

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RECEPTIONIST_BRANCH_ASSIGNED',
      entityType: 'ReceptionistBranchAssignment',
      entityId: assignment.id,
      requestId: meta.requestId,
      metadata: { receptionistId, branchId: input.branchId },
    });
    return assignment;
  }

  public async createCounter(
    auth: AdminAuthorizationContext,
    input: {
      branchId: string;
      counterCode: string;
      counterName: string;
      floor?: string;
      location?: string;
      description?: string;
      paymentCollectionEnabled?: boolean;
      effectiveFrom?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_COUNTER_MANAGE', 'WRITE', input.branchId);
    }
    const branch = await prisma.branch.findFirst({
      where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');

    try {
      const counter = await prisma.receptionCounter.create({
        data: {
          organizationId: auth.organizationId,
          branchId: input.branchId,
          counterCode: input.counterCode.trim().toUpperCase(),
          counterName: input.counterName.trim(),
          floor: input.floor?.trim() ?? null,
          location: input.location?.trim() ?? null,
          description: input.description?.trim() ?? null,
          paymentCollectionEnabled: input.paymentCollectionEnabled ?? true,
          status: 'ACTIVE',
          effectiveFrom: parseIsoDateOnly(input.effectiveFrom ?? getTodayIsoDateInTimezone()),
          createdBy: auth.userId,
        },
        include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
      });

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'RECEPTION_COUNTER_CREATED',
        entityType: 'ReceptionCounter',
        entityId: counter.id,
        requestId: meta.requestId,
        metadata: { counterCode: counter.counterCode, branchId: input.branchId },
      });
      return { ...counter, effectiveFrom: formatDateOnly(counter.effectiveFrom) };
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Counter code already exists in this branch', 'COUNTER_CODE_EXISTS');
      }
      throw err;
    }
  }

  public async listCounters(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; status?: ReceptionCounterStatus },
  ) {
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_DASHBOARD_READ', 'READ', query.branchId);
    }
    const self = await receptionAccessService.resolveActiveReceptionistForUser(auth.userId, auth.organizationId);

    const rows = await prisma.receptionCounter.findMany({
      where: {
        organizationId: auth.organizationId,
        archivedAt: null,
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.status ? { status: query.status } : {}),
        // Non-admin receptionists only see explicitly assigned counters
        ...(!auth.isSuperAdmin && self
          ? { id: { in: self.counterIds.length > 0 ? self.counterIds : ['00000000-0000-0000-0000-000000000000'] } }
          : {}),
      },
      include: {
        branch: { select: { id: true, branchCode: true, branchName: true } },
        assignments: {
          where: { status: 'ACTIVE' },
          include: {
            receptionist: {
              select: {
                id: true,
                receptionistCode: true,
                employee: { select: { user: { select: { fullName: true } } } },
              },
            },
          },
        },
      },
      orderBy: [{ branchId: 'asc' }, { counterCode: 'asc' }],
    });

    return rows.map((r) => ({
      ...r,
      effectiveFrom: formatDateOnly(r.effectiveFrom),
      effectiveTo: r.effectiveTo ? formatDateOnly(r.effectiveTo) : null,
    }));
  }

  public async updateCounter(
    auth: AdminAuthorizationContext,
    counterId: string,
    input: {
      counterName?: string;
      floor?: string | null;
      location?: string | null;
      description?: string | null;
      paymentCollectionEnabled?: boolean;
      status?: ReceptionCounterStatus;
    },
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.receptionCounter.findFirst({
      where: { id: counterId, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!existing) throw ApiError.notFound('Reception counter not found', 'COUNTER_NOT_FOUND');
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_COUNTER_MANAGE', 'WRITE', existing.branchId);
    }

    const updated = await prisma.receptionCounter.update({
      where: { id: counterId },
      data: {
        ...(input.counterName !== undefined ? { counterName: input.counterName.trim() } : {}),
        ...(input.floor !== undefined ? { floor: input.floor } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.paymentCollectionEnabled !== undefined
          ? { paymentCollectionEnabled: input.paymentCollectionEnabled }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        updatedBy: auth.userId,
        version: { increment: 1 },
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RECEPTION_COUNTER_UPDATED',
      entityType: 'ReceptionCounter',
      entityId: counterId,
      requestId: meta.requestId,
      metadata: { status: updated.status },
    });
    return {
      ...updated,
      effectiveFrom: formatDateOnly(updated.effectiveFrom),
      effectiveTo: updated.effectiveTo ? formatDateOnly(updated.effectiveTo) : null,
    };
  }

  public async assignCounterToReceptionist(
    auth: AdminAuthorizationContext,
    counterId: string,
    input: { receptionistId: string; effectiveFrom?: string },
    meta: RequestAuditMeta,
  ) {
    const counter = await prisma.receptionCounter.findFirst({
      where: { id: counterId, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!counter) throw ApiError.notFound('Reception counter not found', 'COUNTER_NOT_FOUND');
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_COUNTER_MANAGE', 'WRITE', counter.branchId);
    }

    const rec = await prisma.receptionistProfile.findFirst({
      where: { id: input.receptionistId, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!rec) throw ApiError.notFound('Receptionist profile not found', 'RECEPTIONIST_NOT_FOUND');

    const effectiveFrom = parseIsoDateOnly(input.effectiveFrom ?? getTodayIsoDateInTimezone());
    const assignment = await prisma.receptionCounterAssignment.upsert({
      where: { counterId_receptionistId: { counterId, receptionistId: input.receptionistId } },
      create: {
        organizationId: auth.organizationId,
        counterId,
        receptionistId: input.receptionistId,
        status: 'ACTIVE',
        effectiveFrom,
        assignedBy: auth.userId,
      },
      update: { status: 'ACTIVE', effectiveFrom },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RECEPTION_COUNTER_ASSIGNED',
      entityType: 'ReceptionCounterAssignment',
      entityId: assignment.id,
      requestId: meta.requestId,
      metadata: { counterId, receptionistId: input.receptionistId },
    });
    return assignment;
  }

  private formatReceptionist<T extends { effectiveFrom: Date; effectiveTo: Date | null }>(row: T) {
    return {
      ...row,
      effectiveFrom: formatDateOnly(row.effectiveFrom),
      effectiveTo: row.effectiveTo ? formatDateOnly(row.effectiveTo) : null,
    };
  }
}

export const receptionProfilesService = new ReceptionProfilesService();
