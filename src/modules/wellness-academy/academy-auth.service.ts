import crypto from 'node:crypto';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { prisma } from '../../config/database.js';
import { env, parseDurationToMs } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { generateOpaqueToken, hashOpaqueToken, nextCommerceNumber } from '../website-hub/website-hub.constants.js';
import { websiteNotificationsService } from '../website-hub/website-notifications.service.js';

function getAcademySigningSecret(): string {
  if (env.ACADEMY_JWT_ACCESS_SECRET && env.ACADEMY_JWT_ACCESS_SECRET.length >= 32) {
    return env.ACADEMY_JWT_ACCESS_SECRET;
  }
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update('rajeev-erp-wellness-academy-jwt-v1', 'utf8')
    .digest('hex');
}

export interface AcademyAccessTokenPayload {
  sub: string; // AcademyStudent.id
  sid: string; // AcademyStudentSession.id
  org: string;
  wid: string;
  typ: 'wellness_academy';
  jti: string;
}

export function generateAcademyAccessToken(input: {
  studentId: string;
  sessionId: string;
  organizationId: string;
  websiteId: string;
}): { token: string; expiresInSeconds: number; jti: string } {
  const jti = crypto.randomUUID();
  const expiresInSeconds = Math.floor(parseDurationToMs(env.ACADEMY_JWT_ACCESS_EXPIRES_IN) / 1000);
  const options: SignOptions = {
    algorithm: 'HS256',
    issuer: env.JWT_ISSUER,
    audience: env.ACADEMY_JWT_AUDIENCE,
    subject: input.studentId,
    jwtid: jti,
    expiresIn: expiresInSeconds,
  };
  const token = jwt.sign(
    { sid: input.sessionId, org: input.organizationId, wid: input.websiteId, typ: 'wellness_academy' },
    getAcademySigningSecret(),
    options,
  );
  return { token, expiresInSeconds, jti };
}

export function verifyAcademyAccessToken(token: string): AcademyAccessTokenPayload {
  try {
    const decoded = jwt.verify(token, getAcademySigningSecret(), {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: env.ACADEMY_JWT_AUDIENCE,
    });
    if (typeof decoded === 'string') throw ApiError.unauthorized('Invalid academy token', 'ACADEMY_INVALID_TOKEN');
    const p = decoded as JwtPayload & { sid?: unknown; org?: unknown; wid?: unknown; typ?: unknown };
    if (
      p.typ !== 'wellness_academy' ||
      typeof p.sub !== 'string' ||
      typeof p.sid !== 'string' ||
      typeof p.org !== 'string' ||
      typeof p.wid !== 'string' ||
      typeof p.jti !== 'string'
    ) {
      throw ApiError.unauthorized('Malformed academy token', 'ACADEMY_INVALID_TOKEN');
    }
    return { sub: p.sub, sid: p.sid, org: p.org, wid: p.wid, typ: 'wellness_academy', jti: p.jti };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw ApiError.unauthorized('Invalid or expired academy token', 'ACADEMY_INVALID_TOKEN');
  }
}

