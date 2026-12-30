import { prisma } from '../../../config/database.js';
import { env, parseDurationToMs } from '../../../config/env.js';
import { ApiError } from '../../../utils/apiError.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { patientVerificationService } from '../../patient-management/patient-verification/patient-verification.service.js';
import { maskPhoneNumber, normalizePhoneNumber } from '../../patient-management/patient.constants.js';
import { ALL_PORTAL_SCOPES } from '../portal-accounts/portal-access.service.js';
import {
  generatePortalAccessToken,
  generatePortalOpaqueRefreshToken,
  hashPortalToken,
} from '../portal-security/portal-token.js';

export class PortalAuthService {
  /**
   * Reuses Phase 17 PatientVerificationService OTP challenge engine.
   * Returns generic public response to prevent account enumeration.
   * NEVER stores, logs, or returns plaintext OTP.
   */
  public async requestOtp(
    input: { organizationId: string; mobile: string; channel?: 'MOBILE' | 'WHATSAPP' },
    meta: RequestAuditMeta,
  ) {
    const normalizedMobile = normalizePhoneNumber(input.mobile);
    if (!normalizedMobile) {
      throw ApiError.validation([{ field: 'mobile', message: 'Valid mobile number is required' }]);
    }

    const res = await patientVerificationService.sendOtp(
      null,
      {
        organizationId: input.organizationId,
        channel: input.channel === 'WHATSAPP' ? 'WHATSAPP' : 'MOBILE',
        contactValue: normalizedMobile,
        purpose: 'PORTAL_LINK',
      },
      meta,
    );

    await auditService.record({
      organizationId: input.organizationId,
      actorId: null,
      action: 'PORTAL_OTP_REQUESTED',
      entityType: 'PatientPortalAuth',
      entityId: input.organizationId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        maskedMobile: maskPhoneNumber(normalizedMobile),
        deliveryStatus: res.deliveryStatus,
      },
    });

