import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { StorageService as StorageServiceClass } from '../../src/services/storage/storage.service.js';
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

// Point Prisma strictly at the isolated test database
if (HAS_SAFE_TEST_DB && TEST_DB_URL) {
  process.env.DATABASE_URL = TEST_DB_URL;
}

const TEMP_UPLOAD_ROOT = path.join(
  os.tmpdir(),
  `rajeev-branch-integration-${crypto.randomUUID()}`,
);
process.env.STORAGE_PROVIDER = 'local';
process.env.UPLOAD_DIR = TEMP_UPLOAD_ROOT;
process.env.BRANCH_IMAGE_MAX_SIZE_MB = '10';
process.env.BRANCH_CERTIFICATION_MAX_SIZE_MB = '10';
process.env.BRANCH_CERTIFICATION_MAX_COUNT = '10';

const ORG_A_SUPER_EMAIL = 'branch.super.a@example.com';
const ORG_A_USER_EMAIL = 'branch.staff.a@example.com';
const ORG_B_SUPER_EMAIL = 'branch.super.b@example.com';
const TEST_PASSWORD = 'Branch-Test-Strong-Passphrase-2026!';

function buildMinimalPdfBuffer(label = 'Certificate'): Buffer {
  const safeLabel = label.replace(/[()\\]/g, '');
  const content = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R >> endobj',
    `4 0 obj << /Length ${safeLabel.length + 28} >> stream`,
    `BT /F1 12 Tf 20 100 Td (${safeLabel}) Tj ET`,
    'endstream endobj',
    'trailer << /Root 1 0 R >>',
    '%%EOF',
  ].join('\n');
  return Buffer.from(content, 'utf8');
}

async function createSampleImage(
  format: 'jpeg' | 'png' | 'webp',
  width = 320,
  height = 240,
): Promise<Buffer> {
  const base = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 24, g: 112, b: 168 },
    },
  });
  if (format === 'jpeg') return base.jpeg({ quality: 85 }).toBuffer();
  if (format === 'png') return base.png().toBuffer();
  return base.webp({ quality: 85 }).toBuffer();
}

async function listFilesRecursive(dir: string): Promise<string[]> {
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...(await listFilesRecursive(fullPath)));
      } else {
        files.push(fullPath);
      }
    }
    return files;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

