import { ApiError } from '../../utils/apiError.js';
import { auditService } from '../audit/audit.service.js';
import type { AuthSessionSummary, RequestMeta } from '../auth/auth.types.js';
import { sessionRepository } from './session.repository.js';

export class SessionService {
  async listActiveSessions(
    userId: string,
    currentSessionId: string,
  ): Promise<{ sessions: AuthSessionSummary[] }> {
    const now = new Date();
    const rows = await sessionRepository.findActiveSessionsByUser(userId, now);

    return {
      sessions: rows.map((row) => ({
        id: row.id,
        deviceName: row.deviceName,
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        createdAt: row.createdAt,
        lastUsedAt: row.lastUsedAt,
        expiresAt: row.expiresAt,
        isCurrent: row.id === currentSessionId,
      })),
    };
  }

  async revokeSession(
    userId: string,
    organizationId: string,
    currentSessionId: string,
    targetSessionId: string,
    meta: RequestMeta,
  ): Promise<{ sessionId: string; revoked: boolean; wasCurrent: boolean }> {
    const target = await sessionRepository.findByIdForUser(targetSessionId, userId);

    // Return 404 (not 403) so attackers cannot probe whether another user's session ID exists.
    if (!target) {
      throw ApiError.notFound('Session not found', 'SESSION_NOT_FOUND');
    }

    const now = new Date();
    const revoked = await sessionRepository.revokeSessionAndTokens(
      target.id,
      'USER_REVOKED_SESSION',
      now,
    );

    if (revoked) {
      await auditService.record({
        organizationId,
        actorId: userId,
        action: 'SESSION_REVOKED',
        entityType: 'AuthSession',
        entityId: target.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { wasCurrent: target.id === currentSessionId },
      });
    }

    return {
      sessionId: target.id,
      revoked: true,
      wasCurrent: target.id === currentSessionId,
    };
  }
}

export const sessionService = new SessionService();
