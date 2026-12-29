import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { emailService } from '../../services/email/email.service.js';
import { ApiError } from '../../utils/apiError.js';
import { deriveDeviceName } from '../../utils/device.js';
import {
  isLikelyEmail,
  maskIdentifier,
  normalizeEmail,
  normalizeMobile,
} from '../../utils/normalize.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../../utils/password.js';
import {
  generateAccessToken,
  generateCsrfToken,
  generateOpaqueRefreshToken,
  generatePasswordChangeChallengeToken,
  hashToken,
  verifyAccessToken,
} from '../../utils/token.js';
import { adminRepository } from '../admins/admin.repository.js';
import { auditService } from '../audit/audit.service.js';
import { sessionRepository } from '../sessions/session.repository.js';
import { toSafeOrganization, toSafeUser } from './auth.mappers.js';
import { authRepository } from './auth.repository.js';
import type {
  FirstLoginPasswordChangedData,
  FirstLoginPasswordChangeRequiredData,
  LoginResponseData,
  PaginatedResult,
  RefreshResponseData,
  RequestMeta,
} from './auth.types.js';
import type {
  ChangePasswordInput,
  FirstLoginChangePasswordInput,
  LoginHistoryQuery,
  LoginInput,
} from './auth.validation.js';

const GENERIC_INVALID_CREDENTIALS_MSG = 'Invalid credentials';

export type LoginResult =
  | {
      requiresPasswordChange: false;
      data: LoginResponseData;
      refreshToken: string;
      csrfToken: string;
      sessionExpiresAt: Date;
    }
  | {
      requiresPasswordChange: true;
      data: FirstLoginPasswordChangeRequiredData;
    };

export interface RefreshResult {
  data: RefreshResponseData;
  refreshToken: string;
  csrfToken: string;
  sessionExpiresAt: Date;
}

export class AuthService {
  async login(input: LoginInput, meta: RequestMeta): Promise<LoginResult> {
    const maskedIdentifier = maskIdentifier(input.identifier);
    const now = new Date();

    const user = isLikelyEmail(input.identifier)
      ? await authRepository.findUserByEmail(normalizeEmail(input.identifier))
      : await authRepository.findUserByMobile(normalizeMobile(input.identifier));

    // Equalize response timing for unknown accounts to mitigate enumeration
    if (!user) {
      await verifyDummyPassword(input.password);
      await authRepository.createLoginHistory({
        userId: null,
        attemptedIdentifier: maskedIdentifier,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        status: 'FAILED',
        failureReason: 'USER_NOT_FOUND',
      });
      await auditService.record({
        action: 'LOGIN_FAILED',
        entityType: 'Auth',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { reason: 'invalid_credentials' },
      });
      throw ApiError.unauthorized(GENERIC_INVALID_CREDENTIALS_MSG, 'INVALID_CREDENTIALS');
    }

    // Check temporary account lock (do not reveal lock existence to caller)
    if (user.lockedUntil && user.lockedUntil > now) {
      await verifyDummyPassword(input.password);
      await authRepository.createLoginHistory({
        userId: user.id,
        attemptedIdentifier: maskedIdentifier,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        status: 'LOCKED',
        failureReason: 'ACCOUNT_TEMPORARILY_LOCKED',
      });
      await auditService.record({
        organizationId: user.organizationId,
        actorId: user.id,
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { reason: 'account_temporarily_locked' },
      });
      throw ApiError.unauthorized(GENERIC_INVALID_CREDENTIALS_MSG, 'INVALID_CREDENTIALS');
    }

    // Check disabled account status (do not reveal account status to unauthenticated caller)
    if (!user.isActive) {
      await verifyDummyPassword(input.password);
      await authRepository.createLoginHistory({
        userId: user.id,
        attemptedIdentifier: maskedIdentifier,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        status: 'DISABLED',
        failureReason: 'ACCOUNT_DISABLED',
      });
      await auditService.record({
        organizationId: user.organizationId,
        actorId: user.id,
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { reason: 'account_disabled' },
      });
      throw ApiError.unauthorized(GENERIC_INVALID_CREDENTIALS_MSG, 'INVALID_CREDENTIALS');
    }

    const passwordValid = await verifyPassword(user.passwordHash, input.password);
    if (!passwordValid) {
      const attempt = await authRepository.recordFailedLoginAttemptAtomic(
        user.id,
        env.MAX_FAILED_LOGIN_ATTEMPTS,
        env.ACCOUNT_LOCK_DURATION_MS,
      );

      await authRepository.createLoginHistory({
        userId: user.id,
        attemptedIdentifier: maskedIdentifier,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        status: attempt.justLocked ? 'LOCKED' : 'FAILED',
        failureReason: attempt.justLocked
          ? 'MAX_FAILED_ATTEMPTS_LOCKED'
          : 'INVALID_PASSWORD',
      });

      await auditService.record({
        organizationId: user.organizationId,
        actorId: user.id,
        action: attempt.justLocked ? 'ACCOUNT_TEMPORARILY_LOCKED' : 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          failedAttempts: attempt.failedLoginAttempts,
          lockedUntil: attempt.lockedUntil?.toISOString() ?? null,
        },
      });

      throw ApiError.unauthorized(GENERIC_INVALID_CREDENTIALS_MSG, 'INVALID_CREDENTIALS');
    }

