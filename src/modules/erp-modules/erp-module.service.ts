import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import { auditService } from '../audit/audit.service.js';
import { erpModuleRepository } from './erp-module.repository.js';
import type {
  CreateErpModuleInput,
  ErpModuleAuthorizationContext,
  ErpModuleDto,
  ListErpModulesQuery,
  ListErpModulesResultDto,
  RequestAuditMeta,
} from './erp-module.types.js';

function isUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }

  const record = err as {
    code?: unknown;
    meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
    cause?: { code?: unknown };
  };

  if (record.code === 'P2002' || record.code === '23505') {
    return true;
  }

  if (record.cause?.code === '23505') {
    return true;
  }

  if (record.meta?.driverAdapterError?.cause?.originalCode === '23505') {
    return true;
  }

  return false;
}

function mapErpModuleToDto(record: {
  id: string;
  moduleName: string;
  createdAt: Date;
}): ErpModuleDto {
  return {
    id: record.id,
    moduleName: record.moduleName,
    createdAt: record.createdAt.toISOString(),
  };
}

export class ErpModuleService {
  /**
   * Centralized authorization check designed so future dynamic permission-based
   * RBAC can be plugged in here without rewriting module business logic.
   */
  private assertCanManageModules(auth: ErpModuleAuthorizationContext): void {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
  }

  public async createModule(
    auth: ErpModuleAuthorizationContext,
    input: CreateErpModuleInput,
    auditMeta: RequestAuditMeta,
  ): Promise<ErpModuleDto> {
    this.assertCanManageModules(auth);

    try {
      const created = await prisma.$transaction(async (tx) => {
        const existing = await erpModuleRepository.findByNormalizedName(
          auth.organizationId,
          input.moduleName,
          tx,
        );

        if (existing) {
          throw ApiError.conflict(
            'A module with this name already exists',
            'MODULE_ALREADY_EXISTS',
          );
        }

        const erpModule = await erpModuleRepository.create(
          {
            organizationId: auth.organizationId,
            moduleName: input.moduleName,
            createdBy: auth.userId,
          },
          tx,
        );

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'MODULE_CREATED',
            entityType: 'ErpModule',
            entityId: erpModule.id,
            requestId: auditMeta.requestId,
            ipAddress: auditMeta.ipAddress,
            userAgent: auditMeta.userAgent,
            metadata: {
              moduleId: erpModule.id,
              moduleName: erpModule.moduleName,
            },
          },
          tx,
        );

        return erpModule;
      });

      return mapErpModuleToDto(created);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw ApiError.conflict(
          'A module with this name already exists',
          'MODULE_ALREADY_EXISTS',
        );
      }
      throw err;
    }
  }

  public async listModules(
    auth: ErpModuleAuthorizationContext,
    query: ListErpModulesQuery,
  ): Promise<ListErpModulesResultDto> {
    this.assertCanManageModules(auth);

    const modules = await erpModuleRepository.findMany(auth.organizationId, query.search);

    return {
      totalModules: modules.length,
      modules: modules.map(mapErpModuleToDto),
    };
  }
}

export const erpModuleService = new ErpModuleService();