export class AcademyAuthService {
  public async signup(params: {
    organizationId: string;
    websiteId: string;
    websiteName: string;
    fullName: string;
    email: string;
    mobile?: string;
    password: string;
    city?: string;
    state?: string;
    country?: string;
    preferredLanguage?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const email = params.email.trim().toLowerCase();
    const existing = await prisma.academyStudent.findUnique({
      where: { websiteId_email: { websiteId: params.websiteId, email } },
    });
    if (existing) throw ApiError.conflict('Student email is already registered', 'STUDENT_EMAIL_EXISTS');

    const passwordHash = await hashPassword(params.password);
    const student = await prisma.$transaction(async (tx) => {
      const studentCode = await nextCommerceNumber(tx, params.organizationId, params.websiteId, 'STUDENT', 'STU');
      return tx.academyStudent.create({
        data: {
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          studentCode,
          fullName: params.fullName.trim(),
          email,
          mobile: params.mobile?.trim() ?? null,
          passwordHash,
          city: params.city ?? null,
          state: params.state ?? null,
          country: params.country ?? 'India',
          preferredLanguage: params.preferredLanguage ?? 'en',
          status: 'ACTIVE',
        },
      });
    });

    await websiteNotificationsService.queueSafe({
      organizationId: params.organizationId,
      websiteName: params.websiteName,
      eventType: 'ACADEMY_STUDENT_REGISTERED',
      entityType: 'AcademyStudent',
      entityId: student.id,
      recipientEmail: student.email,
      recipientPhone: student.mobile,
      recipientId: student.id,
      subject: 'Welcome to Dr. Rajeev Wellness Academy',
      bodyText: `Hello ${student.fullName}, your student account (${student.studentCode}) is active.`,
      idempotencyBase: `ACADEMY_REG:${student.id}`,
    });

    const session = await this.issueSession(student, params.ipAddress, params.userAgent);
    const { passwordHash: _h, ...safeStudent } = student;
    return { student: safeStudent, ...session };
  }

  public async login(params: {
    websiteId: string;
    email: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const email = params.email.trim().toLowerCase();
    const student = await prisma.academyStudent.findUnique({
      where: { websiteId_email: { websiteId: params.websiteId, email } },
    });
    if (!student) throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    if (student.status !== 'ACTIVE') throw ApiError.forbidden('Student account is not active', 'ACCOUNT_DISABLED');
    if (student.lockedUntil && student.lockedUntil > new Date()) {
      throw ApiError.unauthorized('Account temporarily locked', 'ACCOUNT_LOCKED');
    }

    const ok = await verifyPassword(student.passwordHash, params.password);
    if (!ok) {
      const attempts = student.failedLoginAttempts + 1;
      await prisma.academyStudent.update({
        where: { id: student.id },
        data: {
          failedLoginAttempts: attempts,
          lockedUntil: attempts >= env.MAX_FAILED_LOGIN_ATTEMPTS ? new Date(Date.now() + env.ACCOUNT_LOCK_DURATION_MS) : null,
        },
      });
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const updated = await prisma.academyStudent.update({
      where: { id: student.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const session = await this.issueSession(updated, params.ipAddress, params.userAgent);
    const { passwordHash: _h, ...safeStudent } = updated;
    return { student: safeStudent, ...session };
  }

  private async issueSession(
    student: { id: string; organizationId: string; websiteId: string },
    ipAddress?: string,
    userAgent?: string,
  ) {
    // Enforce concurrent session cap cleanly by revoking oldest active sessions if exceeded
    const activeSessions = await prisma.academyStudentSession.findMany({
      where: { studentId: student.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'asc' },
    });
    if (activeSessions.length >= env.COURSE_CONCURRENT_SESSION_LIMIT) {
      const toRevoke = activeSessions.slice(0, activeSessions.length - env.COURSE_CONCURRENT_SESSION_LIMIT + 1);
      await prisma.academyStudentSession.updateMany({
        where: { id: { in: toRevoke.map((s) => s.id) } },
        data: { revokedAt: new Date() },
      });
    }

    const refreshExp = new Date(Date.now() + parseDurationToMs(env.ACADEMY_REFRESH_TOKEN_EXPIRES_IN));
    const { rawToken, tokenHash } = generateOpaqueToken('acr');
    const session = await prisma.academyStudentSession.create({
      data: {
        studentId: student.id,
        websiteId: student.websiteId,
        ipAddress: ipAddress ?? null,
        userAgent: userAgent?.slice(0, 300) ?? null,
        expiresAt: refreshExp,
        refreshTokens: { create: { tokenHash, expiresAt: refreshExp } },
      },
    });
    const access = generateAcademyAccessToken({
      studentId: student.id,
      sessionId: session.id,
      organizationId: student.organizationId,
      websiteId: student.websiteId,
    });
    return { accessToken: access.token, refreshToken: rawToken, expiresIn: access.expiresInSeconds, sessionId: session.id };
  }

  public async refresh(rawRefreshToken: string) {
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const rec = await prisma.academyStudentRefreshToken.findUnique({
      where: { tokenHash },
      include: { session: { include: { student: true } } },
    });
    if (!rec || rec.revokedAt || rec.expiresAt <= new Date() || rec.session.revokedAt) {
      throw ApiError.unauthorized('Invalid or expired academy refresh token', 'ACADEMY_REFRESH_INVALID');
    }
    const nextTok = generateOpaqueToken('acr');
    const nextExp = new Date(Date.now() + parseDurationToMs(env.ACADEMY_REFRESH_TOKEN_EXPIRES_IN));
    await prisma.$transaction(async (tx) => {
      const created = await tx.academyStudentRefreshToken.create({
        data: { sessionId: rec.sessionId, tokenHash: nextTok.tokenHash, expiresAt: nextExp },
      });
      await tx.academyStudentRefreshToken.update({
        where: { id: rec.id },
        data: { revokedAt: new Date(), replacedById: created.id },
      });
      await tx.academyStudentSession.update({
        where: { id: rec.sessionId },
        data: { lastUsedAt: new Date(), expiresAt: nextExp },
      });
    });
    const access = generateAcademyAccessToken({
      studentId: rec.session.student.id,
      sessionId: rec.sessionId,
      organizationId: rec.session.student.organizationId,
      websiteId: rec.session.student.websiteId,
    });
    return { accessToken: access.token, refreshToken: nextTok.rawToken, expiresIn: access.expiresInSeconds };
  }

  public async logout(sessionId: string, studentId: string) {
    await prisma.academyStudentSession.updateMany({
      where: { id: sessionId, studentId },
      data: { revokedAt: new Date() },
    });
    return { loggedOut: true };
  }

  public async logoutAll(studentId: string) {
    const res = await prisma.academyStudentSession.updateMany({
      where: { studentId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revokedSessions: res.count };
  }

  public async getProfile(studentId: string) {
    return prisma.academyStudent.findUniqueOrThrow({
      where: { id: studentId },
      select: {
        id: true,
        studentCode: true,
        fullName: true,
        email: true,
        mobile: true,
        city: true,
        state: true,
        country: true,
        preferredLanguage: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  }

  public async changePassword(studentId: string, currentPassword: string, newPassword: string) {
    const s = await prisma.academyStudent.findUniqueOrThrow({ where: { id: studentId } });
    if (!(await verifyPassword(s.passwordHash, currentPassword))) {
      throw ApiError.badRequest('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }
    const newHash = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.academyStudent.update({
        where: { id: studentId },
        data: { passwordHash: newHash, passwordChangedAt: new Date(), version: { increment: 1 } },
      }),
      prisma.academyStudentSession.updateMany({
        where: { studentId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    return { passwordChanged: true };
  }
}

export const academyAuthService = new AcademyAuthService();
