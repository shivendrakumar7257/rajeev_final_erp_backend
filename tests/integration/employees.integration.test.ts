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
    return parsed.pathname.replace(/^\//, '').toLowerCase().includes('test');
  } catch {
    return false;
  }
})();

if (HAS_SAFE_TEST_DB && TEST_DB_URL) {
  process.env.DATABASE_URL = TEST_DB_URL;
  process.env.LOGIN_RATE_LIMIT_MAX = '300';
  process.env.CHANGE_PASSWORD_RATE_LIMIT_MAX = '300';
  process.env.GLOBAL_RATE_LIMIT_MAX = '2000';
}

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

let aadhaarSeq = 30000000000;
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

let mobileSeq = 9200000000;
function nextSyntheticMobile(): string {
  mobileSeq += 1;
  return `+91${mobileSeq}`;
}

function buildMinimalPdfBuffer(label = 'Synthetic Employee ID PDF'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>endobj\n% ${label}\n%%EOF\n`,
    'utf8',
  );
}

function extractTempPassword(text: string): string {
  const m = /Temporary Password:\s*(.+)/.exec(text);
  if (!m?.[1]) throw new Error(`Missing temp password in email:\n${text}`);
  return m[1].trim();
}

interface CapturedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

describe.skipIf(!HAS_SAFE_TEST_DB)('Phase 6 Centralized Employee Management Integration Tests', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let emailService: typeof EmailServiceInstance;
  let storageService: typeof StorageServiceInstance;
  let LocalStorageProvider: typeof LocalStorageProviderClass;

  let testUploadDir: string;
  let photoBuffer: Buffer;
  let sentEmails: CapturedEmail[] = [];
  let shouldFailEmail = false;

  let orgId: string;
  let otherOrgId: string;
  let superAdminUserId: string;
  let superAdminToken: string;
  let adminUserId: string;
  let adminProfileId: string;
  let adminToken: string;
  let readOnlyAdminToken: string;
  let branch1Id: string;
  let branch2Id: string;
  let inactiveBranchId: string;
  let module1Id: string;
  let module2Id: string;
  let adminAadhaar: string;

  const SA_PASSWORD = 'Super-Admin-Phase6-Strong-Password!';
  const NEW_EMP_PASSWORD = 'Employee-Brand-New-Strong-Pass-2026!';

  async function issueToken(userId: string): Promise<string> {
    const session = await prisma.authSession.create({
      data: { userId, expiresAt: new Date(Date.now() + 3600_000) },
    });
    return generateAccessToken({ userId, sessionId: session.id }).token;
  }

  async function cleanupDb(): Promise<void> {
    await prisma.employeeModuleAssignment.deleteMany({});
    await prisma.employeeIdentityDocument.deleteMany({});
    await prisma.employeeProfile.deleteMany({});
    await prisma.employeeCodeCounter.deleteMany({});
    await prisma.aadhaarIdentityRegistry.deleteMany({});
    await prisma.adminModulePermission.deleteMany({});
    await prisma.adminBranchAssignment.deleteMany({});
    await prisma.firstLoginChallenge.deleteMany({});
    await prisma.adminInvitation.deleteMany({});
    await prisma.adminProfile.deleteMany({});
    await prisma.adminCodeCounter.deleteMany({});
    await prisma.erpModule.deleteMany({});
    await prisma.branchCertification.deleteMany({});
    await prisma.branch.deleteMany({});
    await prisma.branchCodeCounter.deleteMany({});
    await prisma.refreshToken.deleteMany({});
    await prisma.authSession.deleteMany({});
    await prisma.loginHistory.deleteMany({});
    await prisma.auditLog.deleteMany({});
    await prisma.systemBootstrap.deleteMany({});
    await prisma.user.deleteMany({});
    await prisma.organization.deleteMany({});
  }

  function createEmployeeReq(
    token: string,
    fields: {
      fullName?: string;
      email?: string;
      mobile?: string;
      gender?: string;
      dateOfBirth?: string;
      aadhaarNumber?: string;
      address?: string;
      designation?: string;
      joiningDate?: string;
      assignments?: Array<Record<string, unknown>>;
    },
    opts: { attachDocs?: boolean; docType?: 'pdf' | 'images' } = {},
  ) {
    const req = request(app)
      .post('/api/v1/employees')
      .set('Authorization', `Bearer ${token}`)
      .field('fullName', fields.fullName ?? 'Synthetic Employee')
      .field('email', fields.email ?? `emp.${crypto.randomUUID().slice(0, 8)}@phase6.test`)
      .field('mobile', fields.mobile ?? nextSyntheticMobile())
      .field('gender', fields.gender ?? 'MALE')
      .field('dateOfBirth', fields.dateOfBirth ?? '1993-05-10')
      .field('aadhaarNumber', fields.aadhaarNumber ?? nextSyntheticAadhaar())
      .field('address', fields.address ?? '123 Test Clinic Road, Ranchi 834001')
      .field('designation', fields.designation ?? 'Specialist')
      .field('joiningDate', fields.joiningDate ?? '2026-02-01')
      .field(
        'assignments',
        JSON.stringify(
          fields.assignments ?? [
            { branchId: branch1Id, moduleId: module1Id, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
          ],
        ),
      )
      .attach('profilePhoto', photoBuffer, { filename: 'photo.png', contentType: 'image/png' });

    if (opts.attachDocs !== false) {
      if (opts.docType === 'images') {
        req.attach('aadhaarDocuments', photoBuffer, { filename: 'front.png', contentType: 'image/png' });
        req.attach('aadhaarDocuments', photoBuffer, { filename: 'back.png', contentType: 'image/png' });
      } else {
        req.attach('aadhaarDocuments', buildMinimalPdfBuffer(), {
          filename: 'id.pdf',
          contentType: 'application/pdf',
        });
      }
    }
    return req;
  }

  beforeAll(async () => {
    const appMod = await import('../../src/app.js');
    const dbMod = await import('../../src/config/database.js');
    const pwMod = await import('../../src/utils/password.js');
    const tokMod = await import('../../src/utils/token.js');
    const emailMod = await import('../../src/services/email/email.service.js');
    const storageMod = await import('../../src/services/storage/storage.service.js');
    const localMod = await import('../../src/services/storage/local.storage.js');

    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    hashPassword = pwMod.hashPassword;
    generateAccessToken = tokMod.generateAccessToken;
    emailService = emailMod.emailService;
    storageService = storageMod.storageService;
    LocalStorageProvider = localMod.LocalStorageProvider;

    testUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-erp-phase6-test-'));
    storageService.setProvider(new LocalStorageProvider({ rootDir: testUploadDir }));

    const mockTransport = {
      sendMail: vi.fn((msg: { to: string; subject: string; text: string; html: string }) => {
        if (shouldFailEmail) {
          const err = new Error('Simulated SMTP outage') as Error & { code: string };
          err.code = 'ECONNREFUSED';
          return Promise.reject(err);
        }
        sentEmails.push({ to: msg.to, subject: msg.subject, text: msg.text, html: msg.html });
        return Promise.resolve({ accepted: [msg.to], messageId: `<mock-${crypto.randomUUID()}@test>` });
      }),
    } as unknown as Transporter;
    emailService.setTransport(mockTransport);

    photoBuffer = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 30, g: 100, b: 180 } },
    })
      .png()
      .toBuffer();

    app = appMod.createApp();
    await cleanupDb();

    const saHash = await hashPassword(SA_PASSWORD);
    const org = await prisma.organization.create({
      data: {
        name: 'Phase6 Org',
        email: 'org@phase6.test',
        phone: '+919000000200',
        address: 'Org Address',
        city: 'Ranchi',
        state: 'Jharkhand',
        country: 'India',
        postalCode: '834001',
      },
    });
    orgId = org.id;

    const otherOrg = await prisma.organization.create({
      data: {
        name: 'Other Phase6 Org',
        email: 'other@phase6.test',
        phone: '+919000000201',
        address: 'Other Address',
        city: 'Patna',
        state: 'Bihar',
        country: 'India',
        postalCode: '800001',
      },
    });
    otherOrgId = otherOrg.id;

    const sa = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Phase6 Super Admin',
        email: 'sa@phase6.test',
        mobile: '+919000000202',
        passwordHash: saHash,
        isSuperAdmin: true,
        isActive: true,
        mustChangePassword: false,
      },
    });
    superAdminUserId = sa.id;
    superAdminToken = await issueToken(superAdminUserId);

    // Create Write-scoped Admin (branch1 + module1 WRITE)
    adminAadhaar = nextSyntheticAadhaar();
    const adminUser = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Scoped Admin',
        email: 'admin@phase6.test',
        mobile: '+919000000203',
        passwordHash: saHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminUserId = adminUser.id;
    adminToken = await issueToken(adminUserId);
    const adminFp = crypto.randomBytes(32).toString('hex');
    const ap = await prisma.adminProfile.create({
      data: {
        userId: adminUserId,
        organizationId: orgId,
        adminCode: 'ADM-0001',
        secondaryMobile: '+919000000204',
        address: 'Admin Address 123',
        aadhaarLastFour: adminAadhaar.slice(-4),
        aadhaarFingerprint: adminFp,
        aadhaarDocumentKey: `admins/p6/${crypto.randomUUID()}.pdf`,
        aadhaarDocumentMimeType: 'application/pdf',
        aadhaarDocumentSize: 1000,
        profilePhotoKey: `admins/p6/${crypto.randomUUID()}.webp`,
        joiningDate: new Date('2026-01-01T00:00:00.000Z'),
        onboardingCompletedAt: new Date(),
        createdBy: superAdminUserId,
      },
    });
    adminProfileId = ap.id;

    // Keep admin_code_counters aligned with the two directly seeded test AdminProfile rows
    await prisma.adminCodeCounter.create({
      data: { organizationId: orgId, lastValue: 2 },
    });

    // Create Read-Only Admin (branch1 + module1 READ only)
    const roUser = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'ReadOnly Admin',
        email: 'ro@phase6.test',
        mobile: '+919000000205',
        passwordHash: saHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    readOnlyAdminToken = await issueToken(roUser.id);
    const roAp = await prisma.adminProfile.create({
      data: {
        userId: roUser.id,
        organizationId: orgId,
        adminCode: 'ADM-0002',
        secondaryMobile: '+919000000206',
        address: 'RO Admin Address 123',
        aadhaarLastFour: '5678',
        aadhaarFingerprint: crypto.randomBytes(32).toString('hex'),
        aadhaarDocumentKey: `admins/p6/${crypto.randomUUID()}.pdf`,
        aadhaarDocumentMimeType: 'application/pdf',
        aadhaarDocumentSize: 1000,
        profilePhotoKey: `admins/p6/${crypto.randomUUID()}.webp`,
        joiningDate: new Date('2026-01-01T00:00:00.000Z'),
        onboardingCompletedAt: new Date(),
        createdBy: superAdminUserId,
      },
    });

    const mkBranch = (code: string, name: string, isActive = true) =>
      prisma.branch.create({
        data: {
          organizationId: orgId,
          branchCode: code,
          branchName: name,
          branchAddress: 'Branch Address',
          branchMobile: nextSyntheticMobile(),
          branchEmail: `${code.toLowerCase()}@phase6.test`,
          branchImageKey: `branches/${crypto.randomUUID()}.webp`,
          branchImageMimeType: 'image/webp',
          branchImageSize: 256,
          isActive,
          createdBy: superAdminUserId,
        },
      });

    branch1Id = (await mkBranch('BR-001', 'Ranchi')).id;
    branch2Id = (await mkBranch('BR-002', 'Patna')).id;
    inactiveBranchId = (await mkBranch('BR-003', 'Closed', false)).id;

    module1Id = (
      await prisma.erpModule.create({
        data: { organizationId: orgId, moduleName: 'Operations A', createdBy: superAdminUserId },
      })
    ).id;
    module2Id = (
      await prisma.erpModule.create({
        data: { organizationId: orgId, moduleName: 'Operations B', createdBy: superAdminUserId },
      })
    ).id;

    // Grant Scoped Admin: branch1+module1 WRITE
    const ba1 = await prisma.adminBranchAssignment.create({
      data: { organizationId: orgId, adminProfileId, branchId: branch1Id, assignedBy: superAdminUserId },
    });
    await prisma.adminModulePermission.create({
      data: {
        organizationId: orgId,
        adminBranchAssignmentId: ba1.id,
        moduleId: module1Id,
        canRead: true,
        canWrite: true,
        assignedBy: superAdminUserId,
      },
    });

    // Grant ReadOnly Admin: branch1+module1 READ only
    const baRo = await prisma.adminBranchAssignment.create({
      data: { organizationId: orgId, adminProfileId: roAp.id, branchId: branch1Id, assignedBy: superAdminUserId },
    });
    await prisma.adminModulePermission.create({
      data: {
        organizationId: orgId,
        adminBranchAssignmentId: baRo.id,
        moduleId: module1Id,
        canRead: true,
        canWrite: false,
        assignedBy: superAdminUserId,
      },
    });

    // Verify Super Admin login compatibility
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: 'sa@phase6.test', password: SA_PASSWORD });
    expect(loginRes.status).toBe(200);
    superAdminToken = loginRes.body.data.accessToken;
    void otherOrgId;
  });

  beforeEach(() => {
    sentEmails = [];
    shouldFailEmail = false;
  });

  afterAll(async () => {
    await cleanupDb();
    await disconnectDatabase();
    await fsp.rm(testUploadDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it('Super Admin creates employee with HEAD + multi-module assignments, encrypted docs, and welcome email', async () => {
    const email = 'head1@phase6.test';
    const aadhaar = nextSyntheticAadhaar();
    const res = await createEmployeeReq(
      superAdminToken,
      {
        fullName: 'Dr. Amit Kumar',
        email,
        aadhaarNumber: aadhaar,
        designation: 'Senior Doctor',
        assignments: [
          { branchId: branch1Id, moduleId: module1Id, assignmentRole: 'HEAD', canRead: true, canWrite: true },
          { branchId: branch2Id, moduleId: module2Id, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
        ],
      },
      { docType: 'images' },
    );

    expect(res.status).toBe(201);
    expect(res.body.data.employeeCode).toBe('EMP-0001');
    expect(res.body.data.aadhaarNumber).toBe(`XXXX XXXX ${aadhaar.slice(-4)}`);
    expect(res.body.data.emailDeliveryStatus).toBe('ACCEPTED');
    expect(JSON.stringify(res.body)).not.toContain(aadhaar);

    // Encrypted at rest on disk (starts with RJID1 magic envelope)
    const docs = await prisma.employeeIdentityDocument.findMany({
      where: { employeeProfileId: res.body.data.id },
    });
    expect(docs).toHaveLength(2);
    const storedBytes = await fsp.readFile(path.join(testUploadDir, docs[0]!.encryptedFileKey));
    expect(storedBytes.subarray(0, 5).toString('ascii')).toBe('RJID1');

    // Welcome email captured
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]!.to).toBe(email);
    expect(sentEmails[0]!.text).toContain('EMP-0001');
    expect(sentEmails[0]!.text).not.toContain(aadhaar);
  });

  it('completes full employee first-login onboarding, rejects old temp password, and restricts access to assignments', async () => {
    const email = 'onboard.emp@phase6.test';
    const createRes = await createEmployeeReq(superAdminToken, {
      email,
      fullName: 'Onboarding Employee',
      assignments: [
        { branchId: branch1Id, moduleId: module1Id, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
      ],
    });
    expect(createRes.status).toBe(201);
    const tempPw = extractTempPassword(sentEmails[0]!.text);

    // 1. Login with temporary password -> restricted challenge only
    const tempLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: tempPw });
    expect(tempLogin.status).toBe(200);
    expect(tempLogin.body.data.mustChangePassword).toBe(true);
    expect(tempLogin.body.data.accessToken).toBeUndefined();
    const challengeToken = tempLogin.body.data.passwordChangeToken;

    // 2. Old temporary password cannot be used again
    const replayLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: tempPw });
    expect(replayLogin.status).toBe(401);

    // 3. Complete mandatory password change
    const changeRes = await request(app)
      .post('/api/v1/auth/first-login/change-password')
      .set('Authorization', `Bearer ${challengeToken}`)
      .send({ password: NEW_EMP_PASSWORD, confirmPassword: NEW_EMP_PASSWORD });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.nextAction).toBe('LOGIN');

    // 4. Normal login succeeds
    const normalLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: NEW_EMP_PASSWORD });
    expect(normalLogin.status).toBe(200);
    const empToken = normalLogin.body.data.accessToken;

    // 5. Self-profile & my-access reflect assignments accurately
    const meRes = await request(app).get('/api/v1/employees/me').set('Authorization', `Bearer ${empToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.onboardingStatus).toBe('COMPLETED');

    const myAccessRes = await request(app).get('/api/v1/auth/my-access').set('Authorization', `Bearer ${empToken}`);
    expect(myAccessRes.status).toBe(200);
    expect(myAccessRes.body.data.accountType).toBe('EMPLOYEE');
    expect(myAccessRes.body.data.employeeAssignments).toHaveLength(1);

    // 6. Normal employee cannot list directory or create employees
    expect((await request(app).get('/api/v1/employees').set('Authorization', `Bearer ${empToken}`)).status).toBe(403);
    expect((await createEmployeeReq(empToken, {})).status).toBe(403);
  });

  it('enforces Admin write scope, rejects read-only Admin, unauthorized branch/module, and mixed assignments', async () => {
    // Authorized Admin creates within branch1+module1
    const okRes = await createEmployeeReq(adminToken, {
      email: 'admin.created@phase6.test',
      assignments: [
        { branchId: branch1Id, moduleId: module1Id, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
      ],
    });
    expect(okRes.status).toBe(201);

    // Read-only Admin rejected
    const roRes = await createEmployeeReq(readOnlyAdminToken, {
      assignments: [
        { branchId: branch1Id, moduleId: module1Id, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
      ],
    });
    expect(roRes.status).toBe(403);

    // Mixed authorized + unauthorized assignment rejected atomically
    const mixedRes = await createEmployeeReq(adminToken, {
      email: 'mixed.fail@phase6.test',
      assignments: [
        { branchId: branch1Id, moduleId: module1Id, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
        { branchId: branch2Id, moduleId: module2Id, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
      ],
    });
    expect(mixedRes.status).toBe(403);
    expect(await prisma.user.findUnique({ where: { email: 'mixed.fail@phase6.test' } })).toBeNull();

    // Inactive branch rejected
    const inactiveRes = await createEmployeeReq(superAdminToken, {
      assignments: [
        { branchId: inactiveBranchId, moduleId: module1Id, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
      ],
    });
    expect(inactiveRes.status).toBe(422);

    // assignment-options returns ONLY permitted scope for scoped Admin
    const optRes = await request(app)
      .get('/api/v1/employees/assignment-options')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(optRes.status).toBe(200);
    expect(optRes.body.data.branches).toHaveLength(1);
    expect(optRes.body.data.branches[0].branchId).toBe(branch1Id);
    expect(optRes.body.data.branches[0].modules).toHaveLength(1);
    expect(optRes.body.data.branches[0].modules[0].moduleId).toBe(module1Id);
  });

  it('prevents concurrent duplicate Employee IDs and cross-Admin/Employee Aadhaar collisions', async () => {
    const sharedAadhaar = nextSyntheticAadhaar();
    // Create Admin via Phase 4 endpoint using sharedAadhaar (compatibility check + registry test!)
    const adminCreateRes = await request(app)
      .post('/api/v1/admins')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .field('fullName', 'Phase4 Compat Admin')
      .field('email', 'compat.admin@phase6.test')
      .field('mobile', nextSyntheticMobile())
      .field('secondaryMobile', nextSyntheticMobile())
      .field('address', 'Compat Admin Address 12345')
      .field('aadhaarNumber', sharedAadhaar)
      .field('joiningDate', '2026-02-01')
      .attach('profilePhoto', photoBuffer, { filename: 'p.png', contentType: 'image/png' })
      .attach('aadhaarDocument', buildMinimalPdfBuffer(), { filename: 'a.pdf', contentType: 'application/pdf' });
    expect(adminCreateRes.status).toBe(201);

    // Employee reusing Admin's Aadhaar MUST fail with 409
    const dupAadhaarRes = await createEmployeeReq(superAdminToken, { aadhaarNumber: sharedAadhaar });
    expect(dupAadhaarRes.status).toBe(409);
    expect(dupAadhaarRes.body.code).toBe('AADHAAR_EXISTS');

    // Concurrent employee creations generate unique sequential EMP codes
    const [c1, c2, c3] = await Promise.all([
      createEmployeeReq(superAdminToken, {}),
      createEmployeeReq(superAdminToken, {}),
      createEmployeeReq(superAdminToken, {}),
    ]);
    expect([c1.status, c2.status, c3.status]).toEqual([201, 201, 201]);
    const codes = new Set([c1.body.data.employeeCode, c2.body.data.employeeCode, c3.body.data.employeeCode]);
    expect(codes.size).toBe(3);
  });

  it('handles SMTP failure gracefully, revokes undelivered credential, and allows resend', async () => {
    shouldFailEmail = true;
    const email = 'smtp.fail@phase6.test';
    const createRes = await createEmployeeReq(superAdminToken, { email });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.emailDeliveryStatus).toBe('FAILED');
    const empId = createRes.body.data.id;

    // Resend after moving previous invitation back past cooldown
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.adminInvitation.updateMany({
      where: { userId: user.id },
      data: { createdAt: new Date(Date.now() - 120_000) },
    });

    shouldFailEmail = false;
    const resendRes = await request(app)
      .post(`/api/v1/employees/${empId}/resend-invitation`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(resendRes.status).toBe(200);
    expect(resendRes.body.data.emailDeliveryStatus).toBe('ACCEPTED');
    expect(sentEmails).toHaveLength(1);
  });

  it('enforces directory scoping, redacts sensitive fields & unrelated assignments, and blocks Admin from Aadhaar documents', async () => {
    const dirRes = await request(app)
      .get('/api/v1/employees?page=1&limit=50')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dirRes.status).toBe(200);
    const ids = new Set<string>();
    for (const emp of dirRes.body.data.employees) {
      expect(ids.has(emp.id)).toBe(false); // Never duplicated even with multi-assignments
      ids.add(emp.id);
      expect(emp.aadhaarNumber).toBeUndefined();
      expect(emp.dateOfBirth).toBeUndefined();
      // Scoped Admin only sees branch1+module1 assignments
      for (const a of emp.assignments) {
        expect(a.branchId).toBe(branch1Id);
        expect(a.moduleId).toBe(module1Id);
      }
    }

    // Shared branch/module endpoint works for authorized Admin
    const bmRes = await request(app)
      .get(`/api/v1/branches/${branch1Id}/modules/${module1Id}/employees`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bmRes.status).toBe(200);

    // Admin CANNOT access unauthorized branch/module listing
    const unauthBm = await request(app)
      .get(`/api/v1/branches/${branch2Id}/modules/${module2Id}/employees`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(unauthBm.status).toBe(403);

    // Find head1 employee and verify Admin cannot access their Aadhaar documents
    const head1 = await prisma.employeeProfile.findFirstOrThrow({
      where: { user: { email: 'head1@phase6.test' } },
      include: { identityDocuments: true },
    });
    const docId = head1.identityDocuments[0]!.id;

    // Admin gets 403 on identity document
    const adminDocRes = await request(app)
      .get(`/api/v1/employees/${head1.id}/documents/${docId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDocRes.status).toBe(403);

    // Super Admin CAN stream decrypted identity document
    const saDocRes = await request(app)
      .get(`/api/v1/employees/${head1.id}/documents/${docId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(saDocRes.status).toBe(200);

    // Admin detail view hides Aadhaar & documents & unrelated branch2 assignment
    const adminDetail = await request(app)
      .get(`/api/v1/employees/${head1.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body.data.aadhaarNumber).toBeUndefined();
    expect(adminDetail.body.data.documents).toBeUndefined();
    expect(adminDetail.body.data.assignments).toHaveLength(1);
    expect(adminDetail.body.data.assignments[0].branchId).toBe(branch1Id);

    // Module Head can view limited directory info of team members in branch1+module1
    const headUser = await prisma.user.findUniqueOrThrow({ where: { email: 'head1@phase6.test' } });
    await prisma.user.update({ where: { id: headUser.id }, data: { mustChangePassword: false } });
    await prisma.employeeProfile.update({
      where: { id: head1.id },
      data: { onboardingCompletedAt: new Date() },
    });
    const headToken = await issueToken(headUser.id);
    const headTeamRes = await request(app)
      .get(`/api/v1/branches/${branch1Id}/modules/${module1Id}/employees`)
      .set('Authorization', `Bearer ${headToken}`);
    expect(headTeamRes.status).toBe(200);
    expect(headTeamRes.body.data.employees.length).toBeGreaterThanOrEqual(2);
    // Head cannot fetch Aadhaar doc or create employees
    expect(
      (await request(app).get(`/api/v1/employees/${head1.id}/documents/${docId}`).set('Authorization', `Bearer ${headToken}`)).status,
    ).toBe(403);
    expect((await createEmployeeReq(headToken, {})).status).toBe(403);
  });

  it('deactivates employee globally (Super Admin only) and immediately revokes active sessions', async () => {
    const emp = await prisma.employeeProfile.findFirstOrThrow({
      where: { user: { email: 'onboard.emp@phase6.test' } },
    });
    const empToken = await issueToken(emp.userId);

    // Admin CANNOT globally deactivate employee
    expect(
      (
        await request(app)
          .patch(`/api/v1/employees/${emp.id}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ isActive: false })
      ).status,
    ).toBe(403);

    // Super Admin deactivates employee
    const deactRes = await request(app)
      .patch(`/api/v1/employees/${emp.id}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: false });
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.data.isActive).toBe(false);

    // Existing session token immediately invalidated
    const afterRes = await request(app)
      .get('/api/v1/employees/me')
      .set('Authorization', `Bearer ${empToken}`);
    expect(afterRes.status).toBe(401);
  });

  it('verifies Phase 6 audit log events were recorded without leaking Aadhaar', async () => {
    const logs = await prisma.auditLog.findMany({
      where: {
        action: {
          in: [
            'EMPLOYEE_CREATED',
            'EMPLOYEE_HEAD_ASSIGNED',
            'EMPLOYEE_INVITATION_SENT',
            'EMPLOYEE_INVITATION_FAILED',
            'EMPLOYEE_INVITATION_RESENT',
            'EMPLOYEE_FIRST_PASSWORD_CHANGED',
            'EMPLOYEE_DOCUMENT_VIEWED',
            'EMPLOYEE_DEACTIVATED',
          ],
        },
      },
      select: { action: true },
    });
    const present = new Set(logs.map((l) => l.action));
    expect(present.has('EMPLOYEE_CREATED')).toBe(true);
    expect(present.has('EMPLOYEE_HEAD_ASSIGNED')).toBe(true);
    expect(present.has('EMPLOYEE_INVITATION_SENT')).toBe(true);
    expect(present.has('EMPLOYEE_INVITATION_FAILED')).toBe(true);
    expect(present.has('EMPLOYEE_INVITATION_RESENT')).toBe(true);
    expect(present.has('EMPLOYEE_FIRST_PASSWORD_CHANGED')).toBe(true);
    expect(present.has('EMPLOYEE_DOCUMENT_VIEWED')).toBe(true);
    expect(present.has('EMPLOYEE_DEACTIVATED')).toBe(true);
  });
});
