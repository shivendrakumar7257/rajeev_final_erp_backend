import type { HrmsCapability } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import {
  ALL_HRMS_CAPABILITIES,
  EXPLICIT_GRANT_ONLY_HRMS_CAPABILITIES,
  formatDateOnly,
  getTodayIsoDateUtc,
  UUID_REGEX,
} from '../hrms.constants.js';
import {
  hrmsAccessRepository,
  mapHrDirectoryEmployee,
} from './hrms-access.repository.js';
import type {
  EffectiveHrmsAccessDto,
  HrmsAction,
  HrmsBranchAccessDto,
  HrmsCallerRole,
  HrmsCapabilityPermissionDto,
  HrmsConfigurationDto,
  HrEmployeeDirectoryItemDto,
  HrEmployeeDirectoryQuery,
  HrEmployeeDirectoryResponseDto,
  ReplaceUserHrmsAccessInput,
  UserHrmsAccessDetailDto,
} from './hrms-access.types.js';

function assertSuperAdmin(auth: AdminAuthorizationContext): void {
  if (!auth.isSuperAdmin) {
    throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
  }
}

function mapConfigDto(
  row: NonNullable<Awaited<ReturnType<typeof hrmsAccessRepository.findConfiguration>>>,
): HrmsConfigurationDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    erpModuleId: row.erpModuleId,
    erpModuleName: row.erpModule.moduleName,
    configuredBy: row.configuredBy,
    configuredAt: row.configuredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function evaluateAdminCapabilities(
  parentCanRead: boolean,
  parentCanWrite: boolean,
  grantsByCapability: Map<
    HrmsCapability,
    { canRead: boolean; canWrite: boolean; isExplicitDeny: boolean }
  >,
): HrmsCapabilityPermissionDto[] {
  return ALL_HRMS_CAPABILITIES.map((capability) => {
    const grant = grantsByCapability.get(capability);
    if (grant) {
      if (grant.isExplicitDeny || !grant.canRead) {
        return {
          capability,
          canRead: false,
          canWrite: false,
          source: 'EXPLICIT_DENY' as const,
        };
      }
      const effRead = grant.canRead && parentCanRead;
      const effWrite = effRead && grant.canWrite && parentCanWrite;
      return {
        capability,
        canRead: effRead,
        canWrite: effWrite,
        source: 'EXPLICIT_GRANT' as const,
      };
    }

    if (EXPLICIT_GRANT_ONLY_HRMS_CAPABILITIES.has(capability)) {
      return {
        capability,
        canRead: false,
        canWrite: false,
        source: 'DEFAULT_DENY' as const,
      };
    }

    return {
      capability,
      canRead: parentCanRead,
      canWrite: parentCanRead && parentCanWrite,
      source: 'ADMIN_INHERITED' as const,
    };
  });
}

function evaluateEmployeeCapabilities(
  parentCanRead: boolean,
  parentCanWrite: boolean,
  grantsByCapability: Map<
    HrmsCapability,
    { canRead: boolean; canWrite: boolean; isExplicitDeny: boolean }
  >,
): HrmsCapabilityPermissionDto[] {
  return ALL_HRMS_CAPABILITIES.map((capability) => {
    const grant = grantsByCapability.get(capability);
    if (!grant) {
      return {
        capability,
        canRead: false,
        canWrite: false,
        source: 'DEFAULT_DENY' as const,
      };
    }
    if (grant.isExplicitDeny || !grant.canRead) {
      return {
        capability,
        canRead: false,
        canWrite: false,
        source: 'EXPLICIT_DENY' as const,
      };
    }
    const effRead = grant.canRead && parentCanRead;
    const effWrite = effRead && grant.canWrite && parentCanWrite;
    return {
      capability,
      canRead: effRead,
      canWrite: effWrite,
      source: 'EXPLICIT_GRANT' as const,
    };
  });
}

export class HrmsAccessService {
  // ============================================================================
  // HRMS Module Configuration
  // ============================================================================

