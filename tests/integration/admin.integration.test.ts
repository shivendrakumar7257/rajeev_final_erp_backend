import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Transporter } from 'nodemailer';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { emailService as EmailServiceInstance } from '../../src/services/email/email.service.js';
import type { LocalStorageProvider as LocalStorageProviderClass } from '../../src/services/storage/local.storage.js';
import type { storageService as StorageServiceInstance } from '../../src/services/storage/storage.service.js';
import type { hashPassword as HashPasswordFn } from '../../src/utils/password.js';
import type { generateAccessToken as GenerateAccessTokenFn } from '../../src/utils/token.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const HAS_SAFE_TEST_DB = (() => {
  if (!TEST_DB_URL) return false;
  try {
    const parsed = new URL(TEST_DB_URL);
    const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
    return dbName.includes('test');
  } catch {
    return false;
  }
})();

if (HAS_SAFE_TEST_DB && TEST_DB_URL) {
  process.env.DATABASE_URL = TEST_DB_URL;
  // Avoid tripping IP-based auth rate limiters during multi-scenario integration tests
  process.env.LOGIN_RATE_LIMIT_MAX = '200';
  process.env.CHANGE_PASSWORD_RATE_LIMIT_MAX = '200';
  process.env.GLOBAL_RATE_LIMIT_MAX = '1000';
}

const SUPER_ADMIN_PW = 'Super-Admin-Phase4-Passphrase-2026!';
const NEW_ADMIN_PW = 'My-Brand-New-Strong-Admin-Passphrase-2026!';

// Verhoeff helper strictly for generating synthetic Aadhaar test numbers
const V_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const V_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const V_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

let aadhaarSeq = 20000000000;
function nextSyntheticAadhaar(): string {
  aadhaarSeq += 1;
  const eleven = String(aadhaarSeq);
  let c = 0;
  for (let i = 0; i < eleven.length; i += 1) {
    const digit = eleven.charCodeAt(eleven.length - 1 - i) - 48;
    c = V_D[c]![V_P[(i + 1) % 8]![digit]!]!;
  }
  return `${eleven}${V_INV[c]!}`;
}

let mobileSeq = 9100000000;
function nextSyntheticMobile(): string {
  mobileSeq += 1;
  return `+91${mobileSeq}`;
}