    // Restricted first-login flow when account must change temporary password
    if (user.mustChangePassword) {
      if (!isLikelyEmail(input.identifier)) {
        await authRepository.createLoginHistory({
          userId: user.id,
          attemptedIdentifier: maskedIdentifier,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          status: 'FAILED',
          failureReason: 'TEMP_LOGIN_REQUIRES_EMAIL',
        });
        await auditService.record({
          organizationId: user.organizationId,
          actorId: user.id,
          action: 'LOGIN_FAILED',
          entityType: 'User',
          entityId: user.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { reason: 'temp_login_requires_email' },
        });
        throw ApiError.unauthorized(GENERIC_INVALID_CREDENTIALS_MSG, 'INVALID_CREDENTIALS');
      }

      const { rawToken: passwordChangeToken, tokenDigest } =
        generatePasswordChangeChallengeToken();
      const challengeExpiresInSeconds = Math.floor(
        env.ADMIN_PASSWORD_CHANGE_TOKEN_EXPIRY_MS / 1000,
      );
      const challengeExpiresAt = new Date(
        now.getTime() + env.ADMIN_PASSWORD_CHANGE_TOKEN_EXPIRY_MS,
      );

      const challengeOutcome = await prisma.$transaction(async (tx) => {
        const activeInvitation = await adminRepository.findActiveInvitationForUser(user.id, tx);
        if (!activeInvitation) {
          return { ok: false as const, reason: 'INVITATION_MISSING_OR_REVOKED' };
        }
        if (activeInvitation.expiresAt <= now) {
          return { ok: false as const, reason: 'INVITATION_EXPIRED' };
        }

        // Atomically consume the temporary invitation so concurrent logins cannot both succeed
        const consumed = await adminRepository.consumeInvitationAtomically(
          activeInvitation.id,
          now,
          tx,
        );
        if (!consumed) {
          return { ok: false as const, reason: 'INVITATION_ALREADY_CONSUMED' };
        }

        await adminRepository.createFirstLoginChallenge(
          {
            userId: user.id,
            invitationId: activeInvitation.id,
            tokenDigest,
            expiresAt: challengeExpiresAt,
          },
          tx,
        );

        await tx.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });

        await authRepository.createLoginHistory(
          {
            userId: user.id,
            attemptedIdentifier: maskedIdentifier,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            status: 'SUCCESS',
            failureReason: 'FIRST_LOGIN_PASSWORD_CHANGE_REQUIRED',
          },
          tx,
        );

        await auditService.record(
          {
            organizationId: user.organizationId,
            actorId: user.id,
            action: 'ADMIN_TEMPORARY_LOGIN_SUCCESS',
            entityType: 'AdminInvitation',
            entityId: activeInvitation.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );

        return { ok: true as const };
      });

