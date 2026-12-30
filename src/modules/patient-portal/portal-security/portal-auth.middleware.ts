import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import { verifyPortalAccessToken } from './portal-token.js';

export interface PortalAuthContext {
  accountId: string;
  sessionId: string;
  organizationId: string;
  primaryPatientId: string | null;
  activePatientId: string | null;
  tokenId: string;
}

declare global {
  namespace Express {
    interface Request {
      portalAuth?: PortalAuthContext;
    }
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Authenticates ONLY Patient Portal tokens against PatientPortalSession & PatientPortalAccount.
 * NEVER sets req.auth — strictly prevents Patient Portal tokens from accessing staff ERP routes,
 * and prevents staff tokens from accessing Patient Portal routes.
 */
export async function authenticatePortal(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Patient portal token is missing', 'PORTAL_MISSING_TOKEN');
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      throw ApiError.unauthorized('Patient portal token is missing', 'PORTAL_MISSING_TOKEN');
    }

    const payload = verifyPortalAccessToken(token);
    if (!UUID_REGEX.test(payload.sub) || !UUID_REGEX.test(payload.sid)) {
      throw ApiError.unauthorized('Invalid portal token identifiers', 'PORTAL_INVALID_TOKEN');
    }

    const now = new Date();
    const session = await prisma.patientPortalSession.findFirst({
      where: { id: payload.sid, accountId: payload.sub },
      include: {
        account: {
          select: {
            id: true,
            organizationId: true,
            primaryPatientId: true,
            status: true,
          },
        },
      },
    });

    if (!session || session.revokedAt !== null || session.expiresAt <= now) {
      throw ApiError.unauthorized('Portal session is invalid, revoked, or expired', 'PORTAL_SESSION_INVALID');
    }
    if (session.account.status !== 'ACTIVE') {
      throw ApiError.forbidden('Patient portal account is not active', 'PORTAL_ACCOUNT_DISABLED');
    }

    req.portalAuth = {
      accountId: session.account.id,
      sessionId: session.id,
      organizationId: session.account.organizationId,
      primaryPatientId: session.account.primaryPatientId,
      activePatientId: session.activePatientId ?? session.account.primaryPatientId,
      tokenId: payload.jti,
    };

    next();
  } catch (err) {
    next(err);
  }
}
