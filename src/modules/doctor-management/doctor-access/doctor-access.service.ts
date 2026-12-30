import type { DoctorCapability } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import {
  ALL_DOCTOR_CAPABILITIES,
  DEFAULT_DOCTOR_TIMEZONE,
  DEFAULT_SLOT_HOLD_MINUTES,
  EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES,
  REQUIRES_ACTIVE_DOCTOR_PROFILE,
  UUID_REGEX,
} from '../doctor.constants.js';

export type DoctorAction = 'READ' | 'WRITE';

export interface ActiveDoctorIdentity {
  doctorId: string;
  doctorCode: string;
  employeeId: string;
  organizationId: string;
  profileStatus: string;
  verificationStatus: string;
  primaryBranchId: string | null;
}

export interface DoctorCapabilityEvaluation {
  capability: DoctorCapability;
  canRead: boolean;
  canWrite: boolean;
  source: 'SUPER_ADMIN' | 'ADMIN_INHERITED' | 'EXPLICIT_GRANT' | 'EXPLICIT_DENY' | 'DEFAULT_DENY';
}

export class DoctorAccessService {
  public async getConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    if (!UUID_REGEX.test(organizationId)) return null;
    return db.doctorConfiguration.findUnique({
      where: { organizationId },
      include: { erpModule: { select: { id: true, moduleName: true } } },
    });
  }

  public async requireConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    const config = await this.getConfiguration(organizationId, db);
    if (!config) {
      throw ApiError.conflict(
        'Doctor Management module is not configured for this organization. Super Admin must bind an existing ERP module first.',
        'DOCTOR_MODULE_NOT_CONFIGURED',
      );
    }
    return config;
  }

  public async configureModule(
    auth: AdminAuthorizationContext,
    input: {
      erpModuleId: string;
      defaultTimezone?: string;
      defaultSlotHoldMinutes?: number;
      travelBufferMinutes?: number;
      blockOnBranchHoliday?: boolean;
      checkDutyRoster?: boolean;
      confirmRebind?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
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

      const existing = await tx.doctorConfiguration.findUnique({
        where: { organizationId: auth.organizationId },
        include: { erpModule: { select: { id: true, moduleName: true } } },
      });

      if (existing) {
        if (existing.erpModuleId !== input.erpModuleId) {
          const activeGrants = await tx.doctorPermissionGrant.count({
            where: { organizationId: auth.organizationId, revokedAt: null },
          });
          if (activeGrants > 0) {
            throw ApiError.conflict(
              'Cannot rebind Doctor Management module while active permission grants exist. Revoke grants first.',
              'DOCTOR_REBIND_CONFLICT',
            );
          }
          if (!input.confirmRebind) {
            throw ApiError.conflict(
              'Doctor Management module is already bound. Set confirmRebind: true to rebind.',
              'DOCTOR_ALREADY_CONFIGURED',
            );
          }
        }

        const updated = await tx.doctorConfiguration.update({
          where: { id: existing.id },
          data: {
            erpModuleId: input.erpModuleId,
            defaultTimezone: input.defaultTimezone ?? existing.defaultTimezone,
            defaultSlotHoldMinutes: input.defaultSlotHoldMinutes ?? existing.defaultSlotHoldMinutes,
            travelBufferMinutes: input.travelBufferMinutes ?? existing.travelBufferMinutes,
            blockOnBranchHoliday: input.blockOnBranchHoliday ?? existing.blockOnBranchHoliday,
            checkDutyRoster: input.checkDutyRoster ?? existing.checkDutyRoster,
            configuredBy: auth.userId,
            configuredAt: new Date(),
          },
          include: { erpModule: { select: { id: true, moduleName: true } } },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DOCTOR_MODULE_CONFIGURED',
            entityType: 'DoctorConfiguration',
            entityId: updated.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              rebound: existing.erpModuleId !== input.erpModuleId,
              previousErpModuleId: existing.erpModuleId,
              newErpModuleId: updated.erpModuleId,
            },
          },
          tx,
        );

        return { configuration: updated, created: false };
      }

      const created = await tx.doctorConfiguration.create({
        data: {
          organizationId: auth.organizationId,
          erpModuleId: input.erpModuleId,
          defaultTimezone: input.defaultTimezone ?? DEFAULT_DOCTOR_TIMEZONE,
          defaultSlotHoldMinutes: input.defaultSlotHoldMinutes ?? DEFAULT_SLOT_HOLD_MINUTES,
          travelBufferMinutes: input.travelBufferMinutes ?? 30,
          blockOnBranchHoliday: input.blockOnBranchHoliday ?? true,
          checkDutyRoster: input.checkDutyRoster ?? false,
          configuredBy: auth.userId,
        },
        include: { erpModule: { select: { id: true, moduleName: true } } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_MODULE_CONFIGURED',
          entityType: 'DoctorConfiguration',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { erpModuleId: created.erpModuleId, created: true },
        },
        tx,
      );

      return { configuration: created, created: true };
    });
  }

  public async resolveActiveDoctorForUser(
    userId: string,
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<ActiveDoctorIdentity | null> {
    if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(organizationId)) return null;

    const user = await db.user.findFirst({
      where: { id: userId, organizationId, isActive: true, mustChangePassword: false },
      select: {
        id: true,
        employeeProfile: {
          select: {
            id: true,
            doctorProfile: {
              select: {
                id: true,
                doctorCode: true,
                employeeId: true,
                organizationId: true,
                profileStatus: true,
                verificationStatus: true,
                primaryBranchId: true,
                archivedAt: true,
              },
            },
          },
        },
      },
    });

    const doc = user?.employeeProfile?.doctorProfile;
    if (!doc || doc.archivedAt !== null || doc.organizationId !== organizationId) {
      return null;
    }

    return {
      doctorId: doc.id,
      doctorCode: doc.doctorCode,
      employeeId: doc.employeeId,
      organizationId: doc.organizationId,
      profileStatus: doc.profileStatus,
      verificationStatus: doc.verificationStatus,
      primaryBranchId: doc.primaryBranchId,
    };
  }

  public async getEffectiveAccess(userId: string, db: PrismaDbClient = prisma) {
    if (!UUID_REGEX.test(userId)) {
      throw ApiError.forbidden('Access denied', 'ACCESS_DENIED');
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        organizationId: true,
        isSuperAdmin: true,
        isActive: true,
        mustChangePassword: true,
        adminProfile: { select: { id: true } },
        employeeProfile: {
          select: {
            id: true,
            doctorProfile: {
              select: {
                id: true,
                doctorCode: true,
                profileStatus: true,
                verificationStatus: true,
                archivedAt: true,
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive || user.mustChangePassword) {
      throw ApiError.forbidden('Account is inactive or onboarding incomplete', 'ACCESS_DENIED');
    }

    const config = await this.getConfiguration(user.organizationId, db);
    if (!config) {
      return {
        configured: false as const,
        organizationId: user.organizationId,
        userId: user.id,
        isSuperAdmin: user.isSuperAdmin,
        doctorProfile: null,
        branches: [],
      };
    }

    const docProfile =
      user.employeeProfile?.doctorProfile && !user.employeeProfile.doctorProfile.archivedAt
        ? user.employeeProfile.doctorProfile
        : null;

    if (user.isSuperAdmin) {
      const branches = await db.branch.findMany({
        where: { organizationId: user.organizationId, isActive: true, deletedAt: null },
        orderBy: { branchCode: 'asc' },
        select: { id: true, branchCode: true, branchName: true },
      });

      return {
        configured: true as const,
        organizationId: user.organizationId,
        erpModuleId: config.erpModuleId,
        erpModuleName: config.erpModule.moduleName,
        userId: user.id,
        isSuperAdmin: true,
        doctorProfile: docProfile,
        branches: branches.map((b) => ({
          branchId: b.id,
          branchCode: b.branchCode,
          branchName: b.branchName,
          capabilities: ALL_DOCTOR_CAPABILITIES.map((cap): DoctorCapabilityEvaluation => {
            // Super Admin CANNOT sign prescriptions or author clinical notes without active doctor profile
            if (REQUIRES_ACTIVE_DOCTOR_PROFILE.has(cap)) {
              const isActiveDoc = docProfile?.profileStatus === 'ACTIVE';
              return {
                capability: cap,
                canRead: true,
                canWrite: Boolean(isActiveDoc),
                source: isActiveDoc ? 'SUPER_ADMIN' : 'DEFAULT_DENY',
              };
            }
            return { capability: cap, canRead: true, canWrite: true, source: 'SUPER_ADMIN' };
          }),
        })),
      };
    }

    const grants = await db.doctorPermissionGrant.findMany({
      where: {
        organizationId: user.organizationId,
        userId: user.id,
        revokedAt: null,
        branch: { organizationId: user.organizationId, isActive: true, deletedAt: null },
      },
      include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
    });

    const grantsByBranch = new Map<
      string,
      {
        branchCode: string;
        branchName: string;
        caps: Map<DoctorCapability, { canRead: boolean; canWrite: boolean; isExplicitDeny: boolean }>;
      }
    >();

    for (const g of grants) {
      let entry = grantsByBranch.get(g.branchId);
      if (!entry) {
        entry = {
          branchCode: g.branch.branchCode,
          branchName: g.branch.branchName,
          caps: new Map(),
        };
        grantsByBranch.set(g.branchId, entry);
      }
      entry.caps.set(g.capability, {
        canRead: g.canRead,
        canWrite: g.canWrite,
        isExplicitDeny: g.isExplicitDeny,
      });
    }

    const adminParentByBranch = new Map<string, { canRead: boolean; canWrite: boolean; branchCode: string; branchName: string }>();
    if (user.adminProfile) {
      const adminPerms = await db.adminModulePermission.findMany({
        where: {
          organizationId: user.organizationId,
          moduleId: config.erpModuleId,
          canRead: true,
          adminBranchAssignment: {
            organizationId: user.organizationId,
            adminProfileId: user.adminProfile.id,
            revokedAt: null,
            branch: { organizationId: user.organizationId, isActive: true, deletedAt: null },
          },
        },
        select: {
          canRead: true,
          canWrite: true,
          adminBranchAssignment: {
            select: { branch: { select: { id: true, branchCode: true, branchName: true } } },
          },
        },
      });
      for (const p of adminPerms) {
        const b = p.adminBranchAssignment.branch;
        adminParentByBranch.set(b.id, {
          canRead: p.canRead,
          canWrite: p.canRead && p.canWrite,
          branchCode: b.branchCode,
          branchName: b.branchName,
        });
      }
    }

    const empParentByBranch = new Map<string, { canRead: boolean; canWrite: boolean; branchCode: string; branchName: string }>();
    if (user.employeeProfile) {
      const empAssigns = await db.employeeModuleAssignment.findMany({
        where: {
          organizationId: user.organizationId,
          employeeProfileId: user.employeeProfile.id,
          moduleId: config.erpModuleId,
          revokedAt: null,
          canRead: true,
          branch: { organizationId: user.organizationId, isActive: true, deletedAt: null },
        },
        select: {
          canRead: true,
          canWrite: true,
          branch: { select: { id: true, branchCode: true, branchName: true } },
        },
      });
      for (const ea of empAssigns) {
        empParentByBranch.set(ea.branch.id, {
          canRead: ea.canRead,
          canWrite: ea.canRead && ea.canWrite,
          branchCode: ea.branch.branchCode,
          branchName: ea.branch.branchName,
        });
      }
    }

    const allBranchIds = new Set<string>([
      ...adminParentByBranch.keys(),
      ...empParentByBranch.keys(),
      ...grantsByBranch.keys(),
    ]);

    const isActiveDoctor = docProfile?.profileStatus === 'ACTIVE';

    const branches = Array.from(allBranchIds).map((branchId) => {
      const adminParent = adminParentByBranch.get(branchId);
      const empParent = empParentByBranch.get(branchId);
      const grantEntry = grantsByBranch.get(branchId);
      const branchCode = adminParent?.branchCode ?? empParent?.branchCode ?? grantEntry?.branchCode ?? '';
      const branchName = adminParent?.branchName ?? empParent?.branchName ?? grantEntry?.branchName ?? '';

      const capabilities: DoctorCapabilityEvaluation[] = ALL_DOCTOR_CAPABILITIES.map((cap) => {
        const g = grantEntry?.caps.get(cap);
        const requiresActiveDoc = REQUIRES_ACTIVE_DOCTOR_PROFILE.has(cap);

        if (g) {
          if (g.isExplicitDeny || !g.canRead) {
            return { capability: cap, canRead: false, canWrite: false, source: 'EXPLICIT_DENY' };
          }
          // Even explicit grant for clinical writing/signing requires an active doctor profile
          if (requiresActiveDoc && !isActiveDoctor) {
            return { capability: cap, canRead: g.canRead, canWrite: false, source: 'DEFAULT_DENY' };
          }
          return {
            capability: cap,
            canRead: g.canRead,
            canWrite: g.canRead && g.canWrite,
            source: 'EXPLICIT_GRANT',
          };
        }

        // Default deny for all clinical, verification, revenue, export, public-profile caps
        // and for ALL employees (including Module HEADs — never auto-granted!)
        if (adminParent && !EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES.has(cap)) {
          return {
            capability: cap,
            canRead: adminParent.canRead,
            canWrite: adminParent.canRead && adminParent.canWrite,
            source: 'ADMIN_INHERITED',
          };
        }

        return { capability: cap, canRead: false, canWrite: false, source: 'DEFAULT_DENY' };
      });

      return { branchId, branchCode, branchName, capabilities };
    });

    return {
      configured: true as const,
      organizationId: user.organizationId,
      erpModuleId: config.erpModuleId,
      erpModuleName: config.erpModule.moduleName,
      userId: user.id,
      isSuperAdmin: false,
      doctorProfile: docProfile,
      branches: branches.sort((a, b) => a.branchCode.localeCompare(b.branchCode)),
    };
  }

  public async hasCapability(
    userId: string,
    capability: DoctorCapability,
    action: DoctorAction,
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    if (!UUID_REGEX.test(userId)) return false;
    if (branchId && !UUID_REGEX.test(branchId)) return false;

    const access = await this.getEffectiveAccess(userId, db).catch(() => null);
    if (!access || !access.configured) return false;

    const candidates = branchId
      ? access.branches.filter((b) => b.branchId === branchId)
      : access.branches;

    if (candidates.length === 0) return false;

    return candidates.some((b) => {
      const c = b.capabilities.find((x) => x.capability === capability);
      if (!c) return false;
      return action === 'WRITE' ? c.canRead && c.canWrite : c.canRead;
    });
  }

  public async assertCapability(
    auth: AdminAuthorizationContext,
    capability: DoctorCapability,
    action: DoctorAction,
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    await this.requireConfiguration(auth.organizationId, db);
    const allowed = await this.hasCapability(auth.userId, capability, action, branchId, db);
    if (!allowed) {
      throw ApiError.forbidden(
        `Missing required capability: ${capability} (${action})`,
        'DOCTOR_FORBIDDEN',
      );
    }
  }

  public async getAccessibleBranchIds(
    auth: AdminAuthorizationContext,
    capability: DoctorCapability,
    action: DoctorAction = 'READ',
    db: PrismaDbClient = prisma,
  ): Promise<{ isSuperAdmin: boolean; branchIds: string[] }> {
    const access = await this.getEffectiveAccess(auth.userId, db);
    if (!access.configured) {
      throw ApiError.conflict(
        'Doctor Management module is not configured for this organization.',
        'DOCTOR_MODULE_NOT_CONFIGURED',
      );
    }
    if (access.isSuperAdmin) {
      return { isSuperAdmin: true, branchIds: access.branches.map((b) => b.branchId) };
    }
    const branchIds = access.branches
      .filter((b) => {
        const cap = b.capabilities.find((c) => c.capability === capability);
        return cap ? (action === 'WRITE' ? cap.canRead && cap.canWrite : cap.canRead) : false;
      })
      .map((b) => b.branchId);
    return { isSuperAdmin: false, branchIds };
  }

  public async requireActiveDoctor(
    auth: AdminAuthorizationContext,
    db: PrismaDbClient = prisma,
  ): Promise<ActiveDoctorIdentity> {
    const doc = await this.resolveActiveDoctorForUser(auth.userId, auth.organizationId, db);
    if (!doc) {
      throw ApiError.forbidden(
        'An active linked Doctor Profile is required for this clinical action.',
        'DOCTOR_PROFILE_REQUIRED',
      );
    }
    if (doc.profileStatus !== 'ACTIVE') {
      throw ApiError.forbidden(
        `Doctor profile must be ACTIVE to perform clinical actions (current status: ${doc.profileStatus}).`,
        'DOCTOR_NOT_ACTIVE',
      );
    }
    return doc;
  }

  public requireAccess(
    capability: DoctorCapability,
    action: DoctorAction,
    branchResolver?: (req: Request) => string | undefined,
  ) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.auth) {
          throw ApiError.unauthorized('Authentication required', 'UNAUTHORIZED');
        }
        await this.requireConfiguration(req.auth.organizationId);
        const branchId = branchResolver ? branchResolver(req) : undefined;
        const allowed = await this.hasCapability(req.auth.userId, capability, action, branchId);
        if (!allowed) {
          void auditService.record({
            organizationId: req.auth.organizationId,
            actorId: req.auth.userId,
            action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
            entityType: 'DoctorCapability',
            entityId: branchId ? `${capability}:${branchId}` : capability,
            requestId: (res.locals as { requestId?: string }).requestId,
            ipAddress: extractClientIp(req.ip),
            userAgent: extractUserAgent(req.header('user-agent')),
            metadata: { capability, action, method: req.method, path: req.originalUrl },
          });
          throw ApiError.forbidden(
            `You do not have ${capability} ${action} permission`,
            'DOCTOR_FORBIDDEN',
          );
        }
        next();
      } catch (err) {
        next(err);
      }
    };
  }

  public async replaceUserGrants(
    auth: AdminAuthorizationContext,
    targetUserId: string,
    branches: Array<{
      branchId: string;
      permissions: Array<{
        capability: DoctorCapability;
        canRead: boolean;
        canWrite: boolean;
        isExplicitDeny?: boolean;
      }>;
    }>,
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
    await this.requireConfiguration(auth.organizationId);

    return prisma.$transaction(async (tx) => {
      const targetUser = await tx.user.findFirst({
        where: { id: targetUserId, organizationId: auth.organizationId },
        select: { id: true, isActive: true },
      });
      if (!targetUser) {
        throw ApiError.notFound('User not found in organization', 'USER_NOT_FOUND');
      }

      const branchIds = Array.from(new Set(branches.map((b) => b.branchId)));
      if (branchIds.length > 0) {
        const validBranches = await tx.branch.findMany({
          where: { id: { in: branchIds }, organizationId: auth.organizationId, deletedAt: null },
          select: { id: true },
        });
        if (validBranches.length !== branchIds.length) {
          throw ApiError.notFound('One or more branches not found in organization', 'BRANCH_NOT_FOUND');
        }
      }

      // Revoke existing active grants cleanly
      await tx.doctorPermissionGrant.updateMany({
        where: { organizationId: auth.organizationId, userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date(), revokedBy: auth.userId },
      });

      const toCreate: Array<{
        organizationId: string;
        userId: string;
        branchId: string;
        capability: DoctorCapability;
        canRead: boolean;
        canWrite: boolean;
        isExplicitDeny: boolean;
        grantedBy: string;
      }> = [];

      for (const branch of branches) {
        const seen = new Set<DoctorCapability>();
        for (const p of branch.permissions) {
          if (seen.has(p.capability)) continue;
          seen.add(p.capability);
          const isDeny = Boolean(p.isExplicitDeny);
          const canRead = isDeny ? false : p.canRead;
          const canWrite = isDeny ? false : p.canRead && p.canWrite;
          toCreate.push({
            organizationId: auth.organizationId,
            userId: targetUserId,
            branchId: branch.branchId,
            capability: p.capability,
            canRead,
            canWrite,
            isExplicitDeny: isDeny,
            grantedBy: auth.userId,
          });
        }
      }

      if (toCreate.length > 0) {
        await tx.doctorPermissionGrant.createMany({ data: toCreate });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_PERMISSION_ASSIGNED',
          entityType: 'DoctorPermissionGrant',
          entityId: targetUserId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { grantedCount: toCreate.length, branchCount: branchIds.length },
        },
        tx,
      );

      return this.getEffectiveAccess(targetUserId, tx);
    });
  }

  public async revokeUserGrants(
    auth: AdminAuthorizationContext,
    targetUserId: string,
    branchId: string | undefined,
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
    const result = await prisma.doctorPermissionGrant.updateMany({
      where: {
        organizationId: auth.organizationId,
        userId: targetUserId,
        revokedAt: null,
        ...(branchId ? { branchId } : {}),
      },
      data: { revokedAt: new Date(), revokedBy: auth.userId },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_PERMISSION_REVOKED',
      entityType: 'DoctorPermissionGrant',
      entityId: targetUserId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { revokedCount: result.count, branchId: branchId ?? null },
    });

    return { revokedCount: result.count };
  }
}

export const doctorAccessService = new DoctorAccessService();
