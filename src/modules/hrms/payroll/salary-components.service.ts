import type { Prisma, SalaryCalculationType, SalaryComponentType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { isPrismaUniqueError, normalizeComparisonKey, normalizeDisplayName } from '../hrms.constants.js';
import { validateComponentFlags } from './salary-formula.engine.js';

function defaultFlagsForType(type: SalaryComponentType) {
  switch (type) {
    case 'EARNING':
      return { includeInGross: true, includeInCTC: true, affectsNetPay: true };
    case 'DEDUCTION':
      return { includeInGross: false, includeInCTC: false, affectsNetPay: true };
    case 'EMPLOYER_COST':
      return { includeInGross: false, includeInCTC: true, affectsNetPay: false };
    case 'INFORMATIONAL':
      return { includeInGross: false, includeInCTC: false, affectsNetPay: false };
  }
}

export class SalaryComponentsService {
  private async nextComponentCode(tx: Prisma.TransactionClient, organizationId: string): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "salary_component_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "salary_component_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const seq = rows[0]?.last_value ?? 1;
    return `SAL-CMP-${String(seq).padStart(4, '0')}`;
  }

  public async requireCapability(auth: AdminAuthorizationContext, capability: 'HR_SALARY_COMPONENTS', action: 'READ' | 'WRITE') {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return;
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, capability, action);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit ${capability} ${action} permission required`, 'FORBIDDEN');
    }
  }

  public async create(
    auth: AdminAuthorizationContext,
    input: {
      componentCode?: string;
      componentName: string;
      componentType: SalaryComponentType;
      calculationType: SalaryCalculationType;
      description?: string | null;
      isRecurring: boolean;
      isProratable: boolean;
      includeInGross?: boolean;
      includeInCTC?: boolean;
      affectsNetPay?: boolean;
      isTaxableMetadata: boolean;
      isStatutoryComponent: boolean;
      displayOrder: number;
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'HR_SALARY_COMPONENTS', 'WRITE');
    const defaults = defaultFlagsForType(input.componentType);
    const flags = {
      componentType: input.componentType,
      includeInGross: input.includeInGross ?? defaults.includeInGross,
      includeInCTC: input.includeInCTC ?? defaults.includeInCTC,
      affectsNetPay: input.affectsNetPay ?? defaults.affectsNetPay,
    };
    validateComponentFlags(flags);

    const componentName = normalizeDisplayName(input.componentName);
    const normalizedName = normalizeComparisonKey(componentName);

    try {
      return await prisma.$transaction(async (tx) => {
        const componentCode = input.componentCode
          ? input.componentCode.trim().toUpperCase()
          : await this.nextComponentCode(tx, auth.organizationId);

        const created = await tx.salaryComponent.create({
          data: {
            organizationId: auth.organizationId,
            componentCode,
            componentName,
            normalizedName,
            componentType: input.componentType,
            calculationType: input.calculationType,
            description: input.description ?? null,
            isRecurring: input.isRecurring,
            isProratable: input.isProratable,
            includeInGross: flags.includeInGross,
            includeInCTC: flags.includeInCTC,
            affectsNetPay: flags.affectsNetPay,
            isTaxableMetadata: input.isTaxableMetadata,
            isStatutoryComponent: input.isStatutoryComponent,
            displayOrder: input.displayOrder,
            createdBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SALARY_COMPONENT_CREATED',
            entityType: 'SalaryComponent',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              componentCode: created.componentCode,
              componentType: created.componentType,
              calculationType: created.calculationType,
            },
          },
          tx,
        );

        return created;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A salary component with the same name or code already exists in this organization',
          'DUPLICATE_SALARY_COMPONENT',
        );
      }
      throw err;
    }
  }

  public async list(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      search?: string;
      componentType?: SalaryComponentType;
      calculationType?: SalaryCalculationType;
      isActive?: boolean;
      includeDeleted?: boolean;
    },
  ) {
    await this.requireCapability(auth, 'HR_SALARY_COMPONENTS', 'READ');
    const where: Prisma.SalaryComponentWhereInput = {
      organizationId: auth.organizationId,
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.componentType ? { componentType: query.componentType } : {}),
      ...(query.calculationType ? { calculationType: query.calculationType } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { componentName: { contains: query.search, mode: 'insensitive' } },
              { componentCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(200, Number(query.limit) || 20));
    const [total, items] = await Promise.all([
      prisma.salaryComponent.count({ where }),
      prisma.salaryComponent.findMany({
        where,
        orderBy: [{ displayOrder: 'asc' }, { componentCode: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return { items, pagination: { page, limit, total } };
  }

  public async getById(auth: AdminAuthorizationContext, id: string) {
    await this.requireCapability(auth, 'HR_SALARY_COMPONENTS', 'READ');
    const component = await prisma.salaryComponent.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!component) {
      throw ApiError.notFound('Salary component not found', 'SALARY_COMPONENT_NOT_FOUND');
    }
    return component;
  }

  public async update(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      componentName?: string;
      description?: string | null;
      isRecurring?: boolean;
      isProratable?: boolean;
      includeInGross?: boolean;
      includeInCTC?: boolean;
      affectsNetPay?: boolean;
      isTaxableMetadata?: boolean;
      isStatutoryComponent?: boolean;
      displayOrder?: number;
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'HR_SALARY_COMPONENTS', 'WRITE');
    const existing = await prisma.salaryComponent.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) {
      throw ApiError.notFound('Salary component not found', 'SALARY_COMPONENT_NOT_FOUND');
    }

    const nextFlags = {
      componentType: existing.componentType,
      includeInGross: input.includeInGross ?? existing.includeInGross,
      includeInCTC: input.includeInCTC ?? existing.includeInCTC,
      affectsNetPay: input.affectsNetPay ?? existing.affectsNetPay,
    };
    validateComponentFlags(nextFlags);

    const componentName = input.componentName
      ? normalizeDisplayName(input.componentName)
      : existing.componentName;
    const normalizedName = normalizeComparisonKey(componentName);

    try {
      return await prisma.$transaction(async (tx) => {
        const updated = await tx.salaryComponent.update({
          where: { id },
          data: {
            componentName,
            normalizedName,
            description: input.description !== undefined ? input.description : existing.description,
            isRecurring: input.isRecurring ?? existing.isRecurring,
            isProratable: input.isProratable ?? existing.isProratable,
            includeInGross: nextFlags.includeInGross,
            includeInCTC: nextFlags.includeInCTC,
            affectsNetPay: nextFlags.affectsNetPay,
            isTaxableMetadata: input.isTaxableMetadata ?? existing.isTaxableMetadata,
            isStatutoryComponent: input.isStatutoryComponent ?? existing.isStatutoryComponent,
            displayOrder: input.displayOrder ?? existing.displayOrder,
            updatedBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SALARY_COMPONENT_UPDATED',
            entityType: 'SalaryComponent',
            entityId: id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { componentCode: updated.componentCode },
          },
          tx,
        );

        return updated;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A salary component with the same name already exists',
          'DUPLICATE_SALARY_COMPONENT',
        );
      }
      throw err;
    }
  }

  public async setStatus(
    auth: AdminAuthorizationContext,
    id: string,
    isActive: boolean,
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'HR_SALARY_COMPONENTS', 'WRITE');
    const existing = await prisma.salaryComponent.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) {
      throw ApiError.notFound('Salary component not found', 'SALARY_COMPONENT_NOT_FOUND');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.salaryComponent.update({
        where: { id },
        data: { isActive, updatedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_COMPONENT_STATUS_CHANGED',
          entityType: 'SalaryComponent',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { componentCode: updated.componentCode, isActive },
        },
        tx,
      );
      return updated;
    });
  }

  public async softDelete(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await this.requireCapability(auth, 'HR_SALARY_COMPONENTS', 'WRITE');
    const existing = await prisma.salaryComponent.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) {
      throw ApiError.notFound('Salary component not found', 'SALARY_COMPONENT_NOT_FOUND');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.salaryComponent.update({
        where: { id },
        data: { isActive: false, deletedAt: new Date(), updatedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_COMPONENT_DELETED',
          entityType: 'SalaryComponent',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { componentCode: updated.componentCode },
        },
        tx,
      );
      return updated;
    });
  }

  public async restore(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await this.requireCapability(auth, 'HR_SALARY_COMPONENTS', 'WRITE');
    const existing = await prisma.salaryComponent.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: { not: null } },
    });
    if (!existing) {
      throw ApiError.notFound('Deleted salary component not found', 'SALARY_COMPONENT_NOT_FOUND');
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const updated = await tx.salaryComponent.update({
          where: { id },
          data: { isActive: true, deletedAt: null, updatedBy: auth.userId },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SALARY_COMPONENT_RESTORED',
            entityType: 'SalaryComponent',
            entityId: id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { componentCode: updated.componentCode },
          },
          tx,
        );
        return updated;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Cannot restore component because an active component with the same name already exists',
          'DUPLICATE_SALARY_COMPONENT',
        );
      }
      throw err;
    }
  }
}

export const salaryComponentsService = new SalaryComponentsService();
