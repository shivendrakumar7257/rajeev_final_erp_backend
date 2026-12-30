import type { ReceptionCapability } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { auditService } from '../audit/audit.service.js';
import {
  ALL_RECEPTION_CAPABILITIES,
  DEFAULT_RECEPTION_TIMEZONE,
  EXPLICIT_GRANT_ONLY_RECEPTION_CAPABILITIES,
  isValidIanaTimezone,
  moneyDecimal,
  UUID_REGEX,
} from './reception.constants.js';

export type ReceptionAction = 'READ' | 'WRITE';

export interface ActiveReceptionistIdentity {
  receptionistId: string;
  receptionistCode: string;
  employeeId: string;
  organizationId: string;
  primaryBranchId: string | null;
  branchIds: string[];
  counterIds: string[];
  canCollectCash: boolean;
  canCollectOnline: boolean;
  canPrintReceipts: boolean;
  canPerformHandover: boolean;
}

export class ReceptionAccessService {
  public async getConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    if (!UUID_REGEX.test(organizationId)) return null;
    return db.receptionConfiguration.findUnique({
      where: { organizationId },
      include: { erpModule: { select: { id: true, moduleName: true } } },
    });
  }

  public async requireConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    const config = await this.getConfiguration(organizationId, db);
    if (!config) {
      throw ApiError.conflict(
        'Receptionist Management module is not configured for this organization. Super Admin must bind an existing ERP module first.',
        'RECEPTION_MODULE_NOT_CONFIGURED',
      );
    }
    return config;
  }

  public async configureModule(
    auth: AdminAuthorizationContext,
    input: {
      erpModuleId: string;
      defaultTimezone?: string;
      allowMultipleSessionsPerCounter?: boolean;
      allowMultipleSessionsPerReception?: boolean;
      cashDiscrepancyThreshold?: string | number;
      requireSupervisorOnDiscrepancy?: boolean;
      requireOpeningCashDeclaration?: boolean;
      confirmRebind?: boolean;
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
      await tx.$queryRaw`
        SELECT "id" FROM "organizations" WHERE "id" = ${auth.organizationId}::uuid FOR UPDATE
      `;
      const erpModule = await tx.erpModule.findFirst({
        where: { id: input.erpModuleId, organizationId: auth.organizationId },
        select: { id: true, moduleName: true },
      });
      if (!erpModule) {
        throw ApiError.notFound('Selected ERP module not found in this organization', 'ERP_MODULE_NOT_FOUND');
      }

      const existing = await tx.receptionConfiguration.findUnique({
        where: { organizationId: auth.organizationId },
        include: { erpModule: { select: { id: true, moduleName: true } } },
      });

      if (existing) {
        if (existing.erpModuleId !== input.erpModuleId) {
          const activeGrants = await tx.receptionPermissionGrant.count({
            where: { organizationId: auth.organizationId, revokedAt: null },
          });
          if (activeGrants > 0) {
            throw ApiError.conflict(
              'Cannot rebind Receptionist module while active permission grants exist.',
              'RECEPTION_REBIND_CONFLICT',
            );
          }
          if (!input.confirmRebind) {
            throw ApiError.conflict(
              'Receptionist module is already bound. Set confirmRebind: true to rebind.',
              'RECEPTION_ALREADY_CONFIGURED',
            );
          }
        }
        const updated = await tx.receptionConfiguration.update({
          where: { id: existing.id },
          data: {
            erpModuleId: input.erpModuleId,
            ...(input.defaultTimezone !== undefined ? { defaultTimezone: input.defaultTimezone } : {}),
            ...(input.allowMultipleSessionsPerCounter !== undefined
              ? { allowMultipleSessionsPerCounter: input.allowMultipleSessionsPerCounter }
              : {}),
            ...(input.allowMultipleSessionsPerReception !== undefined
              ? { allowMultipleSessionsPerReception: input.allowMultipleSessionsPerReception }
              : {}),
            ...(input.cashDiscrepancyThreshold !== undefined
              ? { cashDiscrepancyThreshold: moneyDecimal(input.cashDiscrepancyThreshold) }
              : {}),
            ...(input.requireSupervisorOnDiscrepancy !== undefined
              ? { requireSupervisorOnDiscrepancy: input.requireSupervisorOnDiscrepancy }
              : {}),
            ...(input.requireOpeningCashDeclaration !== undefined
              ? { requireOpeningCashDeclaration: input.requireOpeningCashDeclaration }
              : {}),
            updatedBy: auth.userId,
          },
          include: { erpModule: { select: { id: true, moduleName: true } } },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'RECEPTION_CONFIGURATION_UPDATED',
            entityType: 'ReceptionConfiguration',
            entityId: updated.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { erpModuleId: updated.erpModuleId },
          },
          tx,
        );
        return updated;
      }

      const created = await tx.receptionConfiguration.create({
        data: {
          organizationId: auth.organizationId,
          erpModuleId: input.erpModuleId,
          defaultTimezone: input.defaultTimezone ?? DEFAULT_RECEPTION_TIMEZONE,
          allowMultipleSessionsPerCounter: input.allowMultipleSessionsPerCounter ?? false,
          allowMultipleSessionsPerReception: input.allowMultipleSessionsPerReception ?? false,
          cashDiscrepancyThreshold: moneyDecimal(input.cashDiscrepancyThreshold ?? 0),
          requireSupervisorOnDiscrepancy: input.requireSupervisorOnDiscrepancy ?? true,
          requireOpeningCashDeclaration: input.requireOpeningCashDeclaration ?? true,
          configuredBy: auth.userId,
        },
        include: { erpModule: { select: { id: true, moduleName: true } } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'RECEPTION_CONFIGURATION_CREATED',
          entityType: 'ReceptionConfiguration',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { erpModuleId: created.erpModuleId },
        },
        tx,
      );
      return created;
    });
  }

  public async grantCapability(
    auth: AdminAuthorizationContext,
    input: {
      userId: string;
      branchId?: string | null;
      capability: ReceptionCapability;
      canRead: boolean;
      canWrite: boolean;
      isDeny?: boolean;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required to grant reception capabilities', 'FORBIDDEN');
    }
    const targetUser = await prisma.user.findFirst({
      where: { id: input.userId, organizationId: auth.organizationId, isActive: true },
      select: { id: true },
    });
    if (!targetUser) {
      throw ApiError.notFound('Target active user not found in organization', 'USER_NOT_FOUND');
    }
    if (input.branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
    }

    const grant = await prisma.receptionPermissionGrant.create({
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
      action: 'RECEPTION_CAPABILITY_GRANTED',
      entityType: 'ReceptionPermissionGrant',
      entityId: grant.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        targetUserId: input.userId,
        branchId: input.branchId ?? null,
        capability: input.capability,
        canRead: grant.canRead,
        canWrite: grant.canWrite,
        isDeny: grant.isDeny,
      },
    });
    return grant;
  }

  public async revokeCapability(
    auth: AdminAuthorizationContext,
    grantId: string,
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
    const existing = await prisma.receptionPermissionGrant.findFirst({
      where: { id: grantId, organizationId: auth.organizationId, revokedAt: null },
    });
    if (!existing) throw ApiError.notFound('Active permission grant not found', 'GRANT_NOT_FOUND');
    const updated = await prisma.receptionPermissionGrant.update({
      where: { id: grantId },
      data: { revokedAt: new Date(), revokedBy: auth.userId },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RECEPTION_CAPABILITY_REVOKED',
      entityType: 'ReceptionPermissionGrant',
      entityId: grantId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { targetUserId: existing.userId, capability: existing.capability },
    });
    return updated;
  }

  public async hasCapability(
    userId: string,
    organizationId: string,
    capability: ReceptionCapability,
    action: ReceptionAction = 'READ',
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    const user = await db.user.findFirst({
      where: { id: userId, organizationId, isActive: true },
      select: { id: true, isSuperAdmin: true },
    });
    if (!user) return false;
    if (user.isSuperAdmin) return true;

    const grants = await db.receptionPermissionGrant.findMany({
      where: {
        organizationId,
        userId,
        capability,
        revokedAt: null,
        OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])],
      },
    });

    // Explicit DENY always wins
    if (grants.some((g) => g.isDeny)) return false;

    const hasExplicit = grants.some((g) => (action === 'WRITE' ? g.canWrite : g.canRead || g.canWrite));
    if (hasExplicit) return true;

    // Default-deny for explicit-grant-only capabilities
    if (EXPLICIT_GRANT_ONLY_RECEPTION_CAPABILITIES.has(capability)) return false;

    return false;
  }

  public async assertCapability(
    auth: AdminAuthorizationContext,
    capability: ReceptionCapability,
    action: ReceptionAction = 'READ',
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    if (auth.isSuperAdmin) return;
    const allowed = await this.hasCapability(
      auth.userId,
      auth.organizationId,
      capability,
      action,
      branchId,
      db,
    );
    if (!allowed) {
      throw ApiError.forbidden(
        `Missing required reception capability: ${capability} (${action})`,
        'RECEPTION_FORBIDDEN',
      );
    }
  }

  public async resolveActiveReceptionistForUser(
    userId: string,
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<ActiveReceptionistIdentity | null> {
    const profile = await db.receptionistProfile.findFirst({
      where: {
        organizationId,
        status: 'ACTIVE',
        archivedAt: null,
        employee: { userId, user: { isActive: true } },
      },
      include: {
        branchAssignments: { where: { status: 'ACTIVE' }, select: { branchId: true } },
        counterAssignments: { where: { status: 'ACTIVE' }, select: { counterId: true } },
      },
    });
    if (!profile) return null;
    const branchIds = Array.from(
      new Set([
        ...(profile.primaryBranchId ? [profile.primaryBranchId] : []),
        ...profile.branchAssignments.map((b) => b.branchId),
      ]),
    );
    return {
      receptionistId: profile.id,
      receptionistCode: profile.receptionistCode,
      employeeId: profile.employeeId,
      organizationId: profile.organizationId,
      primaryBranchId: profile.primaryBranchId,
      branchIds,
      counterIds: profile.counterAssignments.map((c) => c.counterId),
      canCollectCash: profile.canCollectCash,
      canCollectOnline: profile.canCollectOnline,
      canPrintReceipts: profile.canPrintReceipts,
      canPerformHandover: profile.canPerformHandover,
    };
  }

  public listCapabilities(): readonly ReceptionCapability[] {
    return ALL_RECEPTION_CAPABILITIES;
  }
}

export const receptionAccessService = new ReceptionAccessService();
