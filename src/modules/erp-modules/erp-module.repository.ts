import type { ErpModule, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';

export type ErpModuleSummaryRecord = Pick<ErpModule, 'id' | 'moduleName' | 'createdAt'>;

export class ErpModuleRepository {
  /**
   * Matches the PostgreSQL unique expression index:
   * ("organization_id", LOWER(REGEXP_REPLACE(BTRIM("module_name"), '[[:space:]]+', ' ', 'g')))
   */
  public async findByNormalizedName(
    organizationId: string,
    moduleName: string,
    db: PrismaDbClient = prisma,
  ): Promise<{ id: string } | null> {
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "erp_modules"
      WHERE "organization_id" = ${organizationId}::uuid
        AND LOWER(REGEXP_REPLACE(BTRIM("module_name"), '[[:space:]]+', ' ', 'g'))
          = LOWER(REGEXP_REPLACE(BTRIM(${moduleName}), '[[:space:]]+', ' ', 'g'))
      LIMIT 1
    `;
    return rows[0] ?? null;
  }

  public async create(
    data: {
      organizationId: string;
      moduleName: string;
      createdBy: string;
    },
    db: PrismaDbClient,
  ): Promise<ErpModuleSummaryRecord> {
    return db.erpModule.create({
      data,
      select: {
        id: true,
        moduleName: true,
        createdAt: true,
      },
    });
  }

  public async findMany(
    organizationId: string,
    search?: string,
  ): Promise<ErpModuleSummaryRecord[]> {
    const where: Prisma.ErpModuleWhereInput = {
      organizationId,
    };

    if (search) {
      where.moduleName = {
        contains: search,
        mode: 'insensitive',
      };
    }

    return prisma.erpModule.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        moduleName: true,
        createdAt: true,
      },
    });
  }
}

export const erpModuleRepository = new ErpModuleRepository();