  public async getHrmsConfiguration(
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<HrmsConfigurationDto | null> {
    if (!UUID_REGEX.test(organizationId)) return null;
    const config = await hrmsAccessRepository.findConfiguration(organizationId, db);
    return config ? mapConfigDto(config) : null;
  }

  public async requireHrmsConfiguration(
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<HrmsConfigurationDto> {
    const config = await this.getHrmsConfiguration(organizationId, db);
    if (!config) {
      throw ApiError.conflict(
        'HRMS module is not configured for this organization. Super Admin must bind an existing ERP module first.',
        'HRMS_NOT_CONFIGURED',
      );
    }
    return config;
  }

  public async configureHrmsModule(
    auth: AdminAuthorizationContext,
    erpModuleId: string,
    confirmRebind: boolean | undefined,
    meta: RequestAuditMeta,
  ): Promise<{ configuration: HrmsConfigurationDto; created: boolean }> {
    assertSuperAdmin(auth);

    return prisma.$transaction(async (tx) => {
      // Lock organization row to serialize concurrent HRMS configuration calls
      await tx.$queryRaw`
        SELECT "id" FROM "organizations" WHERE "id" = ${auth.organizationId}::uuid FOR UPDATE
      `;

      const mod = await tx.erpModule.findFirst({
        where: { id: erpModuleId, organizationId: auth.organizationId },
        select: { id: true, moduleName: true },
      });
      if (!mod) {
        throw ApiError.notFound(
          'Selected ERP module was not found in this organization',
          'ERP_MODULE_NOT_FOUND',
        );
      }

      const existing = await hrmsAccessRepository.findConfiguration(auth.organizationId, tx);

      if (existing) {
        if (existing.erpModuleId === erpModuleId) {
          return { configuration: mapConfigDto(existing), created: false };
        }

        const counts = await hrmsAccessRepository.countActiveBindingsOnModule(
          auth.organizationId,
          existing.erpModuleId,
          tx,
        );
        const totalActive = counts.grants + counts.adminPerms + counts.empAssignments;

        if (totalActive > 0) {
          throw ApiError.conflict(
            'Cannot rebind HRMS module while active permission grants or module assignments exist on the currently bound module. Revoke dependent access first.',
            'HRMS_REBIND_CONFLICT',
          );
        }

        if (!confirmRebind) {
          throw ApiError.conflict(
            'HRMS module is already configured. Provide confirmRebind: true to explicitly rebind when no active assignments or grants exist.',
            'HRMS_ALREADY_CONFIGURED',
          );
        }

        const updated = await tx.hrmsConfiguration.update({
          where: { id: existing.id },
          data: {
            erpModuleId,
            configuredBy: auth.userId,
            configuredAt: new Date(),
          },
          include: {
            erpModule: { select: { id: true, moduleName: true } },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'HRMS_CONFIGURED',
            entityType: 'HrmsConfiguration',
            entityId: updated.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              rebound: true,
              previousErpModuleId: existing.erpModuleId,
              newErpModuleId: updated.erpModuleId,
            },
          },
          tx,
        );

        return { configuration: mapConfigDto(updated), created: false };
      }

      const created = await tx.hrmsConfiguration.create({
        data: {
          organizationId: auth.organizationId,
          erpModuleId,
          configuredBy: auth.userId,
          configuredAt: new Date(),
        },
        include: {
          erpModule: { select: { id: true, moduleName: true } },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HRMS_CONFIGURED',
          entityType: 'HrmsConfiguration',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            rebound: false,
            erpModuleId: created.erpModuleId,
          },
        },
        tx,
      );

      return { configuration: mapConfigDto(created), created: true };
    });
  }

  // ============================================================================
  // Reusable Database-Authoritative HRMS Authorization Methods
  // ============================================================================

  public async getEffectiveHrmsAccess(
    userId: string,
    db: PrismaDbClient = prisma,
  ): Promise<EffectiveHrmsAccessDto> {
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
        employeeProfile: { select: { id: true } },
      },
    });

    if (!user || !user.isActive || user.mustChangePassword) {
      throw ApiError.forbidden(
        'Account is inactive or onboarding has not been completed',
        'ACCESS_DENIED',
      );
    }

    const config = await hrmsAccessRepository.findConfiguration(user.organizationId, db);
    if (!config) {
      return {
        configured: false,
        status: 'HRMS_NOT_CONFIGURED',
        erpModuleId: null,
        erpModuleName: null,
        userId: user.id,
        organizationId: user.organizationId,
        role: user.isSuperAdmin
          ? 'SUPER_ADMIN'
          : user.adminProfile
            ? 'ADMIN'
            : user.employeeProfile
              ? 'EMPLOYEE'
              : 'USER',
        isSuperAdmin: user.isSuperAdmin,
        branches: [],
      };
    }