      if (!challengeOutcome.ok) {
        await authRepository.createLoginHistory({
          userId: user.id,
          attemptedIdentifier: maskedIdentifier,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          status: 'FAILED',
          failureReason: challengeOutcome.reason,
        });
        await auditService.record({
          organizationId: user.organizationId,
          actorId: user.id,
          action: 'LOGIN_FAILED',
          entityType: 'User',
          entityId: user.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { reason: challengeOutcome.reason.toLowerCase() },
        });
        throw ApiError.unauthorized(GENERIC_INVALID_CREDENTIALS_MSG, 'INVALID_CREDENTIALS');
      }

      return {
        requiresPasswordChange: true,
        data: {
          mustChangePassword: true,
          nextAction: 'CHANGE_PASSWORD',
          passwordChangeToken,
          expiresIn: challengeExpiresInSeconds,
        },
      };
    }

    // Successful authentication: update user, create session, issue initial refresh token, log history & audit atomically
    const sessionExpiresAt = new Date(now.getTime() + env.REFRESH_TOKEN_EXPIRES_MS);
    const { rawToken, tokenHash } = generateOpaqueRefreshToken();
    const csrfToken = generateCsrfToken();

    const session = await prisma.$transaction(async (tx) => {
      await authRepository.resetLoginFailuresAndUpdateLastLogin(user.id, now, tx);

      const createdSession = await sessionRepository.createSession(
        {
          userId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          deviceName: deriveDeviceName(meta.userAgent ?? undefined),
          expiresAt: sessionExpiresAt,
        },
        tx,
      );

      await authRepository.createRefreshToken(
        {
          sessionId: createdSession.id,
          tokenHash,
          expiresAt: sessionExpiresAt,
        },
        tx,
      );

      await authRepository.createLoginHistory(
        {
          userId: user.id,
          attemptedIdentifier: maskedIdentifier,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          status: 'SUCCESS',
        },
        tx,
      );

      await auditService.record(
        {
          organizationId: user.organizationId,
          actorId: user.id,
          action: 'LOGIN_SUCCESS',
          entityType: 'AuthSession',
          entityId: createdSession.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return createdSession;
    });

    const { token: accessToken, expiresInSeconds } = generateAccessToken({
      userId: user.id,
      sessionId: session.id,
    });

    const { organization, ...safeUserSource } = user;

    return {
      requiresPasswordChange: false,
      data: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn: expiresInSeconds,
        sessionId: session.id,
        user: toSafeUser({
          ...safeUserSource,
          lastLoginAt: now,
        }),
        organization: toSafeOrganization(organization),
      },
      refreshToken: rawToken,
      csrfToken,
      sessionExpiresAt,
    };
  }

  /**
   * Rotate opaque refresh token atomically with replay/reuse detection.
   * When reuse of a previously consumed or revoked token is detected, the entire
   * affected session is immediately revoked and committed before throwing 401.
   */
  async refresh(rawRefreshToken: string | undefined, meta: RequestMeta): Promise<RefreshResult> {
    if (!rawRefreshToken || rawRefreshToken.trim().length < 32) {
      throw ApiError.unauthorized('Refresh token is missing or invalid', 'INVALID_REFRESH_TOKEN');
    }

    const now = new Date();
    const tokenHash = hashToken(rawRefreshToken);

    const existing = await authRepository.findRefreshTokenWithSession(tokenHash);
    if (!existing) {
      throw ApiError.unauthorized('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
    }

    // Replay / reuse detection: token was already used or revoked
    if (existing.usedAt !== null || existing.revokedAt !== null) {
      await prisma.$transaction(async (tx) => {
        await sessionRepository.revokeSessionAndTokens(
          existing.sessionId,
          'REFRESH_TOKEN_REUSE_DETECTED',
          now,
          tx,
        );
        await auditService.record(
          {
            organizationId: existing.session.user.organizationId,
            actorId: existing.session.user.id,
            action: 'REFRESH_TOKEN_REUSE_DETECTED',
            entityType: 'AuthSession',
            entityId: existing.sessionId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { reusedTokenId: existing.id },
          },
          tx,
        );
      });

      throw ApiError.unauthorized(
        'Refresh token reuse detected. Session has been revoked.',
        'REFRESH_TOKEN_REUSE_DETECTED',
      );
    }

    // Check token and session absolute expiration (never extend session indefinitely)
    if (
      existing.expiresAt <= now ||
      existing.session.revokedAt !== null ||
      existing.session.expiresAt <= now
    ) {
      throw ApiError.unauthorized('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
    }

    if (!existing.session.user.isActive) {
      await sessionRepository.revokeSessionAndTokens(
        existing.sessionId,
        'ACCOUNT_DISABLED',
        now,
      );
      throw ApiError.unauthorized('Account is disabled', 'ACCOUNT_DISABLED');
    }

    const { rawToken: nextRawToken, tokenHash: nextTokenHash } = generateOpaqueRefreshToken();
    const nextCsrfToken = generateCsrfToken();

    // Atomic consumption and rotation inside a single transaction
    const rotationResult = await prisma.$transaction(async (tx) => {
      const consumed = await authRepository.consumeRefreshTokenAtomically(existing.id, now, tx);
      if (!consumed) {
        // Another concurrent request already consumed or revoked this token -> treat as replay
        await sessionRepository.revokeSessionAndTokens(
          existing.sessionId,
          'REFRESH_TOKEN_REUSE_DETECTED',
          now,
          tx,
        );
        await auditService.record(
          {
            organizationId: existing.session.user.organizationId,
            actorId: existing.session.user.id,
            action: 'REFRESH_TOKEN_REUSE_DETECTED',
            entityType: 'AuthSession',
            entityId: existing.sessionId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { reusedTokenId: existing.id, concurrent: true },
          },
          tx,
        );
        return { replayed: true as const };
      }

      // Preserve the original absolute session expiry (no sliding infinite sessions)
      const nextToken = await authRepository.createRefreshToken(
        {
          sessionId: existing.sessionId,
          tokenHash: nextTokenHash,
          expiresAt: existing.session.expiresAt,
        },
        tx,
      );

      await authRepository.linkReplacedToken(existing.id, nextToken.id, tx);
      await sessionRepository.touchSession(existing.sessionId, now, tx);

      await auditService.record(
        {
          organizationId: existing.session.user.organizationId,
          actorId: existing.session.user.id,
          action: 'TOKEN_REFRESHED',
          entityType: 'AuthSession',
          entityId: existing.sessionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return { replayed: false as const };
    });

    if (rotationResult.replayed) {
      throw ApiError.unauthorized(
        'Refresh token reuse detected. Session has been revoked.',
        'REFRESH_TOKEN_REUSE_DETECTED',
      );
    }

    const { token: accessToken, expiresInSeconds } = generateAccessToken({
      userId: existing.session.user.id,
      sessionId: existing.sessionId,
    });

    return {
      data: {
        accessToken,
        tokenType: 'Bearer',
        expiresIn: expiresInSeconds,
        sessionId: existing.sessionId,
      },
      refreshToken: nextRawToken,
      csrfToken: nextCsrfToken,
      sessionExpiresAt: existing.session.expiresAt,
    };
  }

  /**
   * Logout current session using either a valid Bearer access token or a valid refresh cookie
   * (allows logout even after the access token has expired). Idempotent and safe to repeat.
   */
  async logout(
    authorizationHeader: string | undefined,
    rawRefreshToken: string | undefined,
    meta: RequestMeta,
  ): Promise<void> {
    let targetSessionId: string | null = null;
    let actorId: string | null = null;
    let organizationId: string | null = null;

    if (authorizationHeader && authorizationHeader.startsWith('Bearer ')) {
      const token = authorizationHeader.slice(7).trim();
      if (token) {
        try {
          const payload = verifyAccessToken(token);
          const session = await sessionRepository.findByIdForUser(payload.sid, payload.sub);
          if (session) {
            targetSessionId = session.id;
            actorId = session.userId;
            const user = await authRepository.findUserWithPasswordById(session.userId);
            organizationId = user?.organizationId ?? null;
          }
        } catch {
          // Access token may be expired or invalid; fall back to refresh cookie below.
        }
      }
    }

    if (!targetSessionId && rawRefreshToken) {
      const tokenRecord = await authRepository.findRefreshTokenWithSession(
        hashToken(rawRefreshToken),
      );
      if (tokenRecord) {
        targetSessionId = tokenRecord.sessionId;
        actorId = tokenRecord.session.user.id;
        organizationId = tokenRecord.session.user.organizationId;
      }
    }

    if (!targetSessionId) {
      // Idempotent logout: safe even if session is already gone or no token was sent.
      return;
    }

    const now = new Date();
    const revoked = await prisma.$transaction(async (tx) => {
      const didRevoke = await sessionRepository.revokeSessionAndTokens(
        targetSessionId,
        'USER_LOGOUT',
        now,
        tx,
      );

      if (didRevoke) {
        await auditService.record(
          {
            organizationId,
            actorId,
            action: 'LOGOUT',
            entityType: 'AuthSession',
            entityId: targetSessionId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      }

      return didRevoke;
    });

    void revoked;
  }

  async logoutAll(
    userId: string,
    organizationId: string,
    meta: RequestMeta,
  ): Promise<{ revokedSessions: number }> {
    const now = new Date();

    const revokedSessions = await prisma.$transaction(async (tx) => {
      const count = await sessionRepository.revokeAllUserSessionsAndTokens(
        userId,
        'USER_LOGOUT_ALL',
        now,
        tx,
      );

      await auditService.record(
        {
          organizationId,
          actorId: userId,
          action: 'LOGOUT_ALL',
          entityType: 'User',
          entityId: userId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { revokedSessions: count },
        },
        tx,
      );

      return count;
    });

    return { revokedSessions };
  }

  async changePassword(
    userId: string,
    organizationId: string,
    input: ChangePasswordInput,
    meta: RequestMeta,
  ): Promise<{ passwordChanged: boolean; revokedSessions: number }> {
    const user = await authRepository.findUserWithPasswordById(userId);
    if (!user || !user.isActive) {
      throw ApiError.unauthorized('Account is not available', 'ACCOUNT_UNAVAILABLE');
    }

    const isCurrentPasswordValid = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!isCurrentPasswordValid) {
      throw ApiError.unauthorized('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    const newPasswordHash = await hashPassword(input.newPassword);
    const now = new Date();

    const revokedSessions = await prisma.$transaction(async (tx) => {
      await authRepository.updatePasswordAndResetSecurity(userId, newPasswordHash, now, tx);

      const count = await sessionRepository.revokeAllUserSessionsAndTokens(
        userId,
        'PASSWORD_CHANGED',
        now,
        tx,
      );

      await auditService.record(
        {
          organizationId,
          actorId: userId,
          action: 'PASSWORD_CHANGED',
          entityType: 'User',
          entityId: userId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { revokedSessions: count },
        },
        tx,
      );

      return count;
    });

    return {
      passwordChanged: true,
      revokedSessions,
    };
  }

  /**
   * Complete mandatory first-login password change using the short-lived,
   * single-use restricted challenge token issued by POST /auth/login.
   * Never creates a normal session or issues access/refresh tokens.
   */
  async firstLoginChangePassword(
    authorizationHeader: string | undefined,
    input: FirstLoginChangePasswordInput,
    meta: RequestMeta,
  ): Promise<FirstLoginPasswordChangedData> {
    if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized(
        'Password change token is missing',
        'INVALID_PASSWORD_CHANGE_TOKEN',
      );
    }

    const rawToken = authorizationHeader.slice(7).trim();
    if (!rawToken || !rawToken.startsWith('flc_') || rawToken.length < 32) {
      throw ApiError.unauthorized(
        'Invalid or expired password change token',
        'INVALID_PASSWORD_CHANGE_TOKEN',
      );
    }

    const now = new Date();
    const tokenDigest = hashToken(rawToken);
    const challenge = await adminRepository.findFirstLoginChallengeByDigest(tokenDigest);

    if (
      !challenge ||
      challenge.consumedAt !== null ||
      challenge.revokedAt !== null ||
      challenge.expiresAt <= now
    ) {
      throw ApiError.unauthorized(
        'Invalid or expired password change token',
        'INVALID_PASSWORD_CHANGE_TOKEN',
      );
    }

    if (
      challenge.invitation.userId !== challenge.userId ||
      challenge.invitation.revokedAt !== null
    ) {
      throw ApiError.unauthorized(
        'Password change challenge is no longer valid',
        'INVALID_PASSWORD_CHANGE_TOKEN',
      );
    }

    if (!challenge.user.isActive) {
      throw ApiError.unauthorized('Account is disabled', 'ACCOUNT_DISABLED');
    }

    if (!challenge.user.mustChangePassword) {
      throw ApiError.unauthorized(
        'Password change is no longer required for this account',
        'INVALID_PASSWORD_CHANGE_TOKEN',
      );
    }

    // Reject reuse of temporary password
    const isReusingTempPassword = await verifyPassword(
      challenge.user.passwordHash,
      input.password,
    );
    if (isReusingTempPassword) {
      throw ApiError.validation(
        [
          {
            field: 'password',
            message: 'New password must be different from your temporary password',
          },
        ],
        'Temporary password cannot be reused',
        'PASSWORD_REUSE_NOT_ALLOWED',
      );
    }

    const newPasswordHash = await hashPassword(input.password);

    const outcome = await prisma.$transaction(async (tx) => {
      const consumed = await adminRepository.consumeFirstLoginChallengeAtomically(
        challenge.id,
        now,
        tx,
      );
      if (!consumed) {
        return { replayed: true as const };
      }

      await authRepository.updatePasswordAndResetSecurity(
        challenge.userId,
        newPasswordHash,
        now,
        tx,
      );

      await tx.adminProfile.updateMany({
        where: { userId: challenge.userId },
        data: { onboardingCompletedAt: now },
      });

      const updatedEmployee = await tx.employeeProfile.updateMany({
        where: { userId: challenge.userId },
        data: { onboardingCompletedAt: now },
      });

      await adminRepository.revokeActiveInvitationsAndChallenges(challenge.userId, now, tx);

      const revokedSessions = await sessionRepository.revokeAllUserSessionsAndTokens(
        challenge.userId,
        'FIRST_LOGIN_PASSWORD_CHANGED',
        now,
        tx,
      );

      await auditService.record(
        {
          organizationId: challenge.user.organizationId,
          actorId: challenge.userId,
          action:
            updatedEmployee.count > 0
              ? 'EMPLOYEE_FIRST_PASSWORD_CHANGED'
              : 'ADMIN_FIRST_PASSWORD_CHANGED',
          entityType: 'User',
          entityId: challenge.userId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            revokedSessions,
            challengeId: challenge.id,
          },
        },
        tx,
      );

      return { replayed: false as const };
    });

    if (outcome.replayed) {
      throw ApiError.unauthorized(
        'Password change token has already been used or expired',
        'INVALID_PASSWORD_CHANGE_TOKEN',
      );
    }

    // Best-effort password-changed notification email (never includes password)
    void emailService
      .sendPasswordChangedEmail({
        fullName: challenge.user.fullName,
        email: challenge.user.email,
        changedAtIso: now.toISOString(),
      })
      .catch((err) => {
        logger.warn(
          {
            event: 'password_changed_email_error',
            err: err instanceof Error ? { name: err.name } : undefined,
          },
          'Failed to send password-changed notification email',
        );
      });

    return {
      mustChangePassword: false,
      nextAction: 'LOGIN',
    };
  }

  async getLoginHistory(
    userId: string,
    query: LoginHistoryQuery,
  ): Promise<
    PaginatedResult<{
      id: string;
      attemptedIdentifier: string;
      ipAddress: string | null;
      userAgent: string | null;
      status: string;
      failureReason: string | null;
      createdAt: Date;
    }>
  > {
    const { items, total } = await authRepository.listLoginHistory(userId, query);
    const totalPages = Math.max(1, Math.ceil(total / query.limit));

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasNext: query.page < totalPages,
        hasPrev: query.page > 1,
      },
    };
  }
}

export const authService = new AuthService();
