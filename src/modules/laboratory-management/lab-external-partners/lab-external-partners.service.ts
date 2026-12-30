import type { LabMasterStatus } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { labAccessService } from '../lab-access/lab-access.service.js';
import { isPrismaUniqueError, money } from '../lab.constants.js';

export class LabExternalPartnersService {
  public async createPartner(
    auth: AdminAuthorizationContext,
    input: {
      partnerCode: string;
      laboratoryName: string;
      contactPerson?: string;
      email?: string;
      contactNumber?: string;
      address?: string;
      agreementReference?: string;
      dataSharingAllowed?: boolean;
      branchIds?: string[];
      services?: Array<{ testId: string; partnerCost: string | number }>;
    },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_EXTERNAL_PARTNER_MANAGE', 'WRITE');
    try {
      const partner = await prisma.labExternalPartner.create({
        data: {
          organizationId: auth.organizationId,
          partnerCode: input.partnerCode.trim().toUpperCase(),
          laboratoryName: input.laboratoryName.trim(),
          contactPerson: input.contactPerson?.trim() ?? null,
          email: input.email?.trim() ?? null,
          contactNumber: input.contactNumber?.trim() ?? null,
          address: input.address?.trim() ?? null,
          agreementReference: input.agreementReference?.trim() ?? null,
          dataSharingAllowed: Boolean(input.dataSharingAllowed),
          createdBy: auth.userId,
          ...(input.branchIds?.length
            ? {
                branches: {
                  createMany: {
                    data: Array.from(new Set(input.branchIds)).map((branchId) => ({
                      organizationId: auth.organizationId,
                      branchId,
                    })),
                  },
                },
              }
            : {}),
          ...(input.services?.length
            ? {
                services: {
                  createMany: {
                    data: input.services.map((s) => ({ testId: s.testId, partnerCost: money(s.partnerCost) })),
                  },
                },
              }
            : {}),
        },
        include: { branches: true, services: true },
      });

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'LAB_EXTERNAL_PARTNER_CREATED',
        entityType: 'LabExternalPartner',
        entityId: partner.id,
        requestId: meta.requestId,
      });

      return partner;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('External partner code already exists', 'LAB_PARTNER_EXISTS');
      }
      throw err;
    }
  }

  public async listPartners(auth: AdminAuthorizationContext, status?: LabMasterStatus) {
    await labAccessService.assertCapability(auth, 'LAB_EXTERNAL_PARTNER_MANAGE', 'READ');
    return prisma.labExternalPartner.findMany({
      where: { organizationId: auth.organizationId, ...(status ? { status } : {}) },
      include: {
        branches: { include: { branch: { select: { id: true, branchCode: true, branchName: true } } } },
        services: { include: { test: { select: { id: true, testCode: true, testName: true } } } },
        _count: { select: { orders: true } },
      },
      orderBy: { laboratoryName: 'asc' },
    });
  }

  public async updatePartner(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      laboratoryName?: string;
      contactPerson?: string;
      email?: string;
      contactNumber?: string;
      address?: string;
      agreementReference?: string;
      dataSharingAllowed?: boolean;
      status?: LabMasterStatus;
    },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_EXTERNAL_PARTNER_MANAGE', 'WRITE');
    const existing = await prisma.labExternalPartner.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw ApiError.notFound('External partner not found', 'LAB_PARTNER_NOT_FOUND');

    const updated = await prisma.labExternalPartner.update({
      where: { id },
      data: {
        ...(input.laboratoryName ? { laboratoryName: input.laboratoryName.trim() } : {}),
        ...(input.contactPerson !== undefined ? { contactPerson: input.contactPerson.trim() } : {}),
        ...(input.email !== undefined ? { email: input.email.trim() } : {}),
        ...(input.contactNumber !== undefined ? { contactNumber: input.contactNumber.trim() } : {}),
        ...(input.address !== undefined ? { address: input.address.trim() } : {}),
        ...(input.agreementReference !== undefined ? { agreementReference: input.agreementReference.trim() } : {}),
        ...(input.dataSharingAllowed !== undefined ? { dataSharingAllowed: input.dataSharingAllowed } : {}),
        ...(input.status ? { status: input.status } : {}),
        updatedBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_EXTERNAL_PARTNER_UPDATED',
      entityType: 'LabExternalPartner',
      entityId: id,
      requestId: meta.requestId,
    });

    return updated;
  }
}

export const labExternalPartnersService = new LabExternalPartnersService();
