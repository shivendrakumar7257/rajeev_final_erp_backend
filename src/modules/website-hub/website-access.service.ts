import type { NextFunction, Request, Response } from 'express';
import type { Website, WebsiteCapability, WebsiteFeature } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext } from '../admins/admin.types.js';
import { ALLOWED_FEATURES_BY_TYPE, normalizeDomain, normalizeWebsiteCode } from './website-hub.constants.js';

export interface ResolvedWebsiteContext {
  id: string;
  organizationId: string;
  websiteCode: string;
  websiteName: string;
  websiteType: Website['websiteType'];
  primaryDomain: string;
  timezone: string;
  currency: string;
  enabledFeatures: WebsiteFeature[];
  status: Website['status'];
}

declare global {
  namespace Express {
    interface Locals {
      website?: ResolvedWebsiteContext;
    }
  }
}

export class WebsiteAccessService {
  public async getWebsiteOrThrow(organizationId: string, websiteId: string): Promise<Website> {
    const website = await prisma.website.findFirst({
      where: { id: websiteId, organizationId },
    });
    if (!website) {
      throw ApiError.notFound('Website not found', 'WEBSITE_NOT_FOUND');
    }
    return website;
  }

  public assertFeatureEnabled(website: Pick<Website, 'websiteType' | 'enabledFeatures' | 'status'>, feature: WebsiteFeature): void {
    const allowedByType = ALLOWED_FEATURES_BY_TYPE[website.websiteType];
    if (!allowedByType.includes(feature)) {
      throw ApiError.forbidden(
        `Feature "${feature}" is not supported for website type ${website.websiteType}`,
        'WEBSITE_FEATURE_NOT_SUPPORTED',
      );
    }
    if (!website.enabledFeatures.includes(feature)) {
      throw ApiError.forbidden(
        `Feature "${feature}" is disabled for this website`,
        'WEBSITE_FEATURE_DISABLED',
      );
    }
  }

  public async assertWebsiteCapability(
    auth: AdminAuthorizationContext,
    websiteId: string,
    capability: WebsiteCapability,
    requiredFeature?: WebsiteFeature,
  ): Promise<Website> {
    const website = await this.getWebsiteOrThrow(auth.organizationId, websiteId);

    if (requiredFeature) {
      this.assertFeatureEnabled(website, requiredFeature);
    }

    if (auth.isSuperAdmin) {
      return website;
    }

    const assignment = await prisma.websiteAdminAssignment.findUnique({
      where: { websiteId_userId: { websiteId: website.id, userId: auth.userId } },
    });
    if (!assignment || assignment.status !== 'ACTIVE') {
      throw ApiError.forbidden('You are not assigned to manage this website', 'WEBSITE_ACCESS_DENIED');
    }

    const grant = await prisma.websitePermissionGrant.findUnique({
      where: {
        websiteId_userId_capability: {
          websiteId: website.id,
          userId: auth.userId,
          capability,
        },
      },
    });
    if (!grant || !grant.isAllowed) {
      throw ApiError.forbidden(
        `Missing website permission capability: ${capability}`,
        'WEBSITE_CAPABILITY_DENIED',
      );
    }

    return website;
  }

  public async assertGlobalWebsiteCapability(
    auth: AdminAuthorizationContext,
    capability: WebsiteCapability,
  ): Promise<void> {
    if (auth.isSuperAdmin) return;
    const anyGrant = await prisma.websitePermissionGrant.findFirst({
      where: {
        organizationId: auth.organizationId,
        userId: auth.userId,
        capability,
        isAllowed: true,
      },
    });
    if (!anyGrant) {
      throw ApiError.forbidden(`Missing capability: ${capability}`, 'WEBSITE_CAPABILITY_DENIED');
    }
  }

  public async resolveAccessibleWebsiteIds(auth: AdminAuthorizationContext): Promise<string[] | null> {
    if (auth.isSuperAdmin) return null; // unrestricted within org
    const assignments = await prisma.websiteAdminAssignment.findMany({
      where: { organizationId: auth.organizationId, userId: auth.userId, status: 'ACTIVE' },
      select: { websiteId: true },
    });
    return assignments.map((a) => a.websiteId);
  }

