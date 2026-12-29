import type { HrPolicyScope, HrPolicyVersion, HrPolicyVersionStatus } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  formatDateOnly,
  getPreviousIsoDate,
  getTodayIsoDateUtc,
  isPgErrorCode,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import {
  buildSettingsPersistenceData,
  type HrPolicyFullRow,
  policyRepository,
} from './policy.repository.js';
import {
  extractSettingsFromVersion,
  mergePolicySettings,
  policyResolverService,
} from './policy-resolver.service.js';
import {
  type HrPolicySettingsInput,
  validateCompletePolicyConfiguration,
} from './policy.validation.js';

export interface CreatePolicyInput {
  policyName: string;
  description?: string | null;
  policyScope: HrPolicyScope;
  branchId?: string | null;
  effectiveFrom: string;
  effectiveTo?: string | null;
  settings?: HrPolicySettingsInput;
}

export interface UpdatePolicyInput {
  policyName?: string;
  description?: string | null;
  versionId?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  settings?: HrPolicySettingsInput;
}

function mapVersionDto(v: HrPolicyVersion) {
  return {
    id: v.id,
    policyId: v.policyId,
    versionNumber: v.versionNumber,
    status: v.status,
    effectiveFrom: formatDateOnly(v.effectiveFrom),
    effectiveTo: v.effectiveTo ? formatDateOnly(v.effectiveTo) : null,
    settings: extractSettingsFromVersion(v),
    createdBy: v.createdBy,
    updatedBy: v.updatedBy,
    publishedBy: v.publishedBy,
    publishedAt: v.publishedAt?.toISOString() ?? null,
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  };
}

