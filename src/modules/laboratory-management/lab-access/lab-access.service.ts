import type { LabCapability, LabOperationalRole } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';

/**
 * Default-deny, organization- and branch-scoped Laboratory authorization service.
 * Enforces:
 * - Immediate access revocation when lab staff profile is SUSPENDED/INACTIVE.
 * - Explicit deny overrides any grant.
 * - Clinical report signing (LAB_REPORT_APPROVE) requires BOTH explicit capability
 *   AND active authorized professional role/flag (admin access alone does NOT grant signing rights).
 */
export const ROLE_DEFAULT_READ_WRITE: Record<
  LabOperationalRole,
  Partial<Record<LabCapability, { read: boolean; write: boolean }>>
> = {
  LAB_ADMIN: {
    LAB_CONFIGURATION_MANAGE: { read: true, write: true },
    LAB_EMPLOYEE_ASSIGN: { read: true, write: true },
    LAB_CATEGORY_MANAGE: { read: true, write: true },
    LAB_TEST_MASTER_MANAGE: { read: true, write: true },
    LAB_PRICING_MANAGE: { read: true, write: true },
    LAB_PACKAGE_MANAGE: { read: true, write: true },
    LAB_ORDER_CREATE: { read: true, write: true },
    LAB_ORDER_READ: { read: true, write: true },
    LAB_ORDER_UPDATE: { read: true, write: true },
    LAB_ORDER_CANCEL: { read: true, write: true },
    LAB_STATUS_UPDATE: { read: true, write: true },
    LAB_REPORT_UPLOAD: { read: true, write: true },
    LAB_REPORT_READ: { read: true, write: false },
    LAB_REPORT_RELEASE: { read: true, write: true },
    LAB_EXTERNAL_PARTNER_MANAGE: { read: true, write: true },
    LAB_BILLING_VIEW: { read: true, write: false },
    LAB_PAYMENT_COLLECT: { read: true, write: true },
    LAB_DASHBOARD_READ: { read: true, write: false },
    LAB_REPORT_EXPORT: { read: true, write: true },
    LAB_AUDIT_READ: { read: true, write: false },
    // Intentionally NO LAB_REPORT_APPROVE or LAB_REPORT_REVIEW by default for LAB_ADMIN!
  },
  LAB_COORDINATOR: {
    LAB_ORDER_CREATE: { read: true, write: true },
    LAB_ORDER_READ: { read: true, write: false },
    LAB_ORDER_UPDATE: { read: true, write: true },
    LAB_ORDER_CANCEL: { read: true, write: true },
    LAB_STATUS_UPDATE: { read: true, write: true },
    LAB_REPORT_READ: { read: true, write: false },
    LAB_BILLING_VIEW: { read: true, write: false },
    LAB_PAYMENT_COLLECT: { read: true, write: true },
    LAB_DASHBOARD_READ: { read: true, write: false },
  },
  LAB_TECHNICIAN: {
    LAB_ORDER_READ: { read: true, write: false },
    LAB_ORDER_UPDATE: { read: true, write: true },
    LAB_STATUS_UPDATE: { read: true, write: true },
    LAB_REPORT_UPLOAD: { read: true, write: true },
    LAB_REPORT_READ: { read: true, write: false },
    LAB_DASHBOARD_READ: { read: true, write: false },
  },
  AUTHORIZED_REVIEWER: {
    LAB_ORDER_READ: { read: true, write: false },
    LAB_REPORT_READ: { read: true, write: false },
    LAB_REPORT_REVIEW: { read: true, write: true },
    LAB_REPORT_APPROVE: { read: true, write: true },
    LAB_REPORT_RELEASE: { read: true, write: true },
    LAB_REPORT_CORRECT: { read: true, write: true },
    LAB_DASHBOARD_READ: { read: true, write: false },
  },
  PATHOLOGIST: {
    LAB_ORDER_READ: { read: true, write: false },
    LAB_REPORT_READ: { read: true, write: false },
    LAB_REPORT_REVIEW: { read: true, write: true },
    LAB_REPORT_APPROVE: { read: true, write: true },
    LAB_REPORT_RELEASE: { read: true, write: true },
    LAB_REPORT_CORRECT: { read: true, write: true },
    LAB_DASHBOARD_READ: { read: true, write: false },
    LAB_AUDIT_READ: { read: true, write: false },
  },
};

export class LabAccessService {
  public async getConfiguration(organizationId: string) {
    return prisma.labConfiguration.findUnique({
      where: { organizationId },
      include: { erpModule: { select: { id: true, moduleName: true } } },
    });
  }