  /**
   * Resolves active website strictly server-side from websiteCode param/header or configured domain.
   * NEVER trusts client-supplied organizationId.
   */
  public async resolveActiveWebsite(params: {
    websiteCode?: string | null;
    hostOrOrigin?: string | null;
    expectedType?: Website['websiteType'];
    requiredFeature?: WebsiteFeature;
  }): Promise<ResolvedWebsiteContext> {
    let website: Website | null = null;

    if (params.websiteCode) {
      const code = normalizeWebsiteCode(params.websiteCode);
      website = await prisma.website.findFirst({
        where: { websiteCode: code, status: 'ACTIVE', archivedAt: null },
      });
    } else if (params.hostOrOrigin) {
      const normalized = normalizeDomain(params.hostOrOrigin);
      website = await prisma.website.findFirst({
        where: {
          status: 'ACTIVE',
          archivedAt: null,
          OR: [
            { primaryDomain: { equals: normalized, mode: 'insensitive' } },
            { alternateDomains: { has: normalized } },
          ],
        },
      });
    }

    if (!website) {
      throw ApiError.notFound('Active website context could not be resolved', 'WEBSITE_CONTEXT_NOT_FOUND');
    }

    if (params.expectedType && website.websiteType !== params.expectedType) {
      throw ApiError.forbidden(
        `Endpoint is restricted to ${params.expectedType} websites`,
        'WEBSITE_TYPE_MISMATCH',
      );
    }

    if (params.requiredFeature) {
      this.assertFeatureEnabled(website, params.requiredFeature);
    }

    return {
      id: website.id,
      organizationId: website.organizationId,
      websiteCode: website.websiteCode,
      websiteName: website.websiteName,
      websiteType: website.websiteType,
      primaryDomain: website.primaryDomain,
      timezone: website.timezone,
      currency: website.currency,
      enabledFeatures: website.enabledFeatures,
      status: website.status,
    };
  }
}

export const websiteAccessService = new WebsiteAccessService();

export function resolvePublicWebsiteMiddleware(options?: {
  expectedType?: Website['websiteType'];
  requiredFeature?: WebsiteFeature;
  defaultTypeIfMissing?: Website['websiteType'];
}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const codeParam =
        (typeof req.params.websiteCode === 'string' && req.params.websiteCode) ||
        req.header('x-website-code') ||
        (typeof req.query.websiteCode === 'string' ? req.query.websiteCode : null);

      const hostHeader = req.header('x-forwarded-host') || req.header('host') || null;
      const originHeader = req.header('origin') || null;

      let website: ResolvedWebsiteContext;
      if (codeParam) {
        website = await websiteAccessService.resolveActiveWebsite({
          websiteCode: codeParam,
          expectedType: options?.expectedType,
          requiredFeature: options?.requiredFeature,
        });
      } else if (originHeader || hostHeader) {
        try {
          website = await websiteAccessService.resolveActiveWebsite({
            hostOrOrigin: originHeader ?? hostHeader,
            expectedType: options?.expectedType,
            requiredFeature: options?.requiredFeature,
          });
        } catch (err) {
          if (options?.defaultTypeIfMissing) {
            const fallback = await prisma.website.findFirst({
              where: { websiteType: options.defaultTypeIfMissing, status: 'ACTIVE', archivedAt: null },
            });
            if (!fallback) throw err;
            if (options.requiredFeature) websiteAccessService.assertFeatureEnabled(fallback, options.requiredFeature);
            website = {
              id: fallback.id,
              organizationId: fallback.organizationId,
              websiteCode: fallback.websiteCode,
              websiteName: fallback.websiteName,
              websiteType: fallback.websiteType,
              primaryDomain: fallback.primaryDomain,
              timezone: fallback.timezone,
              currency: fallback.currency,
              enabledFeatures: fallback.enabledFeatures,
              status: fallback.status,
            };
          } else {
            throw err;
          }
        }
      } else {
        throw ApiError.badRequest('Website code header or domain is required', 'WEBSITE_CONTEXT_MISSING');
      }

      res.locals.website = website;
      next();
    } catch (err) {
      next(err);
    }
  };
}
