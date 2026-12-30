import crypto from 'node:crypto';
import type { Prisma, WebsiteCapability, WebsiteFeature, WebsiteStatus, WebsiteType } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { websiteAccessService } from './website-access.service.js';
import {
  ALLOWED_FEATURES_BY_TYPE,
  assertFeaturesAllowedForType,
  buildPagination,
  hashOpaqueToken,
  isPrismaUniqueError,
  normalizeDomain,
  normalizeWebsiteCode,
  validateSafeExternalUrl,
} from './website-hub.constants.js';

export interface CreateWebsiteInput {
  websiteCode: string;
  websiteName: string;
  websiteType: WebsiteType;
  primaryDomain: string;
  alternateDomains?: string[];
  websiteUrl?: string;
  logoAssetId?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  supportEmail?: string | null;
  supportPhone?: string | null;
  defaultLanguage?: string;
  supportedLanguages?: string[];
  timezone?: string;
  currency?: string;
  enabledFeatures?: WebsiteFeature[];
  settingsJson?: Record<string, unknown>;
}

export class WebsiteManagementService {
  public async createWebsite(
    auth: AdminAuthorizationContext,
    input: CreateWebsiteInput,
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      await websiteAccessService.assertGlobalWebsiteCapability(auth, 'WEBSITE_CREATE');
    }

    const code = normalizeWebsiteCode(input.websiteCode);
    if (!code || code.length < 3) {
      throw ApiError.validation([{ field: 'websiteCode', message: 'Website code must be at least 3 characters' }]);
    }

    const primaryDomain = normalizeDomain(input.primaryDomain);
    const alternateDomains = Array.from(
      new Set((input.alternateDomains ?? []).map((d) => normalizeDomain(d)).filter((d) => d !== primaryDomain)),
    );

    const enabledFeatures =
      input.enabledFeatures && input.enabledFeatures.length > 0
        ? Array.from(new Set(input.enabledFeatures))
        : [...ALLOWED_FEATURES_BY_TYPE[input.websiteType]];

    assertFeaturesAllowedForType(input.websiteType, enabledFeatures);

    // Prevent duplicate active domains across primary & alternate
    const allDomains = [primaryDomain, ...alternateDomains];
    const domainConflict = await prisma.website.findFirst({
      where: {
        status: { not: 'ARCHIVED' },
        OR: [
          { primaryDomain: { in: allDomains, mode: 'insensitive' } },
          { alternateDomains: { hasSome: allDomains } },
        ],
      },
      select: { id: true, websiteCode: true, primaryDomain: true },
    });
    if (domainConflict) {
      throw ApiError.conflict(
        `Domain is already registered by website ${domainConflict.websiteCode} (${domainConflict.primaryDomain})`,
        'DOMAIN_ALREADY_REGISTERED',
      );
    }

    const websiteUrl = validateSafeExternalUrl(input.websiteUrl) ?? `https://${primaryDomain}`;
    const rawApiKey = `whk_${crypto.randomBytes(24).toString('base64url')}`;

