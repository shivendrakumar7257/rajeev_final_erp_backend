import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import { storeAuthService, verifyStoreAccessToken } from './store-auth.service.js';

export interface StoreCustomerAuthContext {
  customerId: string;
  sessionId: string;
  organizationId: string;
  websiteId: string;
  tokenId: string;
}

declare global {
  namespace Express {
    interface Request {
      storeAuth?: StoreCustomerAuthContext;
      storeGuestSessionId?: string;
    }
  }
}

/**
 * Authenticates ONLY Medicine Store customer tokens.
 * NEVER sets req.auth or req.portalAuth — strictly prevents cross-app access!
 */
export async function authenticateStoreCustomer(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Store customer token is missing', 'STORE_MISSING_TOKEN');
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyStoreAccessToken(token);

    if (res.locals.website && payload.wid !== res.locals.website.id) {
      throw ApiError.forbidden('Token does not belong to this store website', 'STORE_WEBSITE_MISMATCH');
    }

    const session = await prisma.storeCustomerSession.findFirst({
      where: { id: payload.sid, customerId: payload.sub },
      include: { customer: { select: { id: true, organizationId: true, websiteId: true, status: true } } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw ApiError.unauthorized('Store session invalid or expired', 'STORE_SESSION_INVALID');
    }
    if (session.customer.status !== 'ACTIVE') {
      throw ApiError.forbidden('Store customer account is disabled', 'ACCOUNT_DISABLED');
    }

    req.storeAuth = {
      customerId: session.customer.id,
      sessionId: session.id,
      organizationId: session.customer.organizationId,
      websiteId: session.customer.websiteId,
      tokenId: payload.jti,
    };
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Resolves either an authenticated Store Customer OR a valid Guest Session token (x-guest-token).
 */
export async function resolveStoreCustomerOrGuest(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      return authenticateStoreCustomer(req, res, next);
    }

    const guestToken = req.header('x-guest-token');
    const website = res.locals.website;
    if (guestToken && website) {
      const gs = await storeAuthService.resolveGuestSession(website.id, guestToken);
      if (gs) {
        req.storeGuestSessionId = gs.id;
        return next();
      }
    }

    throw ApiError.unauthorized('Customer login or valid X-Guest-Token is required', 'STORE_ACTOR_REQUIRED');
  } catch (err) {
    next(err);
  }
}
