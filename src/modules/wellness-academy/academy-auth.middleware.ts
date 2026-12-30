import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import { verifyAcademyAccessToken } from './academy-auth.service.js';

export interface AcademyStudentAuthContext {
  studentId: string;
  sessionId: string;
  organizationId: string;
  websiteId: string;
  tokenId: string;
}

declare global {
  namespace Express {
    interface Request {
      academyAuth?: AcademyStudentAuthContext;
    }
  }
}

/**
 * Authenticates ONLY Wellness Academy student tokens.
 * NEVER sets req.auth, req.portalAuth, or req.storeAuth!
 */
export async function authenticateAcademyStudent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Academy student token is missing', 'ACADEMY_MISSING_TOKEN');
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyAcademyAccessToken(token);

    if (res.locals.website && payload.wid !== res.locals.website.id) {
      throw ApiError.forbidden('Token does not belong to this academy website', 'ACADEMY_WEBSITE_MISMATCH');
    }

    const session = await prisma.academyStudentSession.findFirst({
      where: { id: payload.sid, studentId: payload.sub },
      include: { student: { select: { id: true, organizationId: true, websiteId: true, status: true } } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw ApiError.unauthorized('Academy session invalid or expired', 'ACADEMY_SESSION_INVALID');
    }
    if (session.student.status !== 'ACTIVE') {
      throw ApiError.forbidden('Student account is not active', 'ACCOUNT_DISABLED');
    }

    req.academyAuth = {
      studentId: session.student.id,
      sessionId: session.id,
      organizationId: session.student.organizationId,
      websiteId: session.student.websiteId,
      tokenId: payload.jti,
    };
    next();
  } catch (err) {
    next(err);
  }
}