    try {
      return await prisma.$transaction(async (tx) => {
        const website = await tx.website.create({
          data: {
            organizationId: auth.organizationId,
            websiteCode: code,
            websiteName: input.websiteName.trim(),
            websiteType: input.websiteType,
            primaryDomain,
            alternateDomains,
            websiteUrl,
            logoAssetId: input.logoAssetId ?? null,
            contactEmail: input.contactEmail ?? null,
            contactPhone: input.contactPhone ?? null,
            supportEmail: input.supportEmail ?? null,
            supportPhone: input.supportPhone ?? null,
            defaultLanguage: input.defaultLanguage ?? 'en',
            supportedLanguages: input.supportedLanguages ?? ['en'],
            timezone: input.timezone ?? 'Asia/Kolkata',
            currency: (input.currency ?? 'INR').toUpperCase(),
            enabledFeatures,
            status: 'ACTIVE',
            publicApiKeyHash: hashOpaqueToken(rawApiKey),
            settingsJson: (input.settingsJson ?? {}) as Prisma.InputJsonValue,
            createdBy: auth.userId,
            updatedBy: auth.userId,
          },
        });

        await tx.websiteChangeHistory.create({
          data: {
            organizationId: auth.organizationId,
            websiteId: website.id,
            changeType: 'CREATED',
            afterSnapshot: {
              websiteCode: website.websiteCode,
              websiteType: website.websiteType,
              primaryDomain: website.primaryDomain,
              enabledFeatures: website.enabledFeatures,
            },
            changedBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'WEBSITE_CREATED',
            entityType: 'Website',
            entityId: website.id,
            requestId: meta.requestId,
            metadata: { websiteCode: website.websiteCode, websiteType: website.websiteType, primaryDomain },
          },
          tx,
        );

        const { publicApiKeyHash: _hidden, ...safe } = website;
        return { ...safe, generatedPublicApiKey: rawApiKey };
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Website code or active domain already exists', 'WEBSITE_DUPLICATE');
      }
      throw err;
    }
  }

  public async listWebsites(
    auth: AdminAuthorizationContext,
    query: { page?: number; limit?: number; status?: WebsiteStatus; websiteType?: WebsiteType; search?: string },
  ) {
    const allowedIds = await websiteAccessService.resolveAccessibleWebsiteIds(auth);
    const pg = buildPagination(query.page, query.limit);

    const where: Prisma.WebsiteWhereInput = {
      organizationId: auth.organizationId,
      ...(allowedIds !== null ? { id: { in: allowedIds } } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.websiteType ? { websiteType: query.websiteType } : {}),
      ...(query.search
        ? {
            OR: [
              { websiteName: { contains: query.search, mode: 'insensitive' } },
              { websiteCode: { contains: query.search, mode: 'insensitive' } },
              { primaryDomain: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.website.count({ where }),
      prisma.website.findMany({
        where,
        skip: pg.skip,
        take: pg.take,
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          organizationId: true,
          websiteCode: true,
          websiteName: true,
          websiteType: true,
          primaryDomain: true,
          alternateDomains: true,
          websiteUrl: true,
          logoAssetId: true,
          contactEmail: true,
          contactPhone: true,
          supportEmail: true,
          supportPhone: true,
          defaultLanguage: true,
          supportedLanguages: true,
          timezone: true,
          currency: true,
          enabledFeatures: true,
          status: true,
          archivedAt: true,
          createdAt: true,
          updatedAt: true,
          version: true,
        },
      }),
    ]);

    return { total, page: pg.page, limit: pg.limit, items };
  }

  public async getWebsite(auth: AdminAuthorizationContext, websiteId: string) {
    const allowedIds = await websiteAccessService.resolveAccessibleWebsiteIds(auth);
    if (allowedIds !== null && !allowedIds.includes(websiteId)) {
      throw ApiError.forbidden('You do not have access to this website', 'WEBSITE_ACCESS_DENIED');
    }
    const website = await websiteAccessService.getWebsiteOrThrow(auth.organizationId, websiteId);
    const { publicApiKeyHash: _hidden, ...safe } = website;
    return safe;
  }

  public async updateWebsite(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: Partial<Omit<CreateWebsiteInput, 'websiteCode' | 'websiteType'>> & { version?: number },
    meta: RequestAuditMeta,
  ) {
    const current = await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_UPDATE');

    if (input.version !== undefined && input.version !== current.version) {
      throw ApiError.conflict('Website was modified by another request. Refresh and retry.', 'VERSION_CONFLICT');
    }

    const nextPrimaryDomain = input.primaryDomain ? normalizeDomain(input.primaryDomain) : current.primaryDomain;
    const nextAlternates = input.alternateDomains
      ? Array.from(new Set(input.alternateDomains.map((d) => normalizeDomain(d)).filter((d) => d !== nextPrimaryDomain)))
      : current.alternateDomains;

    if (input.primaryDomain || input.alternateDomains) {
      const checkDomains = [nextPrimaryDomain, ...nextAlternates];
      const conflict = await prisma.website.findFirst({
        where: {
          id: { not: current.id },
          status: { not: 'ARCHIVED' },
          OR: [
            { primaryDomain: { in: checkDomains, mode: 'insensitive' } },
            { alternateDomains: { hasSome: checkDomains } },
          ],
        },
      });
      if (conflict) {
        throw ApiError.conflict('One or more domains are already assigned to another active website', 'DOMAIN_ALREADY_REGISTERED');
      }
    }

    if (input.enabledFeatures) {
      assertFeaturesAllowedForType(current.websiteType, input.enabledFeatures);
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.website.update({
        where: { id: current.id },
        data: {
          websiteName: input.websiteName?.trim() ?? current.websiteName,
          primaryDomain: nextPrimaryDomain,
          alternateDomains: nextAlternates,
          websiteUrl: input.websiteUrl ? (validateSafeExternalUrl(input.websiteUrl) ?? current.websiteUrl) : current.websiteUrl,
          logoAssetId: input.logoAssetId !== undefined ? input.logoAssetId : current.logoAssetId,
          contactEmail: input.contactEmail !== undefined ? input.contactEmail : current.contactEmail,
          contactPhone: input.contactPhone !== undefined ? input.contactPhone : current.contactPhone,
          supportEmail: input.supportEmail !== undefined ? input.supportEmail : current.supportEmail,
          supportPhone: input.supportPhone !== undefined ? input.supportPhone : current.supportPhone,
          defaultLanguage: input.defaultLanguage ?? current.defaultLanguage,
          supportedLanguages: input.supportedLanguages ?? current.supportedLanguages,
          timezone: input.timezone ?? current.timezone,
          currency: input.currency ? input.currency.toUpperCase() : current.currency,
          enabledFeatures: input.enabledFeatures ?? current.enabledFeatures,
          settingsJson: (input.settingsJson ?? current.settingsJson) as Prisma.InputJsonValue,
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });

      await tx.websiteChangeHistory.create({
        data: {
          organizationId: auth.organizationId,
          websiteId: current.id,
          changeType: input.primaryDomain || input.alternateDomains ? 'DOMAIN_UPDATED' : 'UPDATED',
          beforeSnapshot: {
            websiteName: current.websiteName,
            primaryDomain: current.primaryDomain,
            alternateDomains: current.alternateDomains,
            enabledFeatures: current.enabledFeatures,
          },
          afterSnapshot: {
            websiteName: updated.websiteName,
            primaryDomain: updated.primaryDomain,
            alternateDomains: updated.alternateDomains,
            enabledFeatures: updated.enabledFeatures,
          },
          changedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: input.primaryDomain || input.alternateDomains ? 'WEBSITE_DOMAIN_UPDATED' : 'WEBSITE_UPDATED',
          entityType: 'Website',
          entityId: current.id,
          requestId: meta.requestId,
          metadata: { websiteCode: updated.websiteCode, primaryDomain: updated.primaryDomain },
        },
        tx,
      );

      const { publicApiKeyHash: _hidden, ...safe } = updated;
      return safe;
    });
  }

  public async changeStatus(
    auth: AdminAuthorizationContext,
    websiteId: string,
    targetStatus: WebsiteStatus,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const cap: WebsiteCapability = targetStatus === 'ARCHIVED' ? 'WEBSITE_ARCHIVE' : 'WEBSITE_UPDATE';
    const current = await websiteAccessService.assertWebsiteCapability(auth, websiteId, cap);

    if (targetStatus === 'ACTIVE' && current.status === 'ARCHIVED') {
      // Check domain conflicts before restoring
      const conflict = await prisma.website.findFirst({
        where: {
          id: { not: current.id },
          status: { not: 'ARCHIVED' },
          primaryDomain: { equals: current.primaryDomain, mode: 'insensitive' },
        },
      });
      if (conflict) {
        throw ApiError.conflict('Cannot restore: primary domain is now used by another active website', 'DOMAIN_CONFLICT');
      }
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.website.update({
        where: { id: current.id },
        data: {
          status: targetStatus,
          archivedAt: targetStatus === 'ARCHIVED' ? new Date() : null,
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });

      await tx.websiteChangeHistory.create({
        data: {
          organizationId: auth.organizationId,
          websiteId: current.id,
          changeType: `STATUS_${targetStatus}`,
          beforeSnapshot: { status: current.status },
          afterSnapshot: { status: updated.status },
          reason: reason ?? null,
          changedBy: auth.userId,
        },
      });

      const action =
        targetStatus === 'ARCHIVED'
          ? 'WEBSITE_ARCHIVED'
          : current.status === 'ARCHIVED'
            ? 'WEBSITE_RESTORED'
            : 'WEBSITE_STATUS_CHANGED';

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action,
          entityType: 'Website',
          entityId: current.id,
          requestId: meta.requestId,
          metadata: { from: current.status, to: targetStatus, reason: reason ?? null },
        },
        tx,
      );

      const { publicApiKeyHash: _hidden, ...safe } = updated;
      return safe;
    });
  }

  public async assignAdmin(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: { userId: string; capabilities: WebsiteCapability[] },
    meta: RequestAuditMeta,
  ) {
    const website = await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_ADMIN_ASSIGN');

    const targetUser = await prisma.user.findFirst({
      where: { id: input.userId, organizationId: auth.organizationId, isActive: true },
      select: { id: true, fullName: true, email: true },
    });
    if (!targetUser) {
      throw ApiError.notFound('Target ERP user not found or inactive', 'USER_NOT_FOUND');
    }

    return prisma.$transaction(async (tx) => {
      const assignment = await tx.websiteAdminAssignment.upsert({
        where: { websiteId_userId: { websiteId: website.id, userId: targetUser.id } },
        create: {
          organizationId: auth.organizationId,
          websiteId: website.id,
          userId: targetUser.id,
          status: 'ACTIVE',
          assignedBy: auth.userId,
        },
        update: {
          status: 'ACTIVE',
          revokedAt: null,
          revokedBy: null,
          assignedBy: auth.userId,
        },
      });

      const uniqueCaps = Array.from(new Set(input.capabilities));
      for (const cap of uniqueCaps) {
        await tx.websitePermissionGrant.upsert({
          where: {
            websiteId_userId_capability: {
              websiteId: website.id,
              userId: targetUser.id,
              capability: cap,
            },
          },
          create: {
            organizationId: auth.organizationId,
            websiteId: website.id,
            userId: targetUser.id,
            capability: cap,
            isAllowed: true,
            grantedBy: auth.userId,
          },
          update: { isAllowed: true, grantedBy: auth.userId },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'WEBSITE_ADMIN_ASSIGNED',
          entityType: 'WebsiteAdminAssignment',
          entityId: assignment.id,
          requestId: meta.requestId,
          metadata: { websiteCode: website.websiteCode, targetUserId: targetUser.id, capabilities: uniqueCaps },
        },
        tx,
      );

      return { assignment, user: targetUser, capabilities: uniqueCaps };
    });
  }

  public async revokeAdmin(
    auth: AdminAuthorizationContext,
    websiteId: string,
    targetUserId: string,
    meta: RequestAuditMeta,
  ) {
    const website = await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_ADMIN_ASSIGN');

    return prisma.$transaction(async (tx) => {
      await tx.websiteAdminAssignment.updateMany({
        where: { websiteId: website.id, userId: targetUserId },
        data: { status: 'REVOKED', revokedAt: new Date(), revokedBy: auth.userId },
      });
      await tx.websitePermissionGrant.updateMany({
        where: { websiteId: website.id, userId: targetUserId },
        data: { isAllowed: false },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'WEBSITE_ADMIN_REVOKED',
          entityType: 'Website',
          entityId: website.id,
          requestId: meta.requestId,
          metadata: { targetUserId },
        },
        tx,
      );
      return { revoked: true, websiteId: website.id, userId: targetUserId };
    });
  }

  public async getSelectorForUser(auth: AdminAuthorizationContext) {
    if (auth.isSuperAdmin) {
      const websites = await prisma.website.findMany({
        where: { organizationId: auth.organizationId, status: { not: 'ARCHIVED' } },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          websiteCode: true,
          websiteName: true,
          websiteType: true,
          primaryDomain: true,
          enabledFeatures: true,
          status: true,
        },
      });
      return websites.map((w) => ({
        ...w,
        isSuperAdmin: true,
        capabilities: ['*'],
      }));
    }

    const assignments = await prisma.websiteAdminAssignment.findMany({
      where: { organizationId: auth.organizationId, userId: auth.userId, status: 'ACTIVE' },
      include: {
        website: {
          select: {
            id: true,
            websiteCode: true,
            websiteName: true,
            websiteType: true,
            primaryDomain: true,
            enabledFeatures: true,
            status: true,
          },
        },
      },
    });

    const grants = await prisma.websitePermissionGrant.findMany({
      where: { organizationId: auth.organizationId, userId: auth.userId, isAllowed: true },
      select: { websiteId: true, capability: true },
    });

    const capsByWebsite = new Map<string, WebsiteCapability[]>();
    for (const g of grants) {
      const arr = capsByWebsite.get(g.websiteId) ?? [];
      arr.push(g.capability);
      capsByWebsite.set(g.websiteId, arr);
    }

    return assignments
      .filter((a) => a.website.status !== 'ARCHIVED')
      .map((a) => ({
        ...a.website,
        isSuperAdmin: false,
        capabilities: capsByWebsite.get(a.websiteId) ?? [],
      }));
  }

  public async getChangeHistory(auth: AdminAuthorizationContext, websiteId: string) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_HUB_READ');
    return prisma.websiteChangeHistory.findMany({
      where: { organizationId: auth.organizationId, websiteId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  public async listAdmins(auth: AdminAuthorizationContext, websiteId: string) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'WEBSITE_HUB_READ');
    const assignments = await prisma.websiteAdminAssignment.findMany({
      where: { organizationId: auth.organizationId, websiteId },
      include: { user: { select: { id: true, fullName: true, email: true, isActive: true } } },
    });
    const grants = await prisma.websitePermissionGrant.findMany({
      where: { organizationId: auth.organizationId, websiteId, isAllowed: true },
    });
    const map = new Map<string, WebsiteCapability[]>();
    for (const g of grants) {
      const arr = map.get(g.userId) ?? [];
      arr.push(g.capability);
      map.set(g.userId, arr);
    }
    return assignments.map((a) => ({
      ...a,
      capabilities: map.get(a.userId) ?? [],
    }));
  }
}

export const websiteManagementService = new WebsiteManagementService();