function mapPolicyDto(row: HrPolicyFullRow) {
  const currentVersion = row.versions[0] ?? null;
  return {
    id: row.id,
    organizationId: row.organizationId,
    policyScope: row.policyScope,
    branchId: row.branchId,
    branch: row.branch
      ? {
          id: row.branch.id,
          branchCode: row.branch.branchCode,
          branchName: row.branch.branchName,
        }
      : null,
    policyName: row.policyName,
    description: row.description,
    versionCount: row.versions.length,
    currentVersion: currentVersion ? mapVersionDto(currentVersion) : null,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PolicyService {
  public async createDraftPolicy(
    auth: AdminAuthorizationContext,
    input: CreatePolicyInput,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    if (input.policyScope === 'ORGANIZATION') {
      if (!auth.isSuperAdmin) {
        throw ApiError.forbidden(
          'Only Super Admin can create organization-level HR policies',
          'FORBIDDEN',
        );
      }
    } else {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_POLICIES',
        'WRITE',
        input.branchId!,
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const policy = await tx.hrPolicy.create({
        data: {
          organizationId: auth.organizationId,
          policyScope: input.policyScope,
          branchId: input.policyScope === 'BRANCH' ? input.branchId! : null,
          policyName: input.policyName,
          description: input.description ?? null,
          createdBy: auth.userId,
        },
        select: { id: true },
      });

      const settingsData = buildSettingsPersistenceData(input.settings);
      const version = await tx.hrPolicyVersion.create({
        data: {
          organizationId: auth.organizationId,
          policyId: policy.id,
          versionNumber: 1,
          status: 'DRAFT',
          effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
          createdBy: auth.userId,
          ...settingsData,
        },
        select: { id: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HR_POLICY_CREATED',
          entityType: 'HrPolicy',
          entityId: policy.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            policyName: input.policyName,
            policyScope: input.policyScope,
            branchId: input.policyScope === 'BRANCH' ? input.branchId : null,
            initialVersionId: version.id,
            effectiveFrom: input.effectiveFrom,
          },
        },
        tx,
      );

      return policyRepository.findById(auth.organizationId, policy.id, tx);
    });

    return mapPolicyDto(created!);
  }

  public async listPolicies(
    auth: AdminAuthorizationContext,
    filters: {
      page: number;
      limit: number;
      policyScope?: HrPolicyScope;
      branchId?: string;
      status?: HrPolicyVersionStatus;
      search?: string;
    },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_POLICIES',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_POLICIES READ permission', 'FORBIDDEN');
    }
    if (filters.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(filters.branchId)) {
      throw ApiError.forbidden(
        'Requested branch is outside your authorized HR_POLICIES scope',
        'FORBIDDEN',
      );
    }

    const { records, totalRecords } = await policyRepository.findManyScoped(
      auth.organizationId,
      filters,
      scope.isSuperAdmin,
      scope.branchIds,
    );

    return {
      policies: records.map(mapPolicyDto),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / filters.limit)),
      },
    };
  }

  public async getPolicyById(auth: AdminAuthorizationContext, policyId: string) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_POLICIES',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_POLICIES READ permission', 'FORBIDDEN');
    }

    const row = await policyRepository.findById(auth.organizationId, policyId);
    if (!row) {
      throw ApiError.notFound('HR policy not found', 'HR_POLICY_NOT_FOUND');
    }

    if (
      !scope.isSuperAdmin &&
      row.policyScope === 'BRANCH' &&
      (!row.branchId || !scope.branchIds.includes(row.branchId))
    ) {
      throw ApiError.forbidden('Policy is outside your authorized branch scope', 'FORBIDDEN');
    }

    return mapPolicyDto(row);
  }

  public async updatePolicy(
    auth: AdminAuthorizationContext,
    policyId: string,
    input: UpdatePolicyInput,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    const updated = await prisma.$transaction(async (tx) => {
      const policy = await tx.hrPolicy.findFirst({
        where: { id: policyId, organizationId: auth.organizationId },
        include: { versions: { orderBy: [{ versionNumber: 'desc' }] } },
      });
      if (!policy) {
        throw ApiError.notFound('HR policy not found', 'HR_POLICY_NOT_FOUND');
      }

      if (policy.policyScope === 'ORGANIZATION') {
        if (!auth.isSuperAdmin) {
          throw ApiError.forbidden(
            'Only Super Admin can update organization-level HR policies',
            'FORBIDDEN',
          );
        }
      } else {
        await hrmsAccessService.assertHrmsBranchScope(
          auth,
          'HR_POLICIES',
          'WRITE',
          policy.branchId!,
          tx,
        );
      }

      if (input.policyName !== undefined || input.description !== undefined) {
        await tx.hrPolicy.update({
          where: { id: policy.id },
          data: {
            ...(input.policyName !== undefined ? { policyName: input.policyName } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            updatedBy: auth.userId,
          },
        });
      }

      const wantsVersionUpdate =
        input.effectiveFrom !== undefined ||
        input.effectiveTo !== undefined ||
        input.settings !== undefined;

      if (wantsVersionUpdate) {
        const targetVersion = input.versionId
          ? policy.versions.find((v) => v.id === input.versionId)
          : policy.versions[0];

        if (!targetVersion) {
          throw ApiError.notFound('Policy version not found', 'HR_POLICY_VERSION_NOT_FOUND');
        }
        if (targetVersion.status !== 'DRAFT') {
          throw ApiError.conflict(
            'Published or archived policy versions are immutable. Create a new version to make changes.',
            'POLICY_VERSION_IMMUTABLE',
          );
        }

        const nextEffFrom = input.effectiveFrom ?? formatDateOnly(targetVersion.effectiveFrom);
        const nextEffTo =
          input.effectiveTo === undefined
            ? targetVersion.effectiveTo
              ? formatDateOnly(targetVersion.effectiveTo)
              : null
            : input.effectiveTo;

        if (nextEffTo !== null && nextEffTo < nextEffFrom) {
          throw ApiError.validation(
            [{ field: 'effectiveTo', message: 'effectiveTo must be on or after effectiveFrom' }],
            'Invalid date range',
          );
        }

        const settingsData = buildSettingsPersistenceData(input.settings);
        await tx.hrPolicyVersion.update({
          where: { id: targetVersion.id },
          data: {
            ...(input.effectiveFrom !== undefined
              ? { effectiveFrom: parseIsoDateOnly(input.effectiveFrom) }
              : {}),
            ...(input.effectiveTo !== undefined
              ? { effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null }
              : {}),
            updatedBy: auth.userId,
            ...settingsData,
          },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HR_POLICY_UPDATED',
          entityType: 'HrPolicy',
          entityId: policy.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            policyScope: policy.policyScope,
            branchId: policy.branchId,
            changedFields: Object.keys(input),
          },
        },
        tx,
      );

      return policyRepository.findById(auth.organizationId, policy.id, tx);
    });

    return mapPolicyDto(updated!);
  }

  public async createPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    input: { effectiveFrom: string; effectiveTo?: string | null; settings?: HrPolicySettingsInput },
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    const created = await prisma.$transaction(async (tx) => {
      const policy = await tx.hrPolicy.findFirst({
        where: { id: policyId, organizationId: auth.organizationId },
      });
      if (!policy) {
        throw ApiError.notFound('HR policy not found', 'HR_POLICY_NOT_FOUND');
      }

      if (policy.policyScope === 'ORGANIZATION') {
        if (!auth.isSuperAdmin) {
          throw ApiError.forbidden(
            'Only Super Admin can create organization policy versions',
            'FORBIDDEN',
          );
        }
      } else {
        await hrmsAccessService.assertHrmsBranchScope(
          auth,
          'HR_POLICIES',
          'WRITE',
          policy.branchId!,
          tx,
        );
      }

      await policyRepository.acquireScopeLock(
        auth.organizationId,
        policy.policyScope,
        policy.branchId,
        tx,
      );

      const versionNumber = await policyRepository.getNextVersionNumber(policy.id, tx);
      const settingsData = buildSettingsPersistenceData(input.settings);

      const version = await tx.hrPolicyVersion.create({
        data: {
          organizationId: auth.organizationId,
          policyId: policy.id,
          versionNumber,
          status: 'DRAFT',
          effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
          createdBy: auth.userId,
          ...settingsData,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HR_POLICY_VERSION_CREATED',
          entityType: 'HrPolicyVersion',
          entityId: version.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            policyId: policy.id,
            versionNumber,
            effectiveFrom: input.effectiveFrom,
          },
        },
        tx,
      );

      return version;
    });

    return mapVersionDto(created);
  }

  public async publishPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionId: string,
    closePrevious: boolean,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    try {
      const published = await prisma.$transaction(async (tx) => {
        const policy = await tx.hrPolicy.findFirst({
          where: { id: policyId, organizationId: auth.organizationId },
        });
        if (!policy) {
          throw ApiError.notFound('HR policy not found', 'HR_POLICY_NOT_FOUND');
        }

        if (policy.policyScope === 'ORGANIZATION') {
          if (!auth.isSuperAdmin) {
            throw ApiError.forbidden(
              'Only Super Admin can publish organization-level HR policies',
              'FORBIDDEN',
            );
          }
        } else {
          await hrmsAccessService.assertHrmsBranchScope(
            auth,
            'HR_POLICIES',
            'WRITE',
            policy.branchId!,
            tx,
          );
        }

        // Serialize concurrent publishes within the same org + scope + branch
        await policyRepository.acquireScopeLock(
          auth.organizationId,
          policy.policyScope,
          policy.branchId,
          tx,
        );

        const version = await tx.hrPolicyVersion.findFirst({
          where: { id: versionId, policyId: policy.id, organizationId: auth.organizationId },
        });
        if (!version) {
          throw ApiError.notFound('HR policy version not found', 'HR_POLICY_VERSION_NOT_FOUND');
        }
        if (version.status !== 'DRAFT') {
          throw ApiError.conflict(
            'Only DRAFT policy versions can be published',
            'POLICY_VERSION_NOT_DRAFT',
          );
        }

        const effFromIso = formatDateOnly(version.effectiveFrom);
        const todayIso = getTodayIsoDateUtc();

        if (!auth.isSuperAdmin && effFromIso < todayIso) {
          throw ApiError.forbidden(
            'Only Super Admin can publish retroactive HR policies',
            'RETROACTIVE_POLICY_FORBIDDEN',
          );
        }

        // Validate complete effective settings (merging with effective org default for branch overrides)
        if (policy.policyScope === 'ORGANIZATION') {
          const settings = extractSettingsFromVersion(version);
          const errors = validateCompletePolicyConfiguration(settings);
          if (errors.length > 0) {
            throw ApiError.validation(
              errors,
              'Policy version is incomplete or invalid and cannot be published',
            );
          }
        } else {
          const orgDefault = await policyResolverService.findPublishedOrganizationVersion(
            auth.organizationId,
            effFromIso,
            tx,
          );
          const { merged } = mergePolicySettings(orgDefault, version);
          const errors = validateCompletePolicyConfiguration(merged);
          if (errors.length > 0) {
            throw ApiError.validation(
              errors,
              'Merged effective branch policy configuration is incomplete or invalid',
            );
          }
        }

        // Find any overlapping published versions in the same scope
        const existingPublished = await tx.hrPolicyVersion.findMany({
          where: {
            organizationId: auth.organizationId,
            status: 'PUBLISHED',
            id: { not: version.id },
            policy: {
              organizationId: auth.organizationId,
              policyScope: policy.policyScope,
              branchId: policy.branchId,
            },
          },
          orderBy: [{ effectiveFrom: 'asc' }],
        });

        const newFrom = effFromIso;
        const newTo = version.effectiveTo ? formatDateOnly(version.effectiveTo) : '9999-12-31';

        for (const existing of existingPublished) {
          const exFrom = formatDateOnly(existing.effectiveFrom);
          const exTo = existing.effectiveTo ? formatDateOnly(existing.effectiveTo) : '9999-12-31';
          const overlaps = exFrom <= newTo && newFrom <= exTo;
          if (!overlaps) continue;

          if (closePrevious && existing.effectiveTo === null && exFrom < newFrom) {
            const closeDateIso = getPreviousIsoDate(newFrom);
            await tx.hrPolicyVersion.update({
              where: { id: existing.id },
              data: {
                effectiveTo: parseIsoDateOnly(closeDateIso),
                updatedBy: auth.userId,
              },
            });
          } else {
            throw ApiError.conflict(
              `Published policy version v${existing.versionNumber} overlaps the effective period [${newFrom}, ${version.effectiveTo ? newTo : 'open'}]`,
              'POLICY_OVERLAP_CONFLICT',
            );
          }
        }

        const updated = await tx.hrPolicyVersion.update({
          where: { id: version.id },
          data: {
            status: 'PUBLISHED',
            publishedBy: auth.userId,
            publishedAt: new Date(),
            updatedBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'HR_POLICY_PUBLISHED',
            entityType: 'HrPolicyVersion',
            entityId: version.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              policyId: policy.id,
              policyScope: policy.policyScope,
              branchId: policy.branchId,
              versionNumber: version.versionNumber,
              effectiveFrom: effFromIso,
              effectiveTo: version.effectiveTo ? formatDateOnly(version.effectiveTo) : null,
              scheduled: effFromIso > todayIso,
              closedPrevious: closePrevious,
            },
          },
          tx,
        );

        return updated;
      });

      return mapVersionDto(published);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (isPgErrorCode(err, '23P01')) {
        throw ApiError.conflict(
          'Overlapping published HR policy version exists for this scope and date range',
          'POLICY_OVERLAP_CONFLICT',
        );
      }
      throw err;
    }
  }

  public async listPolicyVersions(auth: AdminAuthorizationContext, policyId: string) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_POLICIES',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_POLICIES READ permission', 'FORBIDDEN');
    }

    const policy = await policyRepository.findById(auth.organizationId, policyId);
    if (!policy) {
      throw ApiError.notFound('HR policy not found', 'HR_POLICY_NOT_FOUND');
    }
    if (
      !scope.isSuperAdmin &&
      policy.policyScope === 'BRANCH' &&
      (!policy.branchId || !scope.branchIds.includes(policy.branchId))
    ) {
      throw ApiError.forbidden('Policy is outside your authorized branch scope', 'FORBIDDEN');
    }

    return {
      policyId: policy.id,
      policyName: policy.policyName,
      versions: policy.versions.map(mapVersionDto),
    };
  }

  public async getPolicyVersionById(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionId: string,
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_POLICIES',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_POLICIES READ permission', 'FORBIDDEN');
    }

    const policy = await prisma.hrPolicy.findFirst({
      where: { id: policyId, organizationId: auth.organizationId },
      select: { id: true, policyScope: true, branchId: true },
    });
    if (!policy) {
      throw ApiError.notFound('HR policy not found', 'HR_POLICY_NOT_FOUND');
    }
    if (
      !scope.isSuperAdmin &&
      policy.policyScope === 'BRANCH' &&
      (!policy.branchId || !scope.branchIds.includes(policy.branchId))
    ) {
      throw ApiError.forbidden('Policy is outside your authorized branch scope', 'FORBIDDEN');
    }

    const version = await prisma.hrPolicyVersion.findFirst({
      where: { id: versionId, policyId: policy.id, organizationId: auth.organizationId },
    });
    if (!version) {
      throw ApiError.notFound('HR policy version not found', 'HR_POLICY_VERSION_NOT_FOUND');
    }

    return mapVersionDto(version);
  }

  public async getEffectivePolicy(
    auth: AdminAuthorizationContext,
    branchId: string | undefined,
    date: string | undefined,
  ) {
    if (branchId) {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_POLICIES',
        'READ',
        branchId,
      );
    } else {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_POLICIES',
        'READ',
      );
      if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
        throw ApiError.forbidden('You do not have HR_POLICIES READ permission', 'FORBIDDEN');
      }
    }

    const targetDateIso = date ?? getTodayIsoDateUtc();
    return policyResolverService.resolveEffectivePolicy(
      auth.organizationId,
      branchId,
      targetDateIso,
    );
  }
}

export const policyService = new PolicyService();
