import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  prisma as PrismaClientInstance,
  disconnectDatabase as DisconnectDatabaseFn,
} from '../../src/config/database.js';
import type { env as EnvInstance } from '../../src/config/env.js';
import type {
  executeSuperAdminBootstrap as ExecuteBootstrapFn,
  BootstrapAlreadyCompletedError as BootstrapAlreadyCompletedErrorClass,
} from '../../src/modules/auth/bootstrap.service.js';
import type { hashPassword as HashPasswordFn } from '../../src/utils/password.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const HAS_SAFE_TEST_DB = (() => {
  if (!TEST_DB_URL) return false;
  try {
    const parsed = new URL(TEST_DB_URL);
    const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
    // Safety guard: never run destructive integration tests unless DB name contains "test"
    return dbName.includes('test');
  } catch {
    return false;
  }
})();

// Point Prisma exclusively at the isolated test database when configured
if (HAS_SAFE_TEST_DB && TEST_DB_URL) {
  process.env.DATABASE_URL = TEST_DB_URL;
}

const SUPER_ADMIN_EMAIL = 'superadmin.test@example.com';
const SUPER_ADMIN_MOBILE = '+919800000001';
const SUPER_ADMIN_PASSWORD = 'Test-Super-Admin-Passphrase-2026!';
const NEW_PASSWORD = 'Updated-Super-Admin-Passphrase-2027!';

function extractCookieValue(
  setCookies: string | string[] | undefined,
  name: string,
): string | undefined {
  if (!setCookies) return undefined;
  const list = Array.isArray(setCookies) ? setCookies : [setCookies];
  const match = list.find((c) => c.startsWith(`${name}=`));
  if (!match) return undefined;
  return match.split(';')[0]?.slice(name.length + 1);
}