    if (user.isSuperAdmin) {
      const branches = await db.branch.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          deletedAt: null,
        },
        orderBy: [{ branchCode: 'asc' }, { id: 'asc' }],
        select: { id: true, branchCode: true, branchName: true },
      });

      return {
        configured: true,
        status: 'CONFIGURED',
        erpModuleId: config.erpModuleId,
        erpModuleName: config.erpModule.moduleName,
        userId: user.id,
        organizationId: user.organizationId,
        role: 'SUPER_ADMIN',
        isSuperAdmin: true,
        branches: branches.map((b) => ({
          branchId: b.id,
          branchCode: b.branchCode,
          branchName: b.branchName,
          parentSource: 'SUPER_ADMIN' as const,
          parentCanRead: true,
          parentCanWrite: true,
          capabilities: ALL_HRMS_CAPABILITIES.map((capability) => ({
            capability,
            canRead: true,
            canWrite: true,
            source: 'SUPER_ADMIN' as const,
          })),
        })),
      };
    }

    const activeGrants = await hrmsAccessRepository.findActiveGrantsForUser(
      user.organizationId,
      user.id,
      db,
    );
    const grantsByBranch = new Map<
      string,
      Map<HrmsCapability, { canRead: boolean; canWrite: boolean; isExplicitDeny: boolean }>
    >();
    for (const g of activeGrants) {
      let capMap = grantsByBranch.get(g.branchId);
      if (!capMap) {
        capMap = new Map();
        grantsByBranch.set(g.branchId, capMap);
      }
      capMap.set(g.capability, {
        canRead: g.canRead,
        canWrite: g.canWrite,
        isExplicitDeny: g.isExplicitDeny,
      });
    }

    const branchAccessList: HrmsBranchAccessDto[] = [];
    const seenBranchIds = new Set<string>();
    let role: HrmsCallerRole = user.adminProfile
      ? 'ADMIN'
      : user.employeeProfile
        ? 'EMPLOYEE'
        : 'USER';

    if (user.adminProfile) {
      const adminPerms = await hrmsAccessRepository.findActiveAdminHrmsPermissions(
        user.organizationId,
        user.adminProfile.id,
        config.erpModuleId,
        db,
      );
      for (const perm of adminPerms) {
        const b = perm.adminBranchAssignment.branch;
        const capMap =
          grantsByBranch.get(b.id) ??
          new Map<
            HrmsCapability,
            { canRead: boolean; canWrite: boolean; isExplicitDeny: boolean }
          >();
        const capabilities = evaluateAdminCapabilities(perm.canRead, perm.canWrite, capMap);
        branchAccessList.push({
          branchId: b.id,
          branchCode: b.branchCode,
          branchName: b.branchName,
          parentSource: 'ADMIN_MODULE',
          parentCanRead: perm.canRead,
          parentCanWrite: perm.canRead && perm.canWrite,
          capabilities,
        });
        seenBranchIds.add(b.id);
      }
    }

    if (user.employeeProfile) {
      const empAssignments = await hrmsAccessRepository.findActiveEmployeeHrmsAssignments(
        user.organizationId,
        user.employeeProfile.id,
        config.erpModuleId,
        db,
      );
      let hasAnyHead = false;
      let hasAnyGrantedHrCap = false;

      for (const ea of empAssignments) {
        if (seenBranchIds.has(ea.branch.id)) {
          continue;
        }
        const capMap =
          grantsByBranch.get(ea.branch.id) ??
          new Map<
            HrmsCapability,
            { canRead: boolean; canWrite: boolean; isExplicitDeny: boolean }
          >();
        const capabilities = evaluateEmployeeCapabilities(ea.canRead, ea.canWrite, capMap);
        if (ea.assignmentRole === 'HEAD') hasAnyHead = true;
        if (capabilities.some((c) => c.canRead)) hasAnyGrantedHrCap = true;

        branchAccessList.push({
          branchId: ea.branch.id,
          branchCode: ea.branch.branchCode,
          branchName: ea.branch.branchName,
          parentSource: ea.assignmentRole === 'HEAD' ? 'EMPLOYEE_HEAD' : 'EMPLOYEE_MODULE',
          parentCanRead: ea.canRead,
          parentCanWrite: ea.canRead && ea.canWrite,
          capabilities,
        });
      }

      if (!user.adminProfile && hasAnyGrantedHrCap) {
        role = hasAnyHead ? 'HR_HEAD' : 'HR_EXECUTIVE';
      }
    }

    return {
      configured: true,
      status: 'CONFIGURED',
      erpModuleId: config.erpModuleId,
      erpModuleName: config.erpModule.moduleName,
      userId: user.id,
      organizationId: user.organizationId,
      role,
      isSuperAdmin: false,
      branches: branchAccessList.sort((a, b) => a.branchCode.localeCompare(b.branchCode)),
    };
  }

  public async canReadHrmsCapability(
    userId: string,
    capability: HrmsCapability,
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    return this.hasHrmsCapability(userId, capability, 'READ', branchId, db);
  }

  public async canWriteHrmsCapability(
    userId: string,
    capability: HrmsCapability,
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    return this.hasHrmsCapability(userId, capability, 'WRITE', branchId, db);
  }

  public async hasHrmsCapability(
    userId: string,
    capability: HrmsCapability,
    action: HrmsAction,
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    if (!UUID_REGEX.test(userId)) return false;
    if (branchId !== undefined && !UUID_REGEX.test(branchId)) return false;

    const access = await this.getEffectiveHrmsAccess(userId, db).catch(() => null);
    if (!access || !access.configured) return false;
    if (access.isSuperAdmin) {
      if (!branchId) return true;
      return access.branches.some((b) => b.branchId === branchId);
    }

    const candidates = branchId
      ? access.branches.filter((b) => b.branchId === branchId)
      : access.branches;

    return candidates.some((b) => {
      const cap = b.capabilities.find((c) => c.capability === capability);
      if (!cap) return false;
      return action === 'WRITE' ? cap.canRead && cap.canWrite : cap.canRead;
    });
  }

  /**
   * Returns accessible branch IDs for a given capability and action.
   * Returns null when the caller is Super Admin (unrestricted active org branches).
   */
  public async getAccessibleHrBranches(
    userId: string,
    capability: HrmsCapability,
    action: HrmsAction = 'READ',
    db: PrismaDbClient = prisma,
  ): Promise<{ isSuperAdmin: true; organizationId: string; branchIds: string[] } | { isSuperAdmin: false; organizationId: string; branchIds: string[] }> {
    const access = await this.getEffectiveHrmsAccess(userId, db);
    if (!access.configured) {
      throw ApiError.conflict(
        'HRMS module is not configured for this organization. Super Admin must bind an existing ERP module first.',
        'HRMS_NOT_CONFIGURED',
      );
    }

    if (access.isSuperAdmin) {
      return {
        isSuperAdmin: true,
        organizationId: access.organizationId,
        branchIds: access.branches.map((b) => b.branchId),
      };
    }

    const branchIds = access.branches
      .filter((b) => {
        const cap = b.capabilities.find((c) => c.capability === capability);
        if (!cap) return false;
        return action === 'WRITE' ? cap.canRead && cap.canWrite : cap.canRead;
      })
      .map((b) => b.branchId);

    return {
      isSuperAdmin: false,
      organizationId: access.organizationId,
      branchIds,
    };
  }

  public async assertHrmsBranchScope(
    auth: AdminAuthorizationContext,
    capability: HrmsCapability,
    action: HrmsAction,
    branchId: string,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    if (!UUID_REGEX.test(branchId)) {
      throw ApiError.validation([{ field: 'branchId', message: 'branchId must be a valid UUID' }]);
    }
    await this.requireHrmsConfiguration(auth.organizationId, db);

    const branch = await db.branch.findFirst({
      where: {
        id: branchId,
        organizationId: auth.organizationId,
      },
      select: { id: true, isActive: true, deletedAt: true, branchCode: true },
    });
    if (!branch) {
      throw ApiError.notFound('Branch not found in organization', 'BRANCH_NOT_FOUND');
    }
    if (branch.deletedAt !== null) {
      throw ApiError.forbidden(`Branch is deleted: ${branch.branchCode}`, 'BRANCH_INACTIVE');
    }
    if (!branch.isActive) {
      throw ApiError.forbidden(`Branch is inactive: ${branch.branchCode}`, 'BRANCH_INACTIVE');
    }

    if (auth.isSuperAdmin) return;

    const allowed = await this.hasHrmsCapability(auth.userId, capability, action, branchId, db);
    if (!allowed) {
      throw ApiError.forbidden(
        `You do not have ${capability} ${action} permission for this branch`,
        'FORBIDDEN',
      );
    }
  }

  public requireHrmsAccess(
    capability: HrmsCapability,
    action: HrmsAction,
    branchResolver?: (req: Request) => string | undefined,
  ) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.auth) {
          throw ApiError.unauthorized('Authentication required', 'UNAUTHORIZED');
        }
        if (req.auth.mustChangePassword) {
          throw ApiError.forbidden(
            'Password change required before accessing HRMS',
            'ONBOARDING_REQUIRED',
          );
        }

        await this.requireHrmsConfiguration(req.auth.organizationId);

        const branchId = branchResolver ? branchResolver(req) : undefined;
        const allowed = await this.hasHrmsCapability(
          req.auth.userId,
          capability,
          action,
          branchId,
        );

        if (!allowed) {
          void auditService.record({
            organizationId: req.auth.organizationId,
            actorId: req.auth.userId,
            action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
            entityType: 'HrmsCapability',
            entityId: branchId ? `${capability}:${branchId}` : capability,
            requestId: res.locals.requestId,
            ipAddress: extractClientIp(req.ip),
            userAgent: extractUserAgent(req.header('user-agent')),
            metadata: {
              method: req.method,
              capability,
              action,
              ...(branchId ? { branchId } : {}),
            },
          });
          throw ApiError.forbidden(
            `You do not have ${capability} ${action} permission`,
            'FORBIDDEN',
          );
        }

        next();
      } catch (err) {
        next(err);
      }
    };
  }

  // ============================================================================
  // Super Admin: User HRMS Capability Grant Management
  // ============================================================================

  public async getUserHrmsAccess(
    auth: AdminAuthorizationContext,
    targetUserId: string,
  ): Promise<UserHrmsAccessDetailDto> {
    assertSuperAdmin(auth);
    const config = await this.requireHrmsConfiguration(auth.organizationId);

    const target = await hrmsAccessRepository.findUserIdentityWithProfiles(
      auth.organizationId,
      targetUserId,
    );
    if (!target) {
      throw ApiError.notFound('User not found in organization', 'USER_NOT_FOUND');
    }

    const activeGrants = await hrmsAccessRepository.findActiveGrantsForUser(
      auth.organizationId,
      targetUserId,
    );

    const parentByBranch = new Map<
      string,
      {
        branchId: string;
        branchCode: string;
        branchName: string;
        source: 'ADMIN_MODULE' | 'EMPLOYEE_HEAD' | 'EMPLOYEE_MODULE' | 'NONE';
        canRead: boolean;
        canWrite: boolean;
      }
    >();

    if (target.adminProfile) {
      const adminPerms = await hrmsAccessRepository.findActiveAdminHrmsPermissions(
        auth.organizationId,
        target.adminProfile.id,
        config.erpModuleId,
      );
      for (const perm of adminPerms) {
        const b = perm.adminBranchAssignment.branch;
        parentByBranch.set(b.id, {
          branchId: b.id,
          branchCode: b.branchCode,
          branchName: b.branchName,
          source: 'ADMIN_MODULE',
          canRead: perm.canRead,
          canWrite: perm.canRead && perm.canWrite,
        });
      }
    }

    if (target.employeeProfile) {
      const empAssignments = await hrmsAccessRepository.findActiveEmployeeHrmsAssignments(
        auth.organizationId,
        target.employeeProfile.id,
        config.erpModuleId,
      );
      for (const ea of empAssignments) {
        if (!parentByBranch.has(ea.branch.id)) {
          parentByBranch.set(ea.branch.id, {
            branchId: ea.branch.id,
            branchCode: ea.branch.branchCode,
            branchName: ea.branch.branchName,
            source: ea.assignmentRole === 'HEAD' ? 'EMPLOYEE_HEAD' : 'EMPLOYEE_MODULE',
            canRead: ea.canRead,
            canWrite: ea.canRead && ea.canWrite,
          });
        }
      }
    }

    // Include branches that have explicit grants even if parent was later revoked
    const grantBranchIds = Array.from(new Set(activeGrants.map((g) => g.branchId)));
    const missingBranchIds = grantBranchIds.filter((id) => !parentByBranch.has(id));
    if (missingBranchIds.length > 0) {
      const missingBranches = await prisma.branch.findMany({
        where: { id: { in: missingBranchIds }, organizationId: auth.organizationId },
        select: { id: true, branchCode: true, branchName: true },
      });
      for (const b of missingBranches) {
        parentByBranch.set(b.id, {
          branchId: b.id,
          branchCode: b.branchCode,
          branchName: b.branchName,
          source: 'NONE',
          canRead: false,
          canWrite: false,
        });
      }
    }

    const accountType: 'ADMIN' | 'EMPLOYEE' | 'USER' = target.adminProfile
      ? 'ADMIN'
      : target.employeeProfile
        ? 'EMPLOYEE'
        : 'USER';

    const branches = Array.from(parentByBranch.values())
      .sort((a, b) => a.branchCode.localeCompare(b.branchCode))
      .map((parent) => {
        const branchGrants = activeGrants.filter((g) => g.branchId === parent.branchId);
        const capMap = new Map(
          branchGrants.map((g) => [
            g.capability,
            { canRead: g.canRead, canWrite: g.canWrite, isExplicitDeny: g.isExplicitDeny },
          ]),
        );

        const effectiveCapabilities: HrmsCapabilityPermissionDto[] =
          parent.source === 'NONE'
            ? ALL_HRMS_CAPABILITIES.map((capability) => ({
                capability,
                canRead: false,
                canWrite: false,
                source: 'DEFAULT_DENY' as const,
              }))
            : parent.source === 'ADMIN_MODULE'
              ? evaluateAdminCapabilities(parent.canRead, parent.canWrite, capMap)
              : evaluateEmployeeCapabilities(parent.canRead, parent.canWrite, capMap);

        return {
          branchId: parent.branchId,
          branchCode: parent.branchCode,
          branchName: parent.branchName,
          parentAccess: {
            source: parent.source,
            canRead: parent.canRead,
            canWrite: parent.canWrite,
          },
          explicitOverrides: branchGrants.map((g) => ({
            id: g.id,
            capability: g.capability,
            canRead: g.canRead,
            canWrite: g.canWrite,
            isExplicitDeny: g.isExplicitDeny,
            grantedBy: g.grantedBy,
            updatedBy: g.updatedBy,
            updatedAt: g.updatedAt.toISOString(),
          })),
          effectiveCapabilities,
        };
      });

    return {
      user: {
        id: target.id,
        fullName: target.fullName,
        email: target.email,
        isActive: target.isActive,
        isSuperAdmin: target.isSuperAdmin,
        accountType,
      },
      hrmsModuleId: config.erpModuleId,
      hrmsModuleName: config.erpModuleName,
      note:
        'Absent capabilities inherit parent HRMS module permission for Admins, and default to DENY for HR employees. ' +
        'Explicit deny overrides (isExplicitDeny=true or canRead=false) block access regardless of parent permission.',
      branches,
    };
  }

  public async replaceUserHrmsAccess(
    auth: AdminAuthorizationContext,
    targetUserId: string,
    input: ReplaceUserHrmsAccessInput,
    meta: RequestAuditMeta,
  ): Promise<UserHrmsAccessDetailDto> {
    assertSuperAdmin(auth);
    if (targetUserId === auth.userId) {
      throw ApiError.forbidden('You cannot modify your own HRMS permissions', 'FORBIDDEN');
    }

    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const config = await this.requireHrmsConfiguration(auth.organizationId, tx);

      const locked = await hrmsAccessRepository.lockUserForAccessUpdate(
        auth.organizationId,
        targetUserId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('User not found in organization', 'USER_NOT_FOUND');
      }
      if (locked.isSuperAdmin) {
        throw ApiError.conflict(
          'Super Admin implicitly holds full HRMS permissions and cannot be overridden',
          'SUPER_ADMIN_TARGET',
        );
      }
      if (!locked.isActive) {
        throw ApiError.conflict('Cannot grant HRMS permissions to an inactive user', 'USER_INACTIVE');
      }

      const target = await hrmsAccessRepository.findUserIdentityWithProfiles(
        auth.organizationId,
        targetUserId,
        tx,
      );
      if (!target || (!target.adminProfile && !target.employeeProfile)) {
        throw ApiError.validation(
          [{ field: 'userId', message: 'Target user must be an existing Admin or Employee' }],
          'Invalid HRMS access target',
        );
      }

      // Resolve parent HRMS module permissions for the target user inside the transaction
      const parentByBranch = new Map<string, { canRead: boolean; canWrite: boolean }>();

      if (target.adminProfile) {
        const adminPerms = await hrmsAccessRepository.findActiveAdminHrmsPermissions(
          auth.organizationId,
          target.adminProfile.id,
          config.erpModuleId,
          tx,
        );
        for (const p of adminPerms) {
          parentByBranch.set(p.adminBranchAssignment.branchId, {
            canRead: p.canRead,
            canWrite: p.canRead && p.canWrite,
          });
        }
      }

      if (target.employeeProfile) {
        const empAssignments = await hrmsAccessRepository.findActiveEmployeeHrmsAssignments(
          auth.organizationId,
          target.employeeProfile.id,
          config.erpModuleId,
          tx,
        );
        for (const ea of empAssignments) {
          const existing = parentByBranch.get(ea.branchId);
          if (!existing) {
            parentByBranch.set(ea.branchId, {
              canRead: ea.canRead,
              canWrite: ea.canRead && ea.canWrite,
            });
          } else {
            parentByBranch.set(ea.branchId, {
              canRead: existing.canRead || ea.canRead,
              canWrite: existing.canWrite || (ea.canRead && ea.canWrite),
            });
          }
        }
      }

      // Validate requested branches and parent access bounds
      if (input.branches.length > 0) {
        const reqBranchIds = input.branches.map((b) => b.branchId);
        const existingBranches = await tx.branch.findMany({
          where: { id: { in: reqBranchIds }, organizationId: auth.organizationId },
          select: { id: true, branchCode: true, isActive: true, deletedAt: true },
        });
        const branchById = new Map(existingBranches.map((b) => [b.id, b]));

        const errors: Array<{ field: string; message: string }> = [];
        for (let bIdx = 0; bIdx < input.branches.length; bIdx += 1) {
          const bInput = input.branches[bIdx]!;
          const branch = branchById.get(bInput.branchId);
          if (!branch) {
            errors.push({
              field: `branches.${bIdx}.branchId`,
              message: `Branch not found in organization: ${bInput.branchId}`,
            });
            continue;
          }
          if (branch.deletedAt !== null || !branch.isActive) {
            errors.push({
              field: `branches.${bIdx}.branchId`,
              message: `Branch is inactive or deleted: ${branch.branchCode}`,
            });
            continue;
          }

          const parent = parentByBranch.get(bInput.branchId);
          for (let pIdx = 0; pIdx < bInput.permissions.length; pIdx += 1) {
            const p = bInput.permissions[pIdx]!;
            const isDeny = p.isExplicitDeny === true || (!p.canRead && !p.canWrite);
            if (!isDeny) {
              if (!parent || !parent.canRead) {
                errors.push({
                  field: `branches.${bIdx}.permissions.${pIdx}.capability`,
                  message: `Target user lacks active parent HRMS module READ access on branch ${branch.branchCode}`,
                });
              } else if (p.canWrite && !parent.canWrite) {
                errors.push({
                  field: `branches.${bIdx}.permissions.${pIdx}.canWrite`,
                  message: `Cannot grant WRITE for ${p.capability} when parent HRMS module access is read-only on branch ${branch.branchCode}`,
                });
              }
            }
          }
        }

        if (errors.length > 0) {
          throw ApiError.validation(errors, 'Invalid HRMS permission grant request');
        }
      }

      const previousGrants = await hrmsAccessRepository.findActiveGrantsForUser(
        auth.organizationId,
        targetUserId,
        tx,
      );
      const hadExisting = previousGrants.length > 0;

      // Soft-revoke all existing active grants (preserves history) and insert replacements sequentially
      if (hadExisting) {
        await tx.hrmsPermissionGrant.updateMany({
          where: {
            organizationId: auth.organizationId,
            userId: targetUserId,
            revokedAt: null,
          },
          data: {
            revokedAt: now,
            revokedBy: auth.userId,
          },
        });
      }

      const newGrantRows: Array<{
        organizationId: string;
        userId: string;
        branchId: string;
        capability: HrmsCapability;
        canRead: boolean;
        canWrite: boolean;
        isExplicitDeny: boolean;
        grantedBy: string;
      }> = [];

      for (const branchInput of input.branches) {
        for (const perm of branchInput.permissions) {
          const isExplicitDeny = perm.isExplicitDeny === true || (!perm.canRead && !perm.canWrite);
          newGrantRows.push({
            organizationId: auth.organizationId,
            userId: targetUserId,
            branchId: branchInput.branchId,
            capability: perm.capability,
            canRead: isExplicitDeny ? false : perm.canRead,
            canWrite: isExplicitDeny ? false : perm.canRead && perm.canWrite,
            isExplicitDeny,
            grantedBy: auth.userId,
          });
        }
      }

      if (newGrantRows.length > 0) {
        await tx.hrmsPermissionGrant.createMany({ data: newGrantRows });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: hadExisting ? 'HRMS_PERMISSION_UPDATED' : 'HRMS_PERMISSION_ASSIGNED',
          entityType: 'HrmsPermissionGrant',
          entityId: targetUserId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            targetUserId,
            previousCount: previousGrants.length,
            newCount: newGrantRows.length,
            branches: input.branches.map((b) => ({
              branchId: b.branchId,
              permissions: b.permissions.map((p) => ({
                capability: p.capability,
                canRead: p.isExplicitDeny ? false : p.canRead,
                canWrite: p.isExplicitDeny ? false : p.canRead && p.canWrite,
                isExplicitDeny: p.isExplicitDeny === true || (!p.canRead && !p.canWrite),
              })),
            })),
          },
        },
        tx,
      );
    });

    return this.getUserHrmsAccess(auth, targetUserId);
  }

  public async revokeUserBranchHrmsAccess(
    auth: AdminAuthorizationContext,
    targetUserId: string,
    branchId: string,
    meta: RequestAuditMeta,
  ): Promise<UserHrmsAccessDetailDto> {
    assertSuperAdmin(auth);
    if (targetUserId === auth.userId) {
      throw ApiError.forbidden('You cannot revoke your own HRMS permissions', 'FORBIDDEN');
    }

    const now = new Date();

    await prisma.$transaction(async (tx) => {
      const config = await this.requireHrmsConfiguration(auth.organizationId, tx);

      const locked = await hrmsAccessRepository.lockUserForAccessUpdate(
        auth.organizationId,
        targetUserId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('User not found in organization', 'USER_NOT_FOUND');
      }

      const branch = await tx.branch.findFirst({
        where: { id: branchId, organizationId: auth.organizationId },
        select: { id: true, branchCode: true },
      });
      if (!branch) {
        throw ApiError.notFound('Branch not found in organization', 'BRANCH_NOT_FOUND');
      }

      const target = await hrmsAccessRepository.findUserIdentityWithProfiles(
        auth.organizationId,
        targetUserId,
        tx,
      );

      // Soft-revoke existing active grants on this branch
      const revoked = await tx.hrmsPermissionGrant.updateMany({
        where: {
          organizationId: auth.organizationId,
          userId: targetUserId,
          branchId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
          revokedBy: auth.userId,
        },
      });

      // Prevent accidentally restoring broader inherited Admin permissions!
      // If user is an Admin with parent HRMS module permission on this branch,
      // persist explicit deny overrides for all Phase 7 capabilities.
      let explicitDenyPersisted = false;
      if (target?.adminProfile) {
        const adminPerm = await tx.adminModulePermission.findFirst({
          where: {
            organizationId: auth.organizationId,
            moduleId: config.erpModuleId,
            canRead: true,
            adminBranchAssignment: {
              organizationId: auth.organizationId,
              adminProfileId: target.adminProfile.id,
              branchId,
              revokedAt: null,
            },
          },
          select: { id: true },
        });

        if (adminPerm) {
          await tx.hrmsPermissionGrant.createMany({
            data: ALL_HRMS_CAPABILITIES.map((capability) => ({
              organizationId: auth.organizationId,
              userId: targetUserId,
              branchId,
              capability,
              canRead: false,
              canWrite: false,
              isExplicitDeny: true,
              grantedBy: auth.userId,
            })),
          });
          explicitDenyPersisted = true;
        }
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HRMS_PERMISSION_REVOKED',
          entityType: 'HrmsPermissionGrant',
          entityId: `${targetUserId}:${branchId}`,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            targetUserId,
            branchId,
            revokedGrantCount: revoked.count,
            explicitDenyPersisted,
          },
        },
        tx,
      );
    });

    return this.getUserHrmsAccess(auth, targetUserId);
  }

  // ============================================================================
  // Phase 8 Employee Scope Helpers (multi-branch safe)
  // ============================================================================

  /**
   * Collect all active branch IDs for an employee (across module & department assignments).
   */
  public async getEmployeeActiveBranchIds(
    organizationId: string,
    employeeProfileId: string,
    db: PrismaDbClient = prisma,
  ): Promise<string[]> {
    const today = new Date(`${getTodayIsoDateUtc()}T00:00:00.000Z`);
    const modRows = await db.employeeModuleAssignment.findMany({
      where: {
        organizationId,
        employeeProfileId,
        revokedAt: null,
        branch: { isActive: true, deletedAt: null },
      },
      select: { branchId: true },
    });
    const deptRows = await db.employeeDepartmentAssignment.findMany({
      where: {
        organizationId,
        employeeProfileId,
        branch: { isActive: true, deletedAt: null },
        effectiveFrom: { lte: today },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      },
      select: { branchId: true },
    });
    return Array.from(new Set([...modRows.map((r) => r.branchId), ...deptRows.map((r) => r.branchId)]));
  }

  /**
   * Verify caller has HRMS capability for an employee.
   * When requireAllBranches=true, caller must cover EVERY active branch of the employee
   * (prevents limited-scope admins from mutating organization-wide identity records).
   */
  public async assertEmployeeHrmsScope(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    capability: HrmsCapability,
    action: HrmsAction,
    options: { requireAllBranches?: boolean } = {},
    db: PrismaDbClient = prisma,
  ): Promise<{ isSuperAdmin: boolean; employeeBranchIds: string[]; authorizedBranchIds: string[] }> {
    if (!UUID_REGEX.test(employeeProfileId)) {
      throw ApiError.validation([
        { field: 'employeeId', message: 'employeeId must be a valid UUID' },
      ]);
    }
    await this.requireHrmsConfiguration(auth.organizationId, db);

    const emp = await db.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!emp) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    const employeeBranchIds = await this.getEmployeeActiveBranchIds(
      auth.organizationId,
      employeeProfileId,
      db,
    );

    if (auth.isSuperAdmin) {
      return {
        isSuperAdmin: true,
        employeeBranchIds,
        authorizedBranchIds: employeeBranchIds,
      };
    }

    const scope = await this.getAccessibleHrBranches(auth.userId, capability, action, db);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(
        `You do not have ${capability} ${action} permission`,
        'FORBIDDEN',
      );
    }

    const allowedSet = new Set(scope.branchIds);
    const overlap = employeeBranchIds.filter((id) => allowedSet.has(id));
    if (overlap.length === 0) {
      throw ApiError.forbidden(
        `Employee is outside your authorized ${capability} branch scope`,
        'FORBIDDEN',
      );
    }

    if (options.requireAllBranches && overlap.length < employeeBranchIds.length) {
      throw ApiError.forbidden(
        'Cannot perform an organization-wide mutation on a multi-branch employee without authority covering all active branches',
        'INSUFFICIENT_MULTI_BRANCH_SCOPE',
      );
    }

    return {
      isSuperAdmin: false,
      employeeBranchIds,
      authorizedBranchIds: overlap,
    };
  }

  /**
   * Check whether a non-Super-Admin has effective access on a specific capability
   * for at least one branch of the target employee (never throws).
   */
  public async canAccessEmployeeCapability(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    capability: HrmsCapability,
    action: HrmsAction,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    if (auth.isSuperAdmin) return true;
    try {
      await this.assertEmployeeHrmsScope(auth, employeeProfileId, capability, action, {}, db);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Return the caller's own employeeProfileId inside the organization (throws 403 if not an employee).
   */
  public async requireOwnEmployeeProfile(
    auth: AdminAuthorizationContext,
    db: PrismaDbClient = prisma,
  ): Promise<{ id: string; employeeCode: string; userId: string; organizationId: string }> {
    const emp = await db.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true, employeeCode: true, userId: true, organizationId: true },
    });
    if (!emp) {
      throw ApiError.forbidden('Employee profile is required for self-service access', 'NOT_AN_EMPLOYEE');
    }
    return emp;
  }

  public async getPrimaryBranchDepartmentDesignation(
    organizationId: string,
    employeeProfileId: string,
    db: PrismaDbClient = prisma,
  ): Promise<{
    branchId: string | null;
    branchName: string | null;
    branchCode: string | null;
    departmentId: string | null;
    departmentName: string | null;
    designationId: string | null;
    designationName: string | null;
  }> {
    const todayIso = getTodayIsoDateUtc();
    const today = new Date(`${todayIso}T00:00:00.000Z`);
    const deptAssign = await db.employeeDepartmentAssignment.findFirst({
      where: {
        organizationId,
        employeeProfileId,
        branch: { isActive: true, deletedAt: null },
        effectiveFrom: { lte: today },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      },
      orderBy: [{ isPrimary: 'desc' }, { effectiveFrom: 'desc' }],
      include: {
        branch: { select: { id: true, branchName: true, branchCode: true } },
        department: { select: { id: true, departmentName: true } },
        designation: { select: { id: true, designationName: true } },
      },
    });
    if (deptAssign) {
      return {
        branchId: deptAssign.branchId,
        branchName: deptAssign.branch.branchName,
        branchCode: deptAssign.branch.branchCode,
        departmentId: deptAssign.departmentId,
        departmentName: deptAssign.department.departmentName,
        designationId: deptAssign.designationId,
        designationName: deptAssign.designation.designationName,
      };
    }

    const modAssign = await db.employeeModuleAssignment.findFirst({
      where: {
        organizationId,
        employeeProfileId,
        revokedAt: null,
        branch: { isActive: true, deletedAt: null },
      },
      orderBy: [{ createdAt: 'asc' }],
      include: {
        branch: { select: { id: true, branchName: true, branchCode: true } },
      },
    });

    const emp = await db.employeeProfile.findUnique({
      where: { id: employeeProfileId },
      select: { designation: true },
    });

    return {
      branchId: modAssign?.branchId ?? null,
      branchName: modAssign?.branch.branchName ?? null,
      branchCode: modAssign?.branch.branchCode ?? null,
      departmentId: null,
      departmentName: null,
      designationId: null,
      designationName: emp?.designation ?? null,
    };
  }

  public formatDateOnly(date: Date): string {
    return formatDateOnly(date);
  }

  // ============================================================================
  // Centralized HR Employee Directory (Cross-Module Visibility)
  // ============================================================================

  public async getAccessibleHrEmployees(
    auth: AdminAuthorizationContext,
    query: HrEmployeeDirectoryQuery,
  ): Promise<HrEmployeeDirectoryResponseDto> {
    const scope = await this.getAccessibleHrBranches(
      auth.userId,
      'HR_EMPLOYEE_DIRECTORY',
      'READ',
    );

    if (query.unassigned && !scope.isSuperAdmin) {
      throw ApiError.forbidden(
        'Only Super Admin can view unassigned employees',
        'FORBIDDEN',
      );
    }

    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden(
        'You do not have HR_EMPLOYEE_DIRECTORY READ permission',
        'FORBIDDEN',
      );
    }

    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden(
        'You do not have HR employee directory access for the requested branch',
        'FORBIDDEN',
      );
    }

    const visibleBranchIds = scope.isSuperAdmin ? null : scope.branchIds;
    const { records, totalRecords } = await hrmsAccessRepository.findDirectoryEmployees(
      auth.organizationId,
      query,
      visibleBranchIds,
    );

    return {
      employees: records.map((rec) => mapHrDirectoryEmployee(rec, visibleBranchIds)),
      pagination: {
        page: query.page,
        limit: query.limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / query.limit)),
      },
    };
  }

  public async getAccessibleHrEmployeeById(
    auth: AdminAuthorizationContext,
    employeeId: string,
  ): Promise<HrEmployeeDirectoryItemDto> {
    const scope = await this.getAccessibleHrBranches(
      auth.userId,
      'HR_EMPLOYEE_DIRECTORY',
      'READ',
    );

    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden(
        'You do not have HR_EMPLOYEE_DIRECTORY READ permission',
        'FORBIDDEN',
      );
    }

    const row = await hrmsAccessRepository.findDirectoryEmployeeById(
      auth.organizationId,
      employeeId,
    );
    if (!row) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    if (!scope.isSuperAdmin) {
      const allowedSet = new Set(scope.branchIds);
      const hasBranchOverlap =
        row.assignments.some((a) => allowedSet.has(a.branchId)) ||
        row.departmentAssignments.some(
          (d) =>
            d.branch.isActive &&
            d.branch.deletedAt === null &&
            allowedSet.has(d.branchId),
        );
      if (!hasBranchOverlap) {
        throw ApiError.forbidden(
          'Employee is outside your authorized HR branch scope',
          'FORBIDDEN',
        );
      }
    }

    const visibleBranchIds = scope.isSuperAdmin ? null : scope.branchIds;
    return mapHrDirectoryEmployee(row, visibleBranchIds);
  }
}

export const hrmsAccessService = new HrmsAccessService();