describe.skipIf(!HAS_SAFE_TEST_DB)('Phase 2 Branch Management Integration Tests', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let storageService: StorageServiceClass;

  let jpgBuffer: Buffer;
  let pngBuffer: Buffer;
  let webpBuffer: Buffer;
  let wideJpgBuffer: Buffer;
  let pdfBuffer: Buffer;

  let orgAId: string;
  let orgBId: string;
  let superAdminAToken: string;
  let nonAdminAToken: string;
  let superAdminBToken: string;

  async function resetDatabase() {
    await prisma.auditLog.deleteMany();
    await prisma.loginHistory.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.authSession.deleteMany();
    await prisma.branchCertification.deleteMany();
    await prisma.branch.deleteMany();
    await prisma.branchCodeCounter.deleteMany();
    await prisma.systemBootstrap.deleteMany();
    await prisma.rateLimitBucket.deleteMany();
    await prisma.user.deleteMany();
    await prisma.organization.deleteMany();
  }

  async function seedOrgAndUser(params: {
    orgName: string;
    email: string;
    mobile: string;
    isSuperAdmin: boolean;
    existingOrgId?: string;
  }): Promise<{ orgId: string; userId: string; accessToken: string }> {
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

    const passwordHash = await hashPassword(TEST_PASSWORD);
    const user = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: params.isSuperAdmin ? 'Test Super Admin' : 'Test Staff User',
        email: params.email,
        mobile: params.mobile,
        passwordHash,
        isSuperAdmin: params.isSuperAdmin,
        isActive: true,
      },
    });

    const session = await prisma.authSession.create({
      data: {
        userId: user.id,
        ipAddress: '127.0.0.1',
        userAgent: 'Vitest Branch Integration',
        deviceName: 'Test Runner',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const { token } = generateAccessToken({
      userId: user.id,
      sessionId: session.id,
    });

    return {
      orgId,
      userId: user.id,
      accessToken: token,
    };
  }

  async function createBranchViaApi(
    token: string,
    fields: Partial<{
      branchName: string;
      branchAddress: string;
      branchMobile: string;
      branchEmail: string;
    }> = {},
    options?: {
      image?: { buffer: Buffer; filename: string; contentType: string };
      certifications?: Array<{ buffer: Buffer; filename: string; contentType: string }>;
      omitImage?: boolean;
    },
  ) {
    let req = request(app)
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${token}`);

    if (fields.branchName !== undefined) req = req.field('branchName', fields.branchName);
    else req = req.field('branchName', 'Ranchi Main Branch');

    if (fields.branchAddress !== undefined) req = req.field('branchAddress', fields.branchAddress);
    else {
      req = req.field(
        'branchAddress',
        'Elixir Tower, Sethia Compound, Opp. Ranchi Club, Ranchi, Jharkhand 834001',
      );
    }

    if (fields.branchMobile !== undefined) req = req.field('branchMobile', fields.branchMobile);
    else req = req.field('branchMobile', '9876543210');

    if (fields.branchEmail !== undefined) req = req.field('branchEmail', fields.branchEmail);
    else req = req.field('branchEmail', 'ranchi@example.com');

    if (!options?.omitImage) {
      const img = options?.image ?? {
        buffer: jpgBuffer,
        filename: 'branch.jpg',
        contentType: 'image/jpeg',
      };
      req = req.attach('branchImage', img.buffer, {
        filename: img.filename,
        contentType: img.contentType,
      });
    }

    for (const cert of options?.certifications ?? []) {
      req = req.attach('certifications', cert.buffer, {
        filename: cert.filename,
        contentType: cert.contentType,
      });
    }

    return req;
  }

  beforeAll(async () => {
    // Prevent libvips from caching open file handles on Windows during test cleanup
    sharp.cache(false);
    await fsp.mkdir(TEMP_UPLOAD_ROOT, { recursive: true });

    const dbMod = await import('../../src/config/database.js');
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;

    const pwMod = await import('../../src/utils/password.js');
    hashPassword = pwMod.hashPassword;

    const tokenMod = await import('../../src/utils/token.js');
    generateAccessToken = tokenMod.generateAccessToken;

    const storageMod = await import('../../src/services/storage/storage.service.js');
    storageService = storageMod.storageService;

    const appMod = await import('../../src/app.js');
    app = appMod.createApp();

    [jpgBuffer, pngBuffer, webpBuffer, wideJpgBuffer] = await Promise.all([
      createSampleImage('jpeg', 400, 300),
      createSampleImage('png', 320, 240),
      createSampleImage('webp', 360, 270),
      createSampleImage('jpeg', 2400, 1200),
    ]);
    pdfBuffer = buildMinimalPdfBuffer('NABH Accreditation 2026');
  });

  beforeEach(async () => {
    await resetDatabase();
    await fsp.rm(TEMP_UPLOAD_ROOT, { recursive: true, force: true });
    await fsp.mkdir(TEMP_UPLOAD_ROOT, { recursive: true });

    const superA = await seedOrgAndUser({
      orgName: 'Rajeev Healthcare Org A',
      email: ORG_A_SUPER_EMAIL,
      mobile: '+919811111101',
      isSuperAdmin: true,
    });
    orgAId = superA.orgId;
    superAdminAToken = superA.accessToken;

    const staffA = await seedOrgAndUser({
      orgName: 'Rajeev Healthcare Org A',
      email: ORG_A_USER_EMAIL,
      mobile: '+919811111102',
      isSuperAdmin: false,
      existingOrgId: orgAId,
    });
    nonAdminAToken = staffA.accessToken;

    // Org B lives in its own isolated organization (DB single-super-admin index allows 1 super admin total,
    // so we verify cross-org isolation with an organization-scoped auth record directly in DB).
    const orgB = await prisma.organization.create({
      data: {
        name: 'Other Healthcare Org B',
        email: 'orgb@example.com',
        phone: '+919822222200',
        address: '456 Other Road, Patna',
        city: 'Patna',
        state: 'Bihar',
        country: 'India',
        postalCode: '800001',
        timezone: 'Asia/Kolkata',
      },
    });
    orgBId = orgB.id;
    superAdminBToken = '';
  });

  afterAll(async () => {
    await resetDatabase();
    await fsp.rm(TEMP_UPLOAD_ROOT, { recursive: true, force: true });
    await disconnectDatabase();
  });

  describe('Authorization & Organization Isolation', () => {
    it('1. rejects unauthenticated branch creation with 401', async () => {
      const res = await request(app)
        .post('/api/v1/branches')
        .field('branchName', 'Unauth Branch')
        .field('branchAddress', '123 Test Road, Ranchi 834001')
        .field('branchMobile', '9876543210')
        .field('branchEmail', 'unauth@example.com')
        .attach('branchImage', jpgBuffer, { filename: 'branch.jpg', contentType: 'image/jpeg' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('2. rejects non-Super Admin access with 403', async () => {
      const res = await createBranchViaApi(nonAdminAToken);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');

      const listRes = await request(app)
        .get('/api/v1/branches')
        .set('Authorization', `Bearer ${nonAdminAToken}`);
      expect(listRes.status).toBe(403);
    });

    it('3. prevents cross-organization record access (returns 404)', async () => {
      // Seed a branch belonging strictly to Org B
      const orgBUser = await prisma.user.create({
        data: {
          organizationId: orgBId,
          fullName: 'Org B Creator',
          email: ORG_B_SUPER_EMAIL,
          mobile: '+919822222201',
          passwordHash: await hashPassword(TEST_PASSWORD),
          isSuperAdmin: false,
          isActive: true,
        },
      });
      const orgBBranch = await prisma.branch.create({
        data: {
          organizationId: orgBId,
          branchCode: 'BR-0001',
          branchName: 'Patna Secret Branch',
          branchAddress: '456 Other Road, Patna, Bihar 800001',
          branchMobile: '+919822222201',
          branchEmail: 'patna@example.com',
          branchImageKey: `branches/${crypto.randomUUID()}/images/b.webp`,
          branchImageMimeType: 'image/webp',
          branchImageSize: 100,
          createdBy: orgBUser.id,
        },
      });
      const orgBCert = await prisma.branchCertification.create({
        data: {
          branchId: orgBBranch.id,
          originalFileName: 'secret.pdf',
          fileKey: `branches/${orgBBranch.id}/certifications/secret.pdf`,
          mimeType: 'application/pdf',
          fileSize: 100,
          uploadedBy: orgBUser.id,
        },
      });

      void superAdminBToken;

      const getRes = await request(app)
        .get(`/api/v1/branches/${orgBBranch.id}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(getRes.status).toBe(404);

      const patchRes = await request(app)
        .patch(`/api/v1/branches/${orgBBranch.id}`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchName', 'Hijacked Name');
      expect(patchRes.status).toBe(404);

      const statusRes = await request(app)
        .patch(`/api/v1/branches/${orgBBranch.id}/status`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .send({ isActive: false });
      expect(statusRes.status).toBe(404);

      const deleteRes = await request(app)
        .delete(`/api/v1/branches/${orgBBranch.id}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(deleteRes.status).toBe(404);

      const certDownloadRes = await request(app)
        .get(`/api/v1/branches/${orgBBranch.id}/certifications/${orgBCert.id}/download`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(certDownloadRes.status).toBe(404);

      const listRes = await request(app)
        .get('/api/v1/branches')
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.branches).toHaveLength(0);
    });
  });

  describe('Branch Creation', () => {
    it('4-6. creates branches with all fields, without certifications, and with multiple certifications', async () => {
      const noCertRes = await createBranchViaApi(superAdminAToken, {
        branchName: '  Ranchi Main Branch  ',
        branchMobile: '9876543210',
        branchEmail: '  RANCHI@Example.com ',
      });

      expect(noCertRes.status).toBe(201);
      expect(noCertRes.body.success).toBe(true);
      expect(noCertRes.body.data.branchCode).toBe('BR-0001');
      expect(noCertRes.body.data.branchName).toBe('Ranchi Main Branch');
      expect(noCertRes.body.data.branchMobile).toBe('+919876543210');
      expect(noCertRes.body.data.branchEmail).toBe('ranchi@example.com');
      expect(noCertRes.body.data.certifications).toEqual([]);
      expect(noCertRes.body.data.isActive).toBe(true);
      expect(noCertRes.body.data.branchImage.url).toContain('/image');
      expect(noCertRes.body.requestId).toBeTruthy();

      const multiCertRes = await createBranchViaApi(
        superAdminAToken,
        {
          branchName: 'Dhanbad Branch',
          branchAddress: 'Bank More, Near Station Road, Dhanbad, Jharkhand 826001',
          branchMobile: '+91 9876543210',
          branchEmail: 'ranchi@example.com', // Shared centralized contact allowed
        },
        {
          certifications: [
            { buffer: pdfBuffer, filename: 'license.pdf', contentType: 'application/pdf' },
            { buffer: pngBuffer, filename: 'nabh.png', contentType: 'image/png' },
          ],
        },
      );

      expect(multiCertRes.status).toBe(201);
      expect(multiCertRes.body.data.branchCode).toBe('BR-0002');
      expect(multiCertRes.body.data.certifications).toHaveLength(2);
    });

    it('7-13. rejects missing required fields and invalid mobile/email', async () => {
      const missingName = await request(app)
        .post('/api/v1/branches')
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchAddress', '123 Main Road, Ranchi 834001')
        .field('branchMobile', '9876543210')
        .field('branchEmail', 'a@example.com')
        .attach('branchImage', jpgBuffer, { filename: 'b.jpg', contentType: 'image/jpeg' });
      expect(missingName.status).toBe(422);

      const missingAddress = await request(app)
        .post('/api/v1/branches')
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchName', 'Test Branch')
        .field('branchMobile', '9876543210')
        .field('branchEmail', 'a@example.com')
        .attach('branchImage', jpgBuffer, { filename: 'b.jpg', contentType: 'image/jpeg' });
      expect(missingAddress.status).toBe(422);

      const missingMobile = await request(app)
        .post('/api/v1/branches')
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchName', 'Test Branch')
        .field('branchAddress', '123 Main Road, Ranchi 834001')
        .field('branchEmail', 'a@example.com')
        .attach('branchImage', jpgBuffer, { filename: 'b.jpg', contentType: 'image/jpeg' });
      expect(missingMobile.status).toBe(422);

      const missingEmail = await request(app)
        .post('/api/v1/branches')
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchName', 'Test Branch')
        .field('branchAddress', '123 Main Road, Ranchi 834001')
        .field('branchMobile', '9876543210')
        .attach('branchImage', jpgBuffer, { filename: 'b.jpg', contentType: 'image/jpeg' });
      expect(missingEmail.status).toBe(422);

      const missingImage = await createBranchViaApi(superAdminAToken, {}, { omitImage: true });
      expect(missingImage.status).toBe(422);

      const invalidMobile = await createBranchViaApi(superAdminAToken, {
        branchMobile: '12345',
      });
      expect(invalidMobile.status).toBe(422);

      const invalidEmail = await createBranchViaApi(superAdminAToken, {
        branchEmail: 'not-an-email',
      });
      expect(invalidEmail.status).toBe(422);
    });

    it('14. rejects duplicate branch name case-insensitively', async () => {
      const first = await createBranchViaApi(superAdminAToken, {
        branchName: 'Ranchi Main Branch',
      });
      expect(first.status).toBe(201);

      const dup = await createBranchViaApi(superAdminAToken, {
        branchName: 'ranchi main branch',
      });
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('BRANCH_NAME_EXISTS');
    });

    it('15-16. generates sequential branch codes safely under concurrent creation', async () => {
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map((i) =>
          createBranchViaApi(superAdminAToken, {
            branchName: `Concurrent Branch ${i}`,
          }),
        ),
      );

      for (const res of results) {
        expect(res.status).toBe(201);
      }

      const codes = results.map((r) => r.body.data.branchCode as string).sort();
      expect(codes).toEqual(['BR-0001', 'BR-0002', 'BR-0003', 'BR-0004', 'BR-0005']);
    });
  });

  describe('File Upload, Processing & Private Delivery', () => {
    it('17-20. uploads JPG, PNG, WEBP branch images (converted to WebP <=1920px) and PDF certification', async () => {
      const jpgRes = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'JPG Branch' },
        {
          image: { buffer: wideJpgBuffer, filename: 'wide.jpg', contentType: 'image/jpeg' },
          certifications: [
            { buffer: pdfBuffer, filename: 'nabh.pdf', contentType: 'application/pdf' },
          ],
        },
      );
      expect(jpgRes.status).toBe(201);

      const jpgDb = await prisma.branch.findUniqueOrThrow({
        where: { id: jpgRes.body.data.id as string },
      });
      expect(jpgDb.branchImageMimeType).toBe('image/webp');
      expect(jpgDb.branchImageKey.endsWith('.webp')).toBe(true);

      const storedWidePath = path.join(TEMP_UPLOAD_ROOT, ...jpgDb.branchImageKey.split('/'));
      const wideMeta = await sharp(await fsp.readFile(storedWidePath)).metadata();
      expect(wideMeta.format).toBe('webp');
      expect(wideMeta.width).toBe(1920);

      const pngRes = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'PNG Branch' },
        { image: { buffer: pngBuffer, filename: 'branch.png', contentType: 'image/png' } },
      );
      expect(pngRes.status).toBe(201);

      const webpRes = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'WEBP Branch' },
        { image: { buffer: webpBuffer, filename: 'branch.webp', contentType: 'image/webp' } },
      );
      expect(webpRes.status).toBe(201);
      const webpDb = await prisma.branch.findUniqueOrThrow({
        where: { id: webpRes.body.data.id as string },
      });
      const storedSmallMeta = await sharp(
        await fsp.readFile(path.join(TEMP_UPLOAD_ROOT, ...webpDb.branchImageKey.split('/'))),
      ).metadata();
      // Must NOT upscale small image beyond original 360px width
      expect(storedSmallMeta.width).toBe(360);

      // Verify PDF preserved intact
      const certId = jpgRes.body.data.certifications[0].id as string;
      const downloadRes = await request(app)
        .get(`/api/v1/branches/${jpgRes.body.data.id}/certifications/${certId}/download`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(downloadRes.status).toBe(200);
      expect(downloadRes.headers['content-type']).toContain('application/pdf');
      expect(downloadRes.headers['content-disposition']).toContain('attachment;');
      expect(downloadRes.headers['x-content-type-options']).toBe('nosniff');
      expect((downloadRes.body as Buffer).equals(pdfBuffer)).toBe(true);
    });

    it('21-24. rejects unsupported formats, oversized files, invalid signatures, and excessive certification count', async () => {
      // 21. Unsupported format
      const badFormat = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'Bad Format' },
        { image: { buffer: Buffer.from('hello'), filename: 'evil.exe', contentType: 'application/x-msdownload' } },
      );
      expect(badFormat.status).toBe(422);

      // 22. Oversized file (> 10 MB)
      const oversized = Buffer.alloc(10 * 1024 * 1024 + 1024, 0x41);
      const oversizeRes = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'Oversized Branch' },
        { image: { buffer: oversized, filename: 'huge.jpg', contentType: 'image/jpeg' } },
      );
      expect(oversizeRes.status).toBe(413);
      expect(oversizeRes.body.code).toBe('FILE_TOO_LARGE');

      // 23. Invalid file signature (MZ executable disguised as .jpg)
      const fakeExe = Buffer.from('MZ\x90\x00not-really-an-image');
      const spoofedRes = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'Spoofed Branch' },
        { image: { buffer: fakeExe, filename: 'fake.jpg', contentType: 'image/jpeg' } },
      );
      expect(spoofedRes.status).toBe(422);
      expect(spoofedRes.body.code).toBe('INVALID_FILE_SIGNATURE');

      // 24. Excessive certification count (11 > 10)
      const tooManyCerts = Array.from({ length: 11 }, (_, i) => ({
        buffer: pdfBuffer,
        filename: `cert-${i + 1}.pdf`,
        contentType: 'application/pdf',
      }));
      const countRes = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'Too Many Certs' },
        { certifications: tooManyCerts },
      );
      expect(countRes.status).toBe(422);
      expect(countRes.body.code).toBe('FILE_LIMIT_EXCEEDED');
    });

    it('25. cleans up uploaded files if database creation fails', async () => {
      const first = await createBranchViaApi(superAdminAToken, {
        branchName: 'Cleanup Test Branch',
      });
      expect(first.status).toBe(201);
      const filesAfterFirst = await listFilesRecursive(TEMP_UPLOAD_ROOT);
      expect(filesAfterFirst).toHaveLength(1);

      // Force a DB insert failure AFTER storage upload succeeds inside the transaction
      const { branchRepository } = await import('../../src/modules/branches/branch.repository.js');
      const spy = vi
        .spyOn(branchRepository, 'createBranchWithCertifications')
        .mockRejectedValueOnce(new Error('Simulated DB failure'));

      try {
        const failedRes = await createBranchViaApi(
          superAdminAToken,
          { branchName: 'Should Rollback Files' },
          {
            certifications: [
              { buffer: pdfBuffer, filename: 'doc.pdf', contentType: 'application/pdf' },
            ],
          },
        );
        expect(failedRes.status).toBe(500);
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
      }

      const filesAfterFailure = await listFilesRecursive(TEMP_UPLOAD_ROOT);
      expect(filesAfterFailure).toEqual(filesAfterFirst);
    });

    it('26. protects private certifications from unauthorized and post-deletion access', async () => {
      const created = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'Private Docs Branch' },
        {
          certifications: [
            { buffer: pdfBuffer, filename: 'private-license.pdf', contentType: 'application/pdf' },
          ],
        },
      );
      const branchId = created.body.data.id as string;
      const certId = created.body.data.certifications[0].id as string;

      // Unauthenticated -> 401
      const unauthImg = await request(app).get(`/api/v1/branches/${branchId}/image`);
      expect(unauthImg.status).toBe(401);
      const unauthCert = await request(app).get(
        `/api/v1/branches/${branchId}/certifications/${certId}/download`,
      );
      expect(unauthCert.status).toBe(401);

      // Non-Super Admin -> 403
      const staffCert = await request(app)
        .get(`/api/v1/branches/${branchId}/certifications/${certId}/download`)
        .set('Authorization', `Bearer ${nonAdminAToken}`);
      expect(staffCert.status).toBe(403);

      // Authorized Super Admin -> 200
      const okImg = await request(app)
        .get(`/api/v1/branches/${branchId}/image`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(okImg.status).toBe(200);
      expect(okImg.headers['content-type']).toBe('image/webp');
    });
  });

  describe('Branch Listing, Search, Filtering & Details', () => {
    it('27-34. supports listing, pagination, search, status filter, summary counts, detail fetch, and UUID validation', async () => {
      const b1 = await createBranchViaApi(superAdminAToken, { branchName: 'Ranchi Main' });
      const b2 = await createBranchViaApi(superAdminAToken, { branchName: 'Jamshedpur Clinic' });
      const b3 = await createBranchViaApi(superAdminAToken, { branchName: 'Bokaro Center' });

      // Deactivate b2
      await request(app)
        .patch(`/api/v1/branches/${b2.body.data.id}/status`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .send({ isActive: false });

      // 27 & 28. Fetch all + pagination
      const page1 = await request(app)
        .get('/api/v1/branches?page=1&limit=2&sortBy=branchCode&sortOrder=asc')
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(page1.status).toBe(200);
      expect(page1.body.data.branches).toHaveLength(2);
      expect(page1.body.data.pagination).toEqual({
        page: 1,
        limit: 2,
        totalRecords: 3,
        totalPages: 2,
      });

      // 29. Search by branch name
      const byName = await request(app)
        .get('/api/v1/branches?search=jamshedpur')
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(byName.body.data.branches).toHaveLength(1);
      expect(byName.body.data.branches[0].id).toBe(b2.body.data.id);

      // 30. Search by branch code
      const byCode = await request(app)
        .get(`/api/v1/branches?search=${b3.body.data.branchCode}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(byCode.body.data.branches).toHaveLength(1);
      expect(byCode.body.data.branches[0].id).toBe(b3.body.data.id);

      // 31. Active / inactive filtering
      const activeOnly = await request(app)
        .get('/api/v1/branches?status=active')
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(activeOnly.body.data.branches).toHaveLength(2);

      const inactiveOnly = await request(app)
        .get('/api/v1/branches?status=inactive')
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(inactiveOnly.body.data.branches).toHaveLength(1);

      // 32. Summary counts independent of pagination/filters
      expect(inactiveOnly.body.data.summary).toEqual({
        totalBranches: 3,
        activeBranches: 2,
        inactiveBranches: 1,
        deletedBranches: 0,
      });

      // 33. Single branch detail
      const detail = await request(app)
        .get(`/api/v1/branches/${b1.body.data.id}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(detail.status).toBe(200);
      expect(detail.body.data.id).toBe(b1.body.data.id);
      expect(detail.body.data.branchImage.mimeType).toBe('image/webp');

      // 34. Invalid UUID
      const invalidUuid = await request(app)
        .get('/api/v1/branches/not-a-uuid')
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(invalidUuid.status).toBe(422);
    });
  });

  describe('Branch Update & Certifications Management', () => {
    it('35-41. updates details, name only, replaces/preserves image, appends/removes certifications, blocks protected fields', async () => {
      const created = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'Initial Name' },
        {
          certifications: [
            { buffer: pdfBuffer, filename: 'cert1.pdf', contentType: 'application/pdf' },
          ],
        },
      );
      const branchId = created.body.data.id as string;
      const cert1Id = created.body.data.certifications[0].id as string;
      const initialBranchDb = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });

      // 35. Update branch details (image preserved)
      const updateDetails = await request(app)
        .patch(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchAddress', 'Updated Address, Main Road, Ranchi 834002')
        .field('branchMobile', '+919876500000')
        .field('branchEmail', 'updated@example.com');
      expect(updateDetails.status).toBe(200);
      expect(updateDetails.body.data.branchAddress).toBe('Updated Address, Main Road, Ranchi 834002');
      expect(updateDetails.body.data.branchMobile).toBe('+919876500000');
      expect(updateDetails.body.data.branchEmail).toBe('updated@example.com');

      // 36 & 38. Update only branch name & preserve existing image
      const nameOnly = await request(app)
        .patch(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchName', 'Renamed Branch');
      expect(nameOnly.status).toBe(200);
      expect(nameOnly.body.data.branchName).toBe('Renamed Branch');
      const afterNameDb = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
      expect(afterNameDb.branchImageKey).toBe(initialBranchDb.branchImageKey);

      // 37. Replace branch image (old file deleted after commit)
      const replaceImg = await request(app)
        .patch(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .attach('branchImage', pngBuffer, { filename: 'new.png', contentType: 'image/png' });
      expect(replaceImg.status).toBe(200);
      const afterReplaceDb = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
      expect(afterReplaceDb.branchImageKey).not.toBe(initialBranchDb.branchImageKey);
      expect(await storageService.exists(initialBranchDb.branchImageKey)).toBe(false);
      expect(await storageService.exists(afterReplaceDb.branchImageKey)).toBe(true);

      // 39. Append new certifications
      const appendCerts = await request(app)
        .patch(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .attach('certifications', buildMinimalPdfBuffer('Cert 2'), {
          filename: 'cert2.pdf',
          contentType: 'application/pdf',
        });
      expect(appendCerts.status).toBe(200);
      expect(appendCerts.body.data.certifications).toHaveLength(2);

      // 40. Remove individual certification
      const removeCert = await request(app)
        .delete(`/api/v1/branches/${branchId}/certifications/${cert1Id}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(removeCert.status).toBe(200);

      // Revoked download returns 404
      const revokedDownload = await request(app)
        .get(`/api/v1/branches/${branchId}/certifications/${cert1Id}/download`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(revokedDownload.status).toBe(404);

      const afterCertRemove = await request(app)
        .get(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(afterCertRemove.body.data.certifications).toHaveLength(1);
      expect(await storageService.exists(afterReplaceDb.branchImageKey)).toBe(true);

      // 41. Prevent unauthorized field updates
      const badUpdate = await request(app)
        .patch(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchCode', 'BR-9999');
      expect(badUpdate.status).toBe(422);

      const emptyUpdate = await request(app)
        .patch(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(emptyUpdate.status).toBe(422);
      expect(emptyUpdate.body.code).toBe('NO_CHANGES_PROVIDED');
    });

    it('prevents concurrent certification uploads from exceeding max count', async () => {
      const created = await createBranchViaApi(superAdminAToken, {
        branchName: 'Concurrent Cert Limit Branch',
      });
      const branchId = created.body.data.id as string;

      const sendSixCerts = (prefix: string) => {
        let req = request(app)
          .patch(`/api/v1/branches/${branchId}`)
          .set('Authorization', `Bearer ${superAdminAToken}`);
        for (let i = 1; i <= 6; i++) {
          req = req.attach('certifications', buildMinimalPdfBuffer(`${prefix}-${i}`), {
            filename: `${prefix}-${i}.pdf`,
            contentType: 'application/pdf',
          });
        }
        return req;
      };

      const [r1, r2] = await Promise.all([sendSixCerts('A'), sendSixCerts('B')]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 422]);

      const activeCerts = await prisma.branchCertification.count({
        where: { branchId, deletedAt: null },
      });
      expect(activeCerts).toBe(6);
    });
  });

  describe('Status, Soft Delete, Restore & Audit Logs', () => {
    it('42-50. handles deactivate/activate, soft delete, restore, code preservation, conflicts, and audit logs', async () => {
      const created = await createBranchViaApi(
        superAdminAToken,
        { branchName: 'Lifecycle Branch' },
        {
          certifications: [
            { buffer: pdfBuffer, filename: 'life.pdf', contentType: 'application/pdf' },
          ],
        },
      );
      const branchId = created.body.data.id as string;
      const originalCode = created.body.data.branchCode as string;
      const certId = created.body.data.certifications[0].id as string;

      // 42. Deactivate branch
      const deact = await request(app)
        .patch(`/api/v1/branches/${branchId}/status`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .send({ isActive: false });
      expect(deact.status).toBe(200);
      expect(deact.body.data.isActive).toBe(false);

      // 43. Activate branch
      const act = await request(app)
        .patch(`/api/v1/branches/${branchId}/status`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .send({ isActive: true });
      expect(act.status).toBe(200);
      expect(act.body.data.isActive).toBe(true);

      // 44. Soft delete branch
      const del = await request(app)
        .delete(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(del.status).toBe(200);
      expect(del.body.data.isActive).toBe(false);
      expect(del.body.data.deletedAt).toBeTruthy();

      // Status change on deleted branch rejected
      const statusOnDeleted = await request(app)
        .patch(`/api/v1/branches/${branchId}/status`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .send({ isActive: true });
      expect(statusOnDeleted.status).toBe(409);

      // 45. Excluded from default listing, visible in status=deleted
      const defaultList = await request(app)
        .get('/api/v1/branches')
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(defaultList.body.data.branches).toHaveLength(0);
      expect(defaultList.body.data.summary.deletedBranches).toBe(1);

      const deletedList = await request(app)
        .get('/api/v1/branches?status=deleted')
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(deletedList.body.data.branches).toHaveLength(1);

      // 49. Create another branch with same name, verify restore fails with 409
      const conflictBranch = await createBranchViaApi(superAdminAToken, {
        branchName: 'lifecycle branch',
      });
      expect(conflictBranch.status).toBe(201);
      // Verify deleted branch code was NOT reused
      expect(conflictBranch.body.data.branchCode).not.toBe(originalCode);

      const restoreConflict = await request(app)
        .patch(`/api/v1/branches/${branchId}/restore`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(restoreConflict.status).toBe(409);
      expect(restoreConflict.body.code).toBe('BRANCH_NAME_CONFLICT');

      // Remove the conflicting branch so we can restore the original one cleanly
      await request(app)
        .delete(`/api/v1/branches/${conflictBranch.body.data.id}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);

      // 46-48. Restore deleted branch (inactive, code and data/docs intact)
      const restoreOk = await request(app)
        .patch(`/api/v1/branches/${branchId}/restore`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(restoreOk.status).toBe(200);
      expect(restoreOk.body.data.isActive).toBe(false);
      expect(restoreOk.body.data.deletedAt).toBeNull();
      expect(restoreOk.body.data.branchCode).toBe(originalCode);
      expect(restoreOk.body.data.branchName).toBe('Lifecycle Branch');
      expect(restoreOk.body.data.certifications).toHaveLength(1);

      // Document still intact and downloadable after restore
      const docAfterRestore = await request(app)
        .get(`/api/v1/branches/${branchId}/certifications/${certId}/download`)
        .set('Authorization', `Bearer ${superAdminAToken}`);
      expect(docAfterRestore.status).toBe(200);

      // Perform image update, field update, and certification delete so all 9 audit events occur
      await request(app)
        .patch(`/api/v1/branches/${branchId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .field('branchName', 'Lifecycle Branch Final')
        .attach('branchImage', pngBuffer, { filename: 'final.png', contentType: 'image/png' });

      await request(app)
        .delete(`/api/v1/branches/${branchId}/certifications/${certId}`)
        .set('Authorization', `Bearer ${superAdminAToken}`);

      // 50. Verify all 9 branch audit log actions recorded cleanly without sensitive leaks
      const logs = await prisma.auditLog.findMany({
        where: { organizationId: orgAId, entityType: 'Branch' },
        select: { action: true, entityId: true, metadata: true },
      });
      const actions = new Set(logs.map((l) => l.action));
      expect(actions.has('BRANCH_CREATED')).toBe(true);
      expect(actions.has('BRANCH_UPDATED')).toBe(true);
      expect(actions.has('BRANCH_ACTIVATED')).toBe(true);
      expect(actions.has('BRANCH_DEACTIVATED')).toBe(true);
      expect(actions.has('BRANCH_DELETED')).toBe(true);
      expect(actions.has('BRANCH_RESTORED')).toBe(true);
      expect(actions.has('BRANCH_IMAGE_UPDATED')).toBe(true);
      expect(actions.has('BRANCH_CERTIFICATION_UPLOADED')).toBe(true);
      expect(actions.has('BRANCH_CERTIFICATION_DELETED')).toBe(true);

      const serializedLogs = JSON.stringify(logs);
      expect(serializedLogs).not.toContain('ranchi@example.com');
      expect(serializedLogs).not.toContain('+919876543210');
      expect(serializedLogs).not.toContain('/download');
    });
  });
});
