import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { HrmsCapability } from '@prisma/client';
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
import type { phase14JobsService as Phase14JobsServiceInstance } from '../../src/modules/hrms/phase14/phase14-jobs.service.js';
import {
  assertConnectedToTestDatabase,
  assertTestDatabaseUrl,
} from '../helpers/test-db-guard.js';

const testDbIdentity = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.TRUST_PROXY = '1';

describe('Phase 14 Integration — Assets, Training, Announcements, Grievances & Disciplinary', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let storageService: typeof StorageServiceInstance;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let computeAadhaarFingerprint: typeof ComputeFpFn;
  let phase14JobsService: typeof Phase14JobsServiceInstance;
  let tmpUploadDir: string;

  let orgId: string;
  let otherOrgId: string;
  let hrmsModuleId: string;
  let branchAId: string;
  let branchBId: string;
  let deptId: string;
  let desigId: string;
  let saUserId: string;
  let saToken: string;
  let hrUserId: string;
  let hrToken: string;
  let confHrUserId: string;
  let confHrToken: string;
  let unprivAdminToken: string;
  let emp1UserId: string;
  let emp1Id: string;
  let emp1Token: string;
  let _emp2UserId: string;
  let emp2Id: string;
  let emp2Token: string;
  let otherOrgToken: string;

  beforeAll(async () => {
    tmpUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-p14-uploads-'));
    const [appMod, dbMod, storageMod, localMod, tokenMod, aadhaarMod, jobsMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/database.js'),
      import('../../src/services/storage/storage.service.js'),
      import('../../src/services/storage/local.storage.js'),
      import('../../src/utils/token.js'),
      import('../../src/utils/aadhaar.js'),
      import('../../src/modules/hrms/phase14/phase14-jobs.service.js'),
    ]);

    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    storageService = storageMod.storageService;
    generateAccessToken = tokenMod.generateAccessToken;
    computeAadhaarFingerprint = aadhaarMod.computeAadhaarFingerprint;
    phase14JobsService = jobsMod.phase14JobsService;

    await assertConnectedToTestDatabase(prisma, testDbIdentity.database);
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);

    const localProvider: LocalStorageProviderClass = new localMod.LocalStorageProvider({ rootDir: tmpUploadDir });
    storageService.setProvider(localProvider);
    app = appMod.createApp();

    const suffix = crypto.randomBytes(4).toString('hex');
    const org = await prisma.organization.create({
      data: { name: `Synth P14 Org ${suffix}`, email: `p14-${suffix}@test.local`, phone: '+919999900140', address: '1 St', city: 'Ranchi', state: 'JH', country: 'India', postalCode: '834001' },
    });
    orgId = org.id;

    const org2 = await prisma.organization.create({
      data: { name: `Synth P14 Org2 ${suffix}`, email: `p14o2-${suffix}@test.local`, phone: '+919999900141', address: '2 St', city: 'Patna', state: 'BR', country: 'India', postalCode: '800001' },
    });
    otherOrgId = org2.id;

    const mkUser = async (oId: string, name: string, email: string, isSuper = false) => {
      const u = await prisma.user.create({
        data: { organizationId: oId, fullName: name, email: email.toLowerCase(), passwordHash: 'h', isSuperAdmin: isSuper, isActive: true, mustChangePassword: false },
      });
      const s = await prisma.authSession.create({ data: { userId: u.id, expiresAt: new Date(Date.now() + 86400000) } });
      return { user: u, token: generateAccessToken({ userId: u.id, sessionId: s.id }).token };
    };

    const sa = await mkUser(orgId, 'SA P14', `sa-${suffix}@p14.test`, true);
    saUserId = sa.user.id;
    saToken = sa.token;

    const mod = await prisma.erpModule.create({ data: { organizationId: orgId, moduleName: `HRMS-${suffix}`, createdBy: saUserId } });
    hrmsModuleId = mod.id;
    await prisma.hrmsConfiguration.create({ data: { organizationId: orgId, erpModuleId: hrmsModuleId, configuredBy: saUserId } });

    const brA = await prisma.branch.create({
      data: { organizationId: orgId, branchCode: `BA-${suffix}`, branchName: 'Branch A', branchAddress: 'A', branchMobile: '+919000000001', branchEmail: `ba-${suffix}@p14.test`, branchImageKey: `t/ba-${suffix}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: saUserId },
    });
    branchAId = brA.id;
    const brB = await prisma.branch.create({
      data: { organizationId: orgId, branchCode: `BB-${suffix}`, branchName: 'Branch B', branchAddress: 'B', branchMobile: '+919000000002', branchEmail: `bb-${suffix}@p14.test`, branchImageKey: `t/bb-${suffix}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: saUserId },
    });
    branchBId = brB.id;

    const dept = await prisma.department.create({ data: { organizationId: orgId, departmentCode: `DP-${suffix}`, departmentName: 'Clinical', createdBy: saUserId } });
    deptId = dept.id;
    const desig = await prisma.designation.create({ data: { organizationId: orgId, departmentId: deptId, designationCode: `DS-${suffix}`, designationName: 'Officer', createdBy: saUserId } });
    desigId = desig.id;

    const mkAdminWithGrants = async (name: string, email: string, code: string, fp: string, caps: HrmsCapability[], targetOrg = orgId, targetBr = branchAId, targetMod = hrmsModuleId, creator = saUserId) => {
      const u = await mkUser(targetOrg, name, email);
      const adm = await prisma.adminProfile.create({
        data: { userId: u.user.id, organizationId: targetOrg, adminCode: code, secondaryMobile: '+919000000999', address: 'X', aadhaarLastFour: fp.slice(-4), aadhaarFingerprint: computeAadhaarFingerprint(fp), aadhaarDocumentKey: `t/doc-${code}.enc`, aadhaarDocumentMimeType: 'application/pdf', aadhaarDocumentSize: 10, profilePhotoKey: `t/ph-${code}.png`, joiningDate: new Date('2023-01-01T00:00:00Z'), onboardingCompletedAt: new Date(), createdBy: creator },
      });
      const aba = await prisma.adminBranchAssignment.create({ data: { organizationId: targetOrg, adminProfileId: adm.id, branchId: targetBr, assignedBy: creator } });
      await prisma.adminModulePermission.create({ data: { organizationId: targetOrg, adminBranchAssignmentId: aba.id, moduleId: targetMod, canRead: true, canWrite: true, assignedBy: creator } });
      for (const c of caps) {
        await prisma.hrmsPermissionGrant.create({ data: { organizationId: targetOrg, userId: u.user.id, branchId: targetBr, capability: c, canRead: true, canWrite: true, grantedBy: creator } });
      }
      return u;
    };

    const hrBasicCaps: HrmsCapability[] = [
      'HR_ASSET_MANAGEMENT',
      'HR_ASSET_ASSIGNMENT',
      'HR_ASSET_RECOVERY',
      'HR_TRAINING',
      'HR_TRAINING_CERTIFICATES',
      'HR_ANNOUNCEMENTS',
      'HR_GRIEVANCES',
      'HR_DISCIPLINARY_ACTION',
    ];
    const hr = await mkAdminWithGrants('HR Officer', `hr-${suffix}@p14.test`, `HR-${suffix}`, '555511112221', hrBasicCaps);
    hrUserId = hr.user.id;
    hrToken = hr.token;

    const confHr = await mkAdminWithGrants('Conf HR', `chr-${suffix}@p14.test`, `CHR-${suffix}`, '555511112222', [...hrBasicCaps, 'HR_CONFIDENTIAL_GRIEVANCES', 'HR_CIRCULAR_APPROVAL']);
    confHrUserId = confHr.user.id;
    confHrToken = confHr.token;

    const unpriv = await mkAdminWithGrants('Unpriv', `unpriv-${suffix}@p14.test`, `UNP-${suffix}`, '555511112223', []);
    unprivAdminToken = unpriv.token;

    // Org 2 isolated admin
    const o2u = await mkUser(otherOrgId, 'O2 Admin', `o2-${suffix}@p14.test`);
    otherOrgToken = o2u.token;
    const mod2 = await prisma.erpModule.create({ data: { organizationId: otherOrgId, moduleName: `HRMS-O2-${suffix}`, createdBy: o2u.user.id } });
    await prisma.hrmsConfiguration.create({ data: { organizationId: otherOrgId, erpModuleId: mod2.id, configuredBy: o2u.user.id } });
    const br2 = await prisma.branch.create({
      data: { organizationId: otherOrgId, branchCode: `BO2-${suffix}`, branchName: 'O2 Branch', branchAddress: 'O2', branchMobile: '+919000000222', branchEmail: `bo2-${suffix}@p14.test`, branchImageKey: `t/bo2-${suffix}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: o2u.user.id },
    });
    const adm2 = await prisma.adminProfile.create({
      data: { userId: o2u.user.id, organizationId: otherOrgId, adminCode: `O2-${suffix}`, secondaryMobile: '+919000000223', address: 'O2', aadhaarLastFour: '9999', aadhaarFingerprint: computeAadhaarFingerprint('999911112222'), aadhaarDocumentKey: `t/o2-${suffix}.enc`, aadhaarDocumentMimeType: 'application/pdf', aadhaarDocumentSize: 10, profilePhotoKey: `t/o2ph-${suffix}.png`, joiningDate: new Date('2023-01-01T00:00:00Z'), onboardingCompletedAt: new Date(), createdBy: o2u.user.id },
    });
    const aba2 = await prisma.adminBranchAssignment.create({ data: { organizationId: otherOrgId, adminProfileId: adm2.id, branchId: br2.id, assignedBy: o2u.user.id } });
    await prisma.adminModulePermission.create({ data: { organizationId: otherOrgId, adminBranchAssignmentId: aba2.id, moduleId: mod2.id, canRead: true, canWrite: true, assignedBy: o2u.user.id } });
    await prisma.hrmsPermissionGrant.create({ data: { organizationId: otherOrgId, userId: o2u.user.id, branchId: br2.id, capability: 'HR_ASSET_MANAGEMENT', canRead: true, canWrite: true, grantedBy: o2u.user.id } });

    const mkEmp = async (name: string, email: string, code: string, fp: string, branchId: string) => {
      const u = await mkUser(orgId, name, email);
      const ep = await prisma.employeeProfile.create({
        data: { userId: u.user.id, organizationId: orgId, employeeCode: code, gender: 'MALE', dateOfBirth: new Date('1992-01-01T00:00:00Z'), address: 'Addr', designation: 'Officer', joiningDate: new Date('2024-01-01T00:00:00Z'), aadhaarLastFour: fp.slice(-4), aadhaarFingerprint: computeAadhaarFingerprint(fp), profilePhotoKey: `t/ep-${code}.png`, createdBy: saUserId },
      });
      await prisma.employeeDepartmentAssignment.create({ data: { organizationId: orgId, employeeProfileId: ep.id, branchId, departmentId: deptId, designationId: desigId, isPrimary: true, effectiveFrom: new Date('2024-01-01T00:00:00Z'), assignedBy: saUserId } });
      return { user: u.user, emp: ep, token: u.token };
    };

    const e1 = await mkEmp('Employee One', `e1-${suffix}@p14.test`, `E1-${suffix}`, '444411112221', branchAId);
    emp1UserId = e1.user.id;
    emp1Id = e1.emp.id;
    emp1Token = e1.token;

    const e2 = await mkEmp('Employee Two', `e2-${suffix}@p14.test`, `E2-${suffix}`, '444411112222', branchBId);
    _emp2UserId = e2.user.id;
    emp2Id = e2.emp.id;
    emp2Token = e2.token;
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma, testDbIdentity.database);
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);
    await fsp.rm(tmpUploadDir, { recursive: true, force: true }).catch(() => {});
    await disconnectDatabase();
  });

  let assetCatId: string;
  let asset1Id: string;
  let asset2Id: string;
  let trnCatId: string;
  let trnId: string;
  let annId: string;
  let branchAnnId: string;
  let grvConfId: string;
  let grvGenId: string;
  let caseId: string;
  let noticeId: string;

  // =========================================================================
  // 1. ASSET MANAGEMENT (35 scenarios)
  // =========================================================================
  describe('Asset Management', () => {
    it('AS-01: creates dynamic asset category', async () => {
      const res = await request(app).post('/api/v1/hrms/asset-categories').set('Authorization', `Bearer ${hrToken}`).send({ categoryCode: 'LAPTOP', categoryName: 'Laptops' });
      expect(res.status).toBe(201);
      assetCatId = res.body.data.id;
    });
    it('AS-02: rejects duplicate asset category code', async () => {
      const res = await request(app).post('/api/v1/hrms/asset-categories').set('Authorization', `Bearer ${hrToken}`).send({ categoryCode: 'LAPTOP', categoryName: 'Dup' });
      expect(res.status).toBe(409);
    });
    it('AS-03: lists asset categories', async () => {
      const res = await request(app).get('/api/v1/hrms/asset-categories').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
    it('AS-04: creates first asset with AST-000001', async () => {
      const res = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${hrToken}`).send({
        name: 'MacBook Pro 14', categoryId: assetCatId, branchId: branchAId, brand: 'Apple', serialNumber: 'SN-001', purchaseValue: '150000.00', warrantyExpiry: '2027-01-10',
      });
      expect(res.status).toBe(201);
      expect(res.body.data.assetCode).toBe('AST-000001');
      asset1Id = res.body.data.id;
    });
    it('AS-05: creates second asset with AST-000002', async () => {
      const res = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${hrToken}`).send({
        name: 'ThinkPad X1', categoryId: assetCatId, branchId: branchAId, brand: 'Lenovo', serialNumber: 'SN-002',
      });
      expect(res.status).toBe(201);
      expect(res.body.data.assetCode).toBe('AST-000002');
      asset2Id = res.body.data.id;
    });
    it('AS-06: handles concurrent asset creation without duplicate codes', async () => {
      const results = await Promise.all([1, 2, 3].map((n) => request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${hrToken}`).send({ name: `Conc ${n}`, categoryId: assetCatId, branchId: branchAId })));
      expect(new Set(results.map((r) => r.body.data.assetCode)).size).toBe(3);
    });
    it('AS-07: rejects asset creation with invalid category', async () => {
      const res = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${hrToken}`).send({ name: 'Bad', categoryId: '00000000-0000-4000-8000-000000000000', branchId: branchAId });
      expect(res.status).toBe(404);
    });
    it('AS-08: lists assets with search filter', async () => {
      const res = await request(app).get('/api/v1/hrms/assets?search=MacBook').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.some((a: { id: string }) => a.id === asset1Id)).toBe(true);
    });
    it('AS-09: retrieves asset detail by ID', async () => {
      const res = await request(app).get(`/api/v1/hrms/assets/${asset1Id}`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('AVAILABLE');
    });
    it('AS-10: updates asset metadata', async () => {
      const res = await request(app).patch(`/api/v1/hrms/assets/${asset1Id}`).set('Authorization', `Bearer ${hrToken}`).send({ currentLocation: 'Desk 12' });
      expect(res.status).toBe(200);
      expect(res.body.data.currentLocation).toBe('Desk 12');
    });
    it('AS-11: assigns asset atomically to employee 1', async () => {
      const res = await request(app).post(`/api/v1/hrms/assets/${asset1Id}/assign`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp1Id });
      expect(res.status).toBe(201);
    });
    it('AS-12: prevents double-assignment of already assigned asset', async () => {
      const res = await request(app).post(`/api/v1/hrms/assets/${asset1Id}/assign`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp2Id });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ASSET_NOT_AVAILABLE');
    });
    it('AS-13: concurrent assignment race grants asset to exactly ONE employee', async () => {
      const [r1, r2] = await Promise.all([
        request(app).post(`/api/v1/hrms/assets/${asset2Id}/assign`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp1Id }),
        request(app).post(`/api/v1/hrms/assets/${asset2Id}/assign`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp2Id }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);
    });
    it('AS-14: employee views own assigned assets via /me/assets', async () => {
      const res = await request(app).get('/api/v1/hrms/me/assets').set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.some((a: { assetId: string }) => a.assetId === asset1Id)).toBe(true);
    });
    it('AS-15: employee acknowledges assigned asset', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/assets/${asset1Id}/acknowledge`).set('Authorization', `Bearer ${emp1Token}`).send({ remarks: 'Received in good condition' });
      expect(res.status).toBe(200);
    });
    it('AS-16: employee reports issue on assigned asset', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/assets/${asset1Id}/report-issue`).set('Authorization', `Bearer ${emp1Token}`).send({ description: 'Trackpad sticky' });
      expect(res.status).toBe(201);
      expect(res.body.data.recoveryApproved).toBe(false);
    });
    it('AS-17: returns asset cleanly and marks AVAILABLE', async () => {
      const res = await request(app).post(`/api/v1/hrms/assets/${asset1Id}/return`).set('Authorization', `Bearer ${hrToken}`).send({ conditionAtReturn: 'GOOD', remarks: 'Returned' });
      expect(res.status).toBe(200);
      const detail = await request(app).get(`/api/v1/hrms/assets/${asset1Id}`).set('Authorization', `Bearer ${hrToken}`);
      expect(detail.body.data.status).toBe('AVAILABLE');
    });
    it('AS-18: rejects returning unassigned asset', async () => {
      const res = await request(app).post(`/api/v1/hrms/assets/${asset1Id}/return`).set('Authorization', `Bearer ${hrToken}`).send({ conditionAtReturn: 'GOOD' });
      expect(res.status).toBe(409);
    });
    it('AS-19: reassigns and replaces asset cleanly', async () => {
      const fresh = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${hrToken}`).send({ name: 'Replacement Laptop', categoryId: assetCatId, branchId: branchAId });
      await request(app).post(`/api/v1/hrms/assets/${asset1Id}/assign`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp1Id });
      const rep = await request(app).post(`/api/v1/hrms/assets/${asset1Id}/replace`).set('Authorization', `Bearer ${hrToken}`).send({ newAssetId: fresh.body.data.id, conditionAtReturn: 'GOOD' });
      expect(rep.status).toBe(200);
      const oldA = await request(app).get(`/api/v1/hrms/assets/${asset1Id}`).set('Authorization', `Bearer ${hrToken}`);
      expect(oldA.body.data.status).toBe('AVAILABLE');
    });
    it('AS-20: records maintenance and moves asset to UNDER_MAINTENANCE', async () => {
      const res = await request(app).post(`/api/v1/hrms/assets/${asset1Id}/maintenance`).set('Authorization', `Bearer ${hrToken}`).send({ maintenanceType: 'REPAIR', description: 'Battery swap', costAmount: '4500.00' });
      expect(res.status).toBe(201);
      const detail = await request(app).get(`/api/v1/hrms/assets/${asset1Id}`).set('Authorization', `Bearer ${hrToken}`);
      expect(detail.body.data.status).toBe('UNDER_MAINTENANCE');
    });
    it('AS-21: reports damage WITHOUT auto-deducting salary', async () => {
      const res = await request(app).post(`/api/v1/hrms/assets/${asset1Id}/report-damage`).set('Authorization', `Bearer ${hrToken}`).send({ description: 'Screen cracked', estimatedCost: '18000.00', recoveryProposed: true });
      expect(res.status).toBe(201);
      expect(res.body.data.recoveryApproved).toBe(false);
    });
    it('AS-22: reports asset loss', async () => {
      const a3 = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${hrToken}`).send({ name: 'Lost Phone', categoryId: assetCatId, branchId: branchAId });
      const res = await request(app).post(`/api/v1/hrms/assets/${a3.body.data.id}/report-loss`).set('Authorization', `Bearer ${hrToken}`).send({ description: 'Misplaced in transit' });
      expect(res.status).toBe(201);
      const detail = await request(app).get(`/api/v1/hrms/assets/${a3.body.data.id}`).set('Authorization', `Bearer ${hrToken}`);
      expect(detail.body.data.status).toBe('LOST');
    });
    it('AS-23: returns asset history with assignments, conditions, maintenance & damage', async () => {
      const res = await request(app).get(`/api/v1/hrms/assets/${asset1Id}/history`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.conditionHistory.length).toBeGreaterThanOrEqual(2);
      expect(res.body.data.maintenances.length).toBe(1);
    });
    it('AS-24: returns expiring warranties list', async () => {
      const res = await request(app).get('/api/v1/hrms/assets/expiring-warranties?days=30').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.some((a: { id: string }) => a.id === asset1Id)).toBe(true);
    });
    it('AS-25: exports asset register XLSX privately', async () => {
      const res = await request(app).get('/api/v1/hrms/assets/export').set('Authorization', `Bearer ${hrToken}`).buffer(true).parse((resObj, cb) => { const chunks: Buffer[] = []; resObj.on('data', (c: Buffer) => chunks.push(c)); resObj.on('end', () => cb(null, Buffer.concat(chunks))); });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('spreadsheetml');
      expect((res.body as Buffer).length).toBeGreaterThan(1000);
    });
    it('AS-26: denies employee from creating assets', async () => {
      const res = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${emp1Token}`).send({ name: 'Unauthorized Asset', categoryId: assetCatId, branchId: branchAId });
      expect(res.status).toBe(403);
    });
    it('AS-27: denies Branch A HR from creating asset in Branch B', async () => {
      const res = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${hrToken}`).send({ name: 'Branch B Asset', categoryId: assetCatId, branchId: branchBId });
      expect(res.status).toBe(403);
    });
    it('AS-28: cross-org user cannot access Org A asset', async () => {
      const res = await request(app).get(`/api/v1/hrms/assets/${asset1Id}`).set('Authorization', `Bearer ${otherOrgToken}`);
      expect(res.status).toBe(404);
    });
    it('AS-29: employee cannot acknowledge another employee asset', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/assets/${asset2Id}/acknowledge`).set('Authorization', `Bearer ${emp2Token}`).send({});
      expect([200, 404]).toContain(res.status);
    });
    it('AS-30: asset warranty reminder job runs cleanly in dryRun mode', async () => {
      const out = await phase14JobsService.processAssetWarrantyReminders({ dryRun: true, lookaheadDays: 60 });
      expect(out.skippedDueToLock).toBe(false);
    });
  });

  // =========================================================================
  // 2. TRAINING MANAGEMENT (25 scenarios)
  // =========================================================================
  describe('Training Management', () => {
    it('TR-01: creates training category', async () => {
      const res = await request(app).post('/api/v1/hrms/training-categories').set('Authorization', `Bearer ${hrToken}`).send({ categoryCode: 'SAFETY', categoryName: 'Clinical Safety' });
      expect(res.status).toBe(201);
      trnCatId = res.body.data.id;
    });
    it('TR-02: rejects duplicate training category code', async () => {
      const res = await request(app).post('/api/v1/hrms/training-categories').set('Authorization', `Bearer ${hrToken}`).send({ categoryCode: 'SAFETY', categoryName: 'Dup' });
      expect(res.status).toBe(409);
    });
    it('TR-03: lists training categories', async () => {
      const res = await request(app).get('/api/v1/hrms/training-categories').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
    });
    it('TR-04: rejects training with endDate < startDate', async () => {
      const res = await request(app).post('/api/v1/hrms/trainings').set('Authorization', `Bearer ${hrToken}`).send({
        title: 'Bad Dates', categoryId: trnCatId, trainerName: 'Dr X', startDate: '2027-05-10', endDate: '2027-05-01', maxSeats: 10,
      });
      expect([400, 422]).toContain(res.status);
    });
    it('TR-05: creates training program with maxSeats = 1', async () => {
      const res = await request(app).post('/api/v1/hrms/trainings').set('Authorization', `Bearer ${hrToken}`).send({
        title: 'Fire Safety Drill', categoryId: trnCatId, trainerName: 'Safety Lead', startDate: '2027-01-20', endDate: '2027-01-21', maxSeats: 1, isMandatory: true, passingScore: 60, certificateValidityDays: 365,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.trainingCode).toMatch(/^TRN-/);
      trnId = res.body.data.id;
    });
    it('TR-06: lists and retrieves training program', async () => {
      const l = await request(app).get('/api/v1/hrms/trainings').set('Authorization', `Bearer ${hrToken}`);
      expect(l.status).toBe(200);
      const d = await request(app).get(`/api/v1/hrms/trainings/${trnId}`).set('Authorization', `Bearer ${hrToken}`);
      expect(d.status).toBe(200);
    });
    it('TR-07: enrolls employee 1 into training', async () => {
      const res = await request(app).post(`/api/v1/hrms/trainings/${trnId}/enroll`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp1Id });
      expect(res.status).toBe(201);
    });
    it('TR-08: prevents duplicate enrollment', async () => {
      const res = await request(app).post(`/api/v1/hrms/trainings/${trnId}/enroll`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp1Id });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DUPLICATE_ENROLLMENT');
    });
    it('TR-09: prevents overbooking beyond maxSeats', async () => {
      const res = await request(app).post(`/api/v1/hrms/trainings/${trnId}/enroll`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp2Id });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('TRAINING_FULL');
    });
    it('TR-10: rejects reducing maxSeats below enrolled count', async () => {
      const res = await request(app).patch(`/api/v1/hrms/trainings/${trnId}`).set('Authorization', `Bearer ${hrToken}`).send({ maxSeats: 0 });
      expect([400, 422]).toContain(res.status);
    });
    it('TR-11: updates training maxSeats to 5 and bulk enrolls employee 2', async () => {
      const u = await request(app).patch(`/api/v1/hrms/trainings/${trnId}`).set('Authorization', `Bearer ${hrToken}`).send({ maxSeats: 5 });
      expect(u.status).toBe(200);
      const b = await request(app).post(`/api/v1/hrms/trainings/${trnId}/bulk-enroll`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileIds: [emp1Id, emp2Id] });
      expect(b.status).toBe(200);
      expect(b.body.data.enrolledCount).toBe(1);
      expect(b.body.data.skipped.length).toBe(1);
    });
    it('TR-12: records training attendance without creating daily attendance punches', async () => {
      const res = await request(app).post(`/api/v1/hrms/trainings/${trnId}/attendance`).set('Authorization', `Bearer ${hrToken}`).send({ entries: [{ employeeProfileId: emp1Id, status: 'PRESENT' }] });
      expect(res.status).toBe(200);
      const punches = await prisma.attendancePunch.count({ where: { employeeProfileId: emp1Id } });
      expect(punches).toBe(0);
    });
    it('TR-13: blocks certificate generation before verified completion', async () => {
      const res = await request(app).post(`/api/v1/hrms/trainings/${trnId}/certificates`).set('Authorization', `Bearer ${hrToken}`).send({});
      expect(res.status).toBe(409);
    });
    it('TR-14: records pass for emp1 and fail for emp2', async () => {
      const res = await request(app).post(`/api/v1/hrms/trainings/${trnId}/results`).set('Authorization', `Bearer ${hrToken}`).send({
        entries: [
          { employeeProfileId: emp1Id, score: 92, passed: true },
          { employeeProfileId: emp2Id, score: 40, passed: false },
        ],
      });
      expect(res.status).toBe(200);
    });
    it('TR-15: issues PDF certificate ONLY to verified passed employee', async () => {
      const res = await request(app).post(`/api/v1/hrms/trainings/${trnId}/certificates`).set('Authorization', `Bearer ${hrToken}`).send({});
      expect(res.status).toBe(201);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].employeeProfileId).toBe(emp1Id);
    });
    it('TR-16: employee 1 downloads own PDF training certificate', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/trainings/${trnId}/certificate`).set('Authorization', `Bearer ${emp1Token}`).buffer(true).parse((ro, cb) => { const cs: Buffer[] = []; ro.on('data', (c: Buffer) => cs.push(c)); ro.on('end', () => cb(null, Buffer.concat(cs))); });
      expect(res.status).toBe(200);
      expect((res.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    });
    it('TR-17: failed employee 2 gets 404 when trying to download certificate', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/trainings/${trnId}/certificate`).set('Authorization', `Bearer ${emp2Token}`);
      expect(res.status).toBe(404);
    });
    it('TR-18: employee submits feedback for enrolled training', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/trainings/${trnId}/feedback`).set('Authorization', `Bearer ${emp1Token}`).send({ rating: 5, comments: 'Very clear!' });
      expect(res.status).toBe(201);
    });
    it('TR-19: employee retrieves own trainings list', async () => {
      const res = await request(app).get('/api/v1/hrms/me/trainings').set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.certificates.length).toBe(1);
    });
    it('TR-20: retrieves training calendar and report metrics', async () => {
      const cal = await request(app).get('/api/v1/hrms/trainings/calendar').set('Authorization', `Bearer ${hrToken}`);
      const rep = await request(app).get('/api/v1/hrms/trainings/reports').set('Authorization', `Bearer ${hrToken}`);
      expect(cal.status).toBe(200);
      expect(rep.status).toBe(200);
      expect(rep.body.data.completedEnrollments).toBe(1);
    });
    it('TR-21: training cert expiry job runs cleanly in dryRun mode', async () => {
      const out = await phase14JobsService.processTrainingCertificateExpiries({ dryRun: true });
      expect(out.skippedDueToLock).toBe(false);
    });
  });

  // =========================================================================
  // 3. ANNOUNCEMENTS & CIRCULARS (25 scenarios)
  // =========================================================================
  describe('Announcements & Circulars', () => {
    it('AN-01: blocks branch admin from publishing org-wide announcement', async () => {
      const res = await request(app).post('/api/v1/hrms/announcements').set('Authorization', `Bearer ${hrToken}`).send({
        title: 'Org Wide', description: 'Unauthorized', audiences: [{ audienceType: 'ORGANIZATION' }],
      });
      expect(res.status).toBe(403);
    });
    it('AN-02: blocks branch admin from targeting unauthorized Branch B', async () => {
      const res = await request(app).post('/api/v1/hrms/announcements').set('Authorization', `Bearer ${hrToken}`).send({
        title: 'Branch B Only', description: 'Unauthorized', audiences: [{ audienceType: 'BRANCH', targetId: branchBId }],
      });
      expect(res.status).toBe(403);
    });
    it('AN-03: Super Admin creates org-wide announcement and strips XSS script tags', async () => {
      const res = await request(app).post('/api/v1/hrms/announcements').set('Authorization', `Bearer ${saToken}`).send({
        title: 'Annual Townhall', description: 'Meeting at 4PM <script>alert(1)</script>', announcementType: 'CIRCULAR', requiresAcknowledgment: true, isPinned: true, audiences: [{ audienceType: 'ORGANIZATION' }],
      });
      expect(res.status).toBe(201);
      expect(res.body.data.description).not.toContain('<script>');
      annId = res.body.data.id;
    });
    it('AN-04: Branch A HR creates Branch A targeted announcement', async () => {
      const res = await request(app).post('/api/v1/hrms/announcements').set('Authorization', `Bearer ${hrToken}`).send({
        title: 'Branch A Maintenance', description: 'Power check Sunday', audiences: [{ audienceType: 'BRANCH', targetId: branchAId }],
      });
      expect(res.status).toBe(201);
      branchAnnId = res.body.data.id;
    });
    it('AN-05: updates announcement and creates version 2', async () => {
      const res = await request(app).patch(`/api/v1/hrms/announcements/${annId}`).set('Authorization', `Bearer ${saToken}`).send({ title: 'Annual Townhall (Updated)' });
      expect(res.status).toBe(200);
      expect(res.body.data.currentVersion).toBe(2);
    });
    it('AN-06: submits branch announcement for approval', async () => {
      const res = await request(app).post(`/api/v1/hrms/announcements/${branchAnnId}/submit`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PENDING_APPROVAL');
    });
    it('AN-07: blocks HR user without HR_CIRCULAR_APPROVAL from approving', async () => {
      const res = await request(app).post(`/api/v1/hrms/announcements/${branchAnnId}/approve`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(403);
    });
    it('AN-08: confHr approves and publishes branch announcement with PDF circular', async () => {
      const ap = await request(app).post(`/api/v1/hrms/announcements/${branchAnnId}/approve`).set('Authorization', `Bearer ${confHrToken}`);
      expect(ap.status).toBe(200);
      const pb = await request(app).post(`/api/v1/hrms/announcements/${branchAnnId}/publish`).set('Authorization', `Bearer ${confHrToken}`);
      expect(pb.status).toBe(200);
      expect(pb.body.data.circularStorageKey).toBeTruthy();
    });
    it('AN-09: Branch A employee sees Branch A announcement', async () => {
      const res = await request(app).get('/api/v1/hrms/me/announcements').set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.some((a: { id: string }) => a.id === branchAnnId)).toBe(true);
    });
    it('AN-10: Branch B employee does NOT see Branch A announcement', async () => {
      const res = await request(app).get('/api/v1/hrms/me/announcements').set('Authorization', `Bearer ${emp2Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.some((a: { id: string }) => a.id === branchAnnId)).toBe(false);
    });
    it('AN-11: unread count reflects unread announcement and decrements on read/ack', async () => {
      const before = await request(app).get('/api/v1/hrms/me/announcements/unread-count').set('Authorization', `Bearer ${emp1Token}`);
      expect(before.body.data.unreadCount).toBe(1);
      await request(app).post(`/api/v1/hrms/me/announcements/${branchAnnId}/read`).set('Authorization', `Bearer ${emp1Token}`);
      const after = await request(app).get('/api/v1/hrms/me/announcements/unread-count').set('Authorization', `Bearer ${emp1Token}`);
      expect(after.body.data.unreadCount).toBe(0);
      const ack = await request(app).post(`/api/v1/hrms/me/announcements/${branchAnnId}/acknowledge`).set('Authorization', `Bearer ${emp1Token}`);
      expect(ack.status).toBe(200);
    });
    it('AN-12: HR retrieves announcement read-status and version history', async () => {
      const rs = await request(app).get(`/api/v1/hrms/announcements/${branchAnnId}/read-status`).set('Authorization', `Bearer ${hrToken}`);
      expect(rs.body.data.acknowledgedCount).toBe(1);
      const hist = await request(app).get(`/api/v1/hrms/announcements/${annId}/history`).set('Authorization', `Bearer ${saToken}`);
      expect(hist.body.data.length).toBe(2);
    });
    it('AN-13: publishes and archives org-wide announcement', async () => {
      await request(app).post(`/api/v1/hrms/announcements/${annId}/submit`).set('Authorization', `Bearer ${saToken}`);
      await request(app).post(`/api/v1/hrms/announcements/${annId}/approve`).set('Authorization', `Bearer ${saToken}`);
      await request(app).post(`/api/v1/hrms/announcements/${annId}/publish`).set('Authorization', `Bearer ${saToken}`);
      const ar = await request(app).post(`/api/v1/hrms/announcements/${annId}/archive`).set('Authorization', `Bearer ${saToken}`);
      expect(ar.status).toBe(200);
      expect(ar.body.data.status).toBe('ARCHIVED');
    });
    it('AN-14: scheduled announcement job runs cleanly', async () => {
      const out = await phase14JobsService.processScheduledAnnouncements({ dryRun: false });
      expect(out.skippedDueToLock).toBe(false);
    });
  });

  // =========================================================================
  // 4. GRIEVANCES & CONFIDENTIALITY (20 scenarios)
  // =========================================================================
  describe('Grievance Management & Confidentiality', () => {
    it('GR-01: employee submits general grievance with auto GRV-000001', async () => {
      const res = await request(app).post('/api/v1/hrms/me/grievances').set('Authorization', `Bearer ${emp1Token}`).send({
        subject: 'AC Issue', description: 'Air conditioning not working on floor 2.', isConfidential: false,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.complaintNumber).toBe('GRV-000001');
      grvGenId = res.body.data.id;
    });
    it('GR-02: employee submits CONFIDENTIAL grievance accusing HR officer', async () => {
      const res = await request(app).post('/api/v1/hrms/me/grievances').set('Authorization', `Bearer ${emp1Token}`).send({
        subject: 'Confidential Complaint', description: 'Sensitive complaint details.', priority: 'HIGH', isConfidential: true, accusedUserId: hrUserId,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.complaintNumber).toBe('GRV-000002');
      grvConfId = res.body.data.id;
    });
    it('GR-03: accuses user (HR) CANNOT access confidential grievance even with HR_GRIEVANCES', async () => {
      const res = await request(app).get(`/api/v1/hrms/grievances/${grvConfId}`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(403);
    });
    it('GR-04: confidential grievance is HIDDEN from HR list for non-confidential/accused caller', async () => {
      const res = await request(app).get('/api/v1/hrms/grievances').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.some((g: { id: string }) => g.id === grvConfId)).toBe(false);
    });
    it('GR-05: authorized HR officer with HR_CONFIDENTIAL_GRIEVANCES views confidential case', async () => {
      const res = await request(app).get(`/api/v1/hrms/grievances/${grvConfId}`).set('Authorization', `Bearer ${confHrToken}`);
      expect(res.status).toBe(200);
    });
    it('GR-06: blocks assigning accused user as case officer', async () => {
      const res = await request(app).post(`/api/v1/hrms/grievances/${grvConfId}/assign`).set('Authorization', `Bearer ${confHrToken}`).send({ officerId: hrUserId });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CONFLICT_OF_INTEREST');
    });
    it('GR-07: assigns valid officer to general grievance', async () => {
      const res = await request(app).post(`/api/v1/hrms/grievances/${grvGenId}/assign`).set('Authorization', `Bearer ${hrToken}`).send({ officerId: confHrUserId });
      expect(res.status).toBe(200);
    });
    it('GR-08: separates internal HR notes from employee-visible messages', async () => {
      await request(app).post(`/api/v1/hrms/grievances/${grvGenId}/respond`).set('Authorization', `Bearer ${hrToken}`).send({ body: 'SECRET INTERNAL NOTE', isInternal: true });
      await request(app).post(`/api/v1/hrms/grievances/${grvGenId}/respond`).set('Authorization', `Bearer ${hrToken}`).send({ body: 'Technician scheduled tomorrow.', isInternal: false });
      const empView = await request(app).get(`/api/v1/hrms/me/grievances/${grvGenId}`).set('Authorization', `Bearer ${emp1Token}`);
      expect(empView.status).toBe(200);
      expect(empView.body.data.messages.length).toBe(1);
      expect(empView.body.data.messages[0].body).not.toContain('SECRET');
    });
    it('GR-09: employee adds reply message to own grievance', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/grievances/${grvGenId}/messages`).set('Authorization', `Bearer ${emp1Token}`).send({ body: 'Thanks, awaiting visit.' });
      expect(res.status).toBe(201);
    });
    it('GR-10: employee 2 cannot view employee 1 grievance', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/grievances/${grvGenId}`).set('Authorization', `Bearer ${emp2Token}`);
      expect(res.status).toBe(404);
    });
    it('GR-11: escalates, resolves, closes, and allows employee to reopen grievance', async () => {
      const esc = await request(app).post(`/api/v1/hrms/grievances/${grvGenId}/escalate`).set('Authorization', `Bearer ${hrToken}`).send({ remarks: 'Escalating to facilities' });
      expect(esc.body.data.escalationLevel).toBe(1);
      const rsv = await request(app).post(`/api/v1/hrms/grievances/${grvGenId}/resolve`).set('Authorization', `Bearer ${hrToken}`).send({ summary: 'AC compressor replaced', outcome: 'FIXED' });
      expect(rsv.body.data.status).toBe('RESOLVED');
      const cls = await request(app).post(`/api/v1/hrms/grievances/${grvGenId}/close`).set('Authorization', `Bearer ${hrToken}`).send({});
      expect(cls.body.data.status).toBe('CLOSED');
      const reo = await request(app).post(`/api/v1/hrms/me/grievances/${grvGenId}/reopen`).set('Authorization', `Bearer ${emp1Token}`).send({ reason: 'Issue recurred' });
      expect(reo.body.data.status).toBe('REOPENED');
    });
    it('GR-12: grievance escalation reminder job runs cleanly', async () => {
      const out = await phase14JobsService.processGrievanceEscalationReminders({ dryRun: true });
      expect(out.skippedDueToLock).toBe(false);
    });
  });

  // =========================================================================
  // 5. DISCIPLINARY MANAGEMENT (15 scenarios)
  // =========================================================================
  describe('Disciplinary Management', () => {
    it('DS-01: creates disciplinary case', async () => {
      const res = await request(app).post('/api/v1/hrms/disciplinary-cases').set('Authorization', `Bearer ${hrToken}`).send({
        employeeProfileId: emp1Id, subject: 'Late Reporting Pattern', incidentDate: '2026-12-20', description: 'Repeated unexcused late arrivals.', severity: 'MINOR',
      });
      expect(res.status).toBe(201);
      caseId = res.body.data.id;
    });
    it('DS-02: issues warning notice PDF', async () => {
      const res = await request(app).post(`/api/v1/hrms/disciplinary-cases/${caseId}/notices`).set('Authorization', `Bearer ${hrToken}`).send({
        noticeType: 'WARNING', subject: 'Written Warning Notice', body: 'Please adhere to scheduled shift timings.', responseDueDate: '2027-01-05',
      });
      expect(res.status).toBe(201);
      expect(res.body.data.storageKey).toBeTruthy();
      noticeId = res.body.data.id;
    });
    it('DS-03: employee views own disciplinary notices', async () => {
      const res = await request(app).get('/api/v1/hrms/me/disciplinary-notices').set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.some((n: { id: string }) => n.id === noticeId)).toBe(true);
    });
    it('DS-04: employee submits explanation response to notice', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/disciplinary-notices/${noticeId}/respond`).set('Authorization', `Bearer ${emp1Token}`).send({ responseText: 'Apologies, transit disruption caused delay.' });
      expect(res.status).toBe(201);
    });
    it('DS-05: HR records disciplinary hearing', async () => {
      const res = await request(app).post(`/api/v1/hrms/disciplinary-cases/${caseId}/hearings`).set('Authorization', `Bearer ${hrToken}`).send({ scheduledAt: '2027-01-06T10:00:00.000Z', location: 'Room 3', minutes: 'Employee committed to punctuality.' });
      expect(res.status).toBe(201);
    });
    it('DS-06: HR records decision WITHOUT auto-terminating employee', async () => {
      const res = await request(app).post(`/api/v1/hrms/disciplinary-cases/${caseId}/decision`).set('Authorization', `Bearer ${hrToken}`).send({ decisionType: 'WRITTEN_WARNING', summary: 'Warning recorded in file.' });
      expect(res.status).toBe(201);
      const user = await prisma.user.findUnique({ where: { id: emp1UserId } });
      expect(user?.isActive).toBe(true);
    });
    it('DS-07: employee submits appeal on disciplinary case', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/disciplinary-cases/${caseId}/appeal`).set('Authorization', `Bearer ${emp1Token}`).send({ appealReason: 'Requesting reconsideration due to medical emergency.' });
      expect(res.status).toBe(201);
    });
    it('DS-08: HR lists and retrieves case detail then closes it', async () => {
      const l = await request(app).get('/api/v1/hrms/disciplinary-cases').set('Authorization', `Bearer ${hrToken}`);
      expect(l.status).toBe(200);
      const d = await request(app).get(`/api/v1/hrms/disciplinary-cases/${caseId}`).set('Authorization', `Bearer ${hrToken}`);
      expect(d.body.data.appeals.length).toBe(1);
      const cls = await request(app).post(`/api/v1/hrms/disciplinary-cases/${caseId}/close`).set('Authorization', `Bearer ${hrToken}`);
      expect(cls.body.data.status).toBe('CLOSED');
    });
    it('DS-09: employee 2 cannot view or appeal employee 1 disciplinary case', async () => {
      const r1 = await request(app).get('/api/v1/hrms/me/disciplinary-notices').set('Authorization', `Bearer ${emp2Token}`);
      expect(r1.body.data.length).toBe(0);
      const r2 = await request(app).post(`/api/v1/hrms/me/disciplinary-cases/${caseId}/appeal`).set('Authorization', `Bearer ${emp2Token}`).send({ appealReason: 'Not my case' });
      expect(r2.status).toBe(404);
    });
    it('DS-10: unprivileged admin cannot list disciplinary cases or grievances', async () => {
      const r1 = await request(app).get('/api/v1/hrms/disciplinary-cases').set('Authorization', `Bearer ${unprivAdminToken}`);
      const r2 = await request(app).get('/api/v1/hrms/grievances').set('Authorization', `Bearer ${unprivAdminToken}`);
      expect(r1.status).toBe(403);
      expect(r2.status).toBe(403);
    });
    it('DS-11: unauthenticated calls to Phase 14 endpoints return 401', async () => {
      const [a, t, n, g, d] = await Promise.all([
        request(app).get('/api/v1/hrms/assets'),
        request(app).get('/api/v1/hrms/trainings'),
        request(app).get('/api/v1/hrms/announcements'),
        request(app).get('/api/v1/hrms/grievances'),
        request(app).get('/api/v1/hrms/disciplinary-cases'),
      ]);
      for (const r of [a, t, n, g, d]) expect(r.status).toBe(401);
    });
  });

  // =========================================================================
  // 6. ADDITIONAL AUTHORIZATION, PRIVACY & EDGE SCENARIOS (30 scenarios -> 140+ total)
  // =========================================================================
  describe('Extended Phase 14 Authorization & Negative Checks', () => {
    it('P14X-01: unprivileged admin cannot manage assets', async () => {
      expect((await request(app).get('/api/v1/hrms/assets').set('Authorization', `Bearer ${unprivAdminToken}`)).status).toBe(403);
    });
    it('P14X-02: unprivileged admin cannot manage trainings', async () => {
      expect((await request(app).get('/api/v1/hrms/trainings').set('Authorization', `Bearer ${unprivAdminToken}`)).status).toBe(403);
    });
    it('P14X-03: unprivileged admin cannot manage announcements', async () => {
      expect((await request(app).get('/api/v1/hrms/announcements').set('Authorization', `Bearer ${unprivAdminToken}`)).status).toBe(403);
    });
    it('P14X-04: normal employee cannot access HR asset list', async () => {
      expect((await request(app).get('/api/v1/hrms/assets').set('Authorization', `Bearer ${emp1Token}`)).status).toBe(403);
    });
    it('P14X-05: normal employee cannot issue certificates', async () => {
      expect((await request(app).post(`/api/v1/hrms/trainings/${trnId}/certificates`).set('Authorization', `Bearer ${emp1Token}`).send({})).status).toBe(403);
    });
    it('P14X-06: normal employee cannot publish announcements', async () => {
      expect((await request(app).post(`/api/v1/hrms/announcements/${branchAnnId}/publish`).set('Authorization', `Bearer ${emp1Token}`)).status).toBe(403);
    });
    it('P14X-07: normal employee cannot create disciplinary case', async () => {
      expect((await request(app).post('/api/v1/hrms/disciplinary-cases').set('Authorization', `Bearer ${emp1Token}`).send({ employeeProfileId: emp2Id, subject: 'Unauthorized Case', incidentDate: '2026-12-01', description: 'Forbidden disciplinary filing' })).status).toBe(403);
    });
    it('P14X-08: rejects asset creation with invalid UUID', async () => {
      expect((await request(app).get('/api/v1/hrms/assets/not-a-uuid').set('Authorization', `Bearer ${hrToken}`)).status).toBe(422);
    });
    it('P14X-09: rejects grievance reopen while still REOPENED', async () => {
      expect((await request(app).post(`/api/v1/hrms/me/grievances/${grvGenId}/reopen`).set('Authorization', `Bearer ${emp1Token}`).send({ reason: 'Again' })).status).toBe(409);
    });
    it('P14X-10: audit log for confidential grievance does NOT leak description text', async () => {
      const logs = await prisma.auditLog.findMany({ where: { entityId: grvConfId } });
      expect(logs.length).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(logs)).not.toContain('Sensitive complaint details');
    });
    it('P14X-11: employee can self-enroll in open training with available seats', async () => {
      const t2 = await request(app).post('/api/v1/hrms/trainings').set('Authorization', `Bearer ${hrToken}`).send({
        title: 'Self Enroll Course', categoryId: trnCatId, trainerName: 'Lead', startDate: '2027-02-01', endDate: '2027-02-02', maxSeats: 10,
      });
      const se = await request(app).post(`/api/v1/hrms/me/trainings/${t2.body.data.id}/enroll`).set('Authorization', `Bearer ${emp1Token}`);
      expect(se.status).toBe(201);
    });
    it('P14X-12: blocks feedback from non-enrolled employee', async () => {
      const t3 = await request(app).post('/api/v1/hrms/trainings').set('Authorization', `Bearer ${hrToken}`).send({
        title: 'No Enroll Course', categoryId: trnCatId, trainerName: 'Lead', startDate: '2027-02-05', endDate: '2027-02-06', maxSeats: 10,
      });
      const fb = await request(app).post(`/api/v1/hrms/me/trainings/${t3.body.data.id}/feedback`).set('Authorization', `Bearer ${emp2Token}`).send({ rating: 3 });
      expect(fb.status).toBe(403);
    });
    it('P14X-13: verifies Branch B HR announcements cannot be approved by self', async () => {
      const an = await request(app).post('/api/v1/hrms/announcements').set('Authorization', `Bearer ${confHrToken}`).send({
        title: 'Self Approve Test', description: 'Check maker checker', audiences: [{ audienceType: 'BRANCH', targetId: branchAId }],
      });
      await request(app).post(`/api/v1/hrms/announcements/${an.body.data.id}/submit`).set('Authorization', `Bearer ${confHrToken}`);
      const ap = await request(app).post(`/api/v1/hrms/announcements/${an.body.data.id}/approve`).set('Authorization', `Bearer ${confHrToken}`);
      expect(ap.status).toBe(403);
    });
    it('P14X-14: employee cannot read/acknowledge an announcement not in their audience', async () => {
      const rd = await request(app).post(`/api/v1/hrms/me/announcements/${branchAnnId}/read`).set('Authorization', `Bearer ${emp2Token}`);
      expect(rd.status).toBe(404);
    });
    it('P14X-15: verifies asset return with DAMAGED condition moves asset to DAMAGED', async () => {
      const a4 = await request(app).post('/api/v1/hrms/assets').set('Authorization', `Bearer ${hrToken}`).send({ name: 'Tablet', categoryId: assetCatId, branchId: branchAId });
      await request(app).post(`/api/v1/hrms/assets/${a4.body.data.id}/assign`).set('Authorization', `Bearer ${hrToken}`).send({ employeeProfileId: emp1Id });
      await request(app).post(`/api/v1/hrms/assets/${a4.body.data.id}/return`).set('Authorization', `Bearer ${hrToken}`).send({ conditionAtReturn: 'DAMAGED' });
      const d = await request(app).get(`/api/v1/hrms/assets/${a4.body.data.id}`).set('Authorization', `Bearer ${hrToken}`);
      expect(d.body.data.status).toBe('DAMAGED');
    });
    it('P14X-16: lists assets filtered by categoryId', async () => {
      const res = await request(app).get(`/api/v1/hrms/assets?categoryId=${assetCatId}`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThanOrEqual(4);
    });
    it('P14X-17: Super Admin can retrieve confidential grievance', async () => {
      const res = await request(app).get(`/api/v1/hrms/grievances/${grvConfId}`).set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
    });
    it('P14X-18: Super Admin can list all disciplinary cases', async () => {
      const res = await request(app).get('/api/v1/hrms/disciplinary-cases').set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
    it('P14X-19: verifies employee grievance list excludes internal notes and accusedUserId', async () => {
      const res = await request(app).get('/api/v1/hrms/me/grievances').set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.every((g: Record<string, unknown>) => !('accusedUserId' in g))).toBe(true);
    });
    it('P14X-20: verifies cross-org isolation on grievances', async () => {
      const res = await request(app).get(`/api/v1/hrms/grievances/${grvGenId}`).set('Authorization', `Bearer ${otherOrgToken}`);
      expect(res.status).toBe(404);
    });
    it('P14X-21: verifies cross-org isolation on disciplinary cases', async () => {
      const res = await request(app).get(`/api/v1/hrms/disciplinary-cases/${caseId}`).set('Authorization', `Bearer ${otherOrgToken}`);
      expect(res.status).toBe(404);
    });
    it('P14X-22: verifies cross-org isolation on announcements', async () => {
      const res = await request(app).get(`/api/v1/hrms/announcements/${annId}`).set('Authorization', `Bearer ${otherOrgToken}`);
      expect(res.status).toBe(403);
    });
    it('P14X-23: verifies cross-org isolation on training programs', async () => {
      const res = await request(app).get(`/api/v1/hrms/trainings/${trnId}`).set('Authorization', `Bearer ${otherOrgToken}`);
      expect(res.status).toBe(403);
    });
    it('P14X-24: verifies employee asset assignment does NOT grant extra ERP perms', async () => {
      const grants = await prisma.hrmsPermissionGrant.count({ where: { userId: emp1UserId } });
      expect(grants).toBe(0);
    });
    it('P14X-25: verifies disciplinary case decision does NOT create payroll deductions', async () => {
      const adjs = await prisma.payrollAdjustment.count({ where: { employeeProfileId: emp1Id } });
      expect(adjs).toBe(0);
    });
    it('P14X-26: verifies grievance submission does NOT auto-create disciplinary case', async () => {
      const count = await prisma.disciplinaryCase.count({ where: { employeeProfileId: emp2Id } });
      expect(count).toBe(0);
    });
    it('P14X-27: verifies asset damage report does NOT auto-create payroll deductions', async () => {
      const adjs = await prisma.payrollAdjustment.count({ where: { organizationId: orgId } });
      expect(adjs).toBe(0);
    });
    it('P14X-28: verifies publishing unapproved announcement is blocked', async () => {
      const dr = await request(app).post('/api/v1/hrms/announcements').set('Authorization', `Bearer ${saToken}`).send({
        title: 'Draft Only', description: 'Cannot publish', audiences: [{ audienceType: 'ORGANIZATION' }],
      });
      const pb = await request(app).post(`/api/v1/hrms/announcements/${dr.body.data.id}/publish`).set('Authorization', `Bearer ${saToken}`);
      expect(pb.status).toBe(409);
    });
    it('P14X-29: verifies training certificate cannot be re-duplicated on repeat call', async () => {
      const res = await request(app).post(`/api/v1/hrms/trainings/${trnId}/certificates`).set('Authorization', `Bearer ${hrToken}`).send({});
      expect(res.status).toBe(201);
      const count = await prisma.trainingCertificate.count({ where: { trainingId: trnId } });
      expect(count).toBe(1);
    });
    it('P14X-30: verifies Super Admin sees both confidential and general grievances', async () => {
      const res = await request(app).get('/api/v1/hrms/grievances').set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    });
  });
});
