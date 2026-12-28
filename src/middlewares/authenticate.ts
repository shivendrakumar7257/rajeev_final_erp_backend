import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/database.js';
import { ApiError } from '../utils/apiError.js';
import { verifyAccessToken } from '../utils/token.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Verifies the Bearer JWT access token AND validates live identity & session state
 * against PostgreSQL on every protected request:
 * - Signature, algorithm, issuer, audience, expiration
 * - User exists and is active
 * - Session exists, belongs to user, is not revoked, and is not expired
 * - Super Admin privilege flag resolved fresh from DB (never trusted from JWT claims)
 */
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Authentication token is missing', 'MISSING_ACCESS_TOKEN');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw ApiError.unauthorized('Authentication token is missing', 'MISSING_ACCESS_TOKEN');
    }

    const payload = verifyAccessToken(token);

    if (!UUID_REGEX.test(payload.sub) || !UUID_REGEX.test(payload.sid)) {
      throw ApiError.unauthorized('Invalid token subject or session identifier', 'INVALID_ACCESS_TOKEN');
    }

    const now = new Date();
    const session = await prisma.authSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
      },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
        user: {
          select: {
            id: true,
            organizationId: true,
            isSuperAdmin: true,
            isActive: true,
            mustChangePassword: true,
          },
        },
      },
    });

    if (!session || session.revokedAt !== null || session.expiresAt <= now) {
      throw ApiError.unauthorized('Session is invalid, revoked, or expired', 'SESSION_INVALID');
    }

    if (!session.user.isActive) {
      throw ApiError.unauthorized('Account is disabled', 'ACCOUNT_DISABLED');
    }

    req.auth = {
      userId: session.user.id,
      sessionId: session.id,
      organizationId: session.user.organizationId,
      isSuperAdmin: session.user.isSuperAdmin,
      mustChangePassword: session.user.mustChangePassword,
      tokenId: payload.jti,
    };

    next();
  } catch (err) {
    next(err);
  }
}
