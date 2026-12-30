import type { LabOperationalRole } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { labAccessService } from '../lab-access/lab-access.service.js';
import { isPrismaUniqueError, nextLabStaffCode, parseIsoDateOnly } from '../lab.constants.js';

export class LabEmployeesService {
  public async assignEmployee(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      operationalRole: LabOperationalRole;
      branchIds: string[];
      primaryBranchId?: string;
      qualification?: string;
      registrationReference?: string;
      canSignReports?: boolean;
      effectiveFrom?: string;
      effectiveTo?: string;
      remarks?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_EMPLOYEE_ASSIGN', 'WRITE');
    const cfg = await labAccessService.requireConfiguration(auth.organizationId);

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      include: { user: { select: { id: true, fullName: true, email: true, isActive: true } } },
    });
    if (!emp) throw ApiError.notFound('Employee profile not found', 'EMPLOYEE_NOT_FOUND');

    const branches = await prisma.branch.findMany({
      where: { id: { in: input.branchIds }, organizationId: auth.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (branches.length !== new Set(input.branchIds).size) {
      throw ApiError.badRequest('One or more branch IDs are invalid', 'INVALID_BRANCH');
    }

    // Only Pathologist / Authorized Reviewer may receive default canSignReports=true
    const maySign =
      input.canSignReports !== undefined
        ? Boolean(input.canSignReports)
        : input.operationalRole === 'PATHOLOGIST' || input.operationalRole === 'AUTHORIZED_REVIEWER';

    try {
      const created = await prisma.$transaction(async (tx) => {
        const labStaffCode = await nextLabStaffCode(tx, auth.organizationId, cfg.staffCodePrefix);
        const profile = await tx.labStaffProfile.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            labStaffCode,
            operationalRole: input.operationalRole,
            qualification: input.qualification?.trim() ?? null,
            registrationReference: input.registrationReference?.trim() ?? null,
            canSignReports: maySign,
            status: 'ACTIVE',
            effectiveFrom: input.effectiveFrom ? parseIsoDateOnly(input.effectiveFrom) : new Date(),
            effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
            remarks: input.remarks?.trim() ?? null,
            createdBy: auth.userId,
            branchAssignments: {
              createMany: {
                data: Array.from(new Set(input.branchIds)).map((branchId, idx) => ({
                  organizationId: auth.organizationId,
                  branchId,
                  isPrimary: input.primaryBranchId ? branchId === input.primaryBranchId : idx === 0,
                  isActive: true,
                  assignedBy: auth.userId,
                })),
              },
            },
          },
          include: {
            employeeProfile: {
              select: {
                id: true,
                employeeCode: true,
                userId: true,
                user: { select: { fullName: true, email: true, mobile: true, isActive: true } },
              },
            },
            branchAssignments: {
              include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
            },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LAB_STAFF_CREATED',
            entityType: 'LabStaffProfile',
            entityId: profile.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { labStaffCode, employeeCode: emp.employeeCode, operationalRole: input.operationalRole },
          },
          tx,
        );

        return profile;
      });
      return created;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('This employee is already registered as laboratory staff', 'LAB_STAFF_EXISTS');
      }
      throw err;
    }
  }

  public async listStaff(
    auth: AdminAuthorizationContext,
    filters: { branchId?: string; operationalRole?: LabOperationalRole; status?: string },
  ) {
    await labAccessService.assertCapability(auth, 'LAB_EMPLOYEE_ASSIGN', 'READ', filters.branchId);
    return prisma.labStaffProfile.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(filters.operationalRole ? { operationalRole: filters.operationalRole } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.branchId
          ? { branchAssignments: { some: { branchId: filters.branchId, isActive: true, revokedAt: null } } }
          : {}),
      },
      include: {
        employeeProfile: {
          select: {
            id: true,
            employeeCode: true,
            userId: true,
            user: { select: { fullName: true, email: true, mobile: true, isActive: true } },
          },
        },
        branchAssignments: {
          where: { isActive: true, revokedAt: null },
          include: { branch: { select: { id: true, branchCode: true, branchName: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async updateStaffStatus(
    auth: AdminAuthorizationContext,
    labStaffId: string,
    input: { status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE'; remarks?: string; canSignReports?: boolean; operationalRole?: LabOperationalRole },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_EMPLOYEE_ASSIGN', 'WRITE');
    const existing = await prisma.labStaffProfile.findFirst({
      where: { id: labStaffId, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Lab staff profile not found', 'LAB_STAFF_NOT_FOUND');

    const updated = await prisma.labStaffProfile.update({
      where: { id: labStaffId },
      data: {
        status: input.status,
        ...(input.operationalRole ? { operationalRole: input.operationalRole } : {}),
        ...(input.canSignReports !== undefined ? { canSignReports: input.canSignReports } : {}),
        ...(input.remarks !== undefined ? { remarks: input.remarks.trim() } : {}),
        updatedBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: input.status === 'SUSPENDED' ? 'LAB_STAFF_SUSPENDED' : 'LAB_STAFF_UPDATED',
      entityType: 'LabStaffProfile',
      entityId: labStaffId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { status: input.status, previousStatus: existing.status },
    });

    return updated;
  }
}

export const labEmployeesService = new LabEmployeesService();
