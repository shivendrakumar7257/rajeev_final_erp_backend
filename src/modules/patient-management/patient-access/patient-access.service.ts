import type { PatientCapability } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import {
  ALL_PATIENT_CAPABILITIES,
  CLINICAL_PATIENT_CAPABILITIES,
  DEFAULT_MINOR_AGE_THRESHOLD,
  DEFAULT_PATIENT_TIMEZONE,
  DEFAULT_UHID_PADDING,
  DEFAULT_UHID_PREFIX,
  EXPLICIT_GRANT_ONLY_PATIENT_CAPABILITIES,
  UUID_REGEX,
} from '../patient.constants.js';

export type PatientAction = 'READ' | 'WRITE';

export interface PatientCapabilityEvaluation {
  capability: PatientCapability;
  canRead: boolean;
  canWrite: boolean;
  source: 'SUPER_ADMIN' | 'ADMIN_INHERITED' | 'EXPLICIT_GRANT' | 'EXPLICIT_DENY' | 'DEFAULT_DENY';
}

export class PatientAccessService {
  public async getConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    if (!UUID_REGEX.test(organizationId)) return null;
    return db.patientConfiguration.findUnique({
      where: { organizationId },
      include: { erpModule: { select: { id: true, moduleName: true } } },
    });
  }

  public async requireConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    const config = await this.getConfiguration(organizationId, db);
    if (!config) {
      throw ApiError.conflict(
        'Patient Management module is not configured for this organization. Super Admin must bind an existing ERP module first.',
        'PATIENT_MODULE_NOT_CONFIGURED',
      );
    }
    return config;
  }

  public async configureModule(
    auth: AdminAuthorizationContext,
    input: {
      erpModuleId: string;
      uhidPrefix?: string;
      uhidPadding?: number;
      uhidUseYear?: boolean;
      defaultTimezone?: string;
      minorAgeThreshold?: number;
      allowProvisionalEmergency?: boolean;
      allowOnlineRegistration?: boolean;
      requireDuplicateOverride?: boolean;
      requireIdentityDocForFull?: boolean;
      otpExpirySeconds?: number;
      otpMaxAttempts?: number;
      otpCooldownSeconds?: number;
      cardPrimaryColor?: string;
      cardSecondaryColor?: string;
      cardInstructions?: string | null;
      cardShowEmergencyContact?: boolean;
      publicCardVerifyEnabled?: boolean;
      registrationSourcesAllowed?: string[];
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

      const existing = await tx.patientConfiguration.findUnique({
        where: { organizationId: auth.organizationId },
        include: { erpModule: { select: { id: true, moduleName: true } } },
      });

      if (existing) {
        if (existing.erpModuleId !== input.erpModuleId) {
          const activeGrants = await tx.patientPermissionGrant.count({
            where: { organizationId: auth.organizationId, revokedAt: null },
          });
          if (activeGrants > 0) {
            throw ApiError.conflict(
              'Cannot rebind Patient Management module while active permission grants exist. Revoke grants first.',
              'PATIENT_REBIND_CONFLICT',
            );
          }
          if (!input.confirmRebind) {
            throw ApiError.conflict(
              'Patient Management module is already bound. Set confirmRebind: true to rebind.',
              'PATIENT_ALREADY_CONFIGURED',
            );
          }
        }

        const updated = await tx.patientConfiguration.update({
          where: { id: existing.id },
          data: {
            erpModuleId: input.erpModuleId,
            ...(input.uhidPrefix !== undefined ? { uhidPrefix: input.uhidPrefix.trim().toUpperCase() } : {}),
            ...(input.uhidPadding !== undefined ? { uhidPadding: input.uhidPadding } : {}),
            ...(input.uhidUseYear !== undefined ? { uhidUseYear: input.uhidUseYear } : {}),
            ...(input.defaultTimezone !== undefined ? { defaultTimezone: input.defaultTimezone } : {}),
            ...(input.minorAgeThreshold !== undefined ? { minorAgeThreshold: input.minorAgeThreshold } : {}),
            ...(input.allowProvisionalEmergency !== undefined ? { allowProvisionalEmergency: input.allowProvisionalEmergency } : {}),
            ...(input.allowOnlineRegistration !== undefined ? { allowOnlineRegistration: input.allowOnlineRegistration } : {}),
            ...(input.requireDuplicateOverride !== undefined ? { requireDuplicateOverride: input.requireDuplicateOverride } : {}),
            ...(input.requireIdentityDocForFull !== undefined ? { requireIdentityDocForFull: input.requireIdentityDocForFull } : {}),
            ...(input.otpExpirySeconds !== undefined ? { otpExpirySeconds: input.otpExpirySeconds } : {}),
            ...(input.otpMaxAttempts !== undefined ? { otpMaxAttempts: input.otpMaxAttempts } : {}),
            ...(input.otpCooldownSeconds !== undefined ? { otpCooldownSeconds: input.otpCooldownSeconds } : {}),
            ...(input.cardPrimaryColor !== undefined ? { cardPrimaryColor: input.cardPrimaryColor } : {}),
            ...(input.cardSecondaryColor !== undefined ? { cardSecondaryColor: input.cardSecondaryColor } : {}),
            ...(input.cardInstructions !== undefined ? { cardInstructions: input.cardInstructions } : {}),
            ...(input.cardShowEmergencyContact !== undefined ? { cardShowEmergencyContact: input.cardShowEmergencyContact } : {}),
            ...(input.publicCardVerifyEnabled !== undefined ? { publicCardVerifyEnabled: input.publicCardVerifyEnabled } : {}),
            ...(input.registrationSourcesAllowed !== undefined ? { registrationSourcesAllowed: input.registrationSourcesAllowed } : {}),
            configuredBy: auth.userId,
            configuredAt: new Date(),
          },
          include: { erpModule: { select: { id: true, moduleName: true } } },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_MODULE_CONFIGURED',
            entityType: 'PatientConfiguration',
            entityId: updated.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              rebound: existing.erpModuleId !== input.erpModuleId,
              uhidPrefix: updated.uhidPrefix,
            },
          },
          tx,
        );

        return { configuration: updated, created: false };
      }

      const created = await tx.patientConfiguration.create({
        data: {
          organizationId: auth.organizationId,
          erpModuleId: input.erpModuleId,
          uhidPrefix: (input.uhidPrefix ?? DEFAULT_UHID_PREFIX).trim().toUpperCase(),
          uhidPadding: input.uhidPadding ?? DEFAULT_UHID_PADDING,
          uhidUseYear: input.uhidUseYear ?? true,
          defaultTimezone: input.defaultTimezone ?? DEFAULT_PATIENT_TIMEZONE,
          minorAgeThreshold: input.minorAgeThreshold ?? DEFAULT_MINOR_AGE_THRESHOLD,
          allowProvisionalEmergency: input.allowProvisionalEmergency ?? true,
          allowOnlineRegistration: input.allowOnlineRegistration ?? true,
          requireDuplicateOverride: input.requireDuplicateOverride ?? true,
          requireIdentityDocForFull: input.requireIdentityDocForFull ?? false,
          otpExpirySeconds: input.otpExpirySeconds ?? 300,
          otpMaxAttempts: input.otpMaxAttempts ?? 5,
          otpCooldownSeconds: input.otpCooldownSeconds ?? 60,
          cardPrimaryColor: input.cardPrimaryColor ?? '#0F4C81',
          cardSecondaryColor: input.cardSecondaryColor ?? '#1E88E5',
          cardInstructions: input.cardInstructions ?? null,
          cardShowEmergencyContact: input.cardShowEmergencyContact ?? true,
          publicCardVerifyEnabled: input.publicCardVerifyEnabled ?? false,
          ...(input.registrationSourcesAllowed !== undefined
            ? { registrationSourcesAllowed: input.registrationSourcesAllowed }
            : {}),
          configuredBy: auth.userId,
        },
        include: { erpModule: { select: { id: true, moduleName: true } } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_MODULE_CONFIGURED',
          entityType: 'PatientConfiguration',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { erpModuleId: created.erpModuleId, created: true, uhidPrefix: created.uhidPrefix },
        },
        tx,
      );

      return { configuration: created, created: true };
    });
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
        employeeProfile: { select: { id: true } },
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
        branches: [],
      };
    }

    const grants = await db.patientPermissionGrant.findMany({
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
        caps: Map<PatientCapability, { canRead: boolean; canWrite: boolean; isExplicitDeny: boolean }>;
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
        branches: branches.map((b) => {
          const grantEntry = grantsByBranch.get(b.id);
          return {
            branchId: b.id,
            branchCode: b.branchCode,
            branchName: b.branchName,
            capabilities: ALL_PATIENT_CAPABILITIES.map((cap): PatientCapabilityEvaluation => {
              const g = grantEntry?.caps.get(cap);
              if (g) {
                if (g.isExplicitDeny || !g.canRead) {
                  return { capability: cap, canRead: false, canWrite: false, source: 'EXPLICIT_DENY' };
                }
                return {
                  capability: cap,
                  canRead: g.canRead,
                  canWrite: g.canRead && g.canWrite,
                  source: 'EXPLICIT_GRANT',
                };
              }
              // Clinical/PHI data requires explicit authorization even for Super Admin
              if (CLINICAL_PATIENT_CAPABILITIES.has(cap)) {
                return { capability: cap, canRead: false, canWrite: false, source: 'DEFAULT_DENY' };
              }
              return { capability: cap, canRead: true, canWrite: true, source: 'SUPER_ADMIN' };
            }),
          };
        }),
      };
    }

    const adminParentByBranch = new Map<
      string,
      { canRead: boolean; canWrite: boolean; branchCode: string; branchName: string }
    >();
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

    const allBranchIds = new Set<string>([...adminParentByBranch.keys(), ...grantsByBranch.keys()]);

    const branches = Array.from(allBranchIds).map((branchId) => {
      const adminParent = adminParentByBranch.get(branchId);
      const grantEntry = grantsByBranch.get(branchId);
      const branchCode = adminParent?.branchCode ?? grantEntry?.branchCode ?? '';
      const branchName = adminParent?.branchName ?? grantEntry?.branchName ?? '';

      const capabilities: PatientCapabilityEvaluation[] = ALL_PATIENT_CAPABILITIES.map((cap) => {
        const g = grantEntry?.caps.get(cap);
        if (g) {
          if (g.isExplicitDeny || !g.canRead) {
            return { capability: cap, canRead: false, canWrite: false, source: 'EXPLICIT_DENY' };
          }
          return {
            capability: cap,
            canRead: g.canRead,
            canWrite: g.canRead && g.canWrite,
            source: 'EXPLICIT_GRANT',
          };
        }

        // Default-deny for ALL clinical/PHI, verification, merge approval, export, audit, archive
        // and for ALL employees (HR, receptionists, doctors, etc.) — explicit grants only!
        if (adminParent && !EXPLICIT_GRANT_ONLY_PATIENT_CAPABILITIES.has(cap)) {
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
      branches: branches.sort((a, b) => a.branchCode.localeCompare(b.branchCode)),
    };
  }

  public async hasCapability(
    userId: string,
    capability: PatientCapability,
    action: PatientAction,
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
    capability: PatientCapability,
    action: PatientAction,
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    await this.requireConfiguration(auth.organizationId, db);
    const allowed = await this.hasCapability(auth.userId, capability, action, branchId, db);
    if (!allowed) {
      throw ApiError.forbidden(
        `Missing required capability: ${capability} (${action})`,
        'PATIENT_FORBIDDEN',
      );
    }
  }

  public async getAccessibleBranchIds(
    auth: AdminAuthorizationContext,
    capability: PatientCapability,
    action: PatientAction = 'READ',
    db: PrismaDbClient = prisma,
  ): Promise<{ isSuperAdmin: boolean; branchIds: string[] }> {
    const access = await this.getEffectiveAccess(auth.userId, db);
    if (!access.configured) {
      throw ApiError.conflict(
        'Patient Management module is not configured for this organization.',
        'PATIENT_MODULE_NOT_CONFIGURED',
      );
    }
    const branchIds = access.branches
      .filter((b) => {
        const cap = b.capabilities.find((c) => c.capability === capability);
        return cap ? (action === 'WRITE' ? cap.canRead && cap.canWrite : cap.canRead) : false;
      })
      .map((b) => b.branchId);
    return { isSuperAdmin: access.isSuperAdmin, branchIds };
  }

  /**
   * Check whether the actor has access to a specific patient's organization & branch relationship.
   * For clinical access, also enforces explicit care relationship if the actor is a doctor without
   * organization-wide clinical override.
   */
  public async assertPatientBranchAccess(
    auth: AdminAuthorizationContext,
    patientId: string,
    capability: PatientCapability,
    action: PatientAction,
    db: PrismaDbClient = prisma,
  ) {
    await this.requireConfiguration(auth.organizationId, db);
    const patient = await db.patient.findFirst({
      where: { id: patientId, organizationId: auth.organizationId },
      include: { branchRelationships: { where: { status: 'ACTIVE' }, select: { branchId: true } } },
    });
    if (!patient) {
      throw ApiError.notFound('Patient not found in organization', 'PATIENT_NOT_FOUND');
    }

    const linkedBranchIds = new Set<string>([
      patient.registrationBranchId,
      ...patient.branchRelationships.map((br) => br.branchId),
    ]);

    const access = await this.getEffectiveAccess(auth.userId, db);
    if (!access.configured) {
      throw ApiError.conflict('Patient Management module is not configured', 'PATIENT_MODULE_NOT_CONFIGURED');
    }

    const matchingBranch = access.branches.find((b) => {
      if (!linkedBranchIds.has(b.branchId)) return false;
      const cap = b.capabilities.find((c) => c.capability === capability);
      return cap ? (action === 'WRITE' ? cap.canRead && cap.canWrite : cap.canRead) : false;
    });

    if (!matchingBranch) {
      throw ApiError.forbidden(
        `Access denied for patient (${capability} ${action}) in your assigned branches`,
        'PATIENT_FORBIDDEN',
      );
    }

    return patient;
  }

  /**
   * Verify if a doctor has an active, non-expired, non-revoked care relationship with a patient.
   * Checks both explicit `patient_care_relationships` and existing Phase 16 `clinical_encounters`.
   */
  public async verifyDoctorCareRelationship(
    organizationId: string,
    doctorId: string,
    patientId: string,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    if (!UUID_REGEX.test(organizationId) || !UUID_REGEX.test(doctorId) || !UUID_REGEX.test(patientId)) {
      return false;
    }

    const now = new Date();
    const [explicitRel, encounterCount] = await Promise.all([
      db.patientCareRelationship.count({
        where: {
          organizationId,
          doctorId,
          patientId,
          status: 'ACTIVE',
          revokedAt: null,
          validFrom: { lte: now },
          OR: [{ validUntil: null }, { validUntil: { gte: now } }],
        },
      }),
      db.clinicalEncounter.count({
        where: { organizationId, doctorId, patientId },
      }),
    ]);

    return explicitRel > 0 || encounterCount > 0;
  }

  public requireAccess(
    capability: PatientCapability,
    action: PatientAction,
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
            entityType: 'PatientCapability',
            entityId: branchId ? `${capability}:${branchId}` : capability,
            requestId: (res.locals as { requestId?: string }).requestId,
            ipAddress: extractClientIp(req.ip),
            userAgent: extractUserAgent(req.header('user-agent')),
            metadata: { capability, action, method: req.method, path: req.originalUrl },
          });
          throw ApiError.forbidden(
            `You do not have ${capability} ${action} permission`,
            'PATIENT_FORBIDDEN',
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
        capability: PatientCapability;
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
        select: { id: true },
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

      await tx.patientPermissionGrant.updateMany({
        where: { organizationId: auth.organizationId, userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date(), revokedBy: auth.userId },
      });

      const toCreate: Array<{
        organizationId: string;
        userId: string;
        branchId: string;
        capability: PatientCapability;
        canRead: boolean;
        canWrite: boolean;
        isExplicitDeny: boolean;
        grantedBy: string;
      }> = [];

      for (const branch of branches) {
        const seen = new Set<PatientCapability>();
        for (const p of branch.permissions) {
          if (seen.has(p.capability)) continue;
          seen.add(p.capability);
          const isDeny = Boolean(p.isExplicitDeny);
          toCreate.push({
            organizationId: auth.organizationId,
            userId: targetUserId,
            branchId: branch.branchId,
            capability: p.capability,
            canRead: isDeny ? false : p.canRead,
            canWrite: isDeny ? false : p.canRead && p.canWrite,
            isExplicitDeny: isDeny,
            grantedBy: auth.userId,
          });
        }
      }

      if (toCreate.length > 0) {
        await tx.patientPermissionGrant.createMany({ data: toCreate });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_PERMISSION_ASSIGNED',
          entityType: 'PatientPermissionGrant',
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
    const result = await prisma.patientPermissionGrant.updateMany({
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
      action: 'PATIENT_PERMISSION_REVOKED',
      entityType: 'PatientPermissionGrant',
      entityId: targetUserId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { revokedCount: result.count, branchId: branchId ?? null },
    });

    return { revokedCount: result.count };
  }
}

export const patientAccessService = new PatientAccessService();
