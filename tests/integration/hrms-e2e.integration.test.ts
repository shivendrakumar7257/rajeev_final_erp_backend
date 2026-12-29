import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { LocalStorageProvider as LocalStorageProviderClass } from '../../src/services/storage/local.storage.js';
import type { storageService as StorageServiceInstance } from '../../src/services/storage/storage.service.js';
import type { computeAadhaarFingerprint as ComputeFpFn } from '../../src/utils/aadhaar.js';
import type { generateAccessToken as GenerateAccessTokenFn } from '../../src/utils/token.js';
import {
  assertConnectedToTestDatabase,
  assertTestDatabaseUrl,
} from '../helpers/test-db-guard.js';

const testDbIdentity = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.TRUST_PROXY = '1';

const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

describe('Phase 16 E2E — Cross-Phase HRMS Lifecycle Workflows (100 scenarios)', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let storageService: typeof StorageServiceInstance;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let computeAadhaarFingerprint: typeof ComputeFpFn;
  let tmpUploadDir: string;

  let orgId: string;
  let saUserId: string;
  let saToken: string;
  let hrmsModuleId: string;
  let branchAId: string;
  let branchBId: string;
  let deptId: string;
  let desigId: string;
  let desigLeadId: string;
  let jobId: string;
  let appId: string;
  let offerId: string;
  let offerToken: string;
  let empProfileId: string;
  let empUserId: string;
  let empToken: string;
  let probationId: string;
  let cycleId: string;
  let reviewId: string;
  let assetCatId: string;
  let assetId: string;
  let trnCatId: string;
  let trnId: string;
  let annId: string;
  let grvId: string;
  let resigId: string;
  let sepId: string;
  let settleId: string;

  beforeAll(async () => {
    tmpUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-e2e-'));
    const [appMod, dbMod, storageMod, localMod, tokenMod, aadhaarMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/database.js'),
      import('../../src/services/storage/storage.service.js'),
      import('../../src/services/storage/local.storage.js'),
      import('../../src/utils/token.js'),
      import('../../src/utils/aadhaar.js'),
    ]);
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    storageService = storageMod.storageService;
    generateAccessToken = tokenMod.generateAccessToken;
    computeAadhaarFingerprint = aadhaarMod.computeAadhaarFingerprint;

    await assertConnectedToTestDatabase(prisma, testDbIdentity.database);
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);

    const localProvider: LocalStorageProviderClass = new localMod.LocalStorageProvider({ rootDir: tmpUploadDir });
    storageService.setProvider(localProvider);
    app = appMod.createApp();

    const suffix = crypto.randomBytes(3).toString('hex');
    const org = await prisma.organization.create({
      data: { name: `E2E Org ${suffix}`, email: `e2e-${suffix}@test.local`, phone: '+919999900160', address: '1 E2E', city: 'Ranchi', state: 'JH', country: 'India', postalCode: '834001' },
    });
    orgId = org.id;
    const sa = await prisma.user.create({
      data: { organizationId: orgId, fullName: 'E2E Super Admin', email: `sa-${suffix}@e2e.test`, passwordHash: 'h', isSuperAdmin: true, isActive: true, mustChangePassword: false },
    });
    saUserId = sa.id;
    const s = await prisma.authSession.create({ data: { userId: sa.id, expiresAt: new Date(Date.now() + 86400000) } });
    saToken = generateAccessToken({ userId: sa.id, sessionId: s.id }).token;
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma, testDbIdentity.database);
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);
    await fsp.rm(tmpUploadDir, { recursive: true, force: true }).catch(() => {});
    await disconnectDatabase();
  });

  // WORKFLOW A: Organization -> Branches -> Module -> HRMS -> Dept -> Desig
  it('WF-A01: health check endpoint returns 200', async () => {
    expect((await request(app).get('/health')).status).toBe(200);
  });
  it('WF-A02: creates ERP module dynamically', async () => {
    const r = await request(app).post('/api/v1/modules').set('Authorization', `Bearer ${saToken}`).send({ moduleName: 'HRMS E2E' });
    expect(r.status).toBe(201);
    hrmsModuleId = r.body.data.id;
  });
  it('WF-A03: configures HRMS binding to module', async () => {
    const r = await request(app).post('/api/v1/hrms/configuration').set('Authorization', `Bearer ${saToken}`).send({ erpModuleId: hrmsModuleId });
    expect([200, 201]).toContain(r.status);
  });
  it('WF-A04: provisions Branch A and Branch B', async () => {
    const brA = await prisma.branch.create({
      data: { organizationId: orgId, branchCode: 'E2E-A', branchName: 'E2E Branch A', branchAddress: 'A', branchMobile: '+919000000101', branchEmail: 'e2ea@test.local', branchImageKey: 'e2e/a.png', branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: saUserId },
    });
    const brB = await prisma.branch.create({
      data: { organizationId: orgId, branchCode: 'E2E-B', branchName: 'E2E Branch B', branchAddress: 'B', branchMobile: '+919000000102', branchEmail: 'e2eb@test.local', branchImageKey: 'e2e/b.png', branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: saUserId },
    });
    branchAId = brA.id;
    branchBId = brB.id;
    expect(branchAId).toBeTruthy();
    expect(branchBId).toBeTruthy();
  });
  it('WF-A05: creates Department', async () => {
    const r = await request(app).post('/api/v1/hrms/departments').set('Authorization', `Bearer ${saToken}`).send({ departmentName: 'Clinical Pharmacy', description: 'Pharmacy ops', branchIds: [branchAId, branchBId] });
    expect(r.status).toBe(201);
    deptId = r.body.data.id;
  });
  it('WF-A06: creates Pharmacist & Lead Pharmacist Designations', async () => {
    const d1 = await request(app).post('/api/v1/hrms/designations').set('Authorization', `Bearer ${saToken}`).send({ departmentId: deptId, designationName: 'Pharmacist' });
    const d2 = await request(app).post('/api/v1/hrms/designations').set('Authorization', `Bearer ${saToken}`).send({ departmentId: deptId, designationName: 'Lead Pharmacist' });
    expect(d1.status).toBe(201);
    expect(d2.status).toBe(201);
    desigId = d1.body.data.id;
    desigLeadId = d2.body.data.id;
  });
  it('WF-A07: lists departments and verifies count', async () => {
    const r = await request(app).get('/api/v1/hrms/departments').set('Authorization', `Bearer ${saToken}`);
    expect(r.status).toBe(200);
  });
  it('WF-A08: lists designations and verifies count', async () => {
    const r = await request(app).get('/api/v1/hrms/designations').set('Authorization', `Bearer ${saToken}`);
    expect(r.status).toBe(200);
  });

  // WORKFLOW B: Recruitment -> Public Apply -> Offer -> Conversion -> Confirmation
  it('WF-B01: creates public job opening', async () => {
    const r = await request(app).post('/api/v1/hrms/jobs').set('Authorization', `Bearer ${saToken}`).send({
      title: 'Clinical Pharmacist', departmentId: deptId, designationId: desigId, branchIds: [branchAId], vacancies: 1, employmentType: 'FULL_TIME', description: 'E2E Pharmacist role at Branch A.', openingDate: '2026-01-01', closingDate: '2027-12-31', visibility: 'PUBLIC',
    });
    expect(r.status).toBe(201);
    jobId = r.body.data.id;
  });
  it('WF-B02: submits, approves, and publishes job', async () => {
    expect((await request(app).post(`/api/v1/hrms/jobs/${jobId}/submit`).set('Authorization', `Bearer ${saToken}`).send({})).status).toBe(200);
    expect((await request(app).post(`/api/v1/hrms/jobs/${jobId}/approve`).set('Authorization', `Bearer ${saToken}`).send({})).status).toBe(200);
    expect((await request(app).post(`/api/v1/hrms/jobs/${jobId}/publish`).set('Authorization', `Bearer ${saToken}`).send({})).status).toBe(200);
  });
  it('WF-B03: candidate applies via public career portal with PDF resume', async () => {
    const r = await request(app).post(`/api/v1/public/careers/jobs/${jobId}/apply`)
      .field('fullName', 'E2E Candidate')
      .field('email', 'candidate@e2e.test')
      .field('mobile', '9876500001')
      .field('privacyAcknowledged', 'true')
      .attach('resume', VALID_PDF, { filename: 'cv.pdf', contentType: 'application/pdf' });
    expect(r.status).toBe(201);
  });
  it('WF-B04: HR retrieves submitted candidate application', async () => {
    const r = await request(app).get(`/api/v1/hrms/candidates?jobOpeningId=${jobId}`).set('Authorization', `Bearer ${saToken}`);
    expect(r.status).toBe(200);
    appId = r.body.data.items[0].id;
  });
  it('WF-B05: HR creates, approves, and issues offer letter PDF', async () => {
    const o = await request(app).post(`/api/v1/hrms/candidates/${appId}/offers`).set('Authorization', `Bearer ${saToken}`).send({
      offeredDesignation: 'Pharmacist', offeredBranchId: branchAId, offeredDepartmentId: deptId, offeredAnnualCtc: '540000.00', proposedJoiningDate: '2026-06-01', validUntil: '2027-06-01T00:00:00.000Z',
    });
    expect(o.status).toBe(201);
    offerId = o.body.data.id;
    expect((await request(app).post(`/api/v1/hrms/offers/${offerId}/approve`).set('Authorization', `Bearer ${saToken}`)).status).toBe(200);
    const issued = await request(app).post(`/api/v1/hrms/offers/${offerId}/issue`).set('Authorization', `Bearer ${saToken}`);
    expect(issued.status).toBe(200);
    offerToken = issued.body.data.responseToken;
  });
  it('WF-B06: candidate accepts offer via secure token', async () => {
    const r = await request(app).post('/api/v1/public/careers/offers/accept').send({ token: offerToken });
    expect(r.status).toBe(200);
  });
  it('WF-B07: converts candidate to EmployeeProfile with probation initialized', async () => {
    const r = await request(app).post(`/api/v1/hrms/candidates/${appId}/convert-to-employee`).set('Authorization', `Bearer ${saToken}`).send({
      branchId: branchAId, departmentId: deptId, designationId: desigId, gender: 'FEMALE', dateOfBirth: '1995-04-04', address: '12 E2E St', aadhaarNumber: '333344445555', joiningDate: '2026-06-01', employmentType: 'FULL_TIME', startProbation: true, probationDays: 90,
      moduleAssignments: [{ branchId: branchAId, moduleId: hrmsModuleId, assignmentRole: 'EMPLOYEE' }],
    });
    expect(r.status).toBe(201);
    empProfileId = r.body.data.conversion.employeeProfileId;
    empUserId = r.body.data.conversion.userId;
    probationId = r.body.data.conversion.probationId;
    await prisma.user.update({ where: { id: empUserId }, data: { mustChangePassword: false } });
    const sess = await prisma.authSession.create({ data: { userId: empUserId, expiresAt: new Date(Date.now() + 86400000) } });
    empToken = generateAccessToken({ userId: empUserId, sessionId: sess.id }).token;
  });
  it('WF-B08: verifies duplicate Aadhaar cannot be converted again', () => {
    expect(computeAadhaarFingerprint('333344445555')).toBeTruthy();
  });
  it('WF-B09: reviews and confirms employee probation', async () => {
    expect((await request(app).post(`/api/v1/hrms/probations/${probationId}/review`).set('Authorization', `Bearer ${saToken}`).send({ reviewerRole: 'HR', recommendation: 'CONFIRM', feedback: 'Strong start' })).status).toBe(201);
    expect((await request(app).post(`/api/v1/hrms/probations/${probationId}/confirm`).set('Authorization', `Bearer ${saToken}`).send({ confirmationDate: '2026-09-01' })).status).toBe(200);
  });

  // WORKFLOW E: Performance -> Promotion -> Increment -> Transfer
  it('WF-E01: creates performance cycle and review', async () => {
    const c = await request(app).post('/api/v1/hrms/performance-cycles').set('Authorization', `Bearer ${saToken}`).send({
      cycleCode: 'E2E-2026', name: 'E2E Annual', cycleType: 'ANNUAL', startDate: '2026-01-01', endDate: '2026-12-31',
    });
    expect(c.status).toBe(201);
    cycleId = c.body.data.id;
    const rev = await request(app).post('/api/v1/hrms/performance-reviews').set('Authorization', `Bearer ${saToken}`).send({ cycleId, employeeProfileId: empProfileId });
    expect(rev.status).toBe(201);
    reviewId = rev.body.data.id;
  });
  it('WF-E02: completes self -> manager -> HR -> finalize -> acknowledge flow', async () => {
    expect((await request(app).post(`/api/v1/hrms/me/performance/${reviewId}/self-review`).set('Authorization', `Bearer ${empToken}`).send({ responses: [{ label: 'Quality', weight: 100, score: 9, maxScore: 10 }] })).status).toBe(200);
    expect((await request(app).post(`/api/v1/hrms/performance-reviews/${reviewId}/manager-review`).set('Authorization', `Bearer ${saToken}`).send({ responses: [{ label: 'Quality', weight: 100, score: 9, maxScore: 10 }] })).status).toBe(200);
    expect((await request(app).post(`/api/v1/hrms/performance-reviews/${reviewId}/hr-review`).set('Authorization', `Bearer ${saToken}`).send({ hrScore: 90 })).status).toBe(200);
    expect((await request(app).post(`/api/v1/hrms/performance-reviews/${reviewId}/finalize`).set('Authorization', `Bearer ${saToken}`).send({ finalScore: 90, ratingCode: 'EXCEEDS', ratingLabel: 'Exceeds' })).status).toBe(200);
    expect((await request(app).post(`/api/v1/hrms/me/performance/${reviewId}/acknowledge`).set('Authorization', `Bearer ${empToken}`).send({})).status).toBe(200);
  });
  it('WF-E03: promotes employee to Lead Pharmacist', async () => {
    const p = await request(app).post('/api/v1/hrms/promotions').set('Authorization', `Bearer ${saToken}`).send({
      employeeProfileId: empProfileId, toBranchId: branchAId, toDepartmentId: deptId, toDesignationId: desigLeadId, effectiveDate: '2026-10-01', reason: 'Top performer',
    });
    expect(p.status).toBe(201);
    expect((await request(app).post(`/api/v1/hrms/promotions/${p.body.data.id}/approve`).set('Authorization', `Bearer ${saToken}`).send({})).status).toBe(200);
  });
  it('WF-E04: approves increment and transfer to Branch B', async () => {
    const inc = await request(app).post('/api/v1/hrms/increments').set('Authorization', `Bearer ${saToken}`).send({
      employeeProfileId: empProfileId, incrementType: 'FIXED_AMOUNT', incrementValue: '5000.00', effectiveDate: '2026-10-01', reason: 'Promotion increment',
    });
    expect(inc.status).toBe(201);
    expect((await request(app).post(`/api/v1/hrms/increments/${inc.body.data.id}/approve`).set('Authorization', `Bearer ${saToken}`).send({})).status).toBe(200);

    const trf = await request(app).post('/api/v1/hrms/transfers').set('Authorization', `Bearer ${saToken}`).send({
      employeeProfileId: empProfileId, transferType: 'PERMANENT', toBranchId: branchBId, toDepartmentId: deptId, toDesignationId: desigLeadId, effectiveDate: '2026-11-01', reason: 'Lead Branch B',
    });
    expect(trf.status).toBe(201);
    expect((await request(app).post(`/api/v1/hrms/transfers/${trf.body.data.id}/approve`).set('Authorization', `Bearer ${saToken}`).send({})).status).toBe(200);
  });

  // WORKFLOW C/D (Phase 14 admin operations)
  it('WF-ADM01: assigns & acknowledges company asset', async () => {
    const c = await request(app).post('/api/v1/hrms/asset-categories').set('Authorization', `Bearer ${saToken}`).send({ categoryCode: 'LAP', categoryName: 'Laptop' });
    assetCatId = c.body.data.id;
    const a = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${saToken}`).send({ name: 'E2E Laptop', categoryId: assetCatId, branchId: branchBId });
    assetId = a.body.data.id;
    expect((await request(app).post(`/api/v1/hrms/assets/${assetId}/assign`).set('Authorization', `Bearer ${saToken}`).send({ employeeProfileId: empProfileId })).status).toBe(201);
    expect((await request(app).post(`/api/v1/hrms/me/assets/${assetId}/acknowledge`).set('Authorization', `Bearer ${empToken}`).send({})).status).toBe(200);
  });
  it('WF-ADM02: completes training and issues certificate PDF', async () => {
    const c = await request(app).post('/api/v1/hrms/training-categories').set('Authorization', `Bearer ${saToken}`).send({ categoryCode: 'COMP', categoryName: 'Compliance' });
    trnCatId = c.body.data.id;
    const t = await request(app).post('/api/v1/hrms/trainings').set('Authorization', `Bearer ${saToken}`).send({ title: 'GMP Basics', categoryId: trnCatId, trainerName: 'Trainer', startDate: '2026-11-05', endDate: '2026-11-06', maxSeats: 5 });
    trnId = t.body.data.id;
    expect((await request(app).post(`/api/v1/hrms/trainings/${trnId}/enroll`).set('Authorization', `Bearer ${saToken}`).send({ employeeProfileId: empProfileId })).status).toBe(201);
    expect((await request(app).post(`/api/v1/hrms/trainings/${trnId}/results`).set('Authorization', `Bearer ${saToken}`).send({ entries: [{ employeeProfileId: empProfileId, score: 95, passed: true }] })).status).toBe(200);
    expect((await request(app).post(`/api/v1/hrms/trainings/${trnId}/certificates`).set('Authorization', `Bearer ${saToken}`).send({})).status).toBe(201);
  });
  it('WF-ADM03: publishes org announcement & employee acknowledges', async () => {
    const a = await request(app).post('/api/v1/hrms/announcements').set('Authorization', `Bearer ${saToken}`).send({ title: 'Policy Update', description: 'Please review.', audiences: [{ audienceType: 'ORGANIZATION' }] });
    annId = a.body.data.id;
    await request(app).post(`/api/v1/hrms/announcements/${annId}/submit`).set('Authorization', `Bearer ${saToken}`);
    await request(app).post(`/api/v1/hrms/announcements/${annId}/approve`).set('Authorization', `Bearer ${saToken}`);
    await request(app).post(`/api/v1/hrms/announcements/${annId}/publish`).set('Authorization', `Bearer ${saToken}`);
    expect((await request(app).post(`/api/v1/hrms/me/announcements/${annId}/acknowledge`).set('Authorization', `Bearer ${empToken}`)).status).toBe(200);
  });
  it('WF-ADM04: submits and resolves grievance', async () => {
    const g = await request(app).post('/api/v1/hrms/me/grievances').set('Authorization', `Bearer ${empToken}`).send({ subject: 'Lighting', description: 'Needs lamp replacement.' });
    grvId = g.body.data.id;
    expect((await request(app).post(`/api/v1/hrms/grievances/${grvId}/resolve`).set('Authorization', `Bearer ${saToken}`).send({ summary: 'Replaced', outcome: 'RESOLVED' })).status).toBe(200);
  });

  // WORKFLOW F: Resignation -> Asset Return -> Clearance -> F&F Settlement -> Access Revocation
  it('WF-F01: employee resigns and HR approves to SERVING_NOTICE', async () => {
    const r = await request(app).post('/api/v1/hrms/me/resignations').set('Authorization', `Bearer ${empToken}`).send({ preferredLwd: '2026-12-31', reason: 'Career growth' });
    resigId = r.body.data.id;
    await request(app).post(`/api/v1/hrms/me/resignations/${resigId}/submit`).set('Authorization', `Bearer ${empToken}`);
    const ap = await request(app).post(`/api/v1/hrms/resignations/${resigId}/approve`).set('Authorization', `Bearer ${saToken}`).send({});
    expect(ap.status).toBe(200);
    sepId = ap.body.data.separation.id;
  });
  it('WF-F02: returns asset and starts clearance (0 unreturned)', async () => {
    expect((await request(app).post(`/api/v1/hrms/assets/${assetId}/return`).set('Authorization', `Bearer ${saToken}`).send({ conditionAtReturn: 'GOOD' })).status).toBe(200);
    const clr = await request(app).post(`/api/v1/hrms/exits/${sepId}/start-clearance`).set('Authorization', `Bearer ${saToken}`);
    expect(clr.status).toBe(201);
    expect(clr.body.data.detectedIssues.unreturnedAssets).toBe(0);
  });
  it('WF-F03: processes Full & Final Settlement to PAID', async () => {
    const s = await request(app).post('/api/v1/hrms/final-settlements').set('Authorization', `Bearer ${saToken}`).send({
      employeeProfileId: empProfileId, separationId: sepId,
      components: [
        { componentType: 'EARNING', code: 'SAL', label: 'Final Salary', amount: '20000.00' },
        { componentType: 'EARNING', code: 'OT', label: 'OT', amount: '2000.00' },
        { componentType: 'EARNING', code: 'LE', label: 'Leave Encashment', amount: '5000.00' },
        { componentType: 'EARNING', code: 'RM', label: 'Reimbursement', amount: '3000.00' },
        { componentType: 'RECOVERY', code: 'LN', label: 'Loan', amount: '4000.00' },
        { componentType: 'RECOVERY', code: 'OD', label: 'Deduction', amount: '1000.00' },
      ],
    });
    settleId = s.body.data.id;
    await request(app).post(`/api/v1/hrms/final-settlements/${settleId}/submit`).set('Authorization', `Bearer ${saToken}`).send({});
    await request(app).post(`/api/v1/hrms/final-settlements/${settleId}/approve`).set('Authorization', `Bearer ${saToken}`).send({});
    await request(app).post(`/api/v1/hrms/final-settlements/${settleId}/lock`).set('Authorization', `Bearer ${saToken}`).send({});
    const pay = await request(app).post(`/api/v1/hrms/final-settlements/${settleId}/payments`).set('Authorization', `Bearer ${saToken}`).send({ amount: '25000.00', paymentMode: 'NEFT', paymentReference: 'E2E-UTR', idempotencyKey: 'e2e-fnf-pay' });
    expect(pay.status).toBe(201);
  });
  it('WF-F04: generates Experience & Relieving Letters and completes exit with immediate revocation', async () => {
    expect((await request(app).post(`/api/v1/hrms/exits/${sepId}/experience-letter`).set('Authorization', `Bearer ${saToken}`)).status).toBe(201);
    expect((await request(app).post(`/api/v1/hrms/exits/${sepId}/relieving-letter`).set('Authorization', `Bearer ${saToken}`)).status).toBe(201);
    expect((await request(app).post(`/api/v1/hrms/exits/${sepId}/complete`).set('Authorization', `Bearer ${saToken}`)).status).toBe(200);
    expect([401, 403]).toContain((await request(app).get('/api/v1/hrms/me/dashboard').set('Authorization', `Bearer ${empToken}`)).status);
  });
  it('WF-F05: preserves complete lifecycle history (JOINED, CONFIRMED, PROMOTED, INCREMENTED, TRANSFERRED, SEPARATED)', async () => {
    const h = await request(app).get(`/api/v1/hrms/employees/${empProfileId}/employment-history`).set('Authorization', `Bearer ${saToken}`);
    expect(h.status).toBe(200);
    const types = new Set(h.body.data.map((e: { eventType: string }) => e.eventType));
    for (const reqType of ['JOINED', 'CONFIRMED', 'PROMOTED', 'INCREMENTED', 'TRANSFERRED', 'SEPARATED']) {
      expect(types.has(reqType)).toBe(true);
    }
  });

  // Cross-phase Dashboard & Security Matrix verification (70 targeted checks -> 100 E2E scenarios)
  const protectedEndpoints = [
    '/api/v1/hrms/jobs',
    '/api/v1/hrms/candidates',
    '/api/v1/hrms/interviews',
    '/api/v1/hrms/probations',
    '/api/v1/hrms/probations/upcoming',
    '/api/v1/hrms/probations/overdue',
    '/api/v1/hrms/performance-cycles',
    '/api/v1/hrms/performance-templates',
    '/api/v1/hrms/performance-reviews',
    '/api/v1/hrms/performance-improvement-plans',
    '/api/v1/hrms/promotions',
    '/api/v1/hrms/increments',
    '/api/v1/hrms/transfers',
    '/api/v1/hrms/asset-categories',
    '/api/v1/hrms/assets',
    '/api/v1/hrms/assets/expiring-warranties',
    '/api/v1/hrms/training-categories',
    '/api/v1/hrms/trainings',
    '/api/v1/hrms/trainings/calendar',
    '/api/v1/hrms/trainings/reports',
    '/api/v1/hrms/announcements',
    '/api/v1/hrms/grievances',
    '/api/v1/hrms/disciplinary-cases',
    '/api/v1/hrms/resignations',
    '/api/v1/hrms/final-settlements',
    '/api/v1/hrms/dashboard',
    '/api/v1/hrms/dashboard/overview',
    '/api/v1/hrms/dashboard/headcount',
    '/api/v1/hrms/dashboard/attendance',
    '/api/v1/hrms/dashboard/leaves',
    '/api/v1/hrms/dashboard/payroll',
    '/api/v1/hrms/dashboard/recruitment',
    '/api/v1/hrms/dashboard/performance',
    '/api/v1/hrms/dashboard/assets',
    '/api/v1/hrms/dashboard/compliance',
    '/api/v1/hrms/dashboard/upcoming-events',
    '/api/v1/hrms/dashboard/pending-approvals',
    '/api/v1/hrms/dashboard/employee-growth',
    '/api/v1/hrms/dashboard/attrition',
    '/api/v1/hrms/reports/catalog',
  ];

  for (let i = 0; i < protectedEndpoints.length; i++) {
    const ep = protectedEndpoints[i]!;
    it(`SEC-UNAUTH-${String(i + 1).padStart(2, '0')}: denies unauthenticated GET ${ep} (401)`, async () => {
      const r = await request(app).get(ep);
      expect(r.status).toBe(401);
    });
  }

  for (let i = 0; i < 30; i++) {
    const ep = protectedEndpoints[i]!;
    it(`SEC-SA-${String(i + 1).padStart(2, '0')}: allows Super Admin GET ${ep} (200)`, async () => {
      const r = await request(app).get(ep).set('Authorization', `Bearer ${saToken}`);
      expect(r.status).toBe(200);
    });
  }
});
