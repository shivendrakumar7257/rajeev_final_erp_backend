import crypto from 'node:crypto';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { prisma } from '../../config/database.js';
import { env, parseDurationToMs } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { generateOpaqueToken, hashOpaqueToken, nextCommerceNumber } from '../website-hub/website-hub.constants.js';
import { websiteNotificationsService } from '../website-hub/website-notifications.service.js';

function getStoreSigningSecret(): string {
  if (env.STORE_JWT_ACCESS_SECRET && env.STORE_JWT_ACCESS_SECRET.length >= 32) {
    return env.STORE_JWT_ACCESS_SECRET;
  }
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update('rajeev-erp-medicine-store-jwt-v1', 'utf8')
    .digest('hex');
}

export interface StoreAccessTokenPayload {
  sub: string; // StoreCustomer.id
  sid: string; // StoreCustomerSession.id
  org: string;
  wid: string; // Website.id
  typ: 'medicine_store';
  jti: string;
}

export function generateStoreAccessToken(input: {
  customerId: string;
  sessionId: string;
  organizationId: string;
  websiteId: string;
}): { token: string; expiresInSeconds: number; jti: string } {
  const jti = crypto.randomUUID();
  const expiresInSeconds = Math.floor(parseDurationToMs(env.STORE_JWT_ACCESS_EXPIRES_IN) / 1000);
  const options: SignOptions = {
    algorithm: 'HS256',
    issuer: env.JWT_ISSUER,
    audience: env.STORE_JWT_AUDIENCE,
    subject: input.customerId,
    jwtid: jti,
    expiresIn: expiresInSeconds,
  };
  const token = jwt.sign(
    { sid: input.sessionId, org: input.organizationId, wid: input.websiteId, typ: 'medicine_store' },
    getStoreSigningSecret(),
    options,
  );
  return { token, expiresInSeconds, jti };
}

export function verifyStoreAccessToken(token: string): StoreAccessTokenPayload {
  try {
    const decoded = jwt.verify(token, getStoreSigningSecret(), {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: env.STORE_JWT_AUDIENCE,
    });
    if (typeof decoded === 'string') throw ApiError.unauthorized('Invalid store token', 'STORE_INVALID_TOKEN');
    const p = decoded as JwtPayload & { sid?: unknown; org?: unknown; wid?: unknown; typ?: unknown };
    if (
      p.typ !== 'medicine_store' ||
      typeof p.sub !== 'string' ||
      typeof p.sid !== 'string' ||
      typeof p.org !== 'string' ||
      typeof p.wid !== 'string' ||
      typeof p.jti !== 'string'
    ) {
      throw ApiError.unauthorized('Malformed store token', 'STORE_INVALID_TOKEN');
    }
    return { sub: p.sub, sid: p.sid, org: p.org, wid: p.wid, typ: 'medicine_store', jti: p.jti };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw ApiError.unauthorized('Invalid or expired store token', 'STORE_INVALID_TOKEN');
  }
}

export class StoreAuthService {
  public async createGuestSession(websiteId: string) {
    const { rawToken, tokenHash } = generateOpaqueToken('gst');
    const expiresAt = new Date(Date.now() + env.STORE_GUEST_SESSION_EXPIRY_DAYS * 86400_000);
    const session = await prisma.storeGuestSession.create({
      data: { websiteId, tokenHash, expiresAt },
    });
    return { guestSessionId: session.id, guestToken: rawToken, expiresAt: expiresAt.toISOString() };
  }

  public async resolveGuestSession(websiteId: string, rawToken: string) {
    const tokenHash = hashOpaqueToken(rawToken);
    const session = await prisma.storeGuestSession.findFirst({
      where: { websiteId, tokenHash, expiresAt: { gt: new Date() }, mergedToCustomerId: null },
    });
    return session;
  }

