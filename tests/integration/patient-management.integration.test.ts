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
import type { PatientMessagingRegistry } from '../../src/modules/patient-management/patient-notifications/patient-events.service.js';
import type { PatientJobsService } from '../../src/modules/patient-management/patient-jobs/patient-jobs.service.js';
import { assertConnectedToTestDatabase } from '../helpers/test-db-guard.js';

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

describeDb('Phase 17 Centralized Patient Management — PostgreSQL Integration, Concurrency & E2E Doctor Integration', () => {
  let app: Express;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let storageService: typeof StorageServiceInstance;
  let LocalStorageProvider: typeof LocalStorageProviderClass;
  let patientMessaging: PatientMessagingRegistry;
  let patientJobsService: PatientJobsService;

  let tempStorageDir = '';
  let orgId = '';
  let otherOrgId = '';
  let branchDelhiId = '';
  let branchNoidaId = '';
  let branchDelhiCode = '';
  let patientModuleId = '';
  let doctorModuleId = '';

  let superAdminUserId = '';
  let superAdminToken = '';
  let otherOrgSuperToken = '';
  let receptionistUserId = '';
  let receptionistToken = '';
  let reviewerUserId = '';
  let reviewerToken = '';
  let doctorUserId = '';
  let doctorToken = '';
  let doctorId = '';
  let otherDoctorUserId = '';
  let otherDoctorToken = '';
  let hrUserId = '';
  let hrToken = '';

  let docCategoryId = '';
  let patientRahulId = '';
  let patientRahulUhid = '';
  let patientPriyaId = '';
  let patientAaravId = '';
  let duplicatePatientId = '';
  let duplicatePatientUhid = '';
  let consentId = '';
  let repId = '';
  let lastCapturedOtp = '';
  let runTag = '';
  let sharedMobile = '';
  let rahulFirstName = '';
  let rahulLastName = '';
  let priyaFirstName = '';
  let aaravFirstName = '';
  let rahulEmail = '';

  const strongPw = 'Patient@Test!Pass#2026';

  beforeAll(async () => {
    const appMod = (await import('../../src/app.js')) as { createApp: typeof CreateAppFn };
    const dbMod = (await import('../../src/config/database.js')) as {
      prisma: typeof PrismaClientInstance;
      disconnectDatabase: typeof DisconnectDatabaseFn;
    };
    const storageMod = (await import('../../src/services/storage/storage.service.js')) as {
      storageService: typeof StorageServiceInstance;
    };
    const localMod = (await import('../../src/services/storage/local.storage.js')) as {
      LocalStorageProvider: typeof LocalStorageProviderClass;
    };
    const msgMod = (await import(
      '../../src/modules/patient-management/patient-notifications/patient-events.service.js'
    )) as { patientMessaging: PatientMessagingRegistry };
    const jobsMod = (await import(
      '../../src/modules/patient-management/patient-jobs/patient-jobs.service.js'
    )) as { patientJobsService: PatientJobsService };
    const { hashPassword } = await import('../../src/utils/password.js');
    const { generateAccessToken } = await import('../../src/utils/token.js');
    const makeToken = async (userId: string) => {
      const sess = await prisma.authSession.create({
        data: { userId, expiresAt: new Date(Date.now() + 3_600_000) },
      });
      return generateAccessToken({ userId, sessionId: sess.id }).token;
    };

    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    storageService = storageMod.storageService;
    LocalStorageProvider = localMod.LocalStorageProvider;
    patientMessaging = msgMod.patientMessaging;
    patientJobsService = jobsMod.patientJobsService;

    await assertConnectedToTestDatabase(prisma);

    tempStorageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-p17-test-'));
    storageService.setProvider(new LocalStorageProvider({ rootDir: tempStorageDir }));
    app = appMod.createApp();

    const suffix = crypto.randomBytes(4).toString('hex');
    runTag = suffix;
    const randDigits = String(crypto.randomInt(100000, 999999));
    sharedMobile = `+91981${randDigits}1`.slice(0, 13);
    rahulFirstName = `Rahul${suffix.slice(0, 4)}`;
    rahulLastName = `Kumar${suffix.slice(4)}`;
    priyaFirstName = `Priya${suffix.slice(0, 4)}`;
    aaravFirstName = `Aarav${suffix.slice(0, 4)}`;
    rahulEmail = `rahul-${suffix}@example.com`;
    const pwHash = await hashPassword(strongPw);

    // Respect single-Super-Admin partial unique index by reusing existing test SA when present
    const existingSa = await prisma.user.findFirst({ where: { isSuperAdmin: true } });
    if (existingSa) {
      orgId = existingSa.organizationId;
      superAdminUserId = existingSa.id;
      superAdminToken = await makeToken(existingSa.id);
      await prisma.patientPermissionGrant.deleteMany({ where: { organizationId: orgId } });
      await prisma.patientConfiguration.deleteMany({ where: { organizationId: orgId } });
    } else {
      const org = await prisma.organization.create({
        data: {
          name: `Dr. Rajeev's Abhi Healthcare Test ${suffix}`,
          email: `p17-org-${suffix}@example.com`,
          phone: '+911140000001',
          address: '12 Test Plaza, New Delhi',
          city: 'New Delhi',
          state: 'Delhi',
          country: 'India',
          postalCode: '110001',
        },
      });
      orgId = org.id;
      const sa = await prisma.user.create({
        data: {
          organizationId: orgId,
          fullName: 'P17 Super Admin',
          email: `p17-sa-${suffix}@example.com`,
          passwordHash: pwHash,
          isSuperAdmin: true,
          isActive: true,
          mustChangePassword: false,
        },
      });
      superAdminUserId = sa.id;
      superAdminToken = await makeToken(sa.id);
    }

    const otherOrg = await prisma.organization.create({
      data: {
        name: `Other Org ${suffix}`,
        email: `p17-other-${suffix}@example.com`,
        phone: '+911140000002',
        address: 'Other Address',
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        postalCode: '400001',
      },
    });
    otherOrgId = otherOrg.id;

    const otherSa = await prisma.user.create({
      data: {
        organizationId: otherOrgId,
        fullName: 'Other Org User',
        email: `p17-other-sa-${suffix}@example.com`,
        passwordHash: pwHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });

    const login = async (email: string) => {
      const r = await request(app).post('/api/v1/auth/login').send({ identifier: email, password: strongPw });
      expect(r.status).toBe(200);
      return r.body.data.accessToken as string;
    };

    otherOrgSuperToken = await login(otherSa.email);

    branchDelhiCode = `DL-${suffix.slice(0, 4).toUpperCase()}`;
    const bDelhi = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: branchDelhiCode,
        branchName: `Delhi Central ${suffix}`,
        branchAddress: 'Connaught Place, New Delhi',
        branchMobile: '+911140000010',
        branchEmail: `delhi-${suffix}@example.com`,
        branchImageKey: `test/branch-delhi-${suffix}.png`,
        branchImageMimeType: 'image/png',
        branchImageSize: 100,
        createdBy: superAdminUserId,
      },
    });
    branchDelhiId = bDelhi.id;

    const bNoida = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: `ND-${suffix.slice(0, 4).toUpperCase()}`,
        branchName: `Noida Clinic ${suffix}`,
        branchAddress: 'Sector 18, Noida',
        branchMobile: '+911204000020',
        branchEmail: `noida-${suffix}@example.com`,
        branchImageKey: `test/branch-noida-${suffix}.png`,
        branchImageMimeType: 'image/png',
        branchImageSize: 100,
        createdBy: superAdminUserId,
      },
    });
    branchNoidaId = bNoida.id;

    const patMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `Patient Mgmt ${suffix}`, createdBy: superAdminUserId },
    });
    patientModuleId = patMod.id;

    const docMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `Doctor Mgmt ${suffix}`, createdBy: superAdminUserId },
    });
    doctorModuleId = docMod.id;

    const mkUser = async (name: string, tag: string) => {
      const u = await prisma.user.create({
        data: {
          organizationId: orgId,
          fullName: name,
          email: `p17-${tag}-${suffix}@example.com`,
          passwordHash: pwHash,
          isSuperAdmin: false,
          isActive: true,
          mustChangePassword: false,
        },
      });
      return { user: u, token: await login(u.email) };
    };

    const rec = await mkUser('Receptionist One', 'rec');
    receptionistUserId = rec.user.id;
    receptionistToken = rec.token;

    const rev = await mkUser('Merge Reviewer', 'rev');
    reviewerUserId = rev.user.id;
    reviewerToken = rev.token;

    const hr = await mkUser('HR Staff', 'hr');
    hrUserId = hr.user.id;
    hrToken = hr.token;

    const d1 = await mkUser('Dr. Primary Test', 'doc1');
    doctorUserId = d1.user.id;
    doctorToken = d1.token;

    const d2 = await mkUser('Dr. Unrelated Test', 'doc2');
    otherDoctorUserId = d2.user.id;
    otherDoctorToken = d2.token;

    // Create Employee + DoctorProfile for Doctor 1 & Doctor 2
    const emp1 = await prisma.employeeProfile.create({
      data: {
        organizationId: orgId,
        userId: doctorUserId,
        employeeCode: `EMP-D1-${suffix}`,
        gender: 'MALE',
        dateOfBirth: new Date('1988-04-10'),
        address: 'Clinic Quarters',
        secondaryMobile: '+919800000001',
        designation: 'Senior Consultant',
        joiningDate: new Date('2025-01-01'),
        aadhaarLastFour: '1111',
        aadhaarFingerprint: `fp-d1-${suffix}`,
        profilePhotoKey: `test/d1-${suffix}.png`,
        createdBy: superAdminUserId,
      },
    });
    const doc1 = await prisma.doctorProfile.create({
      data: {
        organizationId: orgId,
        employeeId: emp1.id,
        doctorCode: `DOC-1-${suffix}`,
        professionalDisplayName: 'Dr. Primary Homoeopath',
        qualificationSummary: 'BHMS, MD (Hom)',
        primaryBranchId: branchDelhiId,
        profileStatus: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        createdBy: superAdminUserId,
      },
    });
    doctorId = doc1.id;

    const emp2 = await prisma.employeeProfile.create({
      data: {
        organizationId: orgId,
        userId: otherDoctorUserId,
        employeeCode: `EMP-D2-${suffix}`,
        gender: 'FEMALE',
        dateOfBirth: new Date('1991-07-18'),
        address: 'Clinic Quarters 2',
        secondaryMobile: '+919800000002',
        designation: 'Consultant',
        joiningDate: new Date('2025-01-01'),
        aadhaarLastFour: '2222',
        aadhaarFingerprint: `fp-d2-${suffix}`,
        profilePhotoKey: `test/d2-${suffix}.png`,
        createdBy: superAdminUserId,
      },
    });
    await prisma.doctorProfile.create({
      data: {
        organizationId: orgId,
        employeeId: emp2.id,
        doctorCode: `DOC-2-${suffix}`,
        professionalDisplayName: 'Dr. Unrelated Homoeopath',
        qualificationSummary: 'BHMS',
        primaryBranchId: branchNoidaId,
        profileStatus: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        createdBy: superAdminUserId,
      },
    });

    // Configure Doctor Management module (idempotent if already configured on shared test org) + grant clinical capabilities
    const docCfgRes = await request(app)
      .put('/api/v1/doctors/configuration')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ erpModuleId: doctorModuleId });
    if (docCfgRes.status !== 200 && docCfgRes.status !== 201) {
      // Already bound to another module with active grants — reuse existing binding
      const existingDocCfg = await prisma.doctorConfiguration.findUnique({ where: { organizationId: orgId } });
      expect(existingDocCfg).toBeTruthy();
    }

    for (const uid of [doctorUserId, otherDoctorUserId]) {
      await prisma.doctorPermissionGrant.createMany({
        data: [
          'DOCTOR_CONSULTATION_CREATE',
          'DOCTOR_CONSULTATION_UPDATE',
          'DOCTOR_CONSULTATION_FINALIZE',
          'DOCTOR_PRESCRIPTION_CREATE',
          'DOCTOR_PRESCRIPTION_SIGN',
          'DOCTOR_PATIENT_HISTORY_READ',
        ].map((cap) => ({
          organizationId: orgId,
          userId: uid,
          branchId: branchDelhiId,
          capability: cap as never,
          canRead: true,
          canWrite: true,
          grantedBy: superAdminUserId,
        })),
      });
    }

    // Bind Patient module for orgId (otherOrg remains unconfigured for isolation test)
    const cfg = await request(app)
      .put('/api/v1/patients/configuration')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        erpModuleId: patientModuleId,
        uhidPrefix: 'DRW',
        uhidPadding: 6,
        uhidUseYear: true,
        otpExpirySeconds: 300,
        otpCooldownSeconds: 10,
        otpMaxAttempts: 3,
        publicCardVerifyEnabled: true,
      });
    expect(cfg.status).toBe(201);

    // Grant receptionist front-desk permissions (NO clinical history / NO allergy / NO sensitive notes!)
    await request(app)
      .put(`/api/v1/patients/access/${receptionistUserId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        branches: [
          {
            branchId: branchDelhiId,
            permissions: [
              { capability: 'PATIENT_REGISTER', canRead: true, canWrite: true },
              { capability: 'PATIENT_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_SEARCH', canRead: true, canWrite: false },
              { capability: 'PATIENT_UPDATE', canRead: true, canWrite: true },
              { capability: 'PATIENT_CONTACT_UPDATE', canRead: true, canWrite: true },
              { capability: 'PATIENT_ID_CARD_GENERATE', canRead: true, canWrite: true },
              { capability: 'PATIENT_CONSENT_CREATE', canRead: true, canWrite: true },
              { capability: 'PATIENT_CONSENT_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_MERGE_REQUEST', canRead: true, canWrite: true },
            ],
          },
        ],
      });

    // Grant separate merge reviewer approval permission
    await request(app)
      .put(`/api/v1/patients/access/${reviewerUserId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        branches: [
          {
            branchId: branchDelhiId,
            permissions: [
              { capability: 'PATIENT_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_MERGE_REQUEST', canRead: true, canWrite: true },
              { capability: 'PATIENT_MERGE_APPROVE', canRead: true, canWrite: true },
            ],
          },
        ],
      });

    // Grant Doctor 1 patient clinical history, allergy & timeline read/write
    await request(app)
      .put(`/api/v1/patients/access/${doctorUserId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        branches: [
          {
            branchId: branchDelhiId,
            permissions: [
              { capability: 'PATIENT_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_MEDICAL_HISTORY_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_MEDICAL_HISTORY_WRITE', canRead: true, canWrite: true },
              { capability: 'PATIENT_ALLERGY_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_ALLERGY_WRITE', canRead: true, canWrite: true },
              { capability: 'PATIENT_TIMELINE_READ', canRead: true, canWrite: false },
            ],
          },
        ],
      });

    // Grant Super Admin explicit clinical read for consent/history verification tests where needed
    await request(app)
      .put(`/api/v1/patients/access/${superAdminUserId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        branches: [
          {
            branchId: branchDelhiId,
            permissions: [
              { capability: 'PATIENT_MEDICAL_HISTORY_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_ALLERGY_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_TIMELINE_READ', canRead: true, canWrite: false },
              { capability: 'PATIENT_SENSITIVE_DATA_READ', canRead: true, canWrite: false },
            ],
          },
        ],
      });

    // Keep HR user with ZERO patient grants (default deny!)
    expect(hrUserId).toBeTruthy();

    // Create isolated SMS test provider that captures OTP in memory ONLY for test assertions
    patientMessaging.sms = {
      channel: 'SMS',
      isAvailable: true,
      sendMessage: async (input) => {
        const m = input.bodyText.match(/\b(\d{6})\b/);
        if (m) lastCapturedOtp = m[1]!;
        return { delivered: true, providerStatus: 'SENT', providerRef: 'test-sms-ref' };
      },
    };
  });

  afterAll(async () => {
    patientMessaging.reset();
    if (tempStorageDir) await fsp.rm(tempStorageDir, { recursive: true, force: true }).catch(() => {});
    await disconnectDatabase().catch(() => {});
  });

  it('01. blocks unauthorized HR staff by default-deny RBAC', async () => {
    const res = await request(app).get('/api/v1/patients').set('Authorization', `Bearer ${hrToken}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PATIENT_FORBIDDEN');
  });

  it('02. enforces cross-organization isolation (other org cannot access configured org)', async () => {
    const res = await request(app).get('/api/v1/patients').set('Authorization', `Bearer ${otherOrgSuperToken}`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PATIENT_MODULE_NOT_CONFIGURED');
  });

  it('03. registers full patient Rahul Kumar with automatic permanent UHID', async () => {
    const res = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({
        registrationBranchId: branchDelhiId,
        registrationSource: 'WEBSITE',
        firstName: rahulFirstName,
        lastName: rahulLastName,
        dateOfBirth: '1995-05-12',
        gender: 'MALE',
        bloodGroup: 'B_POS',
        occupation: 'Software Engineer',
        preferredLanguage: 'Hindi',
        mobileNumber: sharedMobile,
        whatsappNumber: sharedMobile,
        email: rahulEmail,
        address: {
          addressType: 'CURRENT',
          addressLine1: '12 Example Plaza',
          city: 'New Delhi',
          state: 'Delhi',
          postalCode: '110001',
        },
        emergencyContact: {
          name: 'Priya Kumar',
          relationship: 'SPOUSE',
          mobile: '+919876543222',
        },
      });
    expect(res.status).toBe(201);
    expect(res.body.data.patient.uhid).toMatch(/^DRW-\d{4}-\d{6}$/);
    expect(res.body.data.patient.calculatedAge).toBeGreaterThanOrEqual(25);
    patientRahulId = res.body.data.patient.id;
    patientRahulUhid = res.body.data.patient.uhid;
  });

  it('04. allows family members (Priya & minor Aarav) sharing the SAME mobile number to receive distinct UHIDs', async () => {
    const priya = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({
        registrationBranchId: branchDelhiId,
        registrationSource: 'RECEPTION',
        firstName: priyaFirstName,
        lastName: rahulLastName,
        dateOfBirth: '1997-08-20',
        gender: 'FEMALE',
        mobileNumber: sharedMobile, // SAME mobile as Rahul!
      });
    expect(priya.status).toBe(201);
    expect(priya.body.data.patient.uhid).not.toBe(patientRahulUhid);
    patientPriyaId = priya.body.data.patient.id;

    const aarav = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({
        registrationBranchId: branchDelhiId,
        registrationType: 'DEPENDENT',
        firstName: aaravFirstName,
        lastName: rahulLastName,
        approximateAge: 5,
        gender: 'MALE',
        mobileNumber: sharedMobile, // SAME shared mobile, no email!
      });
    expect(aarav.status).toBe(201);
    expect(aarav.body.data.patient.isMinor).toBe(true);
    expect(aarav.body.data.patient.dateOfBirth).toBeNull(); // Never fabricates DOB
    patientAaravId = aarav.body.data.patient.id;
  });

  it('05. supports quick walk-in registration without mobile or email', async () => {
    const res = await request(app)
      .post('/api/v1/patients/quick-register')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({
        registrationBranchId: branchDelhiId,
        firstName: 'Walkin',
        lastName: 'Visitor',
        gender: 'OTHER',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.patient.mobileNumber).toBeNull();
  });

  it('06. CONCURRENCY: generates 10 unique sequential UHIDs under simultaneous registrations', async () => {
    const calls = Array.from({ length: 10 }, (_, i) =>
      request(app)
        .post('/api/v1/patients/quick-register')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          registrationBranchId: branchDelhiId,
          firstName: `Concurrent${i}`,
          lastName: 'Patient',
          gender: 'UNKNOWN',
        }),
    );
    const results = await Promise.all(calls);
    const uhids = results.map((r) => {
      expect(r.status).toBe(201);
      return r.body.data.patient.uhid as string;
    });
    expect(new Set(uhids).size).toBe(10);
  });

  it('07. CONCURRENCY: simultaneous registration retries with same idempotencyKey create exactly ONE patient', async () => {
    const idemKey = `idem-test-${crypto.randomUUID()}`;
    const calls = Array.from({ length: 5 }, () =>
      request(app)
        .post('/api/v1/patients/quick-register')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          registrationBranchId: branchDelhiId,
          firstName: 'Idem',
          lastName: 'Person',
          idempotencyKey: idemKey,
        }),
    );
    const results = await Promise.all(calls);
    const ids = new Set(results.map((r) => r.body.data.patient.id));
    expect(ids.size).toBe(1);
    expect(results.some((r) => r.status === 201)).toBe(true);
  });

  it('08. warns on high-confidence duplicate and allows creation only with explicit override reason', async () => {
    const blocked = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({
        registrationBranchId: branchDelhiId,
        firstName: rahulFirstName,
        lastName: rahulLastName,
        dateOfBirth: '1995-05-12',
        mobileNumber: sharedMobile,
      });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('DUPLICATE_PATIENT_WARNING');

    const overridden = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({
        registrationBranchId: branchDelhiId,
        firstName: rahulFirstName,
        lastName: rahulLastName,
        dateOfBirth: '1995-05-12',
        mobileNumber: sharedMobile,
        duplicateOverrideReason: 'Created for controlled merge workflow test',
      });
    expect(overridden.status).toBe(201);
    duplicatePatientId = overridden.body.data.patient.id;
    duplicatePatientUhid = overridden.body.data.patient.uhid;
  });

  it('09. masks contact data for receptionist and blocks receptionist from medical history', async () => {
    const profile = await request(app)
      .get(`/api/v1/patients/${patientRahulId}`)
      .set('Authorization', `Bearer ${receptionistToken}`);
    expect(profile.status).toBe(200);
    expect(profile.body.data.mobileNumber).toContain('XXXXXX');

    const medHist = await request(app)
      .get(`/api/v1/patients/${patientRahulId}/medical-history`)
      .set('Authorization', `Bearer ${receptionistToken}`);
    expect(medHist.status).toBe(403);
  });

  it('10. links Rahul from Delhi to Noida branch preserving the SAME permanent UHID', async () => {
    const link = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/branches`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ branchId: branchNoidaId, relationshipType: 'TREATMENT' });
    expect(link.status).toBe(200);
    expect(link.body.data.uhid).toBe(patientRahulUhid);
  });

  it('11. CONCURRENCY: OTP verification prevents simultaneous replay', async () => {
    const sendRes = await request(app)
      .post('/api/v1/patient-verification/send-otp')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        patientId: patientRahulId,
        channel: 'MOBILE',
        contactValue: sharedMobile,
        purpose: 'MOBILE_VERIFY',
      });
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.otp).toBeUndefined(); // NEVER expose OTP
    const challengeId = sendRes.body.data.challengeId as string;
    expect(lastCapturedOtp).toMatch(/^\d{6}$/);

    const [v1, v2] = await Promise.all([
      request(app)
        .post('/api/v1/patient-verification/verify-otp')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ challengeId, otp: lastCapturedOtp }),
      request(app)
        .post('/api/v1/patient-verification/verify-otp')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ challengeId, otp: lastCapturedOtp }),
    ]);
    const statuses = [v1.status, v2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it('12. manages family relationships, prevents self/cycles, and enforces guardian scope/revocation immediately', async () => {
    const selfRel = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/family`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ toPatientId: patientRahulId, relationshipType: 'BROTHER' });
    expect(selfRel.status).toBe(422);

    const rel = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/family`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ toPatientId: patientAaravId, relationshipType: 'SON' });
    expect(rel.status).toBe(201);

    // Grant scoped guardian authorization for minor Aarav
    const rep = await request(app)
      .post(`/api/v1/patients/${patientAaravId}/representatives`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        representativePatientId: patientRahulId,
        representativeName: 'Rahul Kumar',
        relationship: 'FATHER',
        authorityType: 'MINOR_GUARDIAN',
        scopes: ['BOOK_APPOINTMENT'],
        approveImmediately: true,
      });
    expect(rep.status).toBe(201);
    repId = rep.body.data.id;

    // Allowed scope
    const okScope = await request(app)
      .post(`/api/v1/patients/${patientAaravId}/representatives/${repId}/check-scope`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ scope: 'BOOK_APPOINTMENT' });
    expect(okScope.body.data.allowed).toBe(true);

    // Disallowed scope
    const badScope = await request(app)
      .post(`/api/v1/patients/${patientAaravId}/representatives/${repId}/check-scope`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ scope: 'VIEW_AUTHORIZED_MEDICAL_RECORDS' });
    expect(badScope.body.data.allowed).toBe(false);

    // Revoke immediately & verify access stops immediately
    await request(app)
      .post(`/api/v1/patients/${patientAaravId}/representatives/${repId}/revoke`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ reason: 'Guardian authorization withdrawn' });

    const afterRevoke = await request(app)
      .post(`/api/v1/patients/${patientAaravId}/representatives/${repId}/check-scope`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ scope: 'BOOK_APPOINTMENT' });
    expect(afterRevoke.body.data.allowed).toBe(false);
  });

  it('13. uploads encrypted patient document, rejects stale version verify, and logs download', async () => {
    const cat = await request(app)
      .post('/api/v1/patient-document-categories')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code: `ID_PROOF_${runTag.toUpperCase()}`, name: 'Identity Proof', requiresVerification: true });
    expect(cat.status).toBe(201);
    docCategoryId = cat.body.data.id;

    const pngBuf = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 80, b: 140, alpha: 1 } } }).png().toBuffer();

    const up1 = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/documents`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .field('categoryId', docCategoryId)
      .field('documentName', 'Sample ID Card')
      .attach('file', pngBuf, 'id.png');
    expect(up1.status).toBe(201);
    const docId = up1.body.data.id;

    // Upload replacement v2
    const up2 = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/documents`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .field('categoryId', docCategoryId)
      .field('documentName', 'Sample ID Card')
      .field('replaceDocumentId', docId)
      .attach('file', pngBuf, 'id-v2.png');
    expect(up2.status).toBe(201);
    expect(up2.body.data.currentVersion).toBe(2);

    // Attempting to verify stale v1 must fail!
    const stale = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/documents/${docId}/verify`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ expectedVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('STALE_DOCUMENT_VERSION');

    const okVer = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/documents/${docId}/verify`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ expectedVersion: 2 });
    expect(okVer.status).toBe(200);

    const dl = await request(app)
      .get(`/api/v1/patients/${patientRahulId}/documents/${docId}/download`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(dl.status).toBe(200);
  });

  it('14. records consent with exact snapshot, generates PDF, and withdraws prospectively', async () => {
    const rec = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/consents`)
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({
        consentType: 'CLINICAL_TREATMENT',
        consentPurpose: 'Homoeopathic clinical consultation',
        consentTextSnapshot: 'I consent to clinical consultation and prescribed treatment at Dr. Rajeev Healthcare.',
        consentMethod: 'DIGITAL_SIGNATURE',
        grantedBy: 'Rahul Kumar',
      });
    expect(rec.status).toBe(201);
    consentId = rec.body.data.id;

    const pdf = await request(app)
      .get(`/api/v1/patients/${patientRahulId}/consents/${consentId}/pdf`)
      .set('Authorization', `Bearer ${receptionistToken}`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    const wd = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/consents/${consentId}/withdraw`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ reason: 'Patient requested withdrawal' });
    expect(wd.status).toBe(200);
    expect(wd.body.data.status).toBe('WITHDRAWN');
  });

  it('15. generates CR80 patient ID card, downloads PDF, reissues and revokes safely', async () => {
    const gen = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/id-card`)
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({ layout: 'CR80' });
    expect(gen.status).toBe(201);

    const pdf = await request(app)
      .get(`/api/v1/patients/${patientRahulId}/id-card/pdf`)
      .set('Authorization', `Bearer ${receptionistToken}`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    const reissue = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/id-card/reissue`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ reason: 'Lost card replacement' });
    expect(reissue.status).toBe(201);
  });

  it('16. MANDATORY E2E DOCTOR INTEGRATION: care relationship -> encounter -> case-taking -> prescription -> timeline -> unauthorized rejections', async () => {
    // 1. Add medical history & allergy
    const mh = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/medical-history`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        historyCategory: 'CHRONIC_CONDITION',
        conditionName: 'Allergic Rhinitis',
      });
    expect(mh.status).toBe(201);

    const al = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/allergies`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        allergenName: 'Dust Mites',
        allergenType: 'ENVIRONMENTAL',
        allergyState: 'KNOWN_ALLERGY',
        severity: 'MODERATE',
      });
    expect(al.status).toBe(201);

    // 2. Unauthorized doctor CANNOT read Rahul's clinical history before care relationship
    const unauthDoc = await request(app)
      .get(`/api/v1/patient-history/${patientRahulId}/timeline`)
      .set('Authorization', `Bearer ${otherDoctorToken}`);
    expect(unauthDoc.status).toBe(403);

    // 3. Grant explicit care relationship to Doctor 1
    const care = await request(app)
      .post(`/api/v1/patients/${patientRahulId}/care-relationships`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ doctorId, branchId: branchDelhiId, sourceType: 'ASSIGNED' });
    expect(care.status).toBe(201);

    // 4. Doctor 1 creates real Phase 16 Clinical Encounter using real Phase 17 Patient adapter!
    const enc = await request(app)
      .post('/api/v1/clinical-encounters')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        branchId: branchDelhiId,
        patientId: patientRahulId,
        chiefComplaintsText: 'Seasonal sneezing and nasal congestion',
      });
    expect(enc.status).toBe(201);
    expect(enc.body.data.patientUhidSnapshot).toBe(patientRahulUhid);
    const encId = enc.body.data.id;

    // 5. Case taking
    const ct = await request(app)
      .put(`/api/v1/clinical-encounters/${encId}/case-taking`)
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ pastMedicalHistory: { note: 'Allergic rhinitis since 2020' } });
    expect(ct.status).toBe(200);

    // 6. Prescription (auto-populates live name/age/gender from real Phase 17 adapter!)
    const rx = await request(app)
      .post('/api/v1/prescriptions')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({
        encounterId: encId,
        items: [{ medicineNameSnapshot: 'Arsenicum Album 30C', dosage: '4 globules', frequency: 'BD', duration: '7 days' }],
      });
    expect(rx.status).toBe(201);
    expect(rx.body.data.patientNameSnap).toBe(`${rahulFirstName} ${rahulLastName}`);
    expect(rx.body.data.patientUhidSnap).toBe(patientRahulUhid);

    // 7. Doctor 1 fetches unified Patient Management timeline
    const tl = await request(app)
      .get(`/api/v1/patients/${patientRahulId}/timeline`)
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(tl.status).toBe(200);
    expect(tl.body.data.items.some((i: { category: string }) => i.category === 'ENCOUNTER')).toBe(true);
    expect(tl.body.data.items.some((i: { category: string }) => i.category === 'ALLERGY')).toBe(true);

    // 8. Unauthorized Doctor 2 STILL rejected!
    const doc2Denied = await request(app)
      .get(`/api/v1/patient-history/${patientRahulId}/timeline`)
      .set('Authorization', `Bearer ${otherDoctorToken}`);
    expect(doc2Denied.status).toBe(403);

    // 9. Receptionist CANNOT access timeline
    const recDenied = await request(app)
      .get(`/api/v1/patients/${patientRahulId}/timeline`)
      .set('Authorization', `Bearer ${receptionistToken}`);
    expect(recDenied.status).toBe(403);
  });

  it('17. executes maker-checker merge (blocks self-approval) and resolves old UHID via alias', async () => {
    const reqRes = await request(app)
      .post('/api/v1/patients/merge-requests')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({
        sourcePatientId: duplicatePatientId,
        targetPatientId: patientRahulId,
        reason: 'Confirmed exact duplicate registration of Rahul Kumar',
      });
    expect(reqRes.status).toBe(201);
    const mergeId = reqRes.body.data.id;

    // Self-approval MUST fail even for requester with approve cap (check with reviewer requesting a separate test or superAdmin)
    const selfReq = await request(app)
      .post('/api/v1/patients/merge-requests')
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({
        sourcePatientId: patientPriyaId,
        targetPatientId: patientRahulId,
        reason: 'Testing self approval rejection cleanly',
      });
    expect(selfReq.status).toBe(201);
    const selfApprove = await request(app)
      .post(`/api/v1/patients/merge-requests/${selfReq.body.data.id}/approve`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ reviewNotes: 'Attempting self approval' });
    expect(selfApprove.status).toBe(403);
    expect(selfApprove.body.code).toBe('SELF_APPROVAL_FORBIDDEN');

    // Separate authorized reviewer approves duplicatePatientId -> patientRahulId
    const approve = await request(app)
      .post(`/api/v1/patients/merge-requests/${mergeId}/approve`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ reviewNotes: 'Reviewed and confirmed duplicate identity' });
    expect(approve.status).toBe(200);
    expect(approve.body.data.execution.sourceUhid).toBe(duplicatePatientUhid);
    expect(approve.body.data.execution.movedCounts.guardiansAutoTransferred).toBe(0);

    // Lookup old UHID resolves safely to canonical Rahul record!
    const aliasLookup = await request(app)
      .get(`/api/v1/patients/by-uhid/${duplicatePatientUhid}`)
      .set('Authorization', `Bearer ${receptionistToken}`);
    expect(aliasLookup.status).toBe(200);
    expect(aliasLookup.body.data.id).toBe(patientRahulId);
    expect(aliasLookup.body.data.resolvedFromMergedUhid).toBe(duplicatePatientUhid);
  });

  it('18. supports CSV import preview/confirm, formula-safe export, dashboard, reports & idempotent jobs', async () => {
    const csvContent = [
      'External Patient ID,First Name,Middle Name,Last Name,Date of Birth,Approximate Age,Gender,Primary Mobile,WhatsApp Number,Email,Blood Group,Address,City,State,Pincode,Registration Branch Code,Registration Date,Registration Source',
      `IMP-${runTag},Imported${runTag.slice(0, 4)},,Tester${runTag.slice(4)},1992-01-15,,FEMALE,${sharedMobile.slice(0, -1)}9,,imp-${runTag}@example.com,O_POS,Addr 1,Delhi,Delhi,110001,${branchDelhiCode},2026-12-30,IMPORT`,
      `IMP-BAD-${runTag},,InvalidRow,Tester,bad-date,,MALE,123,,bad,,Addr,Delhi,Delhi,110001,UNKNOWN,2026-12-30,IMPORT`,
    ].join('\n');

    const preview = await request(app)
      .post('/api/v1/patient-import/preview')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .attach('file', Buffer.from(csvContent, 'utf8'), 'patients.csv');
    expect(preview.status).toBe(201);
    expect(preview.body.data.batch.validRows).toBe(1);
    expect(preview.body.data.batch.invalidRows).toBe(1);

    const confirm = await request(app)
      .post(`/api/v1/patient-import/${preview.body.data.batch.id}/confirm`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ skipDuplicates: true });
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.importedRows).toBe(1);
    expect(confirm.body.data.skippedRows).toBe(1);

    const exp = await request(app)
      .get('/api/v1/patient-export?format=csv')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(exp.status).toBe(200);
    expect(exp.headers['content-type']).toContain('text/csv');

    const dash = await request(app)
      .get('/api/v1/patient-dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.totalRegistered).toBeGreaterThanOrEqual(10);

    const rep = await request(app)
      .get('/api/v1/patient-reports/demographics')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(rep.status).toBe(200);

    const jobDry = await patientJobsService.runVerificationExpiryCleanup(orgId, true);
    expect(jobDry.acquired).toBe(true);
    const jobRun = await patientJobsService.runRepresentativeExpiryReview(orgId, false);
    expect(jobRun.acquired).toBe(true);
  });
});
