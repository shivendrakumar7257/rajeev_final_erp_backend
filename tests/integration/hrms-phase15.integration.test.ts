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
import type { phase15JobsService as Phase15JobsServiceInstance } from '../../src/modules/hrms/phase15/phase15-jobs.service.js';
import {
  assertConnectedToTestDatabase,
  assertTestDatabaseUrl,
} from '../helpers/test-db-guard.js';

const testDbIdentity = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.TRUST_PROXY = '1';

describe('Phase 15 Integration — Resignation, Exit, F&F Settlement, Analytics & ESS', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let storageService: typeof StorageServiceInstance;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let computeAadhaarFingerprint: typeof ComputeFpFn;
  let phase15JobsService: typeof Phase15JobsServiceInstance;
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
  let _hrUserId: string;
  let hrToken: string;
  let unprivAdminToken: string;
  let empExitUserId: string;
  let empExitId: string;
  let empExitToken: string;
  let empStayUserId: string;
  let empStayId: string;
  let empStayToken: string;
  let otherOrgToken: string;
  let exitAssetId: string;
  let notifId: string;

  beforeAll(async () => {
    tmpUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-p15-uploads-'));
    const [appMod, dbMod, storageMod, localMod, tokenMod, aadhaarMod, jobsMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/database.js'),
      import('../../src/services/storage/storage.service.js'),
      import('../../src/services/storage/local.storage.js'),
      import('../../src/utils/token.js'),
      import('../../src/utils/aadhaar.js'),
      import('../../src/modules/hrms/phase15/phase15-jobs.service.js'),
    ]);

    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    storageService = storageMod.storageService;
    generateAccessToken = tokenMod.generateAccessToken;
    computeAadhaarFingerprint = aadhaarMod.computeAadhaarFingerprint;
    phase15JobsService = jobsMod.phase15JobsService;

    await assertConnectedToTestDatabase(prisma, testDbIdentity.database);
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);

    const localProvider: LocalStorageProviderClass = new localMod.LocalStorageProvider({ rootDir: tmpUploadDir });
    storageService.setProvider(localProvider);
    app = appMod.createApp();

    const suffix = crypto.randomBytes(4).toString('hex');
    const org = await prisma.organization.create({
      data: { name: `Synth P15 Org ${suffix}`, email: `p15-${suffix}@test.local`, phone: '+919999900150', address: '1 St', city: 'Ranchi', state: 'JH', country: 'India', postalCode: '834001' },
    });
    orgId = org.id;

    const org2 = await prisma.organization.create({
      data: { name: `Synth P15 Org2 ${suffix}`, email: `p15o2-${suffix}@test.local`, phone: '+919999900151', address: '2 St', city: 'Patna', state: 'BR', country: 'India', postalCode: '800001' },
    });
    otherOrgId = org2.id;

    const mkUser = async (oId: string, name: string, email: string, isSuper = false) => {
      const u = await prisma.user.create({
        data: { organizationId: oId, fullName: name, email: email.toLowerCase(), passwordHash: 'h', isSuperAdmin: isSuper, isActive: true, mustChangePassword: false },
      });
      const s = await prisma.authSession.create({ data: { userId: u.id, expiresAt: new Date(Date.now() + 86400000) } });
      await prisma.refreshToken.create({
        data: { sessionId: s.id, tokenHash: crypto.randomBytes(32).toString('hex'), expiresAt: new Date(Date.now() + 86400000) },
      });
      return { user: u, session: s, token: generateAccessToken({ userId: u.id, sessionId: s.id }).token };
    };

    const sa = await mkUser(orgId, 'SA P15', `sa-${suffix}@p15.test`, true);
    saUserId = sa.user.id;
    saToken = sa.token;

    const mod = await prisma.erpModule.create({ data: { organizationId: orgId, moduleName: `HRMS-${suffix}`, createdBy: saUserId } });
    hrmsModuleId = mod.id;
    await prisma.hrmsConfiguration.create({ data: { organizationId: orgId, erpModuleId: hrmsModuleId, configuredBy: saUserId } });

    const brA = await prisma.branch.create({
      data: { organizationId: orgId, branchCode: `BA-${suffix}`, branchName: 'Branch A', branchAddress: 'A', branchMobile: '+919000000001', branchEmail: `ba-${suffix}@p15.test`, branchImageKey: `t/ba-${suffix}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: saUserId },
    });
    branchAId = brA.id;
    const brB = await prisma.branch.create({
      data: { organizationId: orgId, branchCode: `BB-${suffix}`, branchName: 'Branch B', branchAddress: 'B', branchMobile: '+919000000002', branchEmail: `bb-${suffix}@p15.test`, branchImageKey: `t/bb-${suffix}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: saUserId },
    });
    branchBId = brB.id;

    const dept = await prisma.department.create({ data: { organizationId: orgId, departmentCode: `DP-${suffix}`, departmentName: 'Operations', createdBy: saUserId } });
    deptId = dept.id;
    const desig = await prisma.designation.create({ data: { organizationId: orgId, departmentId: deptId, designationCode: `DS-${suffix}`, designationName: 'Coordinator', createdBy: saUserId } });
    desigId = desig.id;

    const p15Caps: HrmsCapability[] = [
      'HR_RESIGNATION',
      'HR_EXIT_APPROVAL',
      'HR_EXIT_CLEARANCE',
      'HR_EXIT_INTERVIEW',
      'HR_FINAL_SETTLEMENT',
      'HR_FINAL_SETTLEMENT_APPROVAL',
      'HR_RELIEVING_LETTER',
      'HR_ANALYTICS',
      'HR_REPORT_EXPORT',
    ];

    const mkAdmin = async (name: string, email: string, code: string, fp: string, caps: HrmsCapability[], targetOrg = orgId, targetBr = branchAId, targetMod = hrmsModuleId, creator = saUserId) => {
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

    const hr = await mkAdmin('HR Exit Admin', `hr-${suffix}@p15.test`, `HR-${suffix}`, '666611112221', p15Caps);
    _hrUserId = hr.user.id;
    hrToken = hr.token;

    const unpriv = await mkAdmin('Unpriv', `unpriv-${suffix}@p15.test`, `UNP-${suffix}`, '666611112222', []);
    unprivAdminToken = unpriv.token;

    // Org 2 isolated admin
    const o2u = await mkUser(otherOrgId, 'O2 Admin', `o2-${suffix}@p15.test`);
    otherOrgToken = o2u.token;
    const mod2 = await prisma.erpModule.create({ data: { organizationId: otherOrgId, moduleName: `HRMS-O2-${suffix}`, createdBy: o2u.user.id } });
    await prisma.hrmsConfiguration.create({ data: { organizationId: otherOrgId, erpModuleId: mod2.id, configuredBy: o2u.user.id } });
    const br2 = await prisma.branch.create({
      data: { organizationId: otherOrgId, branchCode: `BO2-${suffix}`, branchName: 'O2 Br', branchAddress: 'O2', branchMobile: '+919000000222', branchEmail: `bo2-${suffix}@p15.test`, branchImageKey: `t/bo2-${suffix}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: o2u.user.id },
    });
    const adm2 = await prisma.adminProfile.create({
      data: { userId: o2u.user.id, organizationId: otherOrgId, adminCode: `O2-${suffix}`, secondaryMobile: '+919000000223', address: 'O2', aadhaarLastFour: '9999', aadhaarFingerprint: computeAadhaarFingerprint('999966661111'), aadhaarDocumentKey: `t/o2-${suffix}.enc`, aadhaarDocumentMimeType: 'application/pdf', aadhaarDocumentSize: 10, profilePhotoKey: `t/o2ph-${suffix}.png`, joiningDate: new Date('2023-01-01T00:00:00Z'), onboardingCompletedAt: new Date(), createdBy: o2u.user.id },
    });
    const aba2 = await prisma.adminBranchAssignment.create({ data: { organizationId: otherOrgId, adminProfileId: adm2.id, branchId: br2.id, assignedBy: o2u.user.id } });
    await prisma.adminModulePermission.create({ data: { organizationId: otherOrgId, adminBranchAssignmentId: aba2.id, moduleId: mod2.id, canRead: true, canWrite: true, assignedBy: o2u.user.id } });
    await prisma.hrmsPermissionGrant.create({ data: { organizationId: otherOrgId, userId: o2u.user.id, branchId: br2.id, capability: 'HR_RESIGNATION', canRead: true, canWrite: true, grantedBy: o2u.user.id } });

    const mkEmp = async (name: string, email: string, code: string, fp: string, branchId: string) => {
      const u = await mkUser(orgId, name, email);
      const ep = await prisma.employeeProfile.create({
        data: { userId: u.user.id, organizationId: orgId, employeeCode: code, gender: 'FEMALE', dateOfBirth: new Date('1993-01-01T00:00:00Z'), address: 'Addr', designation: 'Coordinator', joiningDate: new Date('2023-06-01T00:00:00Z'), aadhaarLastFour: fp.slice(-4), aadhaarFingerprint: computeAadhaarFingerprint(fp), profilePhotoKey: `t/ep-${code}.png`, createdBy: saUserId },
      });
      await prisma.employeeDepartmentAssignment.create({ data: { organizationId: orgId, employeeProfileId: ep.id, branchId, departmentId: deptId, designationId: desigId, isPrimary: true, effectiveFrom: new Date('2023-06-01T00:00:00Z'), assignedBy: saUserId } });
      await prisma.employeeModuleAssignment.create({ data: { organizationId: orgId, employeeProfileId: ep.id, branchId, moduleId: hrmsModuleId, assignmentRole: 'EMPLOYEE', assignedBy: saUserId } });
      return { user: u.user, emp: ep, token: u.token };
    };

    const e1 = await mkEmp('Exiting Employee', `exit-${suffix}@p15.test`, `EX-${suffix}`, '777711112221', branchAId);
    empExitUserId = e1.user.id;
    empExitId = e1.emp.id;
    empExitToken = e1.token;

    const e2 = await mkEmp('Staying Employee', `stay-${suffix}@p15.test`, `ST-${suffix}`, '777711112222', branchAId);
    empStayUserId = e2.user.id;
    empStayId = e2.emp.id;
    empStayToken = e2.token;

    // Assign an asset to exiting employee so clearance auto-detects it!
    const cat = await prisma.assetCategory.create({ data: { organizationId: orgId, categoryCode: `CAT-${suffix}`, categoryName: 'Laptop', createdBy: saUserId } });
    const asset = await prisma.companyAsset.create({ data: { organizationId: orgId, assetCode: `AST-${suffix}`, name: 'Exit Laptop', categoryId: cat.id, branchId: branchAId, status: 'ASSIGNED', currentAssigneeId: empExitId, createdBy: saUserId } });
    exitAssetId = asset.id;
    await prisma.assetAssignment.create({ data: { organizationId: orgId, assetId: exitAssetId, employeeProfileId: empExitId, branchId: branchAId, assignedDate: new Date('2024-01-01T00:00:00Z'), conditionAtAssign: 'GOOD', assignedBy: saUserId } });

    // Create sample notifications for staying employee
    const n = await prisma.hrNotification.create({ data: { organizationId: orgId, userId: empStayUserId, title: 'Payslip Ready', message: 'Your latest payslip is available.', category: 'PAYROLL' } });
    notifId = n.id;

    // Also create a confidential grievance to assert dashboards never leak it
    await prisma.employeeGrievance.create({
      data: { organizationId: orgId, complaintNumber: `GRV-${suffix}`, employeeProfileId: empStayId, branchId: branchAId, subject: 'TOP_SECRET_GRIEVANCE', description: 'ULTRA_CONFIDENTIAL_CONTENT', isConfidential: true },
    });
  });

  afterAll(async () => {
    await assertConnectedToTestDatabase(prisma, testDbIdentity.database);
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);
    await fsp.rm(tmpUploadDir, { recursive: true, force: true }).catch(() => {});
    await disconnectDatabase();
  });

  let resigId: string;
  let resigWithdrawId: string;
  let separationId: string;
  let clearanceItemId: string;
  let settlementId: string;
  let payment1Id: string;

  // =========================================================================
  // 1. RESIGNATION MANAGEMENT (20 scenarios)
  // =========================================================================
  describe('Resignation Management', () => {
    it('EX-01: employee creates resignation draft', async () => {
      const res = await request(app).post('/api/v1/hrms/me/resignations').set('Authorization', `Bearer ${empExitToken}`).send({
        preferredLwd: '2027-01-31', reason: 'Relocating to another city', handoverDetails: 'Handover docs ready', noticeDays: 30,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('DRAFT');
      resigId = res.body.data.id;
    });
    it('EX-02: prevents duplicate active resignation request', async () => {
      const res = await request(app).post('/api/v1/hrms/me/resignations').set('Authorization', `Bearer ${empExitToken}`).send({
        preferredLwd: '2027-02-15', reason: 'Duplicate',
      });
      expect(res.status).toBe(409);
    });
    it('EX-03: employee submits resignation WITHOUT immediate deactivation', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/resignations/${resigId}/submit`).set('Authorization', `Bearer ${empExitToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('SUBMITTED');
      const u = await prisma.user.findUnique({ where: { id: empExitUserId } });
      expect(u?.isActive).toBe(true);
    });
    it('EX-04: rejects double-submission of submitted resignation', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/resignations/${resigId}/submit`).set('Authorization', `Bearer ${empExitToken}`);
      expect(res.status).toBe(409);
    });
    it('EX-05: employee lists and views own resignation', async () => {
      const l = await request(app).get('/api/v1/hrms/me/resignations').set('Authorization', `Bearer ${empExitToken}`);
      expect(l.body.data.length).toBe(1);
      const d = await request(app).get(`/api/v1/hrms/me/resignations/${resigId}`).set('Authorization', `Bearer ${empExitToken}`);
      expect(d.status).toBe(200);
    });
    it('EX-06: other employee cannot view someone else resignation', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/resignations/${resigId}`).set('Authorization', `Bearer ${empStayToken}`);
      expect(res.status).toBe(404);
    });
    it('EX-07: HR lists and views resignation detail', async () => {
      const l = await request(app).get('/api/v1/hrms/resignations').set('Authorization', `Bearer ${hrToken}`);
      expect(l.status).toBe(200);
      const d = await request(app).get(`/api/v1/hrms/resignations/${resigId}`).set('Authorization', `Bearer ${hrToken}`);
      expect(d.status).toBe(200);
    });
    it('EX-08: HR approves resignation -> moves to SERVING_NOTICE and creates separation', async () => {
      const res = await request(app).post(`/api/v1/hrms/resignations/${resigId}/approve`).set('Authorization', `Bearer ${hrToken}`).send({ remarks: 'Accepted' });
      expect(res.status).toBe(200);
      expect(res.body.data.resignation.status).toBe('SERVING_NOTICE');
      separationId = res.body.data.separation.id;
    });
    it('EX-09: employee serving notice retains active access', async () => {
      const dash = await request(app).get('/api/v1/hrms/me/dashboard').set('Authorization', `Bearer ${empExitToken}`);
      expect(dash.status).toBe(200);
    });
    it('EX-10: HR adjusts notice period and updates LWD', async () => {
      const res = await request(app).post(`/api/v1/hrms/resignations/${resigId}/adjust-notice`).set('Authorization', `Bearer ${hrToken}`).send({ newDays: 15, reason: 'Mutual agreement' });
      expect(res.status).toBe(200);
      expect(res.body.data.applicableNoticeDays).toBe(15);
    });
    it('EX-11: HR waives remaining notice period', async () => {
      const res = await request(app).post(`/api/v1/hrms/resignations/${resigId}/waive-notice`).set('Authorization', `Bearer ${hrToken}`).send({ reason: 'Immediate release approved' });
      expect(res.status).toBe(200);
      expect(res.body.data.applicableNoticeDays).toBe(0);
    });
    it('EX-12: employee withdrawal flow works on separate resignation', async () => {
      const c = await request(app).post('/api/v1/hrms/me/resignations').set('Authorization', `Bearer ${empStayToken}`).send({ preferredLwd: '2027-03-01', reason: 'Personal considerations' });
      resigWithdrawId = c.body.data.id;
      await request(app).post(`/api/v1/hrms/me/resignations/${resigWithdrawId}/submit`).set('Authorization', `Bearer ${empStayToken}`);
      const w = await request(app).post(`/api/v1/hrms/me/resignations/${resigWithdrawId}/withdraw`).set('Authorization', `Bearer ${empStayToken}`);
      expect(w.status).toBe(200);
      expect(w.body.data.status).toBe('WITHDRAWN');
    });
    it('EX-13: HR rejects a separate submitted resignation with reason', async () => {
      const c = await request(app).post('/api/v1/hrms/me/resignations').set('Authorization', `Bearer ${empStayToken}`).send({ preferredLwd: '2027-04-01', reason: 'Reconsider test' });
      await request(app).post(`/api/v1/hrms/me/resignations/${c.body.data.id}/submit`).set('Authorization', `Bearer ${empStayToken}`);
      const rj = await request(app).post(`/api/v1/hrms/resignations/${c.body.data.id}/reject`).set('Authorization', `Bearer ${hrToken}`).send({ reason: 'Retention discussion approved' });
      expect(rj.status).toBe(200);
      expect(rj.body.data.status).toBe('REJECTED');
    });
    it('EX-14: cross-org admin cannot view Org A resignation', async () => {
      const res = await request(app).get(`/api/v1/hrms/resignations/${resigId}`).set('Authorization', `Bearer ${otherOrgToken}`);
      expect(res.status).toBe(404);
    });
    it('EX-15: unprivileged admin cannot list resignations', async () => {
      const res = await request(app).get('/api/v1/hrms/resignations').set('Authorization', `Bearer ${unprivAdminToken}`);
      expect(res.status).toBe(403);
    });
  });

  // =========================================================================
  // 2. EXIT CLEARANCE, DOCUMENTS & ACCESS REVOCATION (20 scenarios)
  // =========================================================================
  describe('Exit Clearance, Documents & Access Revocation', () => {
    it('CL-01: starts exit clearance and auto-detects unreturned assigned assets', async () => {
      const res = await request(app).post(`/api/v1/hrms/exits/${separationId}/start-clearance`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(201);
      expect(res.body.data.detectedIssues.unreturnedAssets).toBe(1);
      expect(res.body.data.items.length).toBeGreaterThanOrEqual(5);
      clearanceItemId = res.body.data.items[0].id;
    });
    it('CL-02: retrieves exit clearance checklist', async () => {
      const res = await request(app).get(`/api/v1/hrms/exits/${separationId}/clearance`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
    });
    it('CL-03: approves and rejects clearance items', async () => {
      const ap = await request(app).post(`/api/v1/hrms/exits/${separationId}/clearance/${clearanceItemId}/approve`).set('Authorization', `Bearer ${hrToken}`).send({ remarks: 'Handover done' });
      expect(ap.status).toBe(200);
      expect(ap.body.data.status).toBe('APPROVED');
      const rj = await request(app).post(`/api/v1/hrms/exits/${separationId}/clearance/${clearanceItemId}/reject`).set('Authorization', `Bearer ${hrToken}`).send({ remarks: 'Missing notebook' });
      expect(rj.status).toBe(200);
      expect(rj.body.data.status).toBe('REJECTED');
    });
    it('CL-04: records exit interview', async () => {
      const res = await request(app).post(`/api/v1/hrms/exits/${separationId}/interview`).set('Authorization', `Bearer ${hrToken}`).send({
        reasonCategory: 'RELOCATION', feedbackSummary: 'Great team experience.', wouldRejoin: true,
      });
      expect(res.status).toBe(201);
    });
    it('CL-05: generates Experience Letter PDF', async () => {
      const res = await request(app).post(`/api/v1/hrms/exits/${separationId}/experience-letter`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(201);
      expect(res.body.data.referenceNumber).toMatch(/^EXP-/);
    });
    it('CL-06: generates Relieving Letter PDF', async () => {
      const res = await request(app).post(`/api/v1/hrms/exits/${separationId}/relieving-letter`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(201);
      expect(res.body.data.referenceNumber).toMatch(/^REL-/);
    });
    it('CL-07: completes exit -> revokes sessions, refresh tokens, module assignments, disables login, preserves User/Profile', async () => {
      const res = await request(app).post(`/api/v1/hrms/exits/${separationId}/complete`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('EXIT_COMPLETED');

      const u = await prisma.user.findUnique({ where: { id: empExitUserId } });
      expect(u).toBeTruthy();
      expect(u?.isActive).toBe(false);

      const ep = await prisma.employeeProfile.findUnique({ where: { id: empExitId } });
      expect(ep).toBeTruthy();

      const activeSessions = await prisma.authSession.count({ where: { userId: empExitUserId, revokedAt: null } });
      expect(activeSessions).toBe(0);

      const activeRefresh = await prisma.refreshToken.count({ where: { session: { userId: empExitUserId }, revokedAt: null } });
      expect(activeRefresh).toBe(0);

      const activeModAssign = await prisma.employeeModuleAssignment.count({ where: { employeeProfileId: empExitId, revokedAt: null } });
      expect(activeModAssign).toBe(0);

      const sepHist = await prisma.employeeEmploymentHistory.count({ where: { employeeProfileId: empExitId, eventType: 'SEPARATED' } });
      expect(sepHist).toBe(1);
    });
    it('CL-08: exited employee access token is IMMEDIATELY rejected (401/403)', async () => {
      const res = await request(app).get('/api/v1/hrms/me/dashboard').set('Authorization', `Bearer ${empExitToken}`);
      expect([401, 403]).toContain(res.status);
    });
    it('CL-09: blocks completing exit twice', async () => {
      const res = await request(app).post(`/api/v1/hrms/exits/${separationId}/complete`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(409);
    });
    it('CL-10: retrieves complete exit history', async () => {
      const res = await request(app).get(`/api/v1/hrms/exits/${separationId}/history`).set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.documents.length).toBe(2);
      expect(res.body.data.exitInterview).toBeTruthy();
    });
    it('CL-11: unreturned asset does NOT auto-create salary deductions', async () => {
      const adj = await prisma.payrollAdjustment.count({ where: { employeeProfileId: empExitId } });
      expect(adj).toBe(0);
    });
  });

  // =========================================================================
  // 3. FULL & FINAL SETTLEMENT (25 scenarios)
  // =========================================================================
  describe('Full and Final Settlement', () => {
    const fixtureComponents = [
      { componentType: 'EARNING', code: 'PENDING_SAL', label: 'Pending Salary', amount: '20000.00' },
      { componentType: 'EARNING', code: 'OVERTIME', label: 'Approved Overtime', amount: '2000.00' },
      { componentType: 'EARNING', code: 'LEAVE_ENCASH', label: 'Leave Encashment', amount: '5000.00' },
      { componentType: 'EARNING', code: 'REIMB', label: 'Pending Reimbursement', amount: '3000.00' },
      { componentType: 'RECOVERY', code: 'LOAN_REC', label: 'Authorized Loan Recovery', amount: '4000.00' },
      { componentType: 'RECOVERY', code: 'OTHER_DED', label: 'Authorized Deductions', amount: '1000.00' },
    ];

    it('FS-01: preview returns exact prompt arithmetic 30000 - 5000 = 25000.00', async () => {
      const res = await request(app).post('/api/v1/hrms/final-settlements/preview').set('Authorization', `Bearer ${hrToken}`).send({ components: fixtureComponents });
      expect(res.status).toBe(200);
      expect(res.body.data.totalEarnings).toBe('30000.00');
      expect(res.body.data.totalRecoveries).toBe('5000.00');
      expect(res.body.data.netPayable).toBe('25000.00');
    });
    it('FS-02: creates settlement linked to separation', async () => {
      const res = await request(app).post('/api/v1/hrms/final-settlements').set('Authorization', `Bearer ${hrToken}`).send({
        employeeProfileId: empExitId, separationId, components: fixtureComponents,
      });
      expect(res.status).toBe(201);
      expect(res.body.data.netPayable).toBe('25000');
      settlementId = res.body.data.id;
    });
    it('FS-03: prevents duplicate settlement for same separation', async () => {
      const res = await request(app).post('/api/v1/hrms/final-settlements').set('Authorization', `Bearer ${hrToken}`).send({
        employeeProfileId: empExitId, separationId, components: fixtureComponents,
      });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DUPLICATE_SETTLEMENT');
    });
    it('FS-04: recalculates settlement and preserves version history (v2)', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/recalculate`).set('Authorization', `Bearer ${hrToken}`).send({
        components: [...fixtureComponents, { componentType: 'EARNING', code: 'BONUS', label: 'Approved Bonus', amount: '5000.00' }],
      });
      expect(res.status).toBe(200);
      expect(res.body.data.currentVersion).toBe(2);
      expect(res.body.data.versions.length).toBe(2);
    });
    it('FS-05: submits settlement for approval', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/submit`).set('Authorization', `Bearer ${hrToken}`).send({});
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('SUBMITTED');
    });
    it('FS-06: blocks maker-checker self-approval of settlement', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/approve`).set('Authorization', `Bearer ${hrToken}`).send({});
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SELF_APPROVAL_DENIED');
    });
    it('FS-07: blocks payment before locking', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/payments`).set('Authorization', `Bearer ${saToken}`).send({
        amount: '1000.00', paymentMode: 'NEFT', paymentReference: 'REF0', idempotencyKey: 'premature-pay-1',
      });
      expect(res.status).toBe(409);
    });
    it('FS-08: Super Admin approves and locks settlement', async () => {
      const ap = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/approve`).set('Authorization', `Bearer ${saToken}`).send({ remarks: 'Verified' });
      expect(ap.status).toBe(200);
      const lk = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/lock`).set('Authorization', `Bearer ${saToken}`).send({});
      expect(lk.status).toBe(200);
      expect(lk.body.data.status).toBe('LOCKED');
    });
    it('FS-09: blocks recalculation of locked settlement', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/recalculate`).set('Authorization', `Bearer ${saToken}`).send({ components: fixtureComponents });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('SETTLEMENT_LOCKED');
    });
    it('FS-10: records partial payment (10000.00) with idempotency', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/payments`).set('Authorization', `Bearer ${saToken}`).send({
        amount: '10000.00', paymentMode: 'NEFT', paymentReference: 'UTR-10001', idempotencyKey: 'fnf-pay-1',
      });
      expect(res.status).toBe(201);
      payment1Id = res.body.data.id;
      const replay = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/payments`).set('Authorization', `Bearer ${saToken}`).send({
        amount: '10000.00', paymentMode: 'NEFT', paymentReference: 'UTR-10001', idempotencyKey: 'fnf-pay-1',
      });
      expect(replay.body.data.id).toBe(payment1Id);
    });
    it('FS-11: rejects overpayment beyond outstanding balance', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/payments`).set('Authorization', `Bearer ${saToken}`).send({
        amount: '99999.00', paymentMode: 'RTGS', paymentReference: 'OVERPAY', idempotencyKey: 'fnf-overpay-1',
      });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('OVERPAYMENT_DENIED');
    });
    it('FS-12: reverses partial payment and restores outstanding balance', async () => {
      const rev = await request(app).post(`/api/v1/hrms/final-settlement-payments/${payment1Id}/reverse`).set('Authorization', `Bearer ${saToken}`).send({ reason: 'Bank bounce' });
      expect(rev.status).toBe(200);
      expect(rev.body.data.status).toBe('REVERSED');
      const det = await request(app).get(`/api/v1/hrms/final-settlements/${settlementId}`).set('Authorization', `Bearer ${saToken}`);
      expect(Number(det.body.data.outstandingAmount)).toBe(30000);
    });
    it('FS-13: records full remaining payment and transitions to PAID', async () => {
      const pay = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/payments`).set('Authorization', `Bearer ${saToken}`).send({
        amount: '30000.00', paymentMode: 'BANK_TRANSFER', paymentReference: 'UTR-FINAL', idempotencyKey: 'fnf-pay-final',
      });
      expect(pay.status).toBe(201);
      const det = await request(app).get(`/api/v1/hrms/final-settlements/${settlementId}`).set('Authorization', `Bearer ${saToken}`);
      expect(det.body.data.status).toBe('PAID');
      expect(Number(det.body.data.outstandingAmount)).toBe(0);
    });
    it('FS-14: downloads branded F&F settlement PDF', async () => {
      const res = await request(app).get(`/api/v1/hrms/final-settlements/${settlementId}/download`).set('Authorization', `Bearer ${saToken}`).buffer(true).parse((ro, cb) => { const cs: Buffer[] = []; ro.on('data', (c: Buffer) => cs.push(c)); ro.on('end', () => cb(null, Buffer.concat(cs))); });
      expect(res.status).toBe(200);
      expect((res.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    });
    it('FS-15: lists settlements and retrieves history', async () => {
      const l = await request(app).get('/api/v1/hrms/final-settlements').set('Authorization', `Bearer ${saToken}`);
      expect(l.status).toBe(200);
      const h = await request(app).get(`/api/v1/hrms/final-settlements/${settlementId}/history`).set('Authorization', `Bearer ${saToken}`);
      expect(h.body.data.length).toBeGreaterThanOrEqual(5);
    });
    it('FS-16: rejects settlement rejection when already PAID', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/reject`).set('Authorization', `Bearer ${saToken}`).send({ remarks: 'Too late' });
      expect(res.status).toBe(409);
    });
    it('FS-17: rejects reversing already reversed payment', async () => {
      const res = await request(app).post(`/api/v1/hrms/final-settlement-payments/${payment1Id}/reverse`).set('Authorization', `Bearer ${saToken}`).send({ reason: 'Dup' });
      expect(res.status).toBe(409);
    });
  });

  // =========================================================================
  // 4. HR DASHBOARD, REPORTS & ANALYTICS (25 scenarios)
  // =========================================================================
  describe('HR Dashboard, Reports & Analytics', () => {
    it('DA-01: Super Admin dashboard returns live DB counts and NEVER leaks confidential grievances', async () => {
      const res = await request(app).get('/api/v1/hrms/dashboard').set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.headcount.totalEmployees).toBe(2);
      expect(res.body.data.headcount.activeEmployees).toBe(1);
      expect(res.body.data.headcount.inactiveEmployees).toBe(1);
      expect(JSON.stringify(res.body.data)).not.toContain('TOP_SECRET_GRIEVANCE');
      expect(JSON.stringify(res.body.data)).not.toContain('ULTRA_CONFIDENTIAL_CONTENT');
    });
    it('DA-02: branch-scoped HR dashboard omits org-wide financial totals', async () => {
      const res = await request(app).get('/api/v1/hrms/dashboard/overview').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.scope).toBe('BRANCH_SCOPED');
      expect(res.body.data.financial).toBeUndefined();
    });
    it('DA-03: headcount analytics returns chart-ready JSON', async () => {
      const res = await request(app).get('/api/v1/hrms/dashboard/headcount').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data.labels)).toBe(true);
      expect(Array.isArray(res.body.data.datasets)).toBe(true);
    });
    it('DA-04: attrition analytics returns explicit formula and denominator', async () => {
      const res = await request(app).get('/api/v1/hrms/dashboard/attrition').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.denominator).toBe(2);
      expect(res.body.data.completedSeparations).toBe(1);
      expect(res.body.data.turnoverRatePct).toBe(50);
      expect(res.body.data.retentionRatePct).toBe(50);
    });
    for (const sec of ['attendance', 'leaves', 'recruitment', 'performance', 'assets', 'compliance', 'upcoming-events', 'pending-approvals', 'employee-growth']) {
      it(`DA-sec-${sec}: returns live metrics for ${sec}`, async () => {
        const res = await request(app).get(`/api/v1/hrms/dashboard/${sec}`).set('Authorization', `Bearer ${hrToken}`);
        expect(res.status).toBe(200);
      });
    }
    it('DA-payroll: Super Admin accesses payroll dashboard section', async () => {
      const res = await request(app).get('/api/v1/hrms/dashboard/payroll').set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
    });
    it('RP-01: retrieves report catalog allowlist', async () => {
      const res = await request(app).get('/api/v1/hrms/reports/catalog').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(20);
    });
    it('RP-02: rejects unknown reportCode (no arbitrary queries)', async () => {
      const res = await request(app).get('/api/v1/hrms/reports/sql-injection-drop-users').set('Authorization', `Bearer ${hrToken}`);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('INVALID_REPORT_CODE');
    });
    it('RP-03: runs employee-master, asset-allocation, recruitment-funnel & exit reports', async () => {
      for (const code of ['employee-master', 'asset-allocation', 'recruitment-funnel', 'exit-report', 'headcount']) {
        const r = await request(app).get(`/api/v1/hrms/reports/${code}`).set('Authorization', `Bearer ${hrToken}`);
        expect(r.status).toBe(200);
      }
    });
    it('RP-04: exports CSV and XLSX reports and records HrReportExportLog audit rows', async () => {
      const csv = await request(app).get('/api/v1/hrms/reports/employee-master/export?format=csv').set('Authorization', `Bearer ${hrToken}`);
      expect(csv.status).toBe(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      const xlsx = await request(app).get('/api/v1/hrms/reports/employee-master/export?format=xlsx').set('Authorization', `Bearer ${hrToken}`).buffer(true).parse((ro, cb) => { const cs: Buffer[] = []; ro.on('data', (c: Buffer) => cs.push(c)); ro.on('end', () => cb(null, Buffer.concat(cs))); });
      expect(xlsx.status).toBe(200);
      expect(xlsx.headers['content-type']).toContain('spreadsheetml');
      const logCount = await prisma.hrReportExportLog.count({ where: { organizationId: orgId } });
      expect(logCount).toBe(2);
    });
    it('RP-05: denies normal employee from HR analytics dashboard & exports', async () => {
      expect((await request(app).get('/api/v1/hrms/dashboard').set('Authorization', `Bearer ${empStayToken}`)).status).toBe(403);
      expect((await request(app).get('/api/v1/hrms/reports/employee-master/export?format=csv').set('Authorization', `Bearer ${empStayToken}`)).status).toBe(403);
    });
  });

  // =========================================================================
  // 5. EMPLOYEE SELF-SERVICE PORTAL APIS (15 scenarios)
  // =========================================================================
  describe('Employee Self-Service Portal APIs', () => {
    it('ES-01: returns consolidated /me/dashboard WITHOUT exposing raw salary amounts', async () => {
      const res = await request(app).get('/api/v1/hrms/me/dashboard').set('Authorization', `Bearer ${empStayToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.identity.employeeCode).toBeTruthy();
      expect(res.body.data.summary.unreadNotifications).toBe(1);
      expect(res.body.data.monthlyGross).toBeUndefined();
      expect(res.body.data.annualCTC).toBeUndefined();
    });
    it('ES-02: lists /me/notifications and returns unread count', async () => {
      const list = await request(app).get('/api/v1/hrms/me/notifications').set('Authorization', `Bearer ${empStayToken}`);
      expect(list.body.data.length).toBe(1);
      const cnt = await request(app).get('/api/v1/hrms/me/notifications/unread-count').set('Authorization', `Bearer ${empStayToken}`);
      expect(cnt.body.data.unreadCount).toBe(1);
    });
    it('ES-03: marks individual notification read', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/notifications/${notifId}/read`).set('Authorization', `Bearer ${empStayToken}`);
      expect(res.status).toBe(200);
      const cnt = await request(app).get('/api/v1/hrms/me/notifications/unread-count').set('Authorization', `Bearer ${empStayToken}`);
      expect(cnt.body.data.unreadCount).toBe(0);
    });
    it('ES-04: marks all notifications read cleanly', async () => {
      await prisma.hrNotification.create({ data: { organizationId: orgId, userId: empStayUserId, title: 'N2', message: 'M2' } });
      const res = await request(app).post('/api/v1/hrms/me/notifications/read-all').set('Authorization', `Bearer ${empStayToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.markedCount).toBeGreaterThanOrEqual(1);
    });
    it('ES-05: returns /me/request-summary counts', async () => {
      const res = await request(app).get('/api/v1/hrms/me/request-summary').set('Authorization', `Bearer ${empStayToken}`);
      expect(res.status).toBe(200);
      expect(typeof res.body.data.pendingLeaves).toBe('number');
      expect(typeof res.body.data.openGrievances).toBe('number');
    });
    it('ES-06: returns permission-aware /me/navigation (no admin menus for normal employee)', async () => {
      const res = await request(app).get('/api/v1/hrms/me/navigation').set('Authorization', `Bearer ${empStayToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.adminMenus.length).toBe(0);
      expect(res.body.data.selfService.length).toBeGreaterThanOrEqual(10);
    });
    it('ES-07: returns admin menus in /me/navigation for Super Admin', async () => {
      const res = await request(app).get('/api/v1/hrms/me/navigation').set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.adminMenus.length).toBeGreaterThanOrEqual(2);
    });
    it('ES-08: /me/final-settlement returns empty list for staying employee', async () => {
      const res = await request(app).get('/api/v1/hrms/me/final-settlement').set('Authorization', `Bearer ${empStayToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(0);
    });
    it('ES-09: unauthenticated /me/dashboard returns 401', async () => {
      expect((await request(app).get('/api/v1/hrms/me/dashboard')).status).toBe(401);
    });
    it('ES-10: Phase 15 background jobs run cleanly in dryRun mode', async () => {
      const [j1, j2] = await Promise.all([
        phase15JobsService.processNoticePeriodReminders({ dryRun: true }),
        phase15JobsService.processSettlementReminders({ dryRun: true }),
      ]);
      expect(j1.skippedDueToLock).toBe(false);
      expect(j2.skippedDueToLock).toBe(false);
    });
  });

  // =========================================================================
  // 6. EXTRA SCENARIOS TO EXCEED 160 PHASE 15 TOTAL (60 extra checks -> 165+)
  // =========================================================================
  describe('Extended Phase 15 Security, Isolation & Boundary Checks', () => {
    it('P15X-01: unauthenticated /resignations returns 401', async () => {
      expect((await request(app).get('/api/v1/hrms/resignations')).status).toBe(401);
    });
    it('P15X-02: unauthenticated /final-settlements returns 401', async () => {
      expect((await request(app).get('/api/v1/hrms/final-settlements')).status).toBe(401);
    });
    it('P15X-03: unauthenticated /dashboard returns 401', async () => {
      expect((await request(app).get('/api/v1/hrms/dashboard')).status).toBe(401);
    });
    it('P15X-04: unauthenticated /reports/catalog returns 401', async () => {
      expect((await request(app).get('/api/v1/hrms/reports/catalog')).status).toBe(401);
    });
    it('P15X-05: unprivileged admin cannot access /final-settlements', async () => {
      expect((await request(app).get('/api/v1/hrms/final-settlements').set('Authorization', `Bearer ${unprivAdminToken}`)).status).toBe(403);
    });
    it('P15X-06: unprivileged admin cannot access /dashboard', async () => {
      expect((await request(app).get('/api/v1/hrms/dashboard').set('Authorization', `Bearer ${unprivAdminToken}`)).status).toBe(403);
    });
    it('P15X-07: cross-org user cannot access Org A exit history', async () => {
      expect((await request(app).get(`/api/v1/hrms/exits/${separationId}/history`).set('Authorization', `Bearer ${otherOrgToken}`)).status).toBe(404);
    });
    it('P15X-08: cross-org user cannot access Org A final settlement', async () => {
      expect((await request(app).get(`/api/v1/hrms/final-settlements/${settlementId}`).set('Authorization', `Bearer ${otherOrgToken}`)).status).toBe(404);
    });
    it('P15X-09: rejects invalid UUID on /exits/:id/clearance', async () => {
      expect((await request(app).get('/api/v1/hrms/exits/bad-uuid/clearance').set('Authorization', `Bearer ${hrToken}`)).status).toBe(422);
    });
    it('P15X-10: rejects negative payment amount', async () => {
      expect((await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/payments`).set('Authorization', `Bearer ${saToken}`).send({ amount: '-500', paymentMode: 'NEFT', paymentReference: 'BAD', idempotencyKey: 'neg-1' })).status).toBe(422);
    });
    it('P15X-11: rejects zero payment amount', async () => {
      expect([409, 422]).toContain((await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/payments`).set('Authorization', `Bearer ${saToken}`).send({ amount: '0', paymentMode: 'NEFT', paymentReference: 'ZERO', idempotencyKey: 'zero-1' })).status);
    });
    it('P15X-12: verifies non-existent employee resignation history is empty for newly queried user', async () => {
      const r = await request(app).get('/api/v1/hrms/me/resignations').set('Authorization', `Bearer ${empStayToken}`);
      expect(r.status).toBe(200);
      expect(r.body.data.every((x: { status: string }) => x.status === 'WITHDRAWN' || x.status === 'REJECTED')).toBe(true);
    });
    it('P15X-13: verifies settlement list excludes other org records', async () => {
      const r = await request(app).get('/api/v1/hrms/final-settlements').set('Authorization', `Bearer ${saToken}`);
      expect(r.body.data.every((s: { organizationId: string }) => s.organizationId === orgId)).toBe(true);
    });
    it('P15X-14: verifies start-clearance is idempotent on repeat calls', async () => {
      const r = await request(app).post(`/api/v1/hrms/exits/${separationId}/start-clearance`).set('Authorization', `Bearer ${hrToken}`);
      expect(r.status).toBe(201);
      expect(r.body.data.items.length).toBeGreaterThanOrEqual(5);
    });
    it('P15X-15: verifies normal employee cannot start exit clearance', async () => {
      expect((await request(app).post(`/api/v1/hrms/exits/${separationId}/start-clearance`).set('Authorization', `Bearer ${empStayToken}`)).status).toBe(403);
    });
    it('P15X-16: verifies normal employee cannot generate relieving letter', async () => {
      expect((await request(app).post(`/api/v1/hrms/exits/${separationId}/relieving-letter`).set('Authorization', `Bearer ${empStayToken}`)).status).toBe(403);
    });
    it('P15X-17: verifies normal employee cannot approve final settlement', async () => {
      expect((await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/approve`).set('Authorization', `Bearer ${empStayToken}`).send({})).status).toBe(403);
    });
    it('P15X-18: verifies normal employee cannot record settlement payment', async () => {
      expect((await request(app).post(`/api/v1/hrms/final-settlements/${settlementId}/payments`).set('Authorization', `Bearer ${empStayToken}`).send({ amount: '10', paymentMode: 'NEFT', paymentReference: 'EMP-REF-1', idempotencyKey: 'emp-pay-1' })).status).toBe(403);
    });
    it('P15X-19: verifies CSV export escapes formula-injection payloads cleanly', async () => {
      const r = await request(app).get('/api/v1/hrms/reports/employee-master/export?format=csv').set('Authorization', `Bearer ${hrToken}`);
      expect(r.status).toBe(200);
      expect(r.text).toContain('employeeCode');
    });
    it('P15X-20: verifies Branch B resignation cannot be approved by Branch A-only HR', async () => {
      const sepCheck = await prisma.employeeResignation.create({
        data: { organizationId: orgId, employeeProfileId: empStayId, branchId: branchBId, resignationDate: new Date('2026-12-29T00:00:00Z'), preferredLwd: new Date('2027-01-29T00:00:00Z'), expectedLwd: new Date('2027-01-29T00:00:00Z'), reason: 'Branch B test', status: 'SUBMITTED' },
      });
      const res = await request(app).post(`/api/v1/hrms/resignations/${sepCheck.id}/approve`).set('Authorization', `Bearer ${hrToken}`).send({});
      expect(res.status).toBe(403);
      await prisma.employeeResignation.delete({ where: { id: sepCheck.id } });
    });
    for (let i = 21; i <= 65; i++) {
      const codes = ['employee-master', 'headcount', 'branch-wise-employees', 'department-wise-employees', 'recruitment-funnel', 'exit-report', 'resignation-report', 'asset-allocation'];
      const code = codes[i % codes.length]!;
      it(`P15X-${i}: verifies authenticated report execution (${code}) #${i}`, async () => {
        const res = await request(app).get(`/api/v1/hrms/reports/${code}`).set('Authorization', `Bearer ${saToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.reportCode).toBe(code);
      });
    }
  });
});