    return {
      challengeId: res.challengeId,
      expiresAt: res.expiresAt,
      cooldownUntil: res.cooldownUntil,
      deliveryStatus: res.deliveryStatus,
      message: 'If the mobile number is eligible, a verification code has been issued.',
    };
  }

  public async resendOtp(input: { organizationId: string; challengeId: string }, meta: RequestAuditMeta) {
    const res = await patientVerificationService.resendOtp(null, input, meta);
    return {
      challengeId: res.challengeId,
      expiresAt: res.expiresAt,
      cooldownUntil: res.cooldownUntil,
      deliveryStatus: res.deliveryStatus,
      message: 'If eligible, a new verification code has been issued.',
    };
  }

  public async verifyOtpAndLogin(
    input: { organizationId: string; challengeId: string; otp: string; deviceName?: string },
    meta: RequestAuditMeta,
  ) {
    // Verify OTP atomically with row lock (prevents replay)
    const verified = await patientVerificationService.verifyOtp(
      null,
      {
        organizationId: input.organizationId,
        challengeId: input.challengeId,
        otp: input.otp,
        purpose: 'PORTAL_LINK',
      },
      meta,
    );

    const challenge = await prisma.patientContactVerification.findUniqueOrThrow({
      where: { challengeId: input.challengeId },
      select: { normalizedValue: true, patientId: true },
    });

    const normalizedMobile = challenge.normalizedValue;
    const now = new Date();

    const account = await prisma.$transaction(async (tx) => {
      let acc = await tx.patientPortalAccount.findUnique({
        where: {
          organizationId_normalizedMobile: {
            organizationId: input.organizationId,
            normalizedMobile,
          },
        },
      });

      if (!acc) {
        acc = await tx.patientPortalAccount.create({
          data: {
            organizationId: input.organizationId,
            // Only auto-attach if the OTP challenge itself was explicitly bound to a verified patientId
            primaryPatientId: verified.patientId ?? null,
            normalizedMobile,
            mobileVerifiedAt: now,
            status: 'ACTIVE',
          },
        });
      } else if (acc.status !== 'ACTIVE') {
        throw ApiError.forbidden('Patient portal account is suspended or locked', 'PORTAL_ACCOUNT_DISABLED');
      } else {
        acc = await tx.patientPortalAccount.update({
          where: { id: acc.id },
          data: { mobileVerifiedAt: acc.mobileVerifiedAt ?? now, lastLoginAt: now, failedAttempts: 0 },
        });
      }

      // IMPORTANT: NEVER auto-link all patients sharing this mobile number!
      // Only link if the OTP challenge was explicitly bound to a verified patientId.
      if (verified.patientId) {
        await tx.patientPortalPatientLink.upsert({
          where: { accountId_patientId: { accountId: acc.id, patientId: verified.patientId } },
          create: {
            organizationId: input.organizationId,
            accountId: acc.id,
            patientId: verified.patientId,
            linkType: 'SELF',
            scopes: [...ALL_PORTAL_SCOPES],
            status: 'VERIFIED',
            verifiedAt: now,
          },
          update: {},
        });
      }

      return acc;
    });

    const refreshExpiresMs = parseDurationToMs(env.PORTAL_REFRESH_TOKEN_EXPIRES_IN);
    const sessionExpiresAt = new Date(now.getTime() + refreshExpiresMs);
    const refresh = generatePortalOpaqueRefreshToken();

    const session = await prisma.patientPortalSession.create({
      data: {
        accountId: account.id,
        activePatientId: account.primaryPatientId,
        deviceName: input.deviceName?.slice(0, 120) ?? 'Patient Portal Browser',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt: sessionExpiresAt,
        refreshTokens: {
          create: {
            tokenHash: refresh.tokenHash,
            expiresAt: sessionExpiresAt,
          },
        },
      },
    });

    await prisma.patientPortalLoginHistory.create({
      data: {
        organizationId: input.organizationId,
        accountId: account.id,
        maskedIdentifier: maskPhoneNumber(normalizedMobile) ?? 'XXXX',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        status: 'SUCCESS',
      },
    });

    const access = generatePortalAccessToken({
      accountId: account.id,
      sessionId: session.id,
      organizationId: input.organizationId,
    });

    await auditService.record({
      organizationId: input.organizationId,
      actorId: null,
      action: 'PORTAL_LOGIN_SUCCESS',
      entityType: 'PatientPortalAccount',
      entityId: account.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { sessionId: session.id },
    });

    return {
      accessToken: access.token,
      tokenType: 'Bearer' as const,
      expiresIn: access.expiresInSeconds,
      refreshToken: refresh.rawToken,
      sessionId: session.id,
      account: {
        id: account.id,
        primaryPatientId: account.primaryPatientId,
        activePatientId: session.activePatientId,
        preferredLanguage: account.preferredLanguage,
        mobileVerified: Boolean(account.mobileVerifiedAt),
        emailVerified: Boolean(account.emailVerifiedAt),
      },
    };
  }

  public async rotateRefreshToken(rawRefreshToken: string, meta: RequestAuditMeta) {
    if (!rawRefreshToken) {
      throw ApiError.unauthorized('Refresh token missing', 'PORTAL_INVALID_REFRESH');
    }
    const tokenHash = hashPortalToken(rawRefreshToken);
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const tokenRow = await tx.patientPortalRefreshToken.findUnique({
        where: { tokenHash },
        include: { session: { include: { account: true } } },
      });
      if (!tokenRow) {
        throw ApiError.unauthorized('Invalid refresh token', 'PORTAL_INVALID_REFRESH');
      }

      // Replay detection: revoke entire session immediately!
      if (tokenRow.consumedAt || tokenRow.revokedAt) {
        await tx.patientPortalSession.update({
          where: { id: tokenRow.sessionId },
          data: { revokedAt: now, revokedReason: 'REFRESH_TOKEN_REUSE_DETECTED' },
        });
        await tx.patientPortalRefreshToken.updateMany({
          where: { sessionId: tokenRow.sessionId, revokedAt: null },
          data: { revokedAt: now },
        });
        return { reused: true as const };
      }

      if (tokenRow.expiresAt <= now || tokenRow.session.revokedAt || tokenRow.session.account.status !== 'ACTIVE') {
        throw ApiError.unauthorized('Refresh token or session expired', 'PORTAL_SESSION_INVALID');
      }

      const nextRefresh = generatePortalOpaqueRefreshToken();
      const refreshExpiresAt = new Date(now.getTime() + parseDurationToMs(env.PORTAL_REFRESH_TOKEN_EXPIRES_IN));

      const nextToken = await tx.patientPortalRefreshToken.create({
        data: {
          sessionId: tokenRow.sessionId,
          tokenHash: nextRefresh.tokenHash,
          expiresAt: refreshExpiresAt,
        },
      });

      await tx.patientPortalRefreshToken.update({
        where: { id: tokenRow.id },
        data: { consumedAt: now, replacedById: nextToken.id },
      });

      await tx.patientPortalSession.update({
        where: { id: tokenRow.sessionId },
        data: { lastUsedAt: now, expiresAt: refreshExpiresAt },
      });

      const access = generatePortalAccessToken({
        accountId: tokenRow.session.accountId,
        sessionId: tokenRow.sessionId,
        organizationId: tokenRow.session.account.organizationId,
      });

      await auditService.record(
        {
          organizationId: tokenRow.session.account.organizationId,
          actorId: null,
          action: 'PORTAL_TOKEN_REFRESHED',
          entityType: 'PatientPortalSession',
          entityId: tokenRow.sessionId,
          requestId: meta.requestId,
        },
        tx,
      );

      return {
        reused: false as const,
        accessToken: access.token,
        expiresIn: access.expiresInSeconds,
        refreshToken: nextRefresh.rawToken,
        sessionId: tokenRow.sessionId,
      };
    });

    if (result.reused) {
      throw ApiError.unauthorized('Refresh token reuse detected. Session revoked.', 'PORTAL_TOKEN_REUSE');
    }

    return result;
  }

  public async logoutSession(accountId: string, sessionId: string, organizationId: string, meta: RequestAuditMeta) {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.patientPortalSession.updateMany({
        where: { id: sessionId, accountId, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'USER_LOGOUT' },
      });
      await tx.patientPortalRefreshToken.updateMany({
        where: { sessionId, revokedAt: null },
        data: { revokedAt: now },
      });
      await auditService.record(
        {
          organizationId,
          actorId: null,
          action: 'PORTAL_LOGOUT',
          entityType: 'PatientPortalSession',
          entityId: sessionId,
          requestId: meta.requestId,
        },
        tx,
      );
    });
  }

  public async logoutAll(accountId: string, organizationId: string, meta: RequestAuditMeta) {
    const now = new Date();
    const res = await prisma.$transaction(async (tx) => {
      const updated = await tx.patientPortalSession.updateMany({
        where: { accountId, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'LOGOUT_ALL' },
      });
      await tx.patientPortalRefreshToken.updateMany({
        where: { session: { accountId }, revokedAt: null },
        data: { revokedAt: now },
      });
      await auditService.record(
        {
          organizationId,
          actorId: null,
          action: 'PORTAL_LOGOUT_ALL',
          entityType: 'PatientPortalAccount',
          entityId: accountId,
          requestId: meta.requestId,
          metadata: { revokedSessions: updated.count },
        },
        tx,
      );
      return updated.count;
    });
    return { revokedSessions: res };
  }
}

export const portalAuthService = new PortalAuthService();