  public async signup(params: {
    organizationId: string;
    websiteId: string;
    websiteName: string;
    fullName: string;
    email: string;
    mobile?: string;
    password: string;
    acceptedTermsVersion?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const email = params.email.trim().toLowerCase();
    const existing = await prisma.storeCustomer.findUnique({
      where: { websiteId_email: { websiteId: params.websiteId, email } },
    });
    if (existing) {
      throw ApiError.conflict('An account with this email already exists', 'CUSTOMER_EMAIL_EXISTS');
    }

    const passwordHash = await hashPassword(params.password);
    const result = await prisma.$transaction(async (tx) => {
      const customerCode = await nextCommerceNumber(tx, params.organizationId, params.websiteId, 'CUSTOMER', 'CUST');
      const customer = await tx.storeCustomer.create({
        data: {
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          customerCode,
          fullName: params.fullName.trim(),
          email,
          mobile: params.mobile?.trim() ?? null,
          passwordHash,
          acceptedTermsVersion: params.acceptedTermsVersion ?? 'v1',
          status: 'ACTIVE',
        },
      });
      const verifyTok = generateOpaqueToken('emv');
      await tx.storeCustomerVerificationToken.create({
        data: {
          customerId: customer.id,
          purpose: 'EMAIL_VERIFY',
          tokenHash: verifyTok.tokenHash,
          expiresAt: new Date(Date.now() + 24 * 3600_000),
        },
      });
      return { customer, verifyToken: verifyTok.rawToken };
    });

    await websiteNotificationsService.queueSafe({
      organizationId: params.organizationId,
      websiteName: params.websiteName,
      eventType: 'STORE_CUSTOMER_REGISTERED',
      entityType: 'StoreCustomer',
      entityId: result.customer.id,
      recipientEmail: result.customer.email,
      recipientPhone: result.customer.mobile,
      recipientId: result.customer.id,
      subject: 'Welcome to our Medicine Store',
      bodyText: `Hello ${result.customer.fullName}, your account (${result.customer.customerCode}) has been created.`,
      idempotencyBase: `STORE_REG:${result.customer.id}`,
    });

    const session = await this.issueSession(result.customer, params.ipAddress, params.userAgent);
    const { passwordHash: _h, ...safeCustomer } = result.customer;
    return { customer: safeCustomer, ...session };
  }

  public async login(params: {
    websiteId: string;
    email: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const email = params.email.trim().toLowerCase();
    const customer = await prisma.storeCustomer.findUnique({
      where: { websiteId_email: { websiteId: params.websiteId, email } },
    });
    if (!customer) throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    if (customer.status !== 'ACTIVE') throw ApiError.forbidden('Customer account is inactive', 'ACCOUNT_DISABLED');
    if (customer.lockedUntil && customer.lockedUntil > new Date()) {
      throw ApiError.unauthorized('Account temporarily locked. Try again later.', 'ACCOUNT_LOCKED');
    }

    const ok = await verifyPassword(customer.passwordHash, params.password);
    if (!ok) {
      const attempts = customer.failedLoginAttempts + 1;
      await prisma.storeCustomer.update({
        where: { id: customer.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil: attempts >= env.MAX_FAILED_LOGIN_ATTEMPTS ? new Date(Date.now() + env.ACCOUNT_LOCK_DURATION_MS) : null,
        },
      });
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const updated = await prisma.storeCustomer.update({
      where: { id: customer.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const session = await this.issueSession(updated, params.ipAddress, params.userAgent);
    const { passwordHash: _h, ...safeCustomer } = updated;
    return { customer: safeCustomer, ...session };
  }

  private async issueSession(
    customer: { id: string; organizationId: string; websiteId: string },
    ipAddress?: string,
    userAgent?: string,
  ) {
    const refreshExpiresAt = new Date(Date.now() + parseDurationToMs(env.STORE_REFRESH_TOKEN_EXPIRES_IN));
    const { rawToken, tokenHash } = generateOpaqueToken('str');

    const session = await prisma.storeCustomerSession.create({
      data: {
        customerId: customer.id,
        websiteId: customer.websiteId,
        ipAddress: ipAddress ?? null,
        userAgent: userAgent?.slice(0, 300) ?? null,
        expiresAt: refreshExpiresAt,
        refreshTokens: { create: { tokenHash, expiresAt: refreshExpiresAt } },
      },
    });

    const access = generateStoreAccessToken({
      customerId: customer.id,
      sessionId: session.id,
      organizationId: customer.organizationId,
      websiteId: customer.websiteId,
    });

    return {
      accessToken: access.token,
      refreshToken: rawToken,
      expiresIn: access.expiresInSeconds,
      sessionId: session.id,
    };
  }

  public async refresh(rawRefreshToken: string) {
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const rec = await prisma.storeCustomerRefreshToken.findUnique({
      where: { tokenHash },
      include: { session: { include: { customer: true } } },
    });
    if (!rec || rec.revokedAt || rec.expiresAt <= new Date() || rec.session.revokedAt) {
      throw ApiError.unauthorized('Invalid or expired store refresh token', 'STORE_REFRESH_INVALID');
    }
    if (rec.session.customer.status !== 'ACTIVE') {
      throw ApiError.forbidden('Customer account is not active', 'ACCOUNT_DISABLED');
    }

    const nextTok = generateOpaqueToken('str');
    const nextExp = new Date(Date.now() + parseDurationToMs(env.STORE_REFRESH_TOKEN_EXPIRES_IN));
    await prisma.$transaction(async (tx) => {
      const created = await tx.storeCustomerRefreshToken.create({
        data: { sessionId: rec.sessionId, tokenHash: nextTok.tokenHash, expiresAt: nextExp },
      });
      await tx.storeCustomerRefreshToken.update({
        where: { id: rec.id },
        data: { revokedAt: new Date(), replacedById: created.id },
      });
      await tx.storeCustomerSession.update({
        where: { id: rec.sessionId },
        data: { lastUsedAt: new Date(), expiresAt: nextExp },
      });
    });

    const access = generateStoreAccessToken({
      customerId: rec.session.customer.id,
      sessionId: rec.sessionId,
      organizationId: rec.session.customer.organizationId,
      websiteId: rec.session.customer.websiteId,
    });
    return { accessToken: access.token, refreshToken: nextTok.rawToken, expiresIn: access.expiresInSeconds };
  }

  public async logout(sessionId: string, customerId: string) {
    await prisma.storeCustomerSession.updateMany({
      where: { id: sessionId, customerId },
      data: { revokedAt: new Date() },
    });
    return { loggedOut: true };
  }

  public async logoutAll(customerId: string) {
    const res = await prisma.storeCustomerSession.updateMany({
      where: { customerId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revokedSessions: res.count };
  }

  public async changePassword(customerId: string, currentPassword: string, newPassword: string) {
    const cust = await prisma.storeCustomer.findUniqueOrThrow({ where: { id: customerId } });
    if (!(await verifyPassword(cust.passwordHash, currentPassword))) {
      throw ApiError.badRequest('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }
    const newHash = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.storeCustomer.update({
        where: { id: customerId },
        data: { passwordHash: newHash, passwordChangedAt: new Date(), version: { increment: 1 } },
      }),
      prisma.storeCustomerSession.updateMany({
        where: { customerId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { passwordChanged: true };
  }

  public async getProfile(customerId: string) {
    const cust = await prisma.storeCustomer.findUniqueOrThrow({
      where: { id: customerId },
      select: {
        id: true,
        customerCode: true,
        fullName: true,
        email: true,
        mobile: true,
        emailVerifiedAt: true,
        mobileVerifiedAt: true,
        communicationPrefs: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
    return cust;
  }

  public async updateProfile(customerId: string, input: { fullName?: string; mobile?: string; communicationPrefs?: Record<string, boolean> }) {
    const cust = await prisma.storeCustomer.update({
      where: { id: customerId },
      data: {
        ...(input.fullName ? { fullName: input.fullName.trim() } : {}),
        ...(input.mobile !== undefined ? { mobile: input.mobile } : {}),
        ...(input.communicationPrefs ? { communicationPrefs: input.communicationPrefs } : {}),
        version: { increment: 1 },
      },
      select: { id: true, customerCode: true, fullName: true, email: true, mobile: true, communicationPrefs: true, updatedAt: true },
    });
    return cust;
  }
}

export const storeAuthService = new StoreAuthService();