function buildMinimalPdfBuffer(label = 'Synthetic Masked Aadhaar Test Document'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>endobj\n% ${label}\n%%EOF\n`,
    'utf8',
  );
}

function extractTempPasswordFromEmail(text: string): string {
  const match = /Temporary Password:\s*(.+)/.exec(text);
  if (!match?.[1]) {
    throw new Error(`Could not extract temporary password from mocked email:\n${text}`);
  }
  return match[1].trim();
}

interface CapturedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

describe.skipIf(!HAS_SAFE_TEST_DB)('Phase 4 Admin Management & Onboarding Integration Tests', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let emailService: typeof EmailServiceInstance;
  let storageService: typeof StorageServiceInstance;
  let LocalStorageProvider: typeof LocalStorageProviderClass;

  let testUploadDir: string;
  let sentEmails: CapturedEmail[] = [];
  let shouldFailEmail = false;
  let emailFailError: Error | null = null;

  let validPhotoBuffer: Buffer;
  let validPdfBuffer: Buffer;

  let orgAId: string;
  let orgBId: string;
  let orgBAdminId: string;
  let superAdminAId: string;
  let superAdminAEmail: string;
  let superAdminAToken: string;
  let nonAdminAToken: string;

  async function seedOrgAndUser(params: {
    orgName: string;
    email: string;
    mobile: string;
    isSuperAdmin: boolean;
    existingOrgId?: string;
  }) {
    const orgId =
      params.existingOrgId ??
      (
        await prisma.organization.create({
          data: {
            name: params.orgName,
            email: `org.${crypto.randomUUID()}@example.com`,
            phone: '+919800000099',
            address: '123 Healthcare Avenue, Ranchi',
            city: 'Ranchi',
            state: 'Jharkhand',
            country: 'India',
            postalCode: '834001',
            timezone: 'Asia/Kolkata',
          },
        })
      ).id;

    const passwordHash = await hashPassword(SUPER_ADMIN_PW);
    const user = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: params.isSuperAdmin ? 'Test Super Admin' : 'Test Non-Super User',
        email: params.email,
        mobile: params.mobile,
        passwordHash,
        isSuperAdmin: params.isSuperAdmin,
        isActive: true,
        mustChangePassword: false,
      },
    });

    const session = await prisma.authSession.create({
      data: {
        userId: user.id,
        ipAddress: '127.0.0.1',
        userAgent: 'Vitest Phase 4',
        deviceName: 'Test Runner',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const { token } = generateAccessToken({ userId: user.id, sessionId: session.id });
    return { orgId, userId: user.id, accessToken: token };
  }

  async function createTestAdmin(overrides?: {
    token?: string;
    fullName?: string;
    email?: string;
    mobile?: string;
    secondaryMobile?: string;
    address?: string;
    aadhaarNumber?: string;
    joiningDate?: string;
    photoBuffer?: Buffer;
    photoName?: string;
    photoMime?: string;
    docBuffer?: Buffer;
    docName?: string;
    docMime?: string;
  }) {
    const token = overrides?.token ?? superAdminAToken;
    const email = overrides?.email ?? `admin.${crypto.randomUUID()}@example.com`;
    const mobile = overrides?.mobile ?? nextSyntheticMobile();
    const secondaryMobile = overrides?.secondaryMobile ?? nextSyntheticMobile();
    const aadhaarNumber = overrides?.aadhaarNumber ?? nextSyntheticAadhaar();

    const req = request(app)
      .post('/api/v1/admins')
      .set('Authorization', `Bearer ${token}`)
      .field('fullName', overrides?.fullName ?? 'Amit Kumar')
      .field('email', email)
      .field('mobile', mobile)
      .field('secondaryMobile', secondaryMobile)
      .field('address', overrides?.address ?? '123 Main Road\nRanchi, Jharkhand 834001')
      .field('aadhaarNumber', aadhaarNumber)
      .field('joiningDate', overrides?.joiningDate ?? '2026-12-29')
      .attach('profilePhoto', overrides?.photoBuffer ?? validPhotoBuffer, {
        filename: overrides?.photoName ?? 'photo.png',
        contentType: overrides?.photoMime ?? 'image/png',
      })
      .attach('aadhaarDocument', overrides?.docBuffer ?? validPdfBuffer, {
        filename: overrides?.docName ?? 'masked-aadhaar.pdf',
        contentType: overrides?.docMime ?? 'application/pdf',
      });

    const res = await req;
    return { res, email, mobile, secondaryMobile, aadhaarNumber };
  }

  async function cleanDb() {
    await prisma.firstLoginChallenge.deleteMany();
    await prisma.adminInvitation.deleteMany();
    await prisma.adminProfile.deleteMany();
    await prisma.adminCodeCounter.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.loginHistory.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.authSession.deleteMany();
    await prisma.systemBootstrap.deleteMany();
    await prisma.branchCertification.deleteMany();
    await prisma.branch.deleteMany();
    await prisma.branchCodeCounter.deleteMany();
    await prisma.erpModule.deleteMany();
    await prisma.user.deleteMany();
    await prisma.organization.deleteMany();
  }

  beforeAll(async () => {
    const dbMod = await import('../../src/config/database.js');
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;

    const appMod = await import('../../src/app.js');
    const pwMod = await import('../../src/utils/password.js');
    const tokenMod = await import('../../src/utils/token.js');
    const emailMod = await import('../../src/services/email/email.service.js');
    const storageMod = await import('../../src/services/storage/storage.service.js');
    const localMod = await import('../../src/services/storage/local.storage.js');

    hashPassword = pwMod.hashPassword;
    generateAccessToken = tokenMod.generateAccessToken;
    emailService = emailMod.emailService;
    storageService = storageMod.storageService;
    LocalStorageProvider = localMod.LocalStorageProvider;

    // Isolated temporary storage dir for tests
    testUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-erp-phase4-storage-'));
    storageService.setProvider(new LocalStorageProvider({ rootDir: testUploadDir }));

    // Mock SMTP transport — NEVER send real emails during tests
    const mockTransport = {
      sendMail: (mail: CapturedEmail) => {
        if (shouldFailEmail) {
          return Promise.reject(
            emailFailError ??
              Object.assign(new Error('SMTP rejected'), { code: 'EAUTH', responseCode: 535 }),
          );
        }
        sentEmails.push({
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        });
        return Promise.resolve({
          accepted: [mail.to],
          messageId: `<test-${crypto.randomUUID()}@local>`,
        });
      },
    } as unknown as Transporter;
    emailService.setTransport(mockTransport);

    // High test rate limits via env aren't re-parsed here, so create fresh app per suite
    app = appMod.createApp();

    // Generate valid synthetic PNG (1200x800 to verify resizing to <=1024) and PDF
    validPhotoBuffer = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: { r: 20, g: 120, b: 200 } },
    })
      .png()
      .toBuffer();
    validPdfBuffer = buildMinimalPdfBuffer();
  });

  beforeEach(async () => {
    sentEmails = [];
    shouldFailEmail = false;
    emailFailError = null;
    vi.restoreAllMocks();

    await cleanDb();

    superAdminAEmail = `supera.${crypto.randomUUID()}@example.com`;
    const orgA = await seedOrgAndUser({
      orgName: 'Org A Healthcare',
      email: superAdminAEmail,
      mobile: nextSyntheticMobile(),
      isSuperAdmin: true,
    });
    orgAId = orgA.orgId;
    superAdminAId = orgA.userId;
    superAdminAToken = orgA.accessToken;

    const nonAdmin = await seedOrgAndUser({
      orgName: 'Org A Healthcare',
      email: `staffa.${crypto.randomUUID()}@example.com`,
      mobile: nextSyntheticMobile(),
      isSuperAdmin: false,
      existingOrgId: orgAId,
    });
    nonAdminAToken = nonAdmin.accessToken;

    const orgB = await seedOrgAndUser({
      orgName: 'Org B Healthcare',
      email: `adminb.${crypto.randomUUID()}@example.com`,
      mobile: nextSyntheticMobile(),
      isSuperAdmin: false,
    });
    orgBId = orgB.orgId;
    const orgBAdmin = await prisma.adminProfile.create({
      data: {
        userId: orgB.userId,
        organizationId: orgBId,
        adminCode: 'ADM-0001',
        secondaryMobile: nextSyntheticMobile(),
        address: '999 Other Org Street, Jamshedpur 831001',
        aadhaarLastFour: '5678',
        aadhaarFingerprint: crypto.randomBytes(32).toString('hex'),
        aadhaarDocumentKey: `admins/${crypto.randomUUID()}/identity/${crypto.randomUUID()}.pdf`,
        aadhaarDocumentMimeType: 'application/pdf',
        aadhaarDocumentSize: 128,
        profilePhotoKey: `admins/${crypto.randomUUID()}/profile/${crypto.randomUUID()}.webp`,
        joiningDate: new Date('2026-12-29T00:00:00.000Z'),
        createdBy: orgB.userId,
      },
    });
    orgBAdminId = orgBAdmin.id;
  });

  afterAll(async () => {
    emailService.setTransport(null);
    if (testUploadDir) {
      await fsp.rm(testUploadDir, { recursive: true, force: true }).catch(() => undefined);
    }
    await cleanDb();
    await disconnectDatabase();
  });

  it('creates an Admin with atomic code, masked Aadhaar, hashed temp password, encrypted doc, and email submission (Scenarios 1, 2, 16, 18, 19, 45, 54)', async () => {
    const { res, email, aadhaarNumber } = await createTestAdmin({ fullName: '  डॉ. अमित   कुमार  ' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.adminCode).toBe('ADM-0001');
    expect(res.body.data.fullName).toBe('डॉ. अमित कुमार');
    expect(res.body.data.email).toBe(email.toLowerCase());
    expect(res.body.data.aadhaarNumber).toBe(`XXXX XXXX ${aadhaarNumber.slice(-4)}`);
    expect(res.body.data.isActive).toBe(true);
    expect(res.body.data.mustChangePassword).toBe(true);
    expect(res.body.data.onboardingStatus).toBe('PENDING');
    expect(res.body.data.emailDeliveryStatus).toBe('ACCEPTED');

    // Never expose temporary password or sensitive keys in response
    const bodyText = JSON.stringify(res.body);
    expect(sentEmails).toHaveLength(1);
    const tempPw = extractTempPasswordFromEmail(sentEmails[0]!.text);
    expect(bodyText).not.toContain(tempPw);
    expect(bodyText).not.toContain(aadhaarNumber);
    expect(bodyText).not.toContain('passwordHash');
    expect(bodyText).not.toContain('aadhaarFingerprint');

    // Verify DB state: Argon2id hash, no plaintext Aadhaar, encrypted file on disk
    const profile = await prisma.adminProfile.findUniqueOrThrow({
      where: { id: res.body.data.id },
      include: { user: true },
    });
    expect(profile.user.isSuperAdmin).toBe(false);
    expect(profile.user.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(profile.user.passwordHash).not.toBe(tempPw);
    expect(profile.aadhaarLastFour).toBe(aadhaarNumber.slice(-4));
    expect(profile.aadhaarFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(profile)).not.toContain(aadhaarNumber);
    expect(profile.aadhaarDocumentKey).not.toContain(aadhaarNumber);

    // Check raw file on disk is encrypted (does NOT start with %PDF-)
    const storedDoc = await fsp.readFile(path.join(testUploadDir, profile.aadhaarDocumentKey));
    expect(storedDoc.subarray(0, 5).toString('ascii')).toBe('RJID1');

    // Check profile photo resized to max width 1024 and converted to WEBP
    const storedPhoto = await fsp.readFile(path.join(testUploadDir, profile.profilePhotoKey));
    const photoMeta = await sharp(storedPhoto).metadata();
    expect(photoMeta.format).toBe('webp');
    expect(photoMeta.width).toBeLessThanOrEqual(1024);

    // Second Admin gets ADM-0002
    const second = await createTestAdmin();
    expect(second.res.status).toBe(201);
    expect(second.res.body.data.adminCode).toBe('ADM-0002');
  });

  it('rejects missing fields, duplicate email/mobile/Aadhaar, same mobiles, bad Aadhaar/date/files, and unauthorized callers (Scenarios 3-15)', async () => {
    // Unauthorized
    const unauth = await request(app).post('/api/v1/admins');
    expect(unauth.status).toBe(401);

    // Non-Super Admin forbidden
    const forbidden = await createTestAdmin({ token: nonAdminAToken });
    expect(forbidden.res.status).toBe(403);

    // Missing required fields
    const missingFields = await request(app)
      .post('/api/v1/admins')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .field('fullName', 'Only Name');
    expect(missingFields.status).toBe(422);

    // Same primary and secondary mobile
    const sameMob = nextSyntheticMobile();
    const sameMobRes = await createTestAdmin({ mobile: sameMob, secondaryMobile: sameMob });
    expect(sameMobRes.res.status).toBe(422);

    // Invalid Aadhaar format
    const badAadhaarRes = await createTestAdmin({ aadhaarNumber: '123456789012' });
    expect(badAadhaarRes.res.status).toBe(422);
    expect(JSON.stringify(badAadhaarRes.res.body)).not.toContain('123456789012');

    // Invalid joining date
    const badDateRes = await createTestAdmin({ joiningDate: '2026-02-30' });
    expect(badDateRes.res.status).toBe(422);

    // Missing Aadhaar document
    const missingDoc = await request(app)
      .post('/api/v1/admins')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .field('fullName', 'Missing Doc Admin')
      .field('email', `missingdoc.${crypto.randomUUID()}@example.com`)
      .field('mobile', nextSyntheticMobile())
      .field('secondaryMobile', nextSyntheticMobile())
      .field('address', '123 Main Road, Ranchi, Jharkhand 834001')
      .field('aadhaarNumber', nextSyntheticAadhaar())
      .field('joiningDate', '2026-12-29')
      .attach('profilePhoto', validPhotoBuffer, { filename: 'photo.png', contentType: 'image/png' });
    expect(missingDoc.status).toBe(422);

    // Missing profile photo
    const missingPhoto = await request(app)
      .post('/api/v1/admins')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .field('fullName', 'Missing Photo Admin')
      .field('email', `missingphoto.${crypto.randomUUID()}@example.com`)
      .field('mobile', nextSyntheticMobile())
      .field('secondaryMobile', nextSyntheticMobile())
      .field('address', '123 Main Road, Ranchi, Jharkhand 834001')
      .field('aadhaarNumber', nextSyntheticAadhaar())
      .field('joiningDate', '2026-12-29')
      .attach('aadhaarDocument', validPdfBuffer, {
        filename: 'doc.pdf',
        contentType: 'application/pdf',
      });
    expect(missingPhoto.status).toBe(422);

    // Invalid document format (spoofed SVG / executable)
    const badDoc = await createTestAdmin({
      docBuffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      docName: 'bad.pdf',
      docMime: 'application/pdf',
    });
    expect(badDoc.res.status).toBe(422);

    // Oversized document (> 10 MB)
    const oversizedDoc = Buffer.alloc(10 * 1024 * 1024 + 1024, 0x20);
    oversizedDoc.write('%PDF-1.4\n', 0);
    const oversizedRes = await createTestAdmin({ docBuffer: oversizedDoc });
    expect(oversizedRes.res.status).toBe(413);

    // Create baseline admin, then check duplicate email, mobile, Aadhaar
    const first = await createTestAdmin();
    expect(first.res.status).toBe(201);

    const dupEmail = await createTestAdmin({ email: first.email.toUpperCase() });
    expect(dupEmail.res.status).toBe(409);

    const dupMobile = await createTestAdmin({ mobile: first.mobile });
    expect(dupMobile.res.status).toBe(409);

    const dupAadhaar = await createTestAdmin({ aadhaarNumber: first.aadhaarNumber });
    expect(dupAadhaar.res.status).toBe(409);
  });

  it('handles SMTP failure by preserving Admin, marking FAILED, revoking temp credentials, and allowing resend after cooldown (Scenarios 17, 34, 35, 36)', async () => {
    shouldFailEmail = true;
    const { res, email } = await createTestAdmin();

    expect(res.status).toBe(201);
    expect(res.body.data.emailDeliveryStatus).toBe('FAILED');
    const adminId = res.body.data.id as string;

    // Invitation was revoked so login fails
    const inv = await prisma.adminInvitation.findFirstOrThrow({
      where: { organizationId: orgAId },
      orderBy: { createdAt: 'desc' },
    });
    expect(inv.emailDeliveryStatus).toBe('FAILED');
    expect(inv.revokedAt).not.toBeNull();
    expect(inv.sanitizedFailureReason).toBe('SMTP_AUTHENTICATION_FAILED');

    // Immediate resend hits cooldown (429)
    shouldFailEmail = false;
    const tooSoon = await request(app)
      .post(`/api/v1/admins/${adminId}/resend-invitation`)
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(tooSoon.status).toBe(429);

    // Backdate previous invitation to pass cooldown
    await prisma.adminInvitation.update({
      where: { id: inv.id },
      data: { createdAt: new Date(Date.now() - 120_000) },
    });

    const resent = await request(app)
      .post(`/api/v1/admins/${adminId}/resend-invitation`)
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(resent.status).toBe(200);
    expect(resent.body.data.emailDeliveryStatus).toBe('ACCEPTED');
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toBe(email);

    // Old temp password is now rejected; new temp password works
    const newTempPw = extractTempPasswordFromEmail(sentEmails[0]!.text);
    const firstLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: newTempPw });
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.body.data.mustChangePassword).toBe(true);
  });

  it('enforces full restricted first-login flow, token replay/expiry, password rules, zero business perms, and Super Admin compat (Scenarios 20-33, 50, 53)', async () => {
    const { res, email } = await createTestAdmin();
    expect(res.status).toBe(201);
    const adminId = res.body.data.id as string;
    const tempPw = extractTempPasswordFromEmail(sentEmails[0]!.text);

    // Normal Super Admin login still works identically (Scenario 50)
    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: superAdminAEmail, password: SUPER_ADMIN_PW });
    expect(saLogin.status).toBe(200);
    expect(saLogin.body.data.accessToken).toBeTruthy();
    expect(saLogin.headers['set-cookie']).toBeDefined();

    // First login returns restricted challenge token ONLY — no access/refresh token or session
    const firstLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: tempPw });
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.body.message).toBe('Password change required');
    expect(firstLogin.body.data.mustChangePassword).toBe(true);
    expect(firstLogin.body.data.nextAction).toBe('CHANGE_PASSWORD');
    expect(firstLogin.body.data.passwordChangeToken).toMatch(/^flc_/);
    expect(firstLogin.body.data.accessToken).toBeUndefined();
    expect(firstLogin.body.data.refreshToken).toBeUndefined();
    // Only empty cookie-clearing headers are allowed — never a real refresh/CSRF token
    const setCookies = (firstLogin.headers['set-cookie'] ?? []) as unknown as string[];
    for (const cookieHeader of setCookies) {
      expect(cookieHeader).toMatch(/^(rajeev_erp_refresh|rajeev_erp_csrf)=;/);
      expect(cookieHeader).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    }

    const changeToken = firstLogin.body.data.passwordChangeToken as string;
    const adminUser = await prisma.user.findUniqueOrThrow({ where: { email } });
    const sessionCount = await prisma.authSession.count({ where: { userId: adminUser.id } });
    expect(sessionCount).toBe(0);

    // Restricted token rejected by normal protected APIs (Scenario 25)
    const blockedAdmins = await request(app)
      .get('/api/v1/admins')
      .set('Authorization', `Bearer ${changeToken}`);
    expect(blockedAdmins.status).toBe(401);

    const blockedMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${changeToken}`);
    expect(blockedMe.status).toBe(401);

    const blockedModules = await request(app)
      .get('/api/v1/modules')
      .set('Authorization', `Bearer ${changeToken}`);
    expect(blockedModules.status).toBe(401);

    // Password confirmation mismatch (Scenario 26)
    const mismatch = await request(app)
      .post('/api/v1/auth/first-login/change-password')
      .set('Authorization', `Bearer ${changeToken}`)
      .send({ password: NEW_ADMIN_PW, confirmPassword: `${NEW_ADMIN_PW}-different` });
    expect(mismatch.status).toBe(422);

    // Weak new password (Scenario 27)
    const weak = await request(app)
      .post('/api/v1/auth/first-login/change-password')
      .set('Authorization', `Bearer ${changeToken}`)
      .send({ password: 'short', confirmPassword: 'short' });
    expect(weak.status).toBe(422);

    // Reuse of temporary password rejected (Scenario 28)
    const reuse = await request(app)
      .post('/api/v1/auth/first-login/change-password')
      .set('Authorization', `Bearer ${changeToken}`)
      .send({ password: tempPw, confirmPassword: tempPw });
    expect(reuse.status).toBe(422);

    // Successful mandatory password change (Scenario 29)
    const changed = await request(app)
      .post('/api/v1/auth/first-login/change-password')
      .set('Authorization', `Bearer ${changeToken}`)
      .send({ password: NEW_ADMIN_PW, confirmPassword: NEW_ADMIN_PW });
    expect(changed.status).toBe(200);
    expect(changed.body.data.mustChangePassword).toBe(false);
    expect(changed.body.data.nextAction).toBe('LOGIN');
    expect(changed.body.data.accessToken).toBeUndefined();

    // Token replay rejected (Scenario 30)
    const replay = await request(app)
      .post('/api/v1/auth/first-login/change-password')
      .set('Authorization', `Bearer ${changeToken}`)
      .send({ password: NEW_ADMIN_PW, confirmPassword: NEW_ADMIN_PW });
    expect(replay.status).toBe(401);

    // Old temporary password rejected (Scenario 33)
    const oldPwLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: tempPw });
    expect(oldPwLogin.status).toBe(401);

    // Resend rejected for already onboarded Admin
    const resendAfter = await request(app)
      .post(`/api/v1/admins/${adminId}/resend-invitation`)
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(resendAfter.status).toBe(409);

    // Normal login works with newly set password (Scenario 32)
    const normalLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: NEW_ADMIN_PW });
    expect(normalLogin.status).toBe(200);
    expect(normalLogin.body.data.accessToken).toBeTruthy();

    // New Admin has ZERO business/Super Admin permissions (Scenario 53)
    const adminToken = normalLogin.body.data.accessToken as string;
    expect(
      (await request(app).get('/api/v1/admins').set('Authorization', `Bearer ${adminToken}`))
        .status,
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/branches').set('Authorization', `Bearer ${adminToken}`))
        .status,
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/modules').set('Authorization', `Bearer ${adminToken}`))
        .status,
    ).toBe(403);
  });

  it('rejects expired temporary password and expired password-change challenge token (Scenarios 20, 31)', async () => {
    const a1 = await createTestAdmin();
    const tempPw1 = extractTempPasswordFromEmail(sentEmails[0]!.text);

    // Expire invitation directly in DB
    await prisma.adminInvitation.updateMany({
      where: { user: { email: a1.email } },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: a1.email, password: tempPw1 });
    expect(expiredLogin.status).toBe(401);

    // Second admin: valid first login, then expire password-change challenge token
    sentEmails = [];
    const a2 = await createTestAdmin();
    const tempPw2 = extractTempPasswordFromEmail(sentEmails[0]!.text);
    const fl = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: a2.email, password: tempPw2 });
    const token = fl.body.data.passwordChangeToken as string;

    await prisma.firstLoginChallenge.updateMany({
      where: { user: { email: a2.email } },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const expiredChange = await request(app)
      .post('/api/v1/auth/first-login/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: NEW_ADMIN_PW, confirmPassword: NEW_ADMIN_PW });
    expect(expiredChange.status).toBe(401);
  });

  it('enforces concurrent single-use temporary login and concurrent invitation resend protection (Scenarios 51, 52)', async () => {
    const { res, email } = await createTestAdmin();
    const adminId = res.body.data.id as string;
    const tempPw = extractTempPasswordFromEmail(sentEmails[0]!.text);

    // Two concurrent first-login attempts: exactly ONE succeeds
    const [r1, r2] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ identifier: email, password: tempPw }),
      request(app).post('/api/v1/auth/login').send({ identifier: email, password: tempPw }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 401]);

    // Backdate invitation to allow concurrent resend test
    await prisma.adminInvitation.updateMany({
      where: { user: { email } },
      data: { createdAt: new Date(Date.now() - 120_000) },
    });

    // Two concurrent resends: row lock + cooldown ensures exactly ONE succeeds
    const [s1, s2] = await Promise.all([
      request(app)
        .post(`/api/v1/admins/${adminId}/resend-invitation`)
        .set('Authorization', `Bearer ${superAdminAToken}`),
      request(app)
        .post(`/api/v1/admins/${adminId}/resend-invitation`)
        .set('Authorization', `Bearer ${superAdminAToken}`),
    ]);
    const resendStatuses = [s1.status, s2.status].sort();
    expect(resendStatuses).toEqual([200, 429]);
  });

  it('supports listing, search, pagination, profile update, document streaming, status lifecycle, org isolation, and audit logs (Scenarios 37-44, 46, 49)', async () => {
    const a1 = await createTestAdmin({ fullName: 'Alpha Manager' });
    const a2 = await createTestAdmin({ fullName: 'Beta Manager' });
    const admin1Id = a1.res.body.data.id as string;
    const admin2Id = a2.res.body.data.id as string;

    // Listing excludes Super Admin and hides Aadhaar
    const listRes = await request(app)
      .get('/api/v1/admins?page=1&limit=1&sortBy=adminCode&sortOrder=asc')
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].fullName).toBe('Alpha Manager');
    expect(listRes.body.data.items[0].aadhaarNumber).toBeUndefined();
    expect(listRes.body.data.items[0].aadhaarDocumentUrl).toBeUndefined();
    expect(listRes.body.data.summary.totalAdmins).toBe(2);
    expect(listRes.body.data.pagination.total).toBe(2);

    // Search
    const searchRes = await request(app)
      .get('/api/v1/admins?search=Beta')
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);
    expect(searchRes.body.data.items[0].id).toBe(admin2Id);

    // Org A Super Admin cannot view, update, list, or stream Org B admin or Aadhaar document (Scenario 46)
    expect(
      (
        await request(app)
          .get(`/api/v1/admins/${orgBAdminId}`)
          .set('Authorization', `Bearer ${superAdminAToken}`)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/admins/${orgBAdminId}/aadhaar`)
          .set('Authorization', `Bearer ${superAdminAToken}`)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/admins/${orgBAdminId}/photo`)
          .set('Authorization', `Bearer ${superAdminAToken}`)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .patch(`/api/v1/admins/${orgBAdminId}`)
          .set('Authorization', `Bearer ${superAdminAToken}`)
          .field('fullName', 'Cross Org Hack')
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .patch(`/api/v1/admins/${orgBAdminId}/status`)
          .set('Authorization', `Bearer ${superAdminAToken}`)
          .send({ isActive: false })
      ).status,
    ).toBe(404);

    // Non-Super Admin cannot view Aadhaar document (Scenario 44)
    expect(
      (
        await request(app)
          .get(`/api/v1/admins/${admin1Id}/aadhaar`)
          .set('Authorization', `Bearer ${nonAdminAToken}`)
      ).status,
    ).toBe(403);

    // Authorized Super Admin streams decrypted Aadhaar PDF and WEBP photo
    const docRes = await request(app)
      .get(`/api/v1/admins/${admin1Id}/aadhaar`)
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(docRes.status).toBe(200);
    expect(docRes.headers['cache-control']).toBe('private, no-store');
    expect(docRes.headers['x-content-type-options']).toBe('nosniff');
    expect((docRes.body as Buffer).equals(validPdfBuffer)).toBe(true);

    // Profile update (Scenario 39): updating aadhaarNumber without doc fails
    const badAadhaarUpdate = await request(app)
      .patch(`/api/v1/admins/${admin1Id}`)
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .field('aadhaarNumber', nextSyntheticAadhaar());
    expect(badAadhaarUpdate.status).toBe(422);

    const goodUpdate = await request(app)
      .patch(`/api/v1/admins/${admin1Id}`)
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .field('fullName', 'Alpha Updated');
    expect(goodUpdate.status).toBe(200);
    expect(goodUpdate.body.data.fullName).toBe('Alpha Updated');

    // Complete onboarding for admin1 so we can test deactivation + immediate session revocation
    const tempPw = extractTempPasswordFromEmail(sentEmails[0]!.text);
    const fl = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: a1.email, password: tempPw });
    await request(app)
      .post('/api/v1/auth/first-login/change-password')
      .set('Authorization', `Bearer ${fl.body.data.passwordChangeToken}`)
      .send({ password: NEW_ADMIN_PW, confirmPassword: NEW_ADMIN_PW });
    const a1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: a1.email, password: NEW_ADMIN_PW });
    const a1Token = a1Login.body.data.accessToken as string;

    // Deactivate (Scenarios 40, 41, 42)
    const deactivate = await request(app)
      .patch(`/api/v1/admins/${admin1Id}/status`)
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.data.isActive).toBe(false);

    // Existing session token immediately rejected
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${a1Token}`)).status,
    ).toBe(401);

    // Inactive login rejected
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ identifier: a1.email, password: NEW_ADMIN_PW })
      ).status,
    ).toBe(401);

    // Super Admin cannot be deactivated via this endpoint
    expect(
      (
        await request(app)
          .patch(`/api/v1/admins/${superAdminAId}/status`)
          .set('Authorization', `Bearer ${superAdminAToken}`)
          .send({ isActive: false })
      ).status,
    ).toBe(404);

    // Reactivate (Scenario 43): completed Admin can log in again
    const reactivate = await request(app)
      .patch(`/api/v1/admins/${admin1Id}/status`)
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ identifier: a1.email, password: NEW_ADMIN_PW })
      ).status,
    ).toBe(200);

    // Verify audit logs contain Phase 4 events with no Aadhaar numbers or passwords (Scenario 49)
    const auditLogs = await prisma.auditLog.findMany({ where: { organizationId: orgAId } });
    const actions = new Set(auditLogs.map((l) => l.action));
    expect(actions.has('ADMIN_CREATED')).toBe(true);
    expect(actions.has('ADMIN_INVITATION_SENT')).toBe(true);
    expect(actions.has('ADMIN_DOCUMENT_VIEWED')).toBe(true);
    expect(actions.has('ADMIN_UPDATED')).toBe(true);
    expect(actions.has('ADMIN_TEMPORARY_LOGIN_SUCCESS')).toBe(true);
    expect(actions.has('ADMIN_FIRST_PASSWORD_CHANGED')).toBe(true);
    expect(actions.has('ADMIN_DEACTIVATED')).toBe(true);
    expect(actions.has('ADMIN_ACTIVATED')).toBe(true);

    const allAuditJson = JSON.stringify(auditLogs);
    expect(allAuditJson).not.toContain(a1.aadhaarNumber);
    expect(allAuditJson).not.toContain(tempPw);
    expect(allAuditJson).not.toContain(NEW_ADMIN_PW);
    expect(orgBId).toBeTruthy();
  });

  it('rolls back uploaded files when database creation fails and leaves no temp files behind (Scenarios 47, 48)', async () => {
    const deleteSpy = vi.spyOn(storageService, 'deleteManyBestEffort');
    const txSpy = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('Forced DB failure'));

    const { res } = await createTestAdmin();
    expect(res.status).toBe(500);
    expect(txSpy).toHaveBeenCalled();
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    const rolledBackKeys = deleteSpy.mock.calls[0]?.[0] ?? [];
    expect(rolledBackKeys).toHaveLength(2);
    for (const key of rolledBackKeys) {
      expect(await storageService.exists(key)).toBe(false);
    }

    // Temp upload directory should not retain leftover files from this request
    const tempDir = path.join(os.tmpdir(), 'rajeev-erp-admin-uploads');
    const remaining = await fsp.readdir(tempDir).catch(() => []);
    expect(remaining).toHaveLength(0);
  });
});