  public async requireConfiguration(organizationId: string) {
    const cfg = await this.getConfiguration(organizationId);
    if (!cfg) {
      throw ApiError.badRequest(
        'Laboratory module is not configured for this organization. Call PUT /api/v1/lab/configuration first.',
        'LAB_MODULE_NOT_CONFIGURED',
      );
    }
    return cfg;
  }

  public async configureModule(
    auth: AdminAuthorizationContext,
    input: {
      erpModuleId: string;
      orderPrefix?: string;
      reportPrefix?: string;
      staffCodePrefix?: string;
      allowWalkInOrders?: boolean;
      requireApprovalBeforeRelease?: boolean;
      allowExternalReferrals?: boolean;
      maxReportSizeMb?: number;
      defaultTimezone?: string;
      currency?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      await this.assertCapability(auth, 'LAB_CONFIGURATION_MANAGE', 'WRITE');
    }

    const mod = await prisma.erpModule.findFirst({
      where: { id: input.erpModuleId, organizationId: auth.organizationId },
    });
    if (!mod) {
      throw ApiError.notFound('ERP module not found', 'ERP_MODULE_NOT_FOUND');
    }

    const cfg = await prisma.labConfiguration.upsert({
      where: { organizationId: auth.organizationId },
      create: {
        organizationId: auth.organizationId,
        erpModuleId: input.erpModuleId,
        orderPrefix: input.orderPrefix?.trim().toUpperCase() ?? 'LAB',
        reportPrefix: input.reportPrefix?.trim().toUpperCase() ?? 'LREP',
        staffCodePrefix: input.staffCodePrefix?.trim().toUpperCase() ?? 'LAB-EMP',
        allowWalkInOrders: input.allowWalkInOrders ?? true,
        requireApprovalBeforeRelease: input.requireApprovalBeforeRelease ?? true,
        allowExternalReferrals: input.allowExternalReferrals ?? true,
        maxReportSizeMb: input.maxReportSizeMb ?? 15,
        defaultTimezone: input.defaultTimezone ?? 'Asia/Kolkata',
        currency: input.currency?.toUpperCase() ?? 'INR',
        configuredBy: auth.userId,
      },
      update: {
        erpModuleId: input.erpModuleId,
        ...(input.orderPrefix ? { orderPrefix: input.orderPrefix.trim().toUpperCase() } : {}),
        ...(input.reportPrefix ? { reportPrefix: input.reportPrefix.trim().toUpperCase() } : {}),
        ...(input.staffCodePrefix ? { staffCodePrefix: input.staffCodePrefix.trim().toUpperCase() } : {}),
        ...(input.allowWalkInOrders !== undefined ? { allowWalkInOrders: input.allowWalkInOrders } : {}),
        ...(input.requireApprovalBeforeRelease !== undefined
          ? { requireApprovalBeforeRelease: input.requireApprovalBeforeRelease }
          : {}),
        ...(input.allowExternalReferrals !== undefined
          ? { allowExternalReferrals: input.allowExternalReferrals }
          : {}),
        ...(input.maxReportSizeMb !== undefined ? { maxReportSizeMb: input.maxReportSizeMb } : {}),
        ...(input.defaultTimezone ? { defaultTimezone: input.defaultTimezone } : {}),
        ...(input.currency ? { currency: input.currency.toUpperCase() } : {}),
        updatedBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_CONFIGURATION_UPDATED',
      entityType: 'LabConfiguration',
      entityId: cfg.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return cfg;
  }

  public async grantCapability(
    auth: AdminAuthorizationContext,
    input: {
      userId: string;
      branchId?: string | null;
      capability: LabCapability;
      canRead: boolean;
      canWrite: boolean;
      isDeny: boolean;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      await this.assertCapability(auth, 'LAB_EMPLOYEE_ASSIGN', 'WRITE', input.branchId ?? undefined);
    }

    const user = await prisma.user.findFirst({
      where: { id: input.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!user) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');

    if (input.branchId) {
      const branch = await prisma.branch.findFirst({
        where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
    }

    const grant = await prisma.labPermissionGrant.create({
      data: {
        organizationId: auth.organizationId,
        userId: input.userId,
        branchId: input.branchId ?? null,
        capability: input.capability,
        canRead: input.canRead,
        canWrite: input.canWrite,
        isDeny: input.isDeny,
        reason: input.reason?.trim() ?? null,
        grantedBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_PERMISSION_GRANTED',
      entityType: 'LabPermissionGrant',
      entityId: grant.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        targetUserId: input.userId,
        branchId: input.branchId ?? null,
        capability: input.capability,
        isDeny: input.isDeny,
      },
    });

    return grant;
  }

  public async hasCapability(
    auth: AdminAuthorizationContext,
    capability: LabCapability,
    mode: 'READ' | 'WRITE',
    branchId?: string,
  ): Promise<boolean> {
    // Check explicit deny first (even against role defaults)
    const staff = await prisma.labStaffProfile.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfile: { userId: auth.userId },
      },
      include: {
        branchAssignments: { where: { isActive: true, revokedAt: null } },
      },
    });

    // Immediate revocation if a lab staff record exists and is suspended/inactive
    if (staff && staff.status !== 'ACTIVE') {
      if (!auth.isSuperAdmin) return false;
    }

    if (auth.isSuperAdmin) {
      // Administrative Super Admin has operational access, EXCEPT clinical report signing
      // which requires an authorized professional grant or pathologist/reviewer role.
      if (capability === 'LAB_REPORT_APPROVE' && mode === 'WRITE') {
        if (staff && staff.status === 'ACTIVE' && staff.canSignReports) {
          return true;
        }
        const explicitGrant = await prisma.labPermissionGrant.findFirst({
          where: {
            organizationId: auth.organizationId,
            userId: auth.userId,
            capability: 'LAB_REPORT_APPROVE',
            revokedAt: null,
            isDeny: false,
            canWrite: true,
            OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])],
          },
        });
        return Boolean(explicitGrant);
      }
      return true;
    }

    const grants = await prisma.labPermissionGrant.findMany({
      where: {
        organizationId: auth.organizationId,
        userId: auth.userId,
        capability,
        revokedAt: null,
        OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])],
      },
    });

    if (grants.some((g) => g.isDeny)) return false;

    const granted = grants.some((g) => (mode === 'WRITE' ? g.canWrite : g.canRead || g.canWrite));
    if (granted) {
      if (capability === 'LAB_REPORT_APPROVE' && mode === 'WRITE') {
        // Explicit signing grant must accompany active staff with canSignReports
        if (staff && staff.status === 'ACTIVE' && !staff.canSignReports) {
          return false;
        }
      }
      return true;
    }

    if (staff && staff.status === 'ACTIVE') {
      if (branchId && !staff.branchAssignments.some((b) => b.branchId === branchId)) {
        return false;
      }
      const rolePerm = ROLE_DEFAULT_READ_WRITE[staff.operationalRole]?.[capability];
      if (!rolePerm) return false;
      if (capability === 'LAB_REPORT_APPROVE' && mode === 'WRITE' && !staff.canSignReports) {
        return false;
      }
      return mode === 'WRITE' ? rolePerm.write : rolePerm.read || rolePerm.write;
    }

    return false;
  }

  public async assertCapability(
    auth: AdminAuthorizationContext,
    capability: LabCapability,
    mode: 'READ' | 'WRITE',
    branchId?: string,
  ): Promise<void> {
    const allowed = await this.hasCapability(auth, capability, mode, branchId);
    if (!allowed) {
      throw ApiError.forbidden(
        capability === 'LAB_REPORT_APPROVE'
          ? 'Clinical report approval requires authorized signing credentials and LAB_REPORT_APPROVE permission.'
          : `Missing laboratory permission: ${capability} (${mode})`,
        'LAB_PERMISSION_DENIED',
      );
    }
  }

  public async getAccessibleBranchIds(auth: AdminAuthorizationContext): Promise<string[] | null> {
    if (auth.isSuperAdmin) return null; // All branches in org
    const staff = await prisma.labStaffProfile.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfile: { userId: auth.userId },
        status: 'ACTIVE',
      },
      include: { branchAssignments: { where: { isActive: true, revokedAt: null } } },
    });
    const grants = await prisma.labPermissionGrant.findMany({
      where: { organizationId: auth.organizationId, userId: auth.userId, revokedAt: null, isDeny: false },
      select: { branchId: true },
    });
    if (grants.some((g) => g.branchId === null)) return null;
    const set = new Set<string>();
    staff?.branchAssignments.forEach((b) => set.add(b.branchId));
    grants.forEach((g) => {
      if (g.branchId) set.add(g.branchId);
    });
    return Array.from(set);
  }
}

export const labAccessService = new LabAccessService();
