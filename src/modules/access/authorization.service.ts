import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { auditService } from '../audit/audit.service.js';
import type {
  AccessibleBranchDto,
  AccountType,
  EffectiveAccessDto,
  EmployeeAccessScope,
  ModuleAccessAction,
  ModuleScopeResolver,
} from './authorization.types.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Centralized, database-authoritative authorization service.
 * Never trusts JWT claims for business module/branch permissions.
 * Permission changes take effect immediately on the very next request.
 */
export class AuthorizationService {
  public assertOrganizationScope(actorOrganizationId: string, targetOrganizationId: string): void {
    if (!actorOrganizationId || !targetOrganizationId || actorOrganizationId !== targetOrganizationId) {
      throw ApiError.notFound('Resource not found', 'NOT_FOUND');
    }
  }

  private async resolveActiveOnboardedUser(userId: string, db: PrismaDbClient = prisma) {
    if (!UUID_REGEX.test(userId)) {
      return null;
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        organizationId: true,
        isSuperAdmin: true,
        isActive: true,
        mustChangePassword: true,
        adminProfile: {
          select: {
            id: true,
            organizationId: true,
            onboardingCompletedAt: true,
          },
        },
        employeeProfile: {
          select: {
            id: true,
            organizationId: true,
            onboardingCompletedAt: true,
          },
        },
      },
    });

    if (!user || !user.isActive || user.mustChangePassword) {
      return null;
    }

    return user;
  }

  public async getEffectiveAccess(
    userId: string,
    db: PrismaDbClient = prisma,
  ): Promise<EffectiveAccessDto> {
    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user) {
      throw ApiError.forbidden(
        'Account is inactive or onboarding has not been completed',
        'ACCESS_DENIED',
      );
    }

    if (user.isSuperAdmin) {
      const [branches, modules] = await Promise.all([
        db.branch.findMany({
          where: {
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
          orderBy: [{ branchCode: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            branchCode: true,
            branchName: true,
          },
        }),
        db.erpModule.findMany({
          where: { organizationId: user.organizationId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            moduleName: true,
          },
        }),
      ]);

      return {
        userId: user.id,
        organizationId: user.organizationId,
        accountType: 'SUPER_ADMIN',
        isSuperAdmin: true,
        onboardingCompleted: true,
        accessibleBranches: branches.map((branch) => ({
          branchId: branch.id,
          branchCode: branch.branchCode,
          branchName: branch.branchName,
          modules: modules.map((mod) => ({
            moduleId: mod.id,
            moduleName: mod.moduleName,
            canRead: true,
            canWrite: true,
            source: 'SUPER_ADMIN' as const,
          })),
        })),
      };
    }

    let accountType: AccountType = 'USER';
    const branchMap = new Map<string, AccessibleBranchDto>();
    const employeeAssignmentsOut: NonNullable<EffectiveAccessDto['employeeAssignments']> = [];

    if (user.adminProfile) {
      accountType = 'ADMIN';
      const assignments = await db.adminBranchAssignment.findMany({
        where: {
          organizationId: user.organizationId,
          adminProfileId: user.adminProfile.id,
          revokedAt: null,
          branch: {
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
        },
        orderBy: [{ branch: { branchCode: 'asc' } }, { id: 'asc' }],
        select: {
          branch: {
            select: {
              id: true,
              branchCode: true,
              branchName: true,
            },
          },
          modulePermissions: {
            where: {
              organizationId: user.organizationId,
              OR: [{ canRead: true }, { canWrite: true }],
            },
            orderBy: [{ module: { createdAt: 'asc' } }, { id: 'asc' }],
            select: {
              moduleId: true,
              canRead: true,
              canWrite: true,
              module: {
                select: {
                  id: true,
                  moduleName: true,
                  organizationId: true,
                },
              },
            },
          },
        },
      });

      for (const assignment of assignments) {
        const permittedModules = assignment.modulePermissions
          .filter((mp) => mp.module.organizationId === user.organizationId && mp.canRead)
          .map((mp) => ({
            moduleId: mp.moduleId,
            moduleName: mp.module.moduleName,
            canRead: mp.canRead,
            canWrite: mp.canRead && mp.canWrite,
            source: 'ADMIN_PERMISSION' as const,
          }));

        if (permittedModules.length === 0) {
          continue;
        }

        branchMap.set(assignment.branch.id, {
          branchId: assignment.branch.id,
          branchCode: assignment.branch.branchCode,
          branchName: assignment.branch.branchName,
          modules: permittedModules,
        });
      }
    }

    if (user.employeeProfile) {
      if (accountType === 'USER') {
        accountType = 'EMPLOYEE';
      }
      const empAssignments = await db.employeeModuleAssignment.findMany({
        where: {
          organizationId: user.organizationId,
          employeeProfileId: user.employeeProfile.id,
          revokedAt: null,
          branch: {
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
        },
        orderBy: [{ branch: { branchCode: 'asc' } }, { module: { createdAt: 'asc' } }],
        select: {
          id: true,
          branchId: true,
          moduleId: true,
          assignmentRole: true,
          canRead: true,
          canWrite: true,
          branch: {
            select: {
              id: true,
              branchCode: true,
              branchName: true,
            },
          },
          module: {
            select: {
              id: true,
              moduleName: true,
              organizationId: true,
            },
          },
        },
      });

      for (const ea of empAssignments) {
        if (ea.module.organizationId !== user.organizationId || !ea.canRead) {
          continue;
        }

        employeeAssignmentsOut.push({
          assignmentId: ea.id,
          branchId: ea.branch.id,
          branchCode: ea.branch.branchCode,
          branchName: ea.branch.branchName,
          moduleId: ea.module.id,
          moduleName: ea.module.moduleName,
          assignmentRole: ea.assignmentRole,
          canRead: ea.canRead,
          canWrite: ea.canRead && ea.canWrite,
        });

        let branchEntry = branchMap.get(ea.branch.id);
        if (!branchEntry) {
          branchEntry = {
            branchId: ea.branch.id,
            branchCode: ea.branch.branchCode,
            branchName: ea.branch.branchName,
            modules: [],
          };
          branchMap.set(ea.branch.id, branchEntry);
        }

        const existingMod = branchEntry.modules.find((m) => m.moduleId === ea.module.id);
        if (!existingMod) {
          branchEntry.modules.push({
            moduleId: ea.module.id,
            moduleName: ea.module.moduleName,
            canRead: ea.canRead,
            canWrite: ea.canRead && ea.canWrite,
            assignmentRole: ea.assignmentRole,
            source: 'EMPLOYEE_ASSIGNMENT',
          });
        }
      }
    }

    return {
      userId: user.id,
      organizationId: user.organizationId,
      accountType,
      isSuperAdmin: false,
      onboardingCompleted: true,
      accessibleBranches: Array.from(branchMap.values()),
      ...(employeeAssignmentsOut.length > 0
        ? { employeeAssignments: employeeAssignmentsOut }
        : {}),
    };
  }

  public async canReadModule(
    userId: string,
    branchId: string,
    moduleId: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    return this.hasModuleAccess(userId, branchId, moduleId, 'read', db);
  }

  public async canWriteModule(
    userId: string,
    branchId: string,
    moduleId: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    return this.hasModuleAccess(userId, branchId, moduleId, 'write', db);
  }

  public async hasModuleAccess(
    userId: string,
    branchId: string,
    moduleId: string,
    action: ModuleAccessAction,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(branchId) || !UUID_REGEX.test(moduleId)) {
      return false;
    }

    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user) {
      return false;
    }

    const branch = await db.branch.findFirst({
      where: {
        id: branchId,
        organizationId: user.organizationId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!branch) {
      return false;
    }

    const mod = await db.erpModule.findFirst({
      where: {
        id: moduleId,
        organizationId: user.organizationId,
      },
      select: { id: true },
    });
    if (!mod) {
      return false;
    }

    if (user.isSuperAdmin) {
      return true;
    }

    if (user.adminProfile) {
      const adminPerm = await db.adminModulePermission.findFirst({
        where: {
          organizationId: user.organizationId,
          moduleId,
          canRead: true,
          ...(action === 'write' ? { canWrite: true } : {}),
          adminBranchAssignment: {
            organizationId: user.organizationId,
            adminProfileId: user.adminProfile.id,
            branchId,
            revokedAt: null,
            branch: {
              isActive: true,
              deletedAt: null,
            },
          },
        },
        select: { id: true },
      });
      if (adminPerm !== null) {
        return true;
      }
    }

    if (user.employeeProfile) {
      const empPerm = await db.employeeModuleAssignment.findFirst({
        where: {
          organizationId: user.organizationId,
          employeeProfileId: user.employeeProfile.id,
          branchId,
          moduleId,
          revokedAt: null,
          canRead: true,
          ...(action === 'write' ? { canWrite: true } : {}),
          branch: {
            isActive: true,
            deletedAt: null,
          },
        },
        select: { id: true },
      });
      if (empPerm !== null) {
        return true;
      }
    }

    return false;
  }

  /**
   * Return exact branch+module pairs where an Admin (or Super Admin) has WRITE permission.
   * Note: Module HEAD assignments do NOT grant employee creation / Admin write authority.
   */
  public async getAdminWriteScopes(
    userId: string,
    db: PrismaDbClient = prisma,
  ): Promise<
    | { isSuperAdmin: true; organizationId: string; scopes: null }
    | {
        isSuperAdmin: false;
        organizationId: string;
        isAdmin: boolean;
        scopes: Array<{ branchId: string; moduleId: string }>;
      }
    | null
  > {
    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user) return null;

    if (user.isSuperAdmin) {
      return {
        isSuperAdmin: true,
        organizationId: user.organizationId,
        scopes: null,
      };
    }

    if (!user.adminProfile) {
      return {
        isSuperAdmin: false,
        organizationId: user.organizationId,
        isAdmin: false,
        scopes: [],
      };
    }

    const perms = await db.adminModulePermission.findMany({
      where: {
        organizationId: user.organizationId,
        canRead: true,
        canWrite: true,
        adminBranchAssignment: {
          organizationId: user.organizationId,
          adminProfileId: user.adminProfile.id,
          revokedAt: null,
          branch: {
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
        },
      },
      select: {
        moduleId: true,
        adminBranchAssignment: {
          select: { branchId: true },
        },
      },
    });

    return {
      isSuperAdmin: false,
      organizationId: user.organizationId,
      isAdmin: true,
      scopes: perms.map((p) => ({
        branchId: p.adminBranchAssignment.branchId,
        moduleId: p.moduleId,
      })),
    };
  }

  /**
   * Return exact branch+module pairs where an Admin has READ permission.
   */
  public async getAdminReadScopes(
    userId: string,
    db: PrismaDbClient = prisma,
  ): Promise<Array<{ branchId: string; moduleId: string }>> {
    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user || !user.adminProfile) return [];

    const perms = await db.adminModulePermission.findMany({
      where: {
        organizationId: user.organizationId,
        canRead: true,
        adminBranchAssignment: {
          organizationId: user.organizationId,
          adminProfileId: user.adminProfile.id,
          revokedAt: null,
          branch: {
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
        },
      },
      select: {
        moduleId: true,
        adminBranchAssignment: {
          select: { branchId: true },
        },
      },
    });

    return perms.map((p) => ({
      branchId: p.adminBranchAssignment.branchId,
      moduleId: p.moduleId,
    }));
  }

  /**
   * Return exact branch+module pairs where an Employee is assigned as HEAD (active branch).
   */
  public async getEmployeeHeadScopes(
    userId: string,
    db: PrismaDbClient = prisma,
  ): Promise<Array<{ branchId: string; moduleId: string }>> {
    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user || !user.employeeProfile) return [];

    const assignments = await db.employeeModuleAssignment.findMany({
      where: {
        organizationId: user.organizationId,
        employeeProfileId: user.employeeProfile.id,
        assignmentRole: 'HEAD',
        revokedAt: null,
        branch: {
          organizationId: user.organizationId,
          isActive: true,
          deletedAt: null,
        },
      },
      select: {
        branchId: true,
        moduleId: true,
      },
    });

    return assignments;
  }

  /**
   * Return true ONLY when user is an Admin with explicit WRITE permission on (branchId, moduleId)
   * OR is Super Admin. Module HEAD roles do NOT grant Admin write authority.
   */
  public async hasAdminWriteScope(
    userId: string,
    branchId: string,
    moduleId: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(branchId) || !UUID_REGEX.test(moduleId)) {
      return false;
    }

    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user) return false;

    const branch = await db.branch.findFirst({
      where: {
        id: branchId,
        organizationId: user.organizationId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!branch) return false;

    const mod = await db.erpModule.findFirst({
      where: {
        id: moduleId,
        organizationId: user.organizationId,
      },
      select: { id: true },
    });
    if (!mod) return false;

    if (user.isSuperAdmin) return true;
    if (!user.adminProfile) return false;

    const perm = await db.adminModulePermission.findFirst({
      where: {
        organizationId: user.organizationId,
        moduleId,
        canRead: true,
        canWrite: true,
        adminBranchAssignment: {
          organizationId: user.organizationId,
          adminProfileId: user.adminProfile.id,
          branchId,
          revokedAt: null,
          branch: {
            isActive: true,
            deletedAt: null,
          },
        },
      },
      select: { id: true },
    });

    return perm !== null;
  }

  public async getAccessibleBranchIds(
    userId: string,
    action: ModuleAccessAction = 'read',
    db: PrismaDbClient = prisma,
  ): Promise<string[]> {
    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user) return [];

    if (user.isSuperAdmin) {
      const branches = await db.branch.findMany({
        where: {
          organizationId: user.organizationId,
          isActive: true,
          deletedAt: null,
        },
        select: { id: true },
      });
      return branches.map((b) => b.id);
    }

    const ids = new Set<string>();

    if (user.adminProfile) {
      const rows = await db.adminBranchAssignment.findMany({
        where: {
          organizationId: user.organizationId,
          adminProfileId: user.adminProfile.id,
          revokedAt: null,
          branch: {
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
          modulePermissions: {
            some: {
              organizationId: user.organizationId,
              canRead: true,
              ...(action === 'write' ? { canWrite: true } : {}),
            },
          },
        },
        select: { branchId: true },
      });
      rows.forEach((r) => ids.add(r.branchId));
    }

    if (user.employeeProfile) {
      const rows = await db.employeeModuleAssignment.findMany({
        where: {
          organizationId: user.organizationId,
          employeeProfileId: user.employeeProfile.id,
          revokedAt: null,
          canRead: true,
          ...(action === 'write' ? { canWrite: true } : {}),
          branch: {
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
        },
        select: { branchId: true },
      });
      rows.forEach((r) => ids.add(r.branchId));
    }

    return Array.from(ids);
  }

  public async getAccessibleModuleIds(
    userId: string,
    branchId?: string,
    action: ModuleAccessAction = 'read',
    db: PrismaDbClient = prisma,
  ): Promise<string[]> {
    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user) return [];

    if (branchId !== undefined && !UUID_REGEX.test(branchId)) {
      return [];
    }

    if (user.isSuperAdmin) {
      if (branchId) {
        const branch = await db.branch.findFirst({
          where: {
            id: branchId,
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (!branch) return [];
      }
      const modules = await db.erpModule.findMany({
        where: { organizationId: user.organizationId },
        select: { id: true },
      });
      return modules.map((m) => m.id);
    }

    const ids = new Set<string>();

    if (user.adminProfile) {
      const rows = await db.adminModulePermission.findMany({
        where: {
          organizationId: user.organizationId,
          canRead: true,
          ...(action === 'write' ? { canWrite: true } : {}),
          adminBranchAssignment: {
            organizationId: user.organizationId,
            adminProfileId: user.adminProfile.id,
            revokedAt: null,
            ...(branchId ? { branchId } : {}),
            branch: {
              organizationId: user.organizationId,
              isActive: true,
              deletedAt: null,
            },
          },
        },
        select: { moduleId: true },
      });
      rows.forEach((r) => ids.add(r.moduleId));
    }

    if (user.employeeProfile) {
      const rows = await db.employeeModuleAssignment.findMany({
        where: {
          organizationId: user.organizationId,
          employeeProfileId: user.employeeProfile.id,
          revokedAt: null,
          canRead: true,
          ...(action === 'write' ? { canWrite: true } : {}),
          ...(branchId ? { branchId } : {}),
          branch: {
            organizationId: user.organizationId,
            isActive: true,
            deletedAt: null,
          },
        },
        select: { moduleId: true },
      });
      rows.forEach((r) => ids.add(r.moduleId));
    }

    return Array.from(ids);
  }

  public async canManageEmployee(
    userId: string,
    employeeId: string,
    scope: EmployeeAccessScope,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    if (!UUID_REGEX.test(userId) || !UUID_REGEX.test(employeeId)) {
      return false;
    }

    const user = await this.resolveActiveOnboardedUser(userId, db);
    if (!user) return false;

    const target = await db.employeeProfile.findFirst({
      where: {
        id: employeeId,
        organizationId: user.organizationId,
      },
      select: {
        id: true,
        userId: true,
        assignments: {
          where: {
            revokedAt: null,
            branch: {
              organizationId: user.organizationId,
              isActive: true,
              deletedAt: null,
            },
          },
          select: {
            branchId: true,
            moduleId: true,
          },
        },
      },
    });

    if (!target) return false;

    if (user.isSuperAdmin) {
      return true;
    }

    // Documents are strictly restricted to Super Admin by default
    if (scope === 'view_documents') {
      return false;
    }

    // Self-view
    if (scope === 'view' && target.userId === user.id) {
      return true;
    }

    if (user.adminProfile) {
      const action: ModuleAccessAction = scope === 'view' ? 'read' : 'write';
      for (const a of target.assignments) {
        const allowed = await db.adminModulePermission.findFirst({
          where: {
            organizationId: user.organizationId,
            moduleId: a.moduleId,
            canRead: true,
            ...(action === 'write' ? { canWrite: true } : {}),
            adminBranchAssignment: {
              organizationId: user.organizationId,
              adminProfileId: user.adminProfile.id,
              branchId: a.branchId,
              revokedAt: null,
              branch: {
                isActive: true,
                deletedAt: null,
              },
            },
          },
          select: { id: true },
        });
        if (allowed) {
          return true;
        }
      }
    }

    // Module Head can only view limited directory details of team members in same branch/module
    if (scope === 'view' && user.employeeProfile) {
      const headScopes = await this.getEmployeeHeadScopes(userId, db);
      return headScopes.some((hs) =>
        target.assignments.some((ta) => ta.branchId === hs.branchId && ta.moduleId === hs.moduleId),
      );
    }

    return false;
  }

  public requireModuleAccess(
    action: ModuleAccessAction,
    resolver: ModuleScopeResolver = {
      getBranchId: (req) => req.params.branchId,
      getModuleId: (req) => req.params.moduleId,
    },
  ) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.auth) {
          throw ApiError.unauthorized('Authentication required', 'UNAUTHORIZED');
        }

        if (req.auth.mustChangePassword) {
          throw ApiError.forbidden(
            'You must change your temporary password before accessing ERP modules',
            'ONBOARDING_REQUIRED',
          );
        }

        const branchId = resolver.getBranchId({
          params: req.params as Record<string, string | undefined>,
          body: req.body,
          query: req.query,
        });
        const moduleId = resolver.getModuleId({
          params: req.params as Record<string, string | undefined>,
          body: req.body,
          query: req.query,
        });

        if (!branchId || !moduleId || !UUID_REGEX.test(branchId) || !UUID_REGEX.test(moduleId)) {
          throw ApiError.forbidden('Access denied for the requested branch and module', 'FORBIDDEN');
        }

        const allowed = await this.hasModuleAccess(req.auth.userId, branchId, moduleId, action);
        if (!allowed) {
          void auditService.record({
            organizationId: req.auth.organizationId,
            actorId: req.auth.userId,
            action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
            entityType: 'ModuleAccess',
            entityId: `${branchId}:${moduleId}`,
            requestId: res.locals.requestId,
            ipAddress: extractClientIp(req.ip),
            userAgent: extractUserAgent(req.header('user-agent')),
            metadata: {
              method: req.method,
              branchId,
              moduleId,
              requiredAction: action,
            },
          });
          throw ApiError.forbidden(
            `You do not have ${action} permission for this branch and module`,
            'FORBIDDEN',
          );
        }

        next();
      } catch (err) {
        next(err);
      }
    };
  }
}

export const authorizationService = new AuthorizationService();

export function requireOnboardedUser(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(ApiError.unauthorized('Authentication required', 'UNAUTHORIZED'));
    return;
  }
  if (req.auth.mustChangePassword) {
    next(
      ApiError.forbidden(
        'Password change required before accessing this resource',
        'ONBOARDING_REQUIRED',
      ),
    );
    return;
  }
  next();
}
