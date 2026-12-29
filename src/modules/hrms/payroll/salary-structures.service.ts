import {
  Prisma,
  type EmploymentType,
  type PayrollRoundingMethod,
  type SalaryApplicabilityType,
  type SalaryBasis,
  type SalaryCalculationType,
  type SalaryStructureStatus,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  normalizeComparisonKey,
  normalizeDisplayName,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { d, formatMoneyOrNull } from './payroll-decimal.js';
import {
  evaluateSalaryFormula,
  resolveComponentTopologicalOrder,
  serializeFormulaResult,
  type FormulaComponentNode,
} from './salary-formula.engine.js';

export interface StructureComponentInput {
  salaryComponentId: string;
  calculationType: SalaryCalculationType;
  fixedAmount?: string | null;
  percentageValue?: string | null;
  baseComponentId?: string | null;
  baseComponentIds?: string[] | null;
  perDayRate?: string | null;
  perHourRate?: string | null;
  overtimeMultiplier?: string | null;
  minAmount?: string | null;
  maxAmount?: string | null;
  isProratableOverride?: boolean | null;
  isMandatory?: boolean;
  displayOrder?: number;
}

export interface StructureApplicabilityInput {
  applicabilityType: SalaryApplicabilityType;
  branchId?: string | null;
  departmentId?: string | null;
  designationId?: string | null;
  employmentType?: EmploymentType | null;
  employeeProfileId?: string | null;
}

export function serializeStructureComponent(c: {
  id: string;
  salaryComponentId: string;
  calculationType: SalaryCalculationType;
  fixedAmount: Prisma.Decimal | null;
  percentageValue: Prisma.Decimal | null;
  baseComponentId: string | null;
  baseComponentIds: Prisma.JsonValue | null;
  perDayRate: Prisma.Decimal | null;
  perHourRate: Prisma.Decimal | null;
  overtimeMultiplier: Prisma.Decimal | null;
  minAmount: Prisma.Decimal | null;
  maxAmount: Prisma.Decimal | null;
  isProratableOverride: boolean | null;
  isMandatory: boolean;
  displayOrder: number;
  component?: {
    id: string;
    componentCode: string;
    componentName: string;
    componentType: string;
    isRecurring: boolean;
    isProratable: boolean;
    includeInGross: boolean;
    includeInCTC: boolean;
    affectsNetPay: boolean;
  };
}) {
  return {
    id: c.id,
    salaryComponentId: c.salaryComponentId,
    calculationType: c.calculationType,
    fixedAmount: formatMoneyOrNull(c.fixedAmount, 4),
    percentageValue: c.percentageValue ? c.percentageValue.toFixed(4) : null,
    baseComponentId: c.baseComponentId,
    baseComponentIds: c.baseComponentIds,
    perDayRate: formatMoneyOrNull(c.perDayRate, 4),
    perHourRate: formatMoneyOrNull(c.perHourRate, 4),
    overtimeMultiplier: c.overtimeMultiplier ? c.overtimeMultiplier.toFixed(4) : null,
    minAmount: formatMoneyOrNull(c.minAmount, 2),
    maxAmount: formatMoneyOrNull(c.maxAmount, 2),
    isProratableOverride: c.isProratableOverride,
    isMandatory: c.isMandatory,
    displayOrder: c.displayOrder,
    ...(c.component ? { component: c.component } : {}),
  };
}

export class SalaryStructuresService {
  public async requireCapability(auth: AdminAuthorizationContext, action: 'READ' | 'WRITE') {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return;
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_SALARY_STRUCTURES',
      action,
    );
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit HR_SALARY_STRUCTURES ${action} permission required`, 'FORBIDDEN');
    }
  }

  private async nextStructureCode(tx: Prisma.TransactionClient, organizationId: string): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "salary_structure_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "salary_structure_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const seq = rows[0]?.last_value ?? 1;
    return `SAL-STR-${String(seq).padStart(4, '0')}`;
  }

  private async validateComponentsAndDependencies(
    tx: Prisma.TransactionClient,
    organizationId: string,
    items: StructureComponentInput[],
  ): Promise<FormulaComponentNode[]> {
    const compIds = Array.from(new Set(items.map((i) => i.salaryComponentId)));
    const dbComps = await tx.salaryComponent.findMany({
      where: { id: { in: compIds }, deletedAt: null },
    });
    const compMap = new Map(dbComps.map((c) => [c.id, c]));

    const nodes: FormulaComponentNode[] = [];
    for (let idx = 0; idx < items.length; idx += 1) {
      const item = items[idx]!;
      const comp = compMap.get(item.salaryComponentId);
      if (!comp) {
        throw ApiError.validation([
          {
            field: 'components',
            message: `Salary component not found or deleted: ${item.salaryComponentId}`,
          },
        ]);
      }
      if (comp.organizationId !== organizationId) {
        throw ApiError.forbidden(
          `Cross-organization salary component reference detected: ${comp.componentCode}`,
          'CROSS_ORG_COMPONENT_REFERENCE',
        );
      }
      nodes.push({
        componentId: comp.id,
        organizationId: comp.organizationId,
        componentCode: comp.componentCode,
        componentName: comp.componentName,
        componentType: comp.componentType,
        calculationType: item.calculationType,
        isRecurring: comp.isRecurring,
        isProratable: item.isProratableOverride ?? comp.isProratable,
        includeInGross: comp.includeInGross,
        includeInCTC: comp.includeInCTC,
        affectsNetPay: comp.affectsNetPay,
        displayOrder: item.displayOrder ?? comp.displayOrder ?? idx,
        fixedAmount: item.fixedAmount ?? null,
        percentageValue: item.percentageValue ?? null,
        baseComponentId: item.baseComponentId ?? null,
        baseComponentIds: item.baseComponentIds ?? null,
        perDayRate: item.perDayRate ?? null,
        perHourRate: item.perHourRate ?? null,
        overtimeMultiplier: item.overtimeMultiplier ?? null,
        minAmount: item.minAmount ?? null,
        maxAmount: item.maxAmount ?? null,
      });
    }

    // Validates dependencies, cycles, self-references, cross-org, negative values, duplicates
    resolveComponentTopologicalOrder(nodes, organizationId);
    return nodes;
  }

  private async validateVersionOverlap(
    tx: Prisma.TransactionClient,
    salaryStructureId: string,
    effectiveFromIso: string,
    effectiveToIso: string | null,
    excludeVersionId?: string,
  ) {
    const newStart = parseIsoDateOnly(effectiveFromIso);
    const newEnd = effectiveToIso ? parseIsoDateOnly(effectiveToIso) : null;
    if (newEnd && newEnd < newStart) {
      throw ApiError.validation([
        { field: 'effectiveTo', message: 'effectiveTo cannot be before effectiveFrom' },
      ]);
    }

    const existing = await tx.salaryStructureVersion.findMany({
      where: {
        salaryStructureId,
        status: { in: ['PUBLISHED', 'PENDING_APPROVAL'] },
        ...(excludeVersionId ? { id: { not: excludeVersionId } } : {}),
      },
    });

    for (const ver of existing) {
      const exStart = ver.effectiveFrom;
      const exEnd = ver.effectiveTo;
      const overlaps =
        (!newEnd || exStart <= newEnd) && (!exEnd || newStart <= exEnd);
      if (overlaps) {
        throw ApiError.conflict(
          `Effective date range overlaps with existing published/pending version v${ver.versionNumber} (${formatDateOnly(exStart)} to ${exEnd ? formatDateOnly(exEnd) : 'open-ended'})`,
          'OVERLAPPING_STRUCTURE_VERSION',
        );
      }
    }
  }

  public async create(
    auth: AdminAuthorizationContext,
    input: {
      structureCode?: string;
      structureName: string;
      description?: string | null;
      currency: string;
      paymentFrequency: string;
      salaryBasis: SalaryBasis;
      effectiveFrom?: string;
      effectiveTo?: string | null;
      components: StructureComponentInput[];
      applicabilities?: StructureApplicabilityInput[];
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'WRITE');
    const structureName = normalizeDisplayName(input.structureName);
    const normalizedName = normalizeComparisonKey(structureName);
    const effFrom = input.effectiveFrom ?? getTodayIsoDateUtc();

    try {
      return await prisma.$transaction(async (tx) => {
        await this.validateComponentsAndDependencies(tx, auth.organizationId, input.components);

        const structureCode = input.structureCode
          ? input.structureCode.trim().toUpperCase()
          : await this.nextStructureCode(tx, auth.organizationId);

        const structure = await tx.salaryStructure.create({
          data: {
            organizationId: auth.organizationId,
            structureCode,
            structureName,
            normalizedName,
            description: input.description ?? null,
            currency: input.currency,
            paymentFrequency: input.paymentFrequency,
            salaryBasis: input.salaryBasis,
            createdBy: auth.userId,
          },
        });

        await tx.salaryStructureVersion.create({
          data: {
            organizationId: auth.organizationId,
            salaryStructureId: structure.id,
            versionNumber: 1,
            effectiveFrom: parseIsoDateOnly(effFrom),
            effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
            status: 'DRAFT',
            currency: input.currency,
            salaryBasis: input.salaryBasis,
            createdBy: auth.userId,
            components: {
              create: input.components.map((c, idx) => ({
                salaryComponentId: c.salaryComponentId,
                calculationType: c.calculationType,
                fixedAmount: c.fixedAmount !== undefined && c.fixedAmount !== null ? d(c.fixedAmount) : null,
                percentageValue:
                  c.percentageValue !== undefined && c.percentageValue !== null ? d(c.percentageValue) : null,
                baseComponentId: c.baseComponentId ?? null,
                baseComponentIds: c.baseComponentIds ? (c.baseComponentIds as Prisma.InputJsonValue) : Prisma.JsonNull,
                perDayRate: c.perDayRate !== undefined && c.perDayRate !== null ? d(c.perDayRate) : null,
                perHourRate: c.perHourRate !== undefined && c.perHourRate !== null ? d(c.perHourRate) : null,
                overtimeMultiplier:
                  c.overtimeMultiplier !== undefined && c.overtimeMultiplier !== null
                    ? d(c.overtimeMultiplier)
                    : null,
                minAmount: c.minAmount !== undefined && c.minAmount !== null ? d(c.minAmount) : null,
                maxAmount: c.maxAmount !== undefined && c.maxAmount !== null ? d(c.maxAmount) : null,
                isProratableOverride: c.isProratableOverride ?? null,
                isMandatory: c.isMandatory ?? false,
                displayOrder: c.displayOrder ?? idx,
              })),
            },
          },
        });

        if (input.applicabilities && input.applicabilities.length > 0) {
          await tx.salaryStructureApplicability.createMany({
            data: input.applicabilities.map((a) => ({
              salaryStructureId: structure.id,
              applicabilityType: a.applicabilityType,
              branchId: a.branchId ?? null,
              departmentId: a.departmentId ?? null,
              designationId: a.designationId ?? null,
              employmentType: a.employmentType ?? null,
              employeeProfileId: a.employeeProfileId ?? null,
            })),
          });
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'SALARY_STRUCTURE_CREATED',
            entityType: 'SalaryStructure',
            entityId: structure.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { structureCode: structure.structureCode, salaryBasis: structure.salaryBasis },
          },
          tx,
        );

        return this.loadStructureDetail(tx, auth.organizationId, structure.id);
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A salary structure with the same name or code already exists in this organization',
          'DUPLICATE_SALARY_STRUCTURE',
        );
      }
      throw err;
    }
  }

  private async loadStructureDetail(
    db: Prisma.TransactionClient | typeof prisma,
    organizationId: string,
    id: string,
  ) {
    const row = await db.salaryStructure.findFirst({
      where: { id, organizationId },
      include: {
        applicabilities: true,
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: {
            components: {
              orderBy: { displayOrder: 'asc' },
              include: {
                component: {
                  select: {
                    id: true,
                    componentCode: true,
                    componentName: true,
                    componentType: true,
                    isRecurring: true,
                    isProratable: true,
                    includeInGross: true,
                    includeInCTC: true,
                    affectsNetPay: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!row) {
      throw ApiError.notFound('Salary structure not found', 'SALARY_STRUCTURE_NOT_FOUND');
    }
    return {
      ...row,
      versions: row.versions.map((v) => ({
        ...v,
        effectiveFrom: formatDateOnly(v.effectiveFrom),
        effectiveTo: v.effectiveTo ? formatDateOnly(v.effectiveTo) : null,
        components: v.components.map(serializeStructureComponent),
      })),
    };
  }

  public async list(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      search?: string;
      status?: SalaryStructureStatus;
      salaryBasis?: SalaryBasis;
      branchId?: string;
    },
  ) {
    await this.requireCapability(auth, 'READ');
    const where: Prisma.SalaryStructureWhereInput = {
      organizationId: auth.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.salaryBasis ? { salaryBasis: query.salaryBasis } : {}),
      ...(query.search
        ? {
            OR: [
              { structureName: { contains: query.search, mode: 'insensitive' } },
              { structureCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.branchId
        ? {
            applicabilities: {
              some: {
                OR: [{ applicabilityType: 'ORGANIZATION' }, { branchId: query.branchId }],
              },
            },
          }
        : {}),
    };

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(200, Number(query.limit) || 20));
    const [total, items] = await Promise.all([
      prisma.salaryStructure.count({ where }),
      prisma.salaryStructure.findMany({
        where,
        include: {
          applicabilities: true,
          versions: {
            orderBy: { versionNumber: 'desc' },
            take: 1,
            select: { id: true, versionNumber: true, status: true, effectiveFrom: true, effectiveTo: true },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items: items.map((i) => ({
        ...i,
        latestVersion: i.versions[0]
          ? {
              ...i.versions[0],
              effectiveFrom: formatDateOnly(i.versions[0].effectiveFrom),
              effectiveTo: i.versions[0].effectiveTo ? formatDateOnly(i.versions[0].effectiveTo) : null,
            }
          : null,
      })),
      pagination: { page, limit, total },
    };
  }

  public async getById(auth: AdminAuthorizationContext, id: string) {
    await this.requireCapability(auth, 'READ');
    return this.loadStructureDetail(prisma, auth.organizationId, id);
  }

  public async update(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      structureName?: string;
      description?: string | null;
      components?: StructureComponentInput[];
      applicabilities?: StructureApplicabilityInput[];
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'WRITE');

    return prisma.$transaction(async (tx) => {
      const existing = await tx.salaryStructure.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!existing) {
        throw ApiError.notFound('Salary structure not found', 'SALARY_STRUCTURE_NOT_FOUND');
      }

      const latest = existing.versions[0];
      if (input.components) {
        if (!latest || latest.status !== 'DRAFT') {
          throw ApiError.conflict(
            'Published salary structure versions are immutable. Create a new version instead.',
            'STRUCTURE_VERSION_IMMUTABLE',
          );
        }
        await this.validateComponentsAndDependencies(tx, auth.organizationId, input.components);
        await tx.salaryStructureComponent.deleteMany({
          where: { salaryStructureVersionId: latest.id },
        });
        await tx.salaryStructureComponent.createMany({
          data: input.components.map((c, idx) => ({
            salaryStructureVersionId: latest.id,
            salaryComponentId: c.salaryComponentId,
            calculationType: c.calculationType,
            fixedAmount: c.fixedAmount !== undefined && c.fixedAmount !== null ? d(c.fixedAmount) : null,
            percentageValue:
              c.percentageValue !== undefined && c.percentageValue !== null ? d(c.percentageValue) : null,
            baseComponentId: c.baseComponentId ?? null,
            baseComponentIds: c.baseComponentIds ? (c.baseComponentIds as Prisma.InputJsonValue) : Prisma.JsonNull,
            perDayRate: c.perDayRate !== undefined && c.perDayRate !== null ? d(c.perDayRate) : null,
            perHourRate: c.perHourRate !== undefined && c.perHourRate !== null ? d(c.perHourRate) : null,
            overtimeMultiplier:
              c.overtimeMultiplier !== undefined && c.overtimeMultiplier !== null
                ? d(c.overtimeMultiplier)
                : null,
            minAmount: c.minAmount !== undefined && c.minAmount !== null ? d(c.minAmount) : null,
            maxAmount: c.maxAmount !== undefined && c.maxAmount !== null ? d(c.maxAmount) : null,
            isProratableOverride: c.isProratableOverride ?? null,
            isMandatory: c.isMandatory ?? false,
            displayOrder: c.displayOrder ?? idx,
          })),
        });
      }

      const structureName = input.structureName
        ? normalizeDisplayName(input.structureName)
        : existing.structureName;

      await tx.salaryStructure.update({
        where: { id },
        data: {
          structureName,
          normalizedName: normalizeComparisonKey(structureName),
          description: input.description !== undefined ? input.description : existing.description,
          updatedBy: auth.userId,
        },
      });

      if (input.applicabilities) {
        await tx.salaryStructureApplicability.deleteMany({ where: { salaryStructureId: id } });
        if (input.applicabilities.length > 0) {
          await tx.salaryStructureApplicability.createMany({
            data: input.applicabilities.map((a) => ({
              salaryStructureId: id,
              applicabilityType: a.applicabilityType,
              branchId: a.branchId ?? null,
              departmentId: a.departmentId ?? null,
              designationId: a.designationId ?? null,
              employmentType: a.employmentType ?? null,
              employeeProfileId: a.employeeProfileId ?? null,
            })),
          });
        }
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_STRUCTURE_UPDATED',
          entityType: 'SalaryStructure',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { structureCode: existing.structureCode },
        },
        tx,
      );

      return this.loadStructureDetail(tx, auth.organizationId, id);
    });
  }

  public async createVersion(
    auth: AdminAuthorizationContext,
    structureId: string,
    input: {
      effectiveFrom: string;
      effectiveTo?: string | null;
      salaryBasis?: SalaryBasis;
      currency?: string;
      changeNotes?: string | null;
      components: StructureComponentInput[];
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'WRITE');

    return prisma.$transaction(async (tx) => {
      const structure = await tx.salaryStructure.findFirst({
        where: { id: structureId, organizationId: auth.organizationId },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!structure) {
        throw ApiError.notFound('Salary structure not found', 'SALARY_STRUCTURE_NOT_FOUND');
      }

      await this.validateComponentsAndDependencies(tx, auth.organizationId, input.components);
      const nextVersion = (structure.versions[0]?.versionNumber ?? 0) + 1;

      const created = await tx.salaryStructureVersion.create({
        data: {
          organizationId: auth.organizationId,
          salaryStructureId: structure.id,
          versionNumber: nextVersion,
          effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
          status: 'DRAFT',
          currency: input.currency ?? structure.currency,
          salaryBasis: input.salaryBasis ?? structure.salaryBasis,
          changeNotes: input.changeNotes ?? null,
          createdBy: auth.userId,
          components: {
            create: input.components.map((c, idx) => ({
              salaryComponentId: c.salaryComponentId,
              calculationType: c.calculationType,
              fixedAmount: c.fixedAmount !== undefined && c.fixedAmount !== null ? d(c.fixedAmount) : null,
              percentageValue:
                c.percentageValue !== undefined && c.percentageValue !== null ? d(c.percentageValue) : null,
              baseComponentId: c.baseComponentId ?? null,
              baseComponentIds: c.baseComponentIds ? (c.baseComponentIds as Prisma.InputJsonValue) : Prisma.JsonNull,
              perDayRate: c.perDayRate !== undefined && c.perDayRate !== null ? d(c.perDayRate) : null,
              perHourRate: c.perHourRate !== undefined && c.perHourRate !== null ? d(c.perHourRate) : null,
              overtimeMultiplier:
                c.overtimeMultiplier !== undefined && c.overtimeMultiplier !== null
                  ? d(c.overtimeMultiplier)
                  : null,
              minAmount: c.minAmount !== undefined && c.minAmount !== null ? d(c.minAmount) : null,
              maxAmount: c.maxAmount !== undefined && c.maxAmount !== null ? d(c.maxAmount) : null,
              isProratableOverride: c.isProratableOverride ?? null,
              isMandatory: c.isMandatory ?? false,
              displayOrder: c.displayOrder ?? idx,
            })),
          },
        },
        include: { components: { include: { component: true }, orderBy: { displayOrder: 'asc' } } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_STRUCTURE_VERSION_CREATED',
          entityType: 'SalaryStructureVersion',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { structureId, versionNumber: nextVersion },
        },
        tx,
      );

      return {
        ...created,
        effectiveFrom: formatDateOnly(created.effectiveFrom),
        effectiveTo: created.effectiveTo ? formatDateOnly(created.effectiveTo) : null,
        components: created.components.map(serializeStructureComponent),
      };
    });
  }

  public async listVersions(auth: AdminAuthorizationContext, structureId: string) {
    await this.requireCapability(auth, 'READ');
    const structure = await prisma.salaryStructure.findFirst({
      where: { id: structureId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!structure) {
      throw ApiError.notFound('Salary structure not found', 'SALARY_STRUCTURE_NOT_FOUND');
    }
    const versions = await prisma.salaryStructureVersion.findMany({
      where: { salaryStructureId: structureId, organizationId: auth.organizationId },
      orderBy: { versionNumber: 'desc' },
      include: { components: { include: { component: true }, orderBy: { displayOrder: 'asc' } } },
    });
    return versions.map((v) => ({
      ...v,
      effectiveFrom: formatDateOnly(v.effectiveFrom),
      effectiveTo: v.effectiveTo ? formatDateOnly(v.effectiveTo) : null,
      components: v.components.map(serializeStructureComponent),
    }));
  }

  public async publishVersion(
    auth: AdminAuthorizationContext,
    structureId: string,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'WRITE');

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "salary_structures" WHERE "id" = ${structureId}::uuid FOR UPDATE
      `;
      const version = await tx.salaryStructureVersion.findFirst({
        where: { id: versionId, salaryStructureId: structureId, organizationId: auth.organizationId },
        include: { components: { include: { component: true } } },
      });
      if (!version) {
        throw ApiError.notFound('Salary structure version not found', 'STRUCTURE_VERSION_NOT_FOUND');
      }
      if (version.status === 'PUBLISHED') {
        return {
          ...version,
          effectiveFrom: formatDateOnly(version.effectiveFrom),
          effectiveTo: version.effectiveTo ? formatDateOnly(version.effectiveTo) : null,
        };
      }
      if (version.status !== 'DRAFT' && version.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Cannot publish version in status ${version.status}`, 'INVALID_STATE_TRANSITION');
      }

      await this.validateVersionOverlap(
        tx,
        structureId,
        formatDateOnly(version.effectiveFrom),
        version.effectiveTo ? formatDateOnly(version.effectiveTo) : null,
        version.id,
      );

      // Final validation of formula graph before publishing
      const nodes: FormulaComponentNode[] = version.components.map((c) => ({
        componentId: c.salaryComponentId,
        organizationId: c.component.organizationId,
        componentCode: c.component.componentCode,
        componentName: c.component.componentName,
        componentType: c.component.componentType,
        calculationType: c.calculationType,
        isRecurring: c.component.isRecurring,
        isProratable: c.isProratableOverride ?? c.component.isProratable,
        includeInGross: c.component.includeInGross,
        includeInCTC: c.component.includeInCTC,
        affectsNetPay: c.component.affectsNetPay,
        displayOrder: c.displayOrder,
        fixedAmount: c.fixedAmount,
        percentageValue: c.percentageValue,
        baseComponentId: c.baseComponentId,
        baseComponentIds: Array.isArray(c.baseComponentIds) ? (c.baseComponentIds as string[]) : null,
        perDayRate: c.perDayRate,
        perHourRate: c.perHourRate,
        overtimeMultiplier: c.overtimeMultiplier,
        minAmount: c.minAmount,
        maxAmount: c.maxAmount,
      }));
      resolveComponentTopologicalOrder(nodes, auth.organizationId);

      const published = await tx.salaryStructureVersion.update({
        where: { id: versionId },
        data: { status: 'PUBLISHED', publishedBy: auth.userId, publishedAt: new Date() },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_STRUCTURE_PUBLISHED',
          entityType: 'SalaryStructureVersion',
          entityId: versionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { structureId, versionNumber: published.versionNumber },
        },
        tx,
      );

      return {
        ...published,
        effectiveFrom: formatDateOnly(published.effectiveFrom),
        effectiveTo: published.effectiveTo ? formatDateOnly(published.effectiveTo) : null,
      };
    });
  }

  public async duplicate(
    auth: AdminAuthorizationContext,
    structureId: string,
    input: { structureName: string; structureCode?: string; description?: string | null; effectiveFrom?: string },
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'WRITE');
    const source = await prisma.salaryStructure.findFirst({
      where: { id: structureId, organizationId: auth.organizationId },
      include: {
        applicabilities: true,
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          include: { components: true },
        },
      },
    });
    if (!source || !source.versions[0]) {
      throw ApiError.notFound('Source salary structure not found', 'SALARY_STRUCTURE_NOT_FOUND');
    }
    const ver = source.versions[0];
    return this.create(
      auth,
      {
        structureCode: input.structureCode,
        structureName: input.structureName,
        description: input.description ?? source.description,
        currency: source.currency,
        paymentFrequency: source.paymentFrequency,
        salaryBasis: source.salaryBasis,
        effectiveFrom: input.effectiveFrom ?? getTodayIsoDateUtc(),
        components: ver.components.map((c) => ({
          salaryComponentId: c.salaryComponentId,
          calculationType: c.calculationType,
          fixedAmount: c.fixedAmount?.toString() ?? null,
          percentageValue: c.percentageValue?.toString() ?? null,
          baseComponentId: c.baseComponentId,
          baseComponentIds: Array.isArray(c.baseComponentIds) ? (c.baseComponentIds as string[]) : null,
          perDayRate: c.perDayRate?.toString() ?? null,
          perHourRate: c.perHourRate?.toString() ?? null,
          overtimeMultiplier: c.overtimeMultiplier?.toString() ?? null,
          minAmount: c.minAmount?.toString() ?? null,
          maxAmount: c.maxAmount?.toString() ?? null,
          isProratableOverride: c.isProratableOverride,
          isMandatory: c.isMandatory,
          displayOrder: c.displayOrder,
        })),
        applicabilities: source.applicabilities.map((a) => ({
          applicabilityType: a.applicabilityType,
          branchId: a.branchId,
          departmentId: a.departmentId,
          designationId: a.designationId,
          employmentType: a.employmentType,
          employeeProfileId: a.employeeProfileId,
        })),
      },
      meta,
    );
  }

  public async preview(
    auth: AdminAuthorizationContext,
    structureId: string,
    input: {
      versionId?: string;
      targetGrossInput?: string | null;
      workingDaysQuantity?: string | null;
      workingHoursQuantity?: string | null;
      overtimeHoursQuantity?: string | null;
      overtimeHourlyRate?: string | null;
      variableAmountsByComponentId?: Record<string, string>;
      roundingMethod?: PayrollRoundingMethod;
    },
  ) {
    await this.requireCapability(auth, 'READ');
    const version = await prisma.salaryStructureVersion.findFirst({
      where: {
        salaryStructureId: structureId,
        organizationId: auth.organizationId,
        ...(input.versionId ? { id: input.versionId } : {}),
      },
      orderBy: { versionNumber: 'desc' },
      include: { components: { include: { component: true }, orderBy: { displayOrder: 'asc' } } },
    });
    if (!version) {
      throw ApiError.notFound('Salary structure version not found', 'STRUCTURE_VERSION_NOT_FOUND');
    }

    const nodes: FormulaComponentNode[] = version.components.map((c) => ({
      componentId: c.salaryComponentId,
      organizationId: c.component.organizationId,
      componentCode: c.component.componentCode,
      componentName: c.component.componentName,
      componentType: c.component.componentType,
      calculationType: c.calculationType,
      isRecurring: c.component.isRecurring,
      isProratable: c.isProratableOverride ?? c.component.isProratable,
      includeInGross: c.component.includeInGross,
      includeInCTC: c.component.includeInCTC,
      affectsNetPay: c.component.affectsNetPay,
      displayOrder: c.displayOrder,
      fixedAmount: c.fixedAmount,
      percentageValue: c.percentageValue,
      baseComponentId: c.baseComponentId,
      baseComponentIds: Array.isArray(c.baseComponentIds) ? (c.baseComponentIds as string[]) : null,
      perDayRate: c.perDayRate,
      perHourRate: c.perHourRate,
      overtimeMultiplier: c.overtimeMultiplier,
      minAmount: c.minAmount,
      maxAmount: c.maxAmount,
    }));

    const result = evaluateSalaryFormula(nodes, {
      organizationId: auth.organizationId,
      targetGrossInput: input.targetGrossInput ?? null,
      workingDaysQuantity: input.workingDaysQuantity ?? null,
      workingHoursQuantity: input.workingHoursQuantity ?? null,
      overtimeHoursQuantity: input.overtimeHoursQuantity ?? null,
      overtimeHourlyRate: input.overtimeHourlyRate ?? null,
      variableAmountsByComponentId: input.variableAmountsByComponentId,
      roundingMethod: input.roundingMethod ?? 'HALF_UP',
    });

    return {
      salaryStructureId: structureId,
      versionId: version.id,
      versionNumber: version.versionNumber,
      currency: version.currency,
      salaryBasis: version.salaryBasis,
      ...serializeFormulaResult(result),
    };
  }

  public async setStatus(
    auth: AdminAuthorizationContext,
    structureId: string,
    status: SalaryStructureStatus,
    meta: RequestAuditMeta,
  ) {
    await this.requireCapability(auth, 'WRITE');
    const existing = await prisma.salaryStructure.findFirst({
      where: { id: structureId, organizationId: auth.organizationId },
    });
    if (!existing) {
      throw ApiError.notFound('Salary structure not found', 'SALARY_STRUCTURE_NOT_FOUND');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.salaryStructure.update({
        where: { id: structureId },
        data: { status, updatedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_STRUCTURE_STATUS_CHANGED',
          entityType: 'SalaryStructure',
          entityId: structureId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { structureCode: updated.structureCode, status },
        },
        tx,
      );
      return updated;
    });
  }

  /**
   * Checks whether an employee is eligible for a given salary structure based on its applicability rules.
   * Empty applicability list means organization-wide by default.
   */
  public async assertEmployeeEligibleForStructure(
    tx: Prisma.TransactionClient,
    organizationId: string,
    structureId: string,
    employeeProfileId: string,
    payrollBranchId: string,
  ): Promise<void> {
    const rules = await tx.salaryStructureApplicability.findMany({
      where: { salaryStructureId: structureId },
    });
    if (rules.length === 0) return;

    const emp = await tx.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId },
      include: {
        departmentAssignments: {
          where: { effectiveTo: null },
          select: { branchId: true, departmentId: true, designationId: true },
        },
      },
    });
    if (!emp) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    const deptIds = new Set(emp.departmentAssignments.map((da) => da.departmentId));
    const desigIds = new Set(
      emp.departmentAssignments.map((da) => da.designationId).filter((v): v is string => Boolean(v)),
    );
    const branchIds = new Set([payrollBranchId, ...emp.departmentAssignments.map((da) => da.branchId)]);

    const matched = rules.some((r) => {
      switch (r.applicabilityType) {
        case 'ORGANIZATION':
          return true;
        case 'BRANCH':
          return r.branchId ? branchIds.has(r.branchId) : false;
        case 'DEPARTMENT':
          return r.departmentId ? deptIds.has(r.departmentId) : false;
        case 'DESIGNATION':
          return r.designationId ? desigIds.has(r.designationId) : false;
        case 'EMPLOYMENT_TYPE':
          return r.employmentType ? emp.employmentType === r.employmentType : false;
        case 'EMPLOYEE':
          return r.employeeProfileId === emp.id;
        default:
          return false;
      }
    });

    if (!matched) {
      throw ApiError.forbidden(
        'Employee is not eligible for the selected salary structure under its applicability rules',
        'STRUCTURE_NOT_APPLICABLE',
      );
    }
  }
}

export const salaryStructuresService = new SalaryStructuresService();