describe.skipIf(!HAS_SAFE_TEST_DB)('Phase 1 Authentication Integration Tests', () => {
  let createAppFn: typeof CreateAppFn;
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let executeSuperAdminBootstrap: typeof ExecuteBootstrapFn;
  let BootstrapAlreadyCompletedError: typeof BootstrapAlreadyCompletedErrorClass;
  let hashPassword: typeof HashPasswordFn;
  let env: typeof EnvInstance;

  async function resetDatabase() {
    await prisma.auditLog.deleteMany();
    await prisma.loginHistory.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.authSession.deleteMany();
    await prisma.systemBootstrap.deleteMany();
    await prisma.rateLimitBucket.deleteMany();
    await prisma.user.deleteMany();
    await prisma.organization.deleteMany();
  }

  function bootstrapPayload() {
    return {
      superAdmin: {
        fullName: 'Test Super Admin',
        email: SUPER_ADMIN_EMAIL,
        mobile: SUPER_ADMIN_MOBILE,
        password: SUPER_ADMIN_PASSWORD,
        confirmPassword: SUPER_ADMIN_PASSWORD,
      },
      organization: {
        name: 'Test Healthcare Organization',
        legalName: 'Test Healthcare Pvt Ltd',
        email: 'org.test@example.com',
        phone: '+919800000099',
        address: '123 Healthcare Avenue, Test District',
        city: 'Test City',
        state: 'Test State',
        country: 'India',
        postalCode: '110001',
        timezone: 'Asia/Kolkata',
      },
    };
  }

  beforeAll(async () => {
    const dbMod = await import('../../src/config/database.js');
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;

    const envMod = await import('../../src/config/env.js');
    env = envMod.env;

    const appMod = await import('../../src/app.js');
    createAppFn = appMod.createApp;
    app = createAppFn();

    const bootMod = await import('../../src/modules/auth/bootstrap.service.js');
    executeSuperAdminBootstrap = bootMod.executeSuperAdminBootstrap;
    BootstrapAlreadyCompletedError = bootMod.BootstrapAlreadyCompletedError;

    const pwMod = await import('../../src/utils/password.js');
    hashPassword = pwMod.hashPassword;

    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
    app = createAppFn();
  });

  afterAll(async () => {
    await resetDatabase();
    await disconnectDatabase();
  });

  it('responds healthy on /health, /health/ready, and serves OpenAPI spec', async () => {
    const live = await request(app).get('/health');
    expect(live.status).toBe(200);
    expect(live.body.success).toBe(true);
    expect(live.body.data.status).toBe('ok');
    expect(live.headers['x-powered-by']).toBeUndefined();

    const ready = await request(app).get('/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.database).toBe('connected');

    const docs = await request(app).get('/api-docs.json');
    expect(docs.status).toBe(200);
    expect(docs.body.paths['/api/v1/auth/login']).toBeDefined();
    expect(docs.body.paths['/api/v1/auth/refresh']).toBeDefined();
    expect(docs.body.paths['/api/v1/auth/me']).toBeDefined();
  });

  it('bootstraps Super Admin once, rejects duplicates, prevents concurrency, and rolls back on failure', async () => {
    // 1. Rollback on failure inside transaction
    await expect(
      executeSuperAdminBootstrap(bootstrapPayload(), {
        beforeCommitHook: () => {
          throw new Error('simulated transaction failure');
        },
      }),
    ).rejects.toThrow('simulated transaction failure');

    expect(await prisma.organization.count()).toBe(0);
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.systemBootstrap.count()).toBe(0);

    // 2. Concurrent bootstrap: exactly one succeeds
    const results = await Promise.allSettled([
      executeSuperAdminBootstrap(bootstrapPayload()),
      executeSuperAdminBootstrap(bootstrapPayload()),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.status === 'rejected' && rejected[0].reason).toBeInstanceOf(
      BootstrapAlreadyCompletedError,
    );

    expect(await prisma.organization.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.systemBootstrap.count()).toBe(1);

    // 3. Subsequent bootstrap rejected
    await expect(executeSuperAdminBootstrap(bootstrapPayload())).rejects.toBeInstanceOf(
      BootstrapAlreadyCompletedError,
    );
  });

  it('supports login by email and mobile, rejects invalid/unknown/disabled accounts cleanly', async () => {
    const boot = await executeSuperAdminBootstrap(bootstrapPayload());

    // Email login (case-insensitive)
    const emailRes = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL.toUpperCase(),
      password: SUPER_ADMIN_PASSWORD,
    });
    expect(emailRes.status).toBe(200);
    expect(emailRes.body.data.accessToken).toBeTruthy();
    expect(emailRes.body.data.refreshToken).toBeUndefined();
    expect(emailRes.body.data.user.passwordHash).toBeUndefined();
    expect(emailRes.body.data.user.isSuperAdmin).toBe(true);
    expect(extractCookieValue(emailRes.headers['set-cookie'], env.COOKIE_NAME)).toBeTruthy();

    // Mobile login
    const mobileRes = await request(app).post('/api/v1/auth/login').send({
      identifier: '9800000001',
      password: SUPER_ADMIN_PASSWORD,
    });
    expect(mobileRes.status).toBe(200);

    // Wrong password
    const wrongPw = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: 'Wrong-Password-Attempt-123!',
    });
    expect(wrongPw.status).toBe(401);
    expect(wrongPw.body.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPw.body.message).toBe('Invalid credentials');

    // Unknown account returns identical generic error
    const unknown = await request(app).post('/api/v1/auth/login').send({
      identifier: 'does.not.exist@example.com',
      password: 'Wrong-Password-Attempt-123!',
    });
    expect(unknown.status).toBe(401);
    expect(unknown.body.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.message).toBe('Invalid credentials');

    // Disabled account
    await prisma.user.update({
      where: { id: boot.superAdminUserId },
      data: { isActive: false },
    });
    const disabled = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    expect(disabled.status).toBe(401);
    expect(disabled.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('locks account atomically after max failures across mixed email/mobile and recovers after expiry', async () => {
    const boot = await executeSuperAdminBootstrap(bootstrapPayload());

    for (let i = 0; i < env.MAX_FAILED_LOGIN_ATTEMPTS; i++) {
      const identifier = i % 2 === 0 ? SUPER_ADMIN_EMAIL : SUPER_ADMIN_MOBILE;
      const res = await request(app).post('/api/v1/auth/login').send({
        identifier,
        password: 'Wrong-Password-Attempt-123!',
      });
      expect(res.status).toBe(401);
    }

    // Even the correct password is now rejected while locked (generic message)
    const whileLocked = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    expect(whileLocked.status).toBe(401);
    expect(whileLocked.body.message).toBe('Invalid credentials');

    const userLocked = await prisma.user.findUnique({ where: { id: boot.superAdminUserId } });
    expect(userLocked?.lockedUntil).not.toBeNull();

    // Simulate lock expiration
    await prisma.user.update({
      where: { id: boot.superAdminUserId },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    });

    const afterExpiry = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    expect(afterExpiry.status).toBe(200);
  });

  it('enforces login rate limiting with HTTP 429 and Retry-After header', async () => {
    const { createApp } = await import('../../src/app.js');
    const localApp = createApp();

    let hit429 = false;
    for (let i = 0; i < env.LOGIN_RATE_LIMIT_MAX + 2; i++) {
      const res = await request(localApp).post('/api/v1/auth/login').send({
        identifier: 'nobody@example.com',
        password: 'Some-Attempt-Password-123!',
      });
      if (res.status === 429) {
        hit429 = true;
        expect(res.headers['retry-after']).toBeDefined();
        expect(res.body.code).toBe('RATE_LIMIT_EXCEEDED');
        break;
      }
    }
    expect(hit429).toBe(true);
  });

  it('validates access tokens, rotates refresh tokens, detects replay, and handles concurrent refresh', async () => {
    const boot = await executeSuperAdminBootstrap(bootstrapPayload());

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    const accessToken = loginRes.body.data.accessToken as string;
    const cookies = loginRes.headers['set-cookie'];
    const refresh1 = extractCookieValue(cookies, env.COOKIE_NAME)!;

    // Valid token works
    const meOk = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meOk.status).toBe(200);

    // Invalid token rejected
    const meBad = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(meBad.status).toBe(401);

    // Expired token rejected
    const expiredToken = jwt.sign(
      { sid: loginRes.body.data.sessionId },
      env.JWT_ACCESS_SECRET,
      {
        algorithm: 'HS256',
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
        subject: boot.superAdminUserId,
        jwtid: '44444444-4444-4444-8444-444444444444',
        expiresIn: -5,
      },
    );
    const meExpired = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(meExpired.status).toBe(401);

    // Successful refresh rotates token
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.COOKIE_NAME}=${refresh1}`);
    expect(refreshRes.status).toBe(200);
    const refresh2 = extractCookieValue(refreshRes.headers['set-cookie'], env.COOKIE_NAME)!;
    expect(refresh2).toBeTruthy();
    expect(refresh2).not.toBe(refresh1);

    // Replay of old refresh1 revokes the entire session
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.COOKIE_NAME}=${refresh1}`);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.code).toBe('REFRESH_TOKEN_REUSE_DETECTED');

    // Previously valid access token AND rotated refresh2 are now rejected
    const meAfterReplay = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${refreshRes.body.data.accessToken}`);
    expect(meAfterReplay.status).toBe(401);

    const refresh2AfterReplay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${env.COOKIE_NAME}=${refresh2}`);
    expect(refresh2AfterReplay.status).toBe(401);

    // Concurrent refresh handling
    const login2 = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    const concurrentCookie = `${env.COOKIE_NAME}=${extractCookieValue(login2.headers['set-cookie'], env.COOKIE_NAME)!}`;
    const [c1, c2] = await Promise.all([
      request(app).post('/api/v1/auth/refresh').set('Cookie', concurrentCookie),
      request(app).post('/api/v1/auth/refresh').set('Cookie', concurrentCookie),
    ]);
    const statuses = [c1.status, c2.status].sort();
    expect(statuses).toEqual([200, 401]);
  });

  it('supports logout (with expired access token cookie fallback) and logout-all', async () => {
    const boot = await executeSuperAdminBootstrap(bootstrapPayload());

    const loginA = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    const cookieA = `${env.COOKIE_NAME}=${extractCookieValue(loginA.headers['set-cookie'], env.COOKIE_NAME)!}`;
    const expiredAccessA = jwt.sign(
      { sid: loginA.body.data.sessionId },
      env.JWT_ACCESS_SECRET,
      {
        algorithm: 'HS256',
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
        subject: boot.superAdminUserId,
        jwtid: '55555555-5555-4555-8555-555555555555',
        expiresIn: -5,
      },
    );

    // Logout works with expired access token + valid refresh cookie
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${expiredAccessA}`)
      .set('Cookie', cookieA);
    expect(logoutRes.status).toBe(200);

    // Session A immediately rejected
    const meA = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginA.body.data.accessToken}`);
    expect(meA.status).toBe(401);

    // Safe repeated logout
    const logoutRepeat = await request(app).post('/api/v1/auth/logout').set('Cookie', cookieA);
    expect(logoutRepeat.status).toBe(200);

    // Logout all revokes multiple sessions
    const loginB = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    const loginC = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });

    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${loginB.body.data.accessToken}`);
    expect(logoutAllRes.status).toBe(200);
    expect(logoutAllRes.body.data.revokedSessions).toBe(2);

    const meC = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginC.body.data.accessToken}`);
    expect(meC.status).toBe(401);
  });

  it('handles password change securely and invalidates all sessions', async () => {
    await executeSuperAdminBootstrap(bootstrapPayload());

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    const accessToken = loginRes.body.data.accessToken as string;

    // Confirmation mismatch
    const mismatch = await request(app)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: SUPER_ADMIN_PASSWORD,
        newPassword: NEW_PASSWORD,
        confirmPassword: 'Different-Password-2027!',
      });
    expect(mismatch.status).toBe(422);

    // Incorrect current password
    const wrongCurrent = await request(app)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'Wrong-Current-Password-2026!',
        newPassword: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      });
    expect(wrongCurrent.status).toBe(401);

    // Successful password change
    const changeOk = await request(app)
      .patch('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: SUPER_ADMIN_PASSWORD,
        newPassword: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      });
    expect(changeOk.status).toBe(200);

    // Old session immediately invalid
    const meOld = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meOld.status).toBe(401);

    // Old password rejected
    const oldLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    expect(oldLogin.status).toBe(401);

    // New password succeeds
    const newLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: NEW_PASSWORD,
    });
    expect(newLogin.status).toBe(200);
  });

  it('prevents profile privilege escalation, enforces session ownership, paginates login history, and checks CORS/CSRF', async () => {
    const boot = await executeSuperAdminBootstrap(bootstrapPayload());

    // Create a second non-super-admin fixture user strictly in the test DB
    const secondUser = await prisma.user.create({
      data: {
        organizationId: boot.organizationId,
        fullName: 'Second Test User',
        email: 'second.test@example.com',
        mobile: '+919800000002',
        passwordHash: await hashPassword(SUPER_ADMIN_PASSWORD),
        isSuperAdmin: false,
        isActive: true,
      },
    });

    const superLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    });
    const secondLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: secondUser.email,
      password: SUPER_ADMIN_PASSWORD,
    });

    const superToken = superLogin.body.data.accessToken as string;
    const secondToken = secondLogin.body.data.accessToken as string;
    const superSessionId = superLogin.body.data.sessionId as string;

    // Profile update succeeds for fullName only
    const patchOk = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ fullName: 'Updated Test Admin' });
    expect(patchOk.status).toBe(200);
    expect(patchOk.body.data.user.fullName).toBe('Updated Test Admin');

    // Reject protected / unknown fields
    for (const forbiddenPayload of [
      { fullName: 'Hacker', isSuperAdmin: true },
      { fullName: 'Hacker', isActive: false },
      { fullName: 'Hacker', email: 'hacked@example.com' },
      { fullName: 'Hacker', mobile: '+919999999999' },
      { fullName: 'Hacker', organizationId: boot.organizationId },
    ]) {
      const res = await request(app)
        .patch('/api/v1/auth/me')
        .set('Authorization', `Bearer ${secondToken}`)
        .send(forbiddenPayload);
      expect(res.status).toBe(422);
    }

    // Session ownership: second user cannot revoke super admin's session
    const crossRevoke = await request(app)
      .delete(`/api/v1/auth/sessions/${superSessionId}`)
      .set('Authorization', `Bearer ${secondToken}`);
    expect(crossRevoke.status).toBe(404);

    // List sessions
    const sessionsRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${superToken}`);
    expect(sessionsRes.status).toBe(200);
    expect(sessionsRes.body.data.sessions).toHaveLength(1);
    expect(sessionsRes.body.data.sessions[0].isCurrent).toBe(true);

    // Login history pagination
    const historyRes = await request(app)
      .get('/api/v1/auth/login-history?page=1&limit=10&status=SUCCESS')
      .set('Authorization', `Bearer ${superToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.items.length).toBeGreaterThanOrEqual(1);
    expect(historyRes.body.data.pagination.page).toBe(1);

    // CORS restriction
    const badCors = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example.com')
      .send({ identifier: SUPER_ADMIN_EMAIL, password: SUPER_ADMIN_PASSWORD });
    expect(badCors.status).toBe(403);

    // CSRF protection for browser refresh requests without matching header token
    const refreshCookie = extractCookieValue(superLogin.headers['set-cookie'], env.COOKIE_NAME)!;
    const csrfCookie = extractCookieValue(superLogin.headers['set-cookie'], env.CSRF_COOKIE_NAME)!;

    const missingCsrf = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `${env.COOKIE_NAME}=${refreshCookie}; ${env.CSRF_COOKIE_NAME}=${csrfCookie}`);
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.code).toBe('CSRF_TOKEN_INVALID');

    const validCsrf = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `${env.COOKIE_NAME}=${refreshCookie}; ${env.CSRF_COOKIE_NAME}=${csrfCookie}`)
      .set(env.CSRF_HEADER_NAME, csrfCookie);
    expect(validCsrf.status).toBe(200);
  });
});
