import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { LocalStorageProvider as LocalStorageProviderClass } from '../../src/services/storage/local.storage.js';
import type { storageService as StorageServiceInstance } from '../../src/services/storage/storage.service.js';
import type { DoctorIntegrationRegistry } from '../../src/modules/doctor-management/integrations/doctor-integrations.registry.js';
import type { DoctorJobsService } from '../../src/modules/doctor-management/doctor-jobs/doctor-jobs.service.js';
import type { ConsultationFeesService } from '../../src/modules/doctor-management/consultation-fees/consultation-fees.service.js';
import type { DoctorSlotsService } from '../../src/modules/doctor-management/doctor-slots/doctor-slots.service.js';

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
  process.env.LOGIN_RATE_LIMIT_MAX = '500';
  process.env.GLOBAL_RATE_LIMIT_MAX = '5000';
}

const describeDb = HAS_SAFE_TEST_DB ? describe : describe.skip;

describeDb('Doctor Management Module — PostgreSQL Integration & Concurrency Tests', () => {
  let app: Express;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let storageService: typeof StorageServiceInstance;
  let LocalStorageProvider: typeof LocalStorageProviderClass;
  let doctorIntegrations: DoctorIntegrationRegistry;
  let doctorJobsService: DoctorJobsService;
  let consultationFeesService: ConsultationFeesService;
  let doctorSlotsService: DoctorSlotsService;

  let tempStorageDir = '';
  let orgId = '';
  let otherOrgId = '';
  let superAdminUserId = '';
  let superAdminToken = '';
  let otherOrgSuperToken = '';
  let hrUserId = '';
  let hrToken = '';
  let doctorUserId = '';
  let doctorToken = '';
  let doctor2UserId = '';
  let doctor2Token = '';
  let branchAId = '';
  let branchBId = '';
  let erpModuleId = '';
  let otherErpModuleId = '';
  let docEmpId = '';
  let doc2EmpId = '';
  let hrEmpId = '';
  let doctorId = '';
  let doctor2Id = '';
  let specRootId = '';
  let specChildId = '';
  let docUploadId = '';
  let docGroupId = '';
  let consultTypeNewId = '';
  let consultTypeFollowId = '';
  let feeId = '';
  let scheduleId = '';
  let generatedSlotId = '';
  let encounterId = '';
  let encounter2Id = '';
  let prescriptionId = '';
  let investigationId = '';
  let investigationItemId = '';
  let followUpId = '';
  let templateId = '';
  let pngBuffer: Buffer;
  let pdfBuffer: Buffer;

  const syntheticPatientId = crypto.randomUUID();
  const syntheticUnrelatedPatientId = crypto.randomUUID();
  const futureDate = '2027-06-07'; // Monday in 2027
  const futureDate2 = '2027-06-14'; // Next Monday
  const futureEndDate = '2027-06-21';

  const makeToken = async (userId: string) => {
    const { generateAccessToken } = await import('../../src/utils/token.js');
    const session = await prisma.authSession.create({
      data: {
        userId,
        deviceName: 'Vitest Doctor Suite',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });
    return generateAccessToken({ userId, sessionId: session.id }).token;
  };

  const makeEmployee = async (
    organizationId: string,
    creatorId: string,
    fullName: string,
    code: string,
    mobileSuffix: string,
  ) => {
    const { hashPassword } = await import('../../src/utils/password.js');
    const user = await prisma.user.create({
      data: {
        organizationId,
        fullName,
        email: `${code.toLowerCase()}.${crypto.randomBytes(4).toString('hex')}@doctor-test.local`,
        mobile: `+9198${mobileSuffix}${String(Math.floor(Math.random() * 9000 + 1000))}`,
        passwordHash: await hashPassword('SyntheticTestPass!123456'),
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    const emp = await prisma.employeeProfile.create({
      data: {
        userId: user.id,
        organizationId,
        employeeCode: code,
        gender: 'MALE',
        dateOfBirth: new Date('1990-01-15T00:00:00Z'),
        address: 'Synthetic Test Address',
        designation: 'Consultant',
        joiningDate: new Date('2025-01-01T00:00:00Z'),
        aadhaarLastFour: mobileSuffix.slice(-4).padStart(4, '1'),
        aadhaarFingerprint: crypto.randomBytes(32).toString('hex'),
        profilePhotoKey: `test/photo/${crypto.randomUUID()}.png`,
        onboardingCompletedAt: new Date(),
        createdBy: creatorId,
      },
    });
    return { user, emp };
  };

  beforeAll(async () => {
    const dbMod = await import('../../src/config/database.js');
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;

    // HARD FAIL-CLOSED DATABASE SAFETY CHECK
    const dbCheck = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`;
    const currentDb = dbCheck[0]?.db ?? '';
    if (!/(^|_)test($|_)/i.test(currentDb) || currentDb === 'Rajeev_final_erp_backend') {
      throw new Error(`DATABASE_SAFETY_ABORT: Refusing to run doctor integration tests on "${currentDb}"`);
    }

    const storageMod = await import('../../src/services/storage/storage.service.js');
    storageService = storageMod.storageService;
    LocalStorageProvider = (await import('../../src/services/storage/local.storage.js')).LocalStorageProvider;
    tempStorageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-doctor-test-'));
    storageService.setProvider(new LocalStorageProvider({ rootDir: tempStorageDir }));

    doctorIntegrations = (
      await import('../../src/modules/doctor-management/integrations/doctor-integrations.registry.js')
    ).doctorIntegrations;
    doctorJobsService = (
      await import('../../src/modules/doctor-management/doctor-jobs/doctor-jobs.service.js')
    ).doctorJobsService;
    consultationFeesService = (
      await import('../../src/modules/doctor-management/consultation-fees/consultation-fees.service.js')
    ).consultationFeesService;
    doctorSlotsService = (
      await import('../../src/modules/doctor-management/doctor-slots/doctor-slots.service.js')
    ).doctorSlotsService;

    const appMod = await import('../../src/app.js');
    app = appMod.createApp();

    pngBuffer = await sharp({
      create: { width: 32, height: 32, channels: 4, background: { r: 20, g: 80, b: 140, alpha: 1 } },
    })
      .png()
      .toBuffer();

    pdfBuffer = Buffer.from(
      '%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>endobj\n%%EOF\n',
      'utf8',
    );

    const { hashPassword } = await import('../../src/utils/password.js');
    const pwHash = await hashPassword('SyntheticTestPass!123456');
    const runTag = crypto.randomBytes(4).toString('hex');

    // Respect PostgreSQL single-Super-Admin constraint by reusing existing test SA if present
    const existingSa = await prisma.user.findFirst({ where: { isSuperAdmin: true } });
    if (existingSa) {
      orgId = existingSa.organizationId;
      superAdminUserId = existingSa.id;
      superAdminToken = await makeToken(existingSa.id);
      // Clear any previous test run's doctor module config for this org so test 01 verifies fail-closed
      await prisma.doctorPermissionGrant.deleteMany({ where: { organizationId: orgId } });
      await prisma.doctorConfiguration.deleteMany({ where: { organizationId: orgId } });
    } else {
      const org = await prisma.organization.create({
        data: {
          name: `Doctor Test Clinic ${runTag}`,
          email: `org-${runTag}@doctor-test.local`,
          phone: '+919900000001',
          address: 'Synthetic HQ',
          city: 'Ranchi',
          state: 'Jharkhand',
          country: 'India',
          postalCode: '834001',
          timezone: 'Asia/Kolkata',
        },
      });
      orgId = org.id;

      const sa = await prisma.user.create({
        data: {
          organizationId: orgId,
          fullName: 'Test Super Admin',
          email: `sa-${runTag}@doctor-test.local`,
          passwordHash: pwHash,
          isSuperAdmin: true,
          isActive: true,
          mustChangePassword: false,
        },
      });
      superAdminUserId = sa.id;
      superAdminToken = await makeToken(sa.id);
    }
    const sa = { id: superAdminUserId };

    // Org 2 (cross-org isolation check — regular non-SA user in separate org)
    const org2 = await prisma.organization.create({
      data: {
        name: `Other Org Clinic ${runTag}`,
        email: `org2-${runTag}@doctor-test.local`,
        phone: '+919900000002',
        address: 'Other HQ',
        city: 'Delhi',
        state: 'Delhi',
        country: 'India',
        postalCode: '110001',
      },
    });
    otherOrgId = org2.id;
    const sa2 = await prisma.user.create({
      data: {
        organizationId: otherOrgId,
        fullName: 'Other Org User',
        email: `other-${runTag}@doctor-test.local`,
        passwordHash: pwHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    otherOrgSuperToken = await makeToken(sa2.id);

    // Branches
    const bA = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: `DEL-${runTag.slice(0, 4).toUpperCase()}`,
        branchName: `Synthetic Delhi Branch ${runTag}`,
        branchAddress: 'Delhi Street 1',
        branchMobile: '+919811111111',
        branchEmail: `del-${runTag}@doctor-test.local`,
        branchImageKey: `test/branch/${crypto.randomUUID()}.png`,
        branchImageMimeType: 'image/png',
        branchImageSize: 100,
        createdBy: sa.id,
      },
    });
    branchAId = bA.id;

    const bB = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: `NOI-${runTag.slice(0, 4).toUpperCase()}`,
        branchName: `Synthetic Noida Branch ${runTag}`,
        branchAddress: 'Noida Street 2',
        branchMobile: '+919822222222',
        branchEmail: `noi-${runTag}@doctor-test.local`,
        branchImageKey: `test/branch/${crypto.randomUUID()}.png`,
        branchImageMimeType: 'image/png',
        branchImageSize: 100,
        createdBy: sa.id,
      },
    });
    branchBId = bB.id;

    // Dynamic ERP modules
    const mod1 = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `Clinical Care ${runTag}`, createdBy: sa.id },
    });
    erpModuleId = mod1.id;

    const mod2 = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `Alternate Module ${runTag}`, createdBy: sa.id },
    });
    otherErpModuleId = mod2.id;

    // Employees
    const doc1 = await makeEmployee(orgId, sa.id, 'Dr. Alpha Synthetic', `EMP-D1-${runTag}`, '1001');
    docEmpId = doc1.emp.id;
    doctorUserId = doc1.user.id;
    doctorToken = await makeToken(doc1.user.id);

    const doc2 = await makeEmployee(orgId, sa.id, 'Dr. Beta Synthetic', `EMP-D2-${runTag}`, '1002');
    doc2EmpId = doc2.emp.id;
    doctor2UserId = doc2.user.id;
    doctor2Token = await makeToken(doc2.user.id);

    const hr = await makeEmployee(orgId, sa.id, 'HR Staff Synthetic', `EMP-HR-${runTag}`, '1003');
    hrEmpId = hr.emp.id;
    hrUserId = hr.user.id;
    hrToken = await makeToken(hr.user.id);

    // Module head assignment for HR staff — must NOT grant clinical privileges!
    await prisma.employeeModuleAssignment.create({
      data: {
        organizationId: orgId,
        employeeProfileId: hrEmpId,
        branchId: branchAId,
        moduleId: erpModuleId,
        assignmentRole: 'HEAD',
        canRead: true,
        canWrite: true,
        assignedBy: sa.id,
      },
    });
  });

  afterAll(async () => {
    doctorIntegrations.resetAll();
    if (tempStorageDir) await fsp.rm(tempStorageDir, { recursive: true, force: true }).catch(() => {});
    await disconnectDatabase().catch(() => {});
  });

  it('01. blocks endpoints before Doctor Management ERP module is configured', async () => {
    const res = await request(app)
      .get('/api/v1/doctors')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DOCTOR_MODULE_NOT_CONFIGURED');
  });

  it('02. binds Doctor Management to dynamic ERP module (Super Admin only)', async () => {
    const denied = await request(app)
      .put('/api/v1/doctors/configuration')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ erpModuleId });
    expect(denied.status).toBe(403);

    const ok = await request(app)
      .put('/api/v1/doctors/configuration')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        erpModuleId,
        defaultTimezone: 'Asia/Kolkata',
        defaultSlotHoldMinutes: 10,
        travelBufferMinutes: 30,
      });
    expect(ok.status).toBe(201);
    expect(ok.body.data.erpModuleId).toBe(erpModuleId);
  });

  it('03. reports real Phase 17 patient adapter as available and future integrations as unavailable', async () => {
    const res = await request(app)
      .get('/api/v1/doctors/integrations/status')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.patientManagement.available).toBe(true);
    expect(res.body.data.appointmentManagement.available).toBe(false);
    expect(res.body.data.labManagement.available).toBe(false);
    expect(res.body.data.pharmacyManagement.available).toBe(false);
    expect(res.body.data.billingManagement.available).toBe(false);
  });

  it('04. prevents duplicate doctor creation under simultaneous concurrent requests', async () => {
    const payload = {
      employeeId: docEmpId,
      professionalDisplayName: 'Dr. Alpha Synthetic',
      professionalTitle: 'Senior Consultant',
      qualificationSummary: 'BHMS, MD (Hom)',
      registrationCouncil: 'Test Council',
      registrationNumber: `REG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      registrationExpiryDate: '2028-12-31',
      consultationLanguages: ['English', 'Hindi'],
      primaryBranchId: branchAId,
    };
    const [r1, r2, r3] = await Promise.all([
      request(app).post('/api/v1/doctors').set('Authorization', `Bearer ${superAdminToken}`).send(payload),
      request(app).post('/api/v1/doctors').set('Authorization', `Bearer ${superAdminToken}`).send(payload),
      request(app).post('/api/v1/doctors').set('Authorization', `Bearer ${superAdminToken}`).send(payload),
    ]);
    const statuses = [r1.status, r2.status, r3.status].sort();
    expect(statuses).toEqual([201, 409, 409]);
    const winner = [r1, r2, r3].find((r) => r.status === 201)!;
    doctorId = winner.body.data.id;
    expect(winner.body.data.doctorCode).toMatch(/^DOC-\d{4}$/);
  });

  it('05. enforces registration council+number uniqueness across doctors', async () => {
    const existing = await prisma.doctorProfile.findUniqueOrThrow({ where: { id: doctorId } });
    const dup = await request(app)
      .post('/api/v1/doctors')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        employeeId: doc2EmpId,
        professionalDisplayName: 'Dr. Beta Synthetic',
        registrationCouncil: existing.registrationCouncil,
        registrationNumber: existing.registrationNumber,
        primaryBranchId: branchAId,
      });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_REGISTRATION');

    const ok = await request(app)
      .post('/api/v1/doctors')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        employeeId: doc2EmpId,
        professionalDisplayName: 'Dr. Beta Synthetic',
        registrationCouncil: 'Test Council',
        registrationNumber: `REG2-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        primaryBranchId: branchAId,
      });
    expect(ok.status).toBe(201);
    doctor2Id = ok.body.data.id;
  });

  it('06. enforces cross-organization isolation (other org cannot read/modify doctor)', async () => {
    const res = await request(app)
      .get(`/api/v1/doctors/${doctorId}`)
      .set('Authorization', `Bearer ${otherOrgSuperToken}`);
    expect([403, 404, 409]).toContain(res.status);
  });

  it('07. enforces optimistic locking on concurrent doctor profile updates', async () => {
    const [u1, u2] = await Promise.all([
      request(app)
        .patch(`/api/v1/doctors/${doctorId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ expectedVersion: 1, shortBiography: 'Bio update A' }),
      request(app)
        .patch(`/api/v1/doctors/${doctorId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ expectedVersion: 1, shortBiography: 'Bio update B' }),
    ]);
    expect([u1.status, u2.status].sort()).toEqual([200, 409]);
  });

  it('08. manages qualifications CRUD & verification', async () => {
    const created = await request(app)
      .post(`/api/v1/doctors/${doctorId}/qualifications`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ qualificationName: 'BHMS', degreeType: 'Bachelor', university: 'Sample Univ', passingYear: 2016, isPrimary: true });
    expect(created.status).toBe(201);

    const verified = await request(app)
      .post(`/api/v1/doctors/${doctorId}/qualifications/${created.body.data.id}/verify`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'VERIFIED', notes: 'Manual verification completed' });
    expect(verified.status).toBe(200);
    expect(verified.body.data.verificationStatus).toBe('VERIFIED');
  });

  it('09. manages specialisations, blocks hierarchy cycles, and protects assigned specs', async () => {
    const tag = crypto.randomBytes(2).toString('hex').toUpperCase();
    const root = await request(app)
      .post('/api/v1/doctor-specialisations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ specializationCode: `HOM${tag}`, name: `Homoeopathy ${tag}`, websiteVisibility: true });
    expect(root.status).toBe(201);
    specRootId = root.body.data.id;

    const child = await request(app)
      .post('/api/v1/doctor-specialisations')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ specializationCode: `DERM${tag}`, name: `Dermatology ${tag}`, parentSpecializationId: specRootId, websiteVisibility: true });
    expect(child.status).toBe(201);
    specChildId = child.body.data.id;

    // Cycle attempt: root -> child -> root
    const cycle = await request(app)
      .patch(`/api/v1/doctor-specialisations/${specRootId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ parentSpecializationId: specChildId });
    expect(cycle.status).toBe(409);
    expect(cycle.body.code).toBe('SPECIALISATION_CYCLE_DETECTED');

    // Assign to doctor
    const assign = await request(app)
      .put(`/api/v1/doctors/${doctorId}/specialisations`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ specialisations: [{ specialisationId: specRootId, isPrimary: true }] });
    expect(assign.status).toBe(200);

    // Archive protection
    const archBlocked = await request(app)
      .post(`/api/v1/doctor-specialisations/${specRootId}/archive`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(archBlocked.status).toBe(409);
    expect(archBlocked.body.code).toBe('SPECIALISATION_IN_USE');
  });

  it('10. uploads encrypted document, rejects spoofed HTML, resets verification on replace, and streams download', async () => {
    // Reject spoofed active content
    const bad = await request(app)
      .post(`/api/v1/doctors/${doctorId}/documents`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .field('documentCategory', 'DEGREE_CERTIFICATE')
      .attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'evil.pdf', contentType: 'application/pdf' });
    expect(bad.status).toBe(422);

    // Valid PDF upload
    const up = await request(app)
      .post(`/api/v1/doctors/${doctorId}/documents`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .field('documentCategory', 'MEDICAL_REGISTRATION_CERTIFICATE')
      .field('documentNumber', 'CERT-001')
      .field('expiryDate', '2027-01-10')
      .attach('file', pdfBuffer, { filename: 'reg.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(201);
    docUploadId = up.body.data.id;
    docGroupId = up.body.data.documentGroupId;

    // Verify v1
    const v1 = await request(app)
      .post(`/api/v1/doctor-documents/${docUploadId}/verify`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'VERIFIED' });
    expect(v1.status).toBe(200);

    // Replace creates v2 and resets verification to PENDING (never leaves stale verification!)
    const v2 = await request(app)
      .post(`/api/v1/doctors/${doctorId}/documents`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .field('documentCategory', 'MEDICAL_REGISTRATION_CERTIFICATE')
      .field('replaceDocumentGroupId', docGroupId)
      .attach('file', pdfBuffer, { filename: 'reg-v2.pdf', contentType: 'application/pdf' });
    expect(v2.status).toBe(201);
    expect(v2.body.data.documentVersion).toBe(2);
    expect(v2.body.data.verificationStatus).toBe('PENDING');

    // Authorized decrypted download
    const dl = await request(app)
      .get(`/api/v1/doctor-documents/${v2.body.data.id}/download`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(dl.status).toBe(200);
    expect(Buffer.from(dl.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Upload signature PNG
    const sig = await request(app)
      .post(`/api/v1/doctors/${doctorId}/documents`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .field('documentCategory', 'SIGNATURE')
      .attach('file', pngBuffer, { filename: 'sig.png', contentType: 'image/png' });
    expect(sig.status).toBe(201);
  });

  it('11. assigns branches, prevents overlapping duplicate assignments, and supports primary branch switch', async () => {
    const a1 = await request(app)
      .post(`/api/v1/doctors/${doctorId}/branches`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ branchId: branchAId, assignmentType: 'REGULAR', isPrimaryBranch: true, assignmentStartDate: '2026-01-01' });
    expect(a1.status).toBe(201);

    const dup = await request(app)
      .post(`/api/v1/doctors/${doctorId}/branches`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ branchId: branchAId, assignmentType: 'VISITING', assignmentStartDate: '2026-06-01' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('BRANCH_ASSIGNMENT_OVERLAP');

    const a2 = await request(app)
      .post(`/api/v1/doctors/${doctorId}/branches`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ branchId: branchBId, assignmentType: 'VISITING', assignmentStartDate: '2026-01-01' });
    expect(a2.status).toBe(201);
  });

  it('12. verifies and activates doctors (blocks unverified activation)', async () => {
    const unverifiedAct = await request(app)
      .post(`/api/v1/doctors/${doctorId}/activate`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(unverifiedAct.status).toBe(409);
    expect(unverifiedAct.body.code).toBe('DOCTOR_VERIFICATION_REQUIRED');

    const v = await request(app)
      .post(`/api/v1/doctors/${doctorId}/verify`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'VERIFIED', verifyRegistration: true });
    expect(v.status).toBe(200);

    const act = await request(app)
      .post(`/api/v1/doctors/${doctorId}/activate`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(act.status).toBe(200);
    expect(act.body.data.profileStatus).toBe('ACTIVE');

    // Verify & activate doctor 2 for cross-doctor & referral tests
    await request(app).post(`/api/v1/doctors/${doctor2Id}/verify`).set('Authorization', `Bearer ${superAdminToken}`).send({ status: 'VERIFIED' });
    await request(app).post(`/api/v1/doctors/${doctor2Id}/activate`).set('Authorization', `Bearer ${superAdminToken}`);
  });

  it('13. manages consultation types, effective-dated Decimal fees, and atomic free follow-up consumption', async () => {
    const tag = crypto.randomBytes(2).toString('hex').toUpperCase();
    const tNew = await request(app)
      .post('/api/v1/consultation-types')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ consultationTypeCode: `NEW_${tag}`, name: 'New Consultation', consultationCategory: 'NEW', defaultDurationMinutes: 20 });
    expect(tNew.status).toBe(201);
    consultTypeNewId = tNew.body.data.id;

    const tFol = await request(app)
      .post('/api/v1/consultation-types')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ consultationTypeCode: `FOL_${tag}`, name: 'Follow-up', consultationCategory: 'FOLLOW_UP', defaultDurationMinutes: 15 });
    expect(tFol.status).toBe(201);
    consultTypeFollowId = tFol.body.data.id;

    const f1 = await request(app)
      .post('/api/v1/consultation-fees')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        doctorId,
        branchId: branchAId,
        consultationTypeId: consultTypeNewId,
        consultationMode: 'IN_CLINIC',
        consultationFee: '1000.00',
        advancePaymentType: 'PERCENTAGE_ADVANCE',
        advancePaymentAmount: '25.00',
        followUpValidityDays: 7,
        freeFollowUpCount: 1,
        effectiveFrom: '2026-01-01',
      });
    expect(f1.status).toBe(201);
    feeId = f1.body.data.id;

    // Overlapping active fee blocked
    const overlap = await request(app)
      .post('/api/v1/consultation-fees')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        doctorId,
        branchId: branchAId,
        consultationTypeId: consultTypeNewId,
        consultationMode: 'IN_CLINIC',
        consultationFee: '1200.00',
        effectiveFrom: '2026-06-01',
      });
    expect(overlap.status).toBe(409);

    // Effective-dated new version works without mutating history
    const v2 = await request(app)
      .post(`/api/v1/consultation-fees/${feeId}/versions`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ consultationFee: '1500.00', effectiveFrom: '2027-01-01' });
    expect(v2.status).toBe(201);

    const resolveOld = await request(app)
      .get('/api/v1/consultation-fees/resolve')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .query({ doctorId, branchId: branchAId, consultationTypeId: consultTypeNewId, consultationMode: 'IN_CLINIC', asOfDate: '2026-06-01' });
    expect(resolveOld.status).toBe(200);
    expect(resolveOld.body.data.payableFee).toBe('1000.00');
    expect(resolveOld.body.data.advanceRequired).toBe('250.00');

    // Concurrency test: duplicate free follow-up entitlement consumption
    const ent = await prisma.doctorFollowUpEntitlement.create({
      data: {
        organizationId: orgId,
        doctorId,
        patientId: syntheticPatientId,
        originalEncounterId: crypto.randomUUID(),
        totalFreeAllowed: 1,
        freeConsumedCount: 0,
        validUntil: new Date('2028-12-31T00:00:00Z'),
      },
    });
    const outcomes = await Promise.allSettled([
      consultationFeesService.consumeFreeFollowUpEntitlement(orgId, ent.id),
      consultationFeesService.consumeFreeFollowUpEntitlement(orgId, ent.id),
      consultationFeesService.consumeFreeFollowUpEntitlement(orgId, ent.id),
    ]);
    expect(outcomes.filter((o) => o.status === 'fulfilled').length).toBe(1);
    expect(outcomes.filter((o) => o.status === 'rejected').length).toBe(2);
  });

  it('14. prevents concurrent overlapping schedule publication and enforces cross-branch travel buffer', async () => {
    const s1 = await request(app)
      .post('/api/v1/doctor-schedules')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        doctorId,
        branchId: branchAId,
        consultationTypeId: consultTypeNewId,
        dayOfWeek: 'MONDAY',
        startTime: '10:00',
        endTime: '12:00',
        slotDurationMinutes: 30,
        effectiveFrom: '2027-01-01',
        breaks: [{ label: 'Tea Break', startTime: '11:00', endTime: '11:30' }],
      });
    expect(s1.status).toBe(201);
    scheduleId = s1.body.data.id;

    // Second draft overlapping in time
    const s2 = await request(app)
      .post('/api/v1/doctor-schedules')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        doctorId,
        branchId: branchBId,
        dayOfWeek: 'MONDAY',
        startTime: '12:15', // Within 30 min travel buffer of branchA 12:00!
        endTime: '14:00',
        slotDurationMinutes: 30,
        effectiveFrom: '2027-01-01',
      });
    expect(s2.status).toBe(201);

    // Publish both simultaneously -> strictly 1 succeeds!
    const [p1, p2] = await Promise.all([
      request(app).post(`/api/v1/doctor-schedules/${scheduleId}/publish`).set('Authorization', `Bearer ${superAdminToken}`),
      request(app).post(`/api/v1/doctor-schedules/${s2.body.data.id}/publish`).set('Authorization', `Bearer ${superAdminToken}`),
    ]);
    expect([p1.status, p2.status].sort()).toEqual([200, 409]);

    // Ensure scheduleId is published (if s2 won, archive s2 and publish s1 for clean downstream tests)
    if (p1.status !== 200) {
      await request(app).post(`/api/v1/doctor-schedules/${s2.body.data.id}/archive`).set('Authorization', `Bearer ${superAdminToken}`);
      const retry = await request(app).post(`/api/v1/doctor-schedules/${scheduleId}/publish`).set('Authorization', `Bearer ${superAdminToken}`);
      expect(retry.status).toBe(200);
    }
  });

  it('15. generates slots skipping breaks, prevents concurrent double-holds, handles expiry, and blocks on leave', async () => {
    const gen = await request(app)
      .post('/api/v1/doctor-slots/generate')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ doctorId, branchId: branchAId, fromDate: futureDate, toDate: futureEndDate });
    expect(gen.status).toBe(201);
    // 10:00-12:00 with 30m slots and 11:00-11:30 break = 3 slots per Monday x 3 Mondays = 9 slots
    expect(gen.body.data.createdCount).toBe(9);

    const slotsRes = await request(app)
      .get('/api/v1/doctor-slots')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .query({ doctorId, date: futureDate });
    expect(slotsRes.status).toBe(200);
    expect(slotsRes.body.data.slots.length).toBe(3);
    generatedSlotId = slotsRes.body.data.slots[0].id;

    // Concurrent hold race on single-capacity slot -> strictly 1 wins!
    const [h1, h2, h3] = await Promise.all([
      request(app).post('/api/v1/doctor-slots/hold').set('Authorization', `Bearer ${superAdminToken}`).send({ slotId: generatedSlotId, holdMinutes: 10 }),
      request(app).post('/api/v1/doctor-slots/hold').set('Authorization', `Bearer ${superAdminToken}`).send({ slotId: generatedSlotId, holdMinutes: 10 }),
      request(app).post('/api/v1/doctor-slots/hold').set('Authorization', `Bearer ${superAdminToken}`).send({ slotId: generatedSlotId, holdMinutes: 10 }),
    ]);
    expect([h1.status, h2.status, h3.status].sort()).toEqual([201, 409, 409]);
    const winnerHold = [h1, h2, h3].find((r) => r.status === 201)!;
    const holdToken = winnerHold.body.data.holdToken;

    // Simulate expiry occurring before booking confirmation
    await prisma.doctorSlotHold.update({
      where: { holdToken },
      data: { expiresAt: new Date(Date.now() - 5000) },
    });
    await expect(
      doctorSlotsService.confirmHoldForAppointment(orgId, holdToken, 'APT-EXPIRED', superAdminUserId),
    ).rejects.toMatchObject({ code: 'SLOT_HOLD_EXPIRED' });

    // Confirm expired slot is now AVAILABLE again after expiry cleanup
    const staleRes = await doctorJobsService.runExpireSlotHolds(orgId);
    expect(staleRes.acquired).toBe(true);
    const refreshed = await prisma.doctorSlot.findUniqueOrThrow({ where: { id: generatedSlotId } });
    expect(refreshed.status).toBe('AVAILABLE');

    // HRMS Leave integration: approve leave on futureDate2 and confirm sync marks slots UNAVAILABLE
    const ltTag = crypto.randomBytes(3).toString('hex').toUpperCase();
    const lt = await prisma.leaveType.create({
      data: {
        organizationId: orgId,
        leaveCode: `CL-${ltTag}`,
        leaveName: `Casual Leave ${ltTag}`,
        paymentType: 'PAID',
        createdBy: superAdminUserId,
      },
    });
    const lp = await prisma.leavePolicy.create({
      data: {
        organizationId: orgId,
        leaveTypeId: lt.id,
        policyName: 'Doctor Test Leave Policy',
        createdBy: superAdminUserId,
      },
    });
    const lpv = await prisma.leavePolicyVersion.create({
      data: {
        policyId: lp.id,
        versionNumber: 1,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        status: 'PUBLISHED',
        createdBy: superAdminUserId,
      },
    });
    const leave = await prisma.leaveRequest.create({
      data: {
        organizationId: orgId,
        employeeProfileId: docEmpId,
        branchId: branchAId,
        leaveTypeId: lt.id,
        leavePolicyVersionId: lpv.id,
        fromDate: new Date(`${futureDate2}T00:00:00Z`),
        toDate: new Date(`${futureDate2}T00:00:00Z`),
        reason: 'Conference',
        totalLeaveUnits: 1,
        status: 'APPROVED',
      },
    });
    const sync = await request(app)
      .post('/api/v1/doctor-availability/sync-leaves')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ fromDate: futureDate2, toDate: futureDate2 });
    expect(sync.status).toBe(200);
    expect(sync.body.data.blocksCreated).toBe(1);

    // Slot hold during approved leave is rejected
    const slotsLeaveDate = await prisma.doctorSlot.findFirstOrThrow({
      where: { doctorId, businessDate: new Date(`${futureDate2}T00:00:00Z`) },
    });
    expect(slotsLeaveDate.status).toBe('UNAVAILABLE');

    // Cancel leave -> slot becomes AVAILABLE again after sync
    await prisma.leaveRequest.update({ where: { id: leave.id }, data: { status: 'CANCELLED' } });
    const resync = await request(app)
      .post('/api/v1/doctor-availability/sync-leaves')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ fromDate: futureDate2, toDate: futureDate2 });
    expect(resync.status).toBe(200);
    expect(resync.body.data.blocksReleased).toBe(1);
  });

  it('16. enforces strict RBAC: HR head denied clinical access; Super Admin without doctor profile cannot sign Rx', async () => {
    // Grant clinical capabilities to active doctor 1 & doctor 2
    const allClinical = [
      'DOCTOR_QUEUE_MANAGE',
      'DOCTOR_PATIENT_HISTORY_READ',
      'DOCTOR_CONSULTATION_CREATE',
      'DOCTOR_CONSULTATION_UPDATE',
      'DOCTOR_CONSULTATION_FINALIZE',
      'DOCTOR_CONSULTATION_AMEND',
      'DOCTOR_PRESCRIPTION_CREATE',
      'DOCTOR_PRESCRIPTION_SIGN',
      'DOCTOR_INVESTIGATION_REQUEST',
      'DOCTOR_LAB_REPORT_REVIEW',
      'DOCTOR_FOLLOWUP_MANAGE',
    ];
    for (const uid of [doctorUserId, doctor2UserId]) {
      await request(app)
        .put(`/api/v1/doctors/access/${uid}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branches: [
            {
              branchId: branchAId,
              permissions: allClinical.map((c) => ({ capability: c, canRead: true, canWrite: true })),
            },
          ],
        })
        .expect(200);
    }

    // HR Module HEAD has ZERO clinical permissions
    const hrEnc = await request(app)
      .get('/api/v1/clinical-encounters')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(hrEnc.status).toBe(403);

    // Super Admin without active doctor profile cannot create clinical encounters (blocked at capability gate!)
    const saEnc = await request(app)
      .post('/api/v1/clinical-encounters')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ branchId: branchAId, patientId: syntheticPatientId });
    expect(saEnc.status).toBe(403);
    expect(['DOCTOR_FORBIDDEN', 'DOCTOR_PROFILE_REQUIRED']).toContain(saEnc.body.code);

    // Rebind module while active grants exist is blocked
    const rebind = await request(app)
      .put('/api/v1/doctors/configuration')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ erpModuleId: otherErpModuleId, confirmRebind: true });
    expect(rebind.status).toBe(409);
    expect(rebind.body.code).toBe('DOCTOR_REBIND_CONFLICT');
  });

  it('17. fails closed on clinical encounter when Patient module unavailable, then succeeds with isolated test adapter', async () => {
    doctorIntegrations.resetAll();
    const unavail = await request(app)
      .post('/api/v1/clinical-encounters')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ branchId: branchAId, patientId: syntheticPatientId });
    expect(unavail.status).toBe(503);
    expect(unavail.body.code).toBe('PATIENT_MODULE_UNAVAILABLE');

    // Register isolated test adapter strictly for testing
    doctorIntegrations.patient = {
      isAvailable: true,
      getPatientById: async (organizationId, patientId) =>
        organizationId === orgId && patientId === syntheticPatientId
          ? {
              patientId: syntheticPatientId,
              uhid: 'UHID-TEST-0001',
              fullName: 'Synthetic Patient One',
              ageYears: 32,
              gender: 'FEMALE',
              organizationId: orgId,
            }
          : null,
      verifyCareRelationship: async (_o, doc, pat) => doc === doctorId && pat === syntheticPatientId,
    };

    const enc = await request(app)
      .post('/api/v1/clinical-encounters')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ branchId: branchAId, patientId: syntheticPatientId, consultationTypeId: consultTypeNewId });
    expect(enc.status).toBe(201);
    encounterId = enc.body.data.id;
    encounter2Id = enc.body.data.id;
    expect(enc.body.data.encounterNumber).toMatch(/^ENC-\d{4}-\d{6}$/);

    // Doctor 2 cannot view Doctor 1's encounter
    const crossDoc = await request(app)
      .get(`/api/v1/clinical-encounters/${encounterId}`)
      .set('Authorization', `Bearer ${doctor2Token}`);
    expect(crossDoc.status).toBe(403);

    // Doctor 2 cannot read unrelated patient history (care-relationship gate)
    const crossHist = await request(app)
      .get(`/api/v1/patient-history/${syntheticUnrelatedPatientId}/timeline`)
      .set('Authorization', `Bearer ${doctor2Token}`);
    expect(crossHist.status).toBe(403);
    expect(crossHist.body.code).toBe('CARE_RELATIONSHIP_REQUIRED');
  });

  it('18. records case taking, vitals (BMI + correction), diagnosis, concurrent finalization, and amendment', async () => {
    // Homoeopathy case taking
    const ct = await request(app)
      .put(`/api/v1/clinical-encounters/${encounterId}/case-taking`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        chiefComplaints: [{ complaintName: 'Synthetic headache', duration: '3 months', severity: 'Moderate' }],
        physicalGenerals: { appetite: 'Normal', thirst: 'Moderate' },
        mentalEmotional: { stressFactors: 'Work schedule' },
        homoeopathyNotes: { constitution: 'Clinician documented note' },
      });
    expect(ct.status).toBe(200);
    expect(ct.body.data.chiefComplaints.length).toBe(1);

    // Vitals with BMI calculation
    const v1 = await request(app)
      .post(`/api/v1/clinical-encounters/${encounterId}/vitals`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ heightCm: 165, weightKg: 60, systolicBp: 118, diastolicBp: 76, pulseRate: 72 });
    expect(v1.status).toBe(201);
    expect(String(v1.body.data.bmi)).toBe('22.04');

    // Vital correction preserves history
    const v2 = await request(app)
      .post(`/api/v1/clinical-encounters/${encounterId}/vitals`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ heightCm: 165, weightKg: 62, correctVitalId: v1.body.data.id, correctionReason: 'Scale recalibrated' });
    expect(v2.status).toBe(201);

    // Diagnosis
    const diag = await request(app)
      .post(`/api/v1/clinical-encounters/${encounterId}/diagnoses`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ diagnosisName: 'Synthetic Clinical Assessment', diagnosisType: 'PROVISIONAL' });
    expect(diag.status).toBe(201);

    // Update draft with confidential note
    const upd = await request(app)
      .patch(`/api/v1/clinical-encounters/${encounterId}`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ expectedVersion: 1, confidentialNotes: 'Strictly private doctor observation', treatmentPlan: 'Synthetic plan' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.version).toBe(2);

    // Concurrent finalization race -> strictly 1 succeeds!
    const [f1, f2] = await Promise.all([
      request(app).post(`/api/v1/clinical-encounters/${encounterId}/finalize`).set('Authorization', `Bearer ${doctorToken}`).send({ expectedVersion: 2 }),
      request(app).post(`/api/v1/clinical-encounters/${encounterId}/finalize`).set('Authorization', `Bearer ${doctorToken}`).send({ expectedVersion: 2 }),
    ]);
    expect([f1.status, f2.status].sort()).toEqual([200, 409]);

    // Amendment requires reason and creates immutable version snapshot
    const amd = await request(app)
      .post(`/api/v1/clinical-encounters/${encounterId}/amendments`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ expectedVersion: 3, amendmentReason: 'Added clarified patient advice', patientAdvice: 'Hydrate well' });
    expect(amd.status).toBe(200);
    expect(amd.body.data.status).toBe('AMENDED');

    // Care-relationship authorized history access succeeds
    const hist = await request(app)
      .get(`/api/v1/patient-history/${syntheticPatientId}/timeline`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(hist.status).toBe(200);
    expect(hist.body.data.encounters.length).toBe(1);
  });

  it('19. handles prescription lifecycle, concurrent duplicate signing prevention, and A4 PDF generation', async () => {
    const rx = await request(app)
      .post('/api/v1/prescriptions')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        encounterId,
        generalAdvice: 'Synthetic general advice',
        followUpDate: futureDate,
        items: [
          {
            medicineNameSnapshot: 'Synthetic Remedy Alpha',
            formulation: 'Globules',
            potency: '30C',
            dosage: '4 pills',
            frequency: 'TDS',
            duration: '7 days',
          },
        ],
      });
    expect(rx.status).toBe(201);
    prescriptionId = rx.body.data.id;
    expect(rx.body.data.prescriptionNumber).toMatch(/^RX-\d{4}-\d{6}$/);

    // Must explicitly confirm review before signing
    const noReview = await request(app)
      .post(`/api/v1/prescriptions/${prescriptionId}/finalize`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ expectedVersion: 1, confirmDoctorReviewed: false });
    expect(noReview.status).toBe(422);

    // Concurrent duplicate signing race -> strictly 1 succeeds!
    const [s1, s2] = await Promise.all([
      request(app).post(`/api/v1/prescriptions/${prescriptionId}/finalize`).set('Authorization', `Bearer ${doctorToken}`).send({ expectedVersion: 1, confirmDoctorReviewed: true }),
      request(app).post(`/api/v1/prescriptions/${prescriptionId}/finalize`).set('Authorization', `Bearer ${doctorToken}`).send({ expectedVersion: 1, confirmDoctorReviewed: true }),
    ]);
    expect([s1.status, s2.status].sort()).toEqual([200, 409]);

    // Generate signed A4 PDF
    const pdfRes = await request(app)
      .get(`/api/v1/prescriptions/${prescriptionId}/pdf`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('20. handles investigations, follow-ups, templates, and doctor queue transitions', async () => {
    const inv = await request(app)
      .post('/api/v1/investigation-requests')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        encounterId,
        investigationType: 'INTERNAL',
        priority: 'ROUTINE',
        items: [{ testNameSnapshot: 'Synthetic CBC' }],
      });
    expect(inv.status).toBe(201);
    expect(inv.body.data.status).toBe('REQUESTED'); // Never auto-completed
    investigationId = inv.body.data.id;
    investigationItemId = inv.body.data.items[0].id;

    const rev = await request(app)
      .post(`/api/v1/investigation-requests/${investigationId}/items/${investigationItemId}/review`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ labReportRefId: 'LAB-SYN-001', doctorReviewNote: 'Reviewed synthetic report' });
    expect(rev.status).toBe(200);

    const fu = await request(app)
      .post('/api/v1/doctor-follow-ups')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        originalEncounterId: encounterId,
        consultationTypeId: consultTypeFollowId,
        recommendedDate: futureDate,
        followUpReason: 'Routine reassessment',
      });
    expect(fu.status).toBe(201);
    followUpId = fu.body.data.id;

    const tpl = await request(app)
      .post('/api/v1/doctor-templates')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        templateCode: `CT-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        name: 'Standard Homoeopathy Template',
        templateType: 'HOMOEOPATHY_CASE_TAKING',
        sections: [{ key: 'physicalGenerals', label: 'Physical Generals' }],
      });
    expect(tpl.status).toBe(201);
    templateId = tpl.body.data.id;

    // Queue enqueue -> call -> start (assigned doctor) -> complete
    const q = await request(app)
      .post('/api/v1/doctor-queue/enqueue')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        branchId: branchAId,
        doctorId,
        appointmentRefId: `APT-${crypto.randomBytes(4).toString('hex')}`,
        tokenNumberSnapshot: 'T-01',
        patientRefId: syntheticPatientId,
      });
    expect(q.status).toBe(201);
    const qId = q.body.data.id;
    await request(app).post(`/api/v1/doctor-queue/${qId}/call`).set('Authorization', `Bearer ${doctorToken}`).expect(200);
    // Doctor 2 cannot start Doctor 1's patient
    await request(app).post(`/api/v1/doctor-queue/${qId}/start`).set('Authorization', `Bearer ${doctor2Token}`).expect(403);
    await request(app).post(`/api/v1/doctor-queue/${qId}/start`).set('Authorization', `Bearer ${doctorToken}`).expect(200);
    await request(app).post(`/api/v1/doctor-queue/${qId}/complete`).set('Authorization', `Bearer ${doctorToken}`).expect(200);
  });

  it('21. publishes Website Hub public profile with strict allowlist (zero private PII/signature leaks)', async () => {
    const slug = `dr-alpha-${crypto.randomBytes(3).toString('hex')}`;
    await request(app)
      .put(`/api/v1/doctors/${doctorId}/public-profile`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ slug, publicDisplayName: 'Dr. Alpha Public', isFeatured: true })
      .expect(200);

    await request(app)
      .post(`/api/v1/doctors/${doctorId}/public-profile/publish`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);

    const pub = await request(app).get(`/api/v1/public/doctors/${slug}`);
    expect(pub.status).toBe(200);
    const bodyStr = JSON.stringify(pub.body.data);
    expect(pub.body.data.displayName).toBe('Dr. Alpha Public');
    // Verify ZERO sensitive fields leaked
    expect(bodyStr).not.toContain('aadhaar');
    expect(bodyStr).not.toContain('signatureAssetId');
    expect(bodyStr).not.toContain('doctor-test.local');
    expect(bodyStr).not.toContain('mobile');
    expect(bodyStr).not.toContain('salary');

    const avail = await request(app).get(`/api/v1/public/doctors/${slug}/availability`).query({ date: futureDate });
    expect(avail.status).toBe(200);
    expect(Array.isArray(avail.body.data.slots)).toBe(true);
  });

  it('22. serves dashboard, reports (revenue returns INTEGRATION_UNAVAILABLE), CSV export, and idempotent jobs', async () => {
    const dash = await request(app).get('/api/v1/doctor-dashboard').set('Authorization', `Bearer ${doctorToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.clinical.followUpsDue).toBeGreaterThanOrEqual(0);
    expect(dash.body.data.revenue).toBeUndefined(); // No DOCTOR_REVENUE_VIEW grant

    const revReport = await request(app)
      .get('/api/v1/doctor-reports/doctor-revenue')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(revReport.status).toBe(200);
    expect(revReport.body.data.status).toBe('INTEGRATION_UNAVAILABLE');

    const csv = await request(app)
      .get('/api/v1/doctor-reports/doctor-master')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .query({ format: 'csv' });
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');

    const job1 = await doctorJobsService.runRegistrationExpiryCheck(orgId, 365);
    const job2 = await doctorJobsService.runDocumentExpiryCheck(orgId, 365);
    expect(job1.acquired).toBe(true);
    expect(job2.acquired).toBe(true);
  });

  it('23. revokes grants immediately and blocks suspended doctor from clinical actions', async () => {
    // Suspend doctor 2 immediately blocks clinical actions
    await request(app)
      .post(`/api/v1/doctors/${doctor2Id}/suspend`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ reason: 'Compliance hold' })
      .expect(200);

    const suspAction = await request(app)
      .post('/api/v1/clinical-encounters')
      .set('Authorization', `Bearer ${doctor2Token}`)
      .send({ branchId: branchAId, patientId: syntheticPatientId });
    expect(suspAction.status).toBe(403);

    // Revoking grants takes effect immediately on next request
    await request(app)
      .delete(`/api/v1/doctors/access/${doctorUserId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);

    const revoked = await request(app)
      .get('/api/v1/investigation-requests')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(revoked.status).toBe(403);
  });
});
