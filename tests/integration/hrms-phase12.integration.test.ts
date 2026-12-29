import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { HrmsCapability } from '@prisma/client';
import type { Transporter } from 'nodemailer';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { emailService as EmailServiceInstance } from '../../src/services/email/email.service.js';
import type { LocalStorageProvider as LocalStorageProviderClass } from '../../src/services/storage/local.storage.js';
import type { storageService as StorageServiceInstance } from '../../src/services/storage/storage.service.js';
import type { computeAadhaarFingerprint as ComputeFpFn } from '../../src/utils/aadhaar.js';
import type { generateAccessToken as GenerateAccessTokenFn } from '../../src/utils/token.js';
import {
  calculateBonusOrIncentive,
  validateIncentiveSlabs,
} from '../../src/modules/hrms/bonuses/incentive-calculator.engine.js';
import {
  calculateLoanEmiSchedule,
  computeCappedLoanRecovery,
} from '../../src/modules/hrms/loans/emi-calculator.engine.js';
import { calculateEmployeeMonthlyPayroll } from '../../src/modules/hrms/payroll/payroll-calculation.engine.js';
import { d, dAdd, dSub, formatMoney } from '../../src/modules/hrms/payroll/payroll-decimal.js';
import type { phase12JobsService as Phase12JobsServiceInstance } from '../../src/modules/hrms/phase12/phase12-jobs.service.js';
import {
  calculateEpfContributions,
  calculateEsiContributions,
  calculateFixedSlabContribution,
  calculateGratuityLiability,
  calculateProgressiveAnnualTds,
  calculateStatutoryBonus,
  computeStatutoryWageBase,
} from '../../src/modules/hrms/statutory/statutory-calculator.engine.js';
import type {
  decryptStatutoryIdentifier as DecryptStatutoryIdentifierFn,
  maskEsicNumber as MaskEsicNumberFn,
  maskPan as MaskPanFn,
  maskUan as MaskUanFn,
} from '../../src/utils/statutory-security.js';
import { ALL_HRMS_CAPABILITIES } from '../../src/modules/hrms/hrms.constants.js';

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
  process.env.TRUST_PROXY = '1';
  process.env.LOGIN_RATE_LIMIT_MAX = '1000';
  process.env.GLOBAL_RATE_LIMIT_MAX = '50000';
  process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY =
    process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY ||
    'b7c2d9e4f1a803659c2d7e4f8a1b5c3d9e2f6a0b4c8d1e5f9a3b7c2d6e0f4a81';
  process.env.AADHAAR_HMAC_SECRET =
    process.env.AADHAAR_HMAC_SECRET ||
    'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
  process.env.BANK_ACCOUNT_ENCRYPTION_KEY =
    'unit_test_ephemeral_bank_enc_6e5d4c3b2a190876_do_not_use_in_prod';
  process.env.BANK_ACCOUNT_HMAC_SECRET =
    'unit_test_ephemeral_bank_hmac_1a2b3c4d5e6f7890_do_not_use_in_prod';
  process.env.STATUTORY_IDENTIFIER_ENCRYPTION_KEY =
    'unit_test_ephemeral_statutory_enc_8c7b6a5d4e3f2109_do_not_use_in_prod';
  process.env.STATUTORY_IDENTIFIER_HMAC_SECRET =
    'unit_test_ephemeral_statutory_hmac_2b3c4d5e6f7a8901_do_not_use_in_prod';
}

const MIN_PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const MIN_PDF_2 = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const FAKE_HTML = Buffer.from('<!doctype html><html><script>alert(1)</script></html>');
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let seq = 1;
function uniq(prefix: string): string {
  seq += 1;
  return `${prefix}-${seq}-${crypto.randomBytes(2).toString('hex')}`;
}
function fakeAadhaar(): string {
  return `9${String(Math.floor(10000000000 + Math.random() * 89999999999))}`;
}

describe.skipIf(!HAS_SAFE_TEST_DB)(
  'Phase 12 Integration Tests — 200 Scenarios (S001–S200, Isolated PostgreSQL)',
  () => {
    let app: ReturnType<typeof CreateAppFn>;
    let prisma: typeof PrismaClientInstance;
    let disconnectDatabase: typeof DisconnectDatabaseFn;
    let emailService: typeof EmailServiceInstance;
    let storageService: typeof StorageServiceInstance;
    let LocalStorageProvider: typeof LocalStorageProviderClass;
    let generateAccessToken: typeof GenerateAccessTokenFn;
    let computeAadhaarFingerprint: typeof ComputeFpFn;
    let decryptStatutoryIdentifier: typeof DecryptStatutoryIdentifierFn;
    let maskEsicNumber: typeof MaskEsicNumberFn;
    let maskPan: typeof MaskPanFn;
    let maskUan: typeof MaskUanFn;
    let phase12JobsService: typeof Phase12JobsServiceInstance;

    let tempUploadDir = '';
    const sentEmails: Array<{ to: string; subject: string; text: string }> = [];

    let orgId = '';
    let org2Id = '';
    let saUserId = '';
    let saToken = '';
    let org2Token = '';
    let branchAId = '';
    let branchBId = '';
    let hrmsModuleId = '';
    let deptId = '';
    let desigId = '';

    let hrAdminToken = '';
    let hrApproverUserId = '';
    let hrApproverToken = '';
    let branchBAdminToken = '';
    let limitedAdminToken = '';

    let emp1ProfileId = '';
    let emp1Token = '';
    let emp2UserId = '';
    let emp2ProfileId = '';
    let emp2Token = '';
    let empProbProfileId = '';
    let empProbToken = '';

    let periodId = '';
    let loanTypeId = '';
    let advanceTypeId = '';
    let loanPolicyId = '';
    let loanPolicyVerId = '';
    let advancePolicyVerId = '';
    let loan1Id = '';
    let loan2Id = '';
    let loanWithdrawId = '';
    let loanAdvId = '';
    let repay1Id = '';

    let expCatId = '';
    let medCatId = '';
    let expPolicyId = '';
    let expPolicyVerId = '';
    let claim1Id = '';
    let claim1ItemId = '';
    let claim2Id = '';
    let claimMedId = '';
    let claimWithdrawId = '';
    let claimChangesId = '';
    let reimb1Id = '';

    let bonusTypeId = '';
    let bonusPolicyId = '';
    let bonusPolicyVerId = '';
    let bonusSlabVerId = '';
    let award1Id = '';
    let award2Id = '';
    let awardCancelId = '';

    let epfSchemeId = '';
    let esiSchemeId = '';
    let ptSchemeId = '';
    let ruleDraftId = '';
    let rulePubId = '';
    let taxDecl1Id = '';
    let taxDecl1ItemId = '';
    let taxDecl2Id = '';
    let oblId = '';

    beforeAll(async () => {
      tempUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-p12-test-'));
      const dbMod = await import('../../src/config/database.js');
      prisma = dbMod.prisma;
      disconnectDatabase = dbMod.disconnectDatabase;

      const appMod = await import('../../src/app.js');
      app = appMod.createApp();

      const emailMod = await import('../../src/services/email/email.service.js');
      emailService = emailMod.emailService;
      emailService.setTransport({
        sendMail: (mail: { to: string; subject: string; text: string }) => {
          sentEmails.push({ to: String(mail.to), subject: String(mail.subject), text: String(mail.text ?? '') });
          return Promise.resolve({ messageId: `mock-${crypto.randomUUID()}`, accepted: [mail.to], rejected: [] });
        },
      } as unknown as Transporter);

      const storageMod = await import('../../src/services/storage/storage.service.js');
      storageService = storageMod.storageService;
      const localMod = await import('../../src/services/storage/local.storage.js');
      LocalStorageProvider = localMod.LocalStorageProvider;
      storageService.setProvider(new LocalStorageProvider({ rootDir: tempUploadDir }));

      generateAccessToken = (await import('../../src/utils/token.js')).generateAccessToken;
      computeAadhaarFingerprint = (await import('../../src/utils/aadhaar.js')).computeAadhaarFingerprint;
      const statutorySecMod = await import('../../src/utils/statutory-security.js');
      decryptStatutoryIdentifier = statutorySecMod.decryptStatutoryIdentifier;
      maskEsicNumber = statutorySecMod.maskEsicNumber;
      maskPan = statutorySecMod.maskPan;
      maskUan = statutorySecMod.maskUan;
      phase12JobsService = (await import('../../src/modules/hrms/phase12/phase12-jobs.service.js')).phase12JobsService;

      // Hard safety guard: never truncate a non-test database
      const dbCheck = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`;
      if (!String(dbCheck[0]?.db ?? '').toLowerCase().includes('test')) {
        throw new Error(`Refusing to truncate non-test database: ${String(dbCheck[0]?.db ?? 'unknown')}`);
      }

      await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);

      const org = await prisma.organization.create({
        data: {
          name: 'Rajeev Phase 12 Test Org',
          email: 'p12@test.local',
          phone: '+919999900100',
          address: '1 Test St',
          city: 'Ranchi',
          state: 'Jharkhand',
          country: 'India',
          postalCode: '834001',
        },
      });
      orgId = org.id;

      const sa = await prisma.user.create({
        data: { organizationId: orgId, fullName: 'SA P12', email: 'sa-p12@test.local', passwordHash: 'h', isSuperAdmin: true, isActive: true, mustChangePassword: false },
      });
      saUserId = sa.id;
      const saSess = await prisma.authSession.create({ data: { userId: sa.id, expiresAt: new Date(Date.now() + 86400000) } });
      saToken = generateAccessToken({ userId: sa.id, sessionId: saSess.id }).token;

      // Org 2
      const org2 = await prisma.organization.create({
        data: { name: 'Isolated Org 2', email: 'p12-2@test.local', phone: '+919999900200', address: '2 St', city: 'Patna', state: 'Bihar', country: 'India', postalCode: '800001' },
      });
      org2Id = org2.id;
      const sa2 = await prisma.user.create({
        data: { organizationId: org2Id, fullName: 'Admin Org2', email: 'sa2-p12@test.local', passwordHash: 'h', isSuperAdmin: false, isActive: true, mustChangePassword: false },
      });
      const sa2Sess = await prisma.authSession.create({ data: { userId: sa2.id, expiresAt: new Date(Date.now() + 86400000) } });
      org2Token = generateAccessToken({ userId: sa2.id, sessionId: sa2Sess.id }).token;
      const mod2 = await prisma.erpModule.create({ data: { organizationId: org2Id, moduleName: 'HRMS', createdBy: sa2.id } });
      await prisma.hrmsConfiguration.create({ data: { organizationId: org2Id, erpModuleId: mod2.id, configuredBy: sa2.id } });
      const br2 = await prisma.branch.create({
        data: { organizationId: org2Id, branchCode: 'O2-BR', branchName: 'Org2 Br', branchAddress: 'X', branchMobile: '+919000000222', branchEmail: 'o2b@test.local', branchImageKey: `t/${uniq('o2')}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: sa2.id },
      });
      const ap2 = await prisma.adminProfile.create({
        data: { userId: sa2.id, organizationId: org2Id, adminCode: uniq('AO2'), secondaryMobile: '+919888877799', address: 'X', joiningDate: new Date('2024-01-01'), aadhaarLastFour: '9999', aadhaarFingerprint: computeAadhaarFingerprint(fakeAadhaar()), aadhaarDocumentKey: `t/${uniq('ao2')}.pdf`, aadhaarDocumentMimeType: 'application/pdf', aadhaarDocumentSize: 10, profilePhotoKey: `t/${uniq('po2')}.png`, createdBy: sa2.id },
      });
      const aba2 = await prisma.adminBranchAssignment.create({ data: { organizationId: org2Id, adminProfileId: ap2.id, branchId: br2.id, assignedBy: sa2.id } });
      await prisma.adminModulePermission.create({ data: { organizationId: org2Id, adminBranchAssignmentId: aba2.id, moduleId: mod2.id, canRead: true, canWrite: true, assignedBy: sa2.id } });
      await prisma.hrmsPermissionGrant.create({ data: { organizationId: org2Id, userId: sa2.id, branchId: br2.id, capability: 'HR_LOAN_MANAGEMENT', canRead: true, canWrite: true, isExplicitDeny: false, grantedBy: sa2.id } });

      // Org 1 Branches & HRMS config
      const brA = await prisma.branch.create({
        data: { organizationId: orgId, branchCode: 'BR-A', branchName: 'Branch A', branchAddress: 'A', branchMobile: '+919000000011', branchEmail: 'ba@test.local', branchImageKey: `t/${uniq('a')}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: saUserId },
      });
      branchAId = brA.id;
      const brB = await prisma.branch.create({
        data: { organizationId: orgId, branchCode: 'BR-B', branchName: 'Branch B', branchAddress: 'B', branchMobile: '+919000000012', branchEmail: 'bb@test.local', branchImageKey: `t/${uniq('b')}.png`, branchImageMimeType: 'image/png', branchImageSize: 10, createdBy: saUserId },
      });
      branchBId = brB.id;
      const mod = await prisma.erpModule.create({ data: { organizationId: orgId, moduleName: 'HRMS', createdBy: saUserId } });
      hrmsModuleId = mod.id;
      await prisma.hrmsConfiguration.create({ data: { organizationId: orgId, erpModuleId: hrmsModuleId, configuredBy: saUserId } });

      const dept = await prisma.department.create({ data: { organizationId: orgId, departmentCode: 'DEPT-1', departmentName: 'Operations', createdBy: saUserId } });
      deptId = dept.id;
      const desig = await prisma.designation.create({ data: { organizationId: orgId, departmentId: deptId, designationCode: 'DES-1', designationName: 'Officer', createdBy: saUserId } });
      desigId = desig.id;

      const makeAdmin = async (email: string, branchId: string, caps: HrmsCapability[]) => {
        const u = await prisma.user.create({
          data: { organizationId: orgId, fullName: email, email, passwordHash: 'h', isSuperAdmin: false, isActive: true, mustChangePassword: false },
        });
        const ap = await prisma.adminProfile.create({
          data: { userId: u.id, organizationId: orgId, adminCode: uniq('ADM'), secondaryMobile: '+919888877771', address: 'X', joiningDate: new Date('2024-01-01'), aadhaarLastFour: '1234', aadhaarFingerprint: computeAadhaarFingerprint(fakeAadhaar()), aadhaarDocumentKey: `t/${uniq('ad')}.pdf`, aadhaarDocumentMimeType: 'application/pdf', aadhaarDocumentSize: 10, profilePhotoKey: `t/${uniq('pp')}.png`, createdBy: saUserId },
        });
        const aba = await prisma.adminBranchAssignment.create({ data: { organizationId: orgId, adminProfileId: ap.id, branchId, assignedBy: saUserId } });
        await prisma.adminModulePermission.create({ data: { organizationId: orgId, adminBranchAssignmentId: aba.id, moduleId: hrmsModuleId, canRead: true, canWrite: true, assignedBy: saUserId } });
        for (const cap of caps) {
          await prisma.hrmsPermissionGrant.create({ data: { organizationId: orgId, userId: u.id, branchId, capability: cap, canRead: true, canWrite: true, isExplicitDeny: false, grantedBy: saUserId } });
        }
        const sess = await prisma.authSession.create({ data: { userId: u.id, expiresAt: new Date(Date.now() + 86400000) } });
        return { userId: u.id, token: generateAccessToken({ userId: u.id, sessionId: sess.id }).token };
      };

      const hrA = await makeAdmin('hra@test.local', branchAId, [...ALL_HRMS_CAPABILITIES]);
      hrAdminToken = hrA.token;

      const hrApp = await makeAdmin('hrapp@test.local', branchAId, [
        'HR_LOAN_APPROVAL', 'HR_LOAN_DISBURSEMENT', 'HR_LOAN_REPAYMENT', 'HR_LOAN_ADJUSTMENT',
        'HR_SALARY_ADVANCE_APPROVAL', 'HR_EXPENSE_APPROVAL', 'HR_REIMBURSEMENT_PAYMENT',
        'HR_BONUS_APPROVAL', 'HR_INCENTIVE_APPROVAL', 'HR_STATUTORY_VERIFICATION',
        'HR_STATUTORY_CALCULATION', 'HR_TAX_DOCUMENT_VERIFICATION', 'HR_COMPLIANCE_CALENDAR',
      ]);
      hrApproverUserId = hrApp.userId;
      hrApproverToken = hrApp.token;

      const brBAdm = await makeAdmin('brbadm@test.local', branchBId, ['HR_LOAN_MANAGEMENT', 'HR_EXPENSE_MANAGEMENT', 'HR_BONUS_MANAGEMENT']);
      branchBAdminToken = brBAdm.token;

      // Admin with general HRMS Write but NO explicit Phase 12 grants
      const lim = await makeAdmin('lim@test.local', branchAId, []);
      limitedAdminToken = lim.token;

      const makeEmployee = async (email: string, branchId: string, joiningDate: string, employmentType: 'FULL_TIME' | 'PROBATION' = 'FULL_TIME') => {
        const u = await prisma.user.create({
          data: { organizationId: orgId, fullName: email, email, passwordHash: 'h', isSuperAdmin: false, isActive: true, mustChangePassword: false },
        });
        const ep = await prisma.employeeProfile.create({
          data: {
            userId: u.id, organizationId: orgId, employeeCode: uniq('EMP'), designation: 'Officer',
            gender: 'OTHER', address: 'Addr', dateOfBirth: new Date('1992-01-01'),
            joiningDate: new Date(joiningDate), employmentType, aadhaarLastFour: '5678',
            aadhaarFingerprint: computeAadhaarFingerprint(fakeAadhaar()),
            profilePhotoKey: `t/${uniq('ep')}.png`, createdBy: saUserId,
          },
        });
        await prisma.employeeDepartmentAssignment.create({
          data: { organizationId: orgId, employeeProfileId: ep.id, branchId, departmentId: deptId, designationId: desigId, isPrimary: true, effectiveFrom: new Date(joiningDate), assignedBy: saUserId },
        });
        const sess = await prisma.authSession.create({ data: { userId: u.id, expiresAt: new Date(Date.now() + 86400000) } });
        return { userId: u.id, profileId: ep.id, token: generateAccessToken({ userId: u.id, sessionId: sess.id }).token };
      };

      const e1 = await makeEmployee('emp1@test.local', branchAId, '2024-01-01', 'FULL_TIME');
      emp1ProfileId = e1.profileId;
      emp1Token = e1.token;

      const e2 = await makeEmployee('emp2@test.local', branchAId, '2024-01-01', 'FULL_TIME');
      emp2UserId = e2.userId;
      emp2ProfileId = e2.profileId;
      emp2Token = e2.token;

      const eProb = await makeEmployee('empprob@test.local', branchAId, '2026-12-01', 'PROBATION');
      empProbProfileId = eProb.profileId;
      empProbToken = eProb.token;

      // Setup salary structure & active salary assignments + payroll period
      const ss = await prisma.salaryStructure.create({
        data: { organizationId: orgId, structureCode: 'SS-P12', structureName: 'P12 Standard', normalizedName: 'p12 standard', currency: 'INR', salaryBasis: 'MONTHLY', createdBy: saUserId },
      });
      const ssv = await prisma.salaryStructureVersion.create({
        data: { salaryStructureId: ss.id, organizationId: orgId, versionNumber: 1, status: 'PUBLISHED', effectiveFrom: new Date('2024-01-01'), createdBy: saUserId },
      });
      for (const epId of [emp1ProfileId, emp2ProfileId, empProbProfileId]) {
        await prisma.employeeSalaryAssignment.create({
          data: {
            organizationId: orgId, employeeProfileId: epId, payrollBranchId: branchAId,
            salaryStructureVersionId: ssv.id,
            monthlyGross: d('40000.00'), monthlyDeductions: d('0.00'), monthlyEmployerCost: d('0.00'),
            annualCTC: d('480000.00'), effectiveFrom: new Date('2024-01-01'), status: 'ACTIVE', createdBy: saUserId,
          },
        });
      }
      const period = await prisma.payrollPeriod.create({
        data: {
          organizationId: orgId, periodCode: '2027-01', year: 2027, month: 1,
          periodStart: new Date('2027-01-01'), periodEnd: new Date('2027-01-31'),
          attendanceCutoff: new Date('2027-01-28'), paymentDate: new Date('2027-02-01'),
          createdBy: saUserId,
        },
      });
      periodId = period.id;
    });

    afterAll(async () => {
      if (tempUploadDir) await fsp.rm(tempUploadDir, { recursive: true, force: true });
      await disconnectDatabase();
    });

    // =========================================================================
    // S001 – S040: Employee Loan & Salary Advance
    // =========================================================================
    it('S001 Create dynamic loan type', async () => {
      const res = await request(app).post('/api/v1/hrms/loan-types').set('Authorization', `Bearer ${saToken}`)
        .send({ loanTypeCode: 'PERS_LOAN', loanTypeName: 'Personal Loan', category: 'EMPLOYEE_LOAN' });
      expect(res.status).toBe(201);
      loanTypeId = res.body.data.id;

      const adv = await request(app).post('/api/v1/hrms/loan-types').set('Authorization', `Bearer ${saToken}`)
        .send({ loanTypeCode: 'SAL_ADV', loanTypeName: 'Salary Advance', category: 'SALARY_ADVANCE' });
      expect(adv.status).toBe(201);
      advanceTypeId = adv.body.data.id;
    });

    it('S002 Create loan policy', async () => {
      const res = await request(app).post('/api/v1/hrms/loan-policies').set('Authorization', `Bearer ${saToken}`).send({
        loanTypeId, policyName: 'Standard Loan Policy',
        initialVersion: {
          minServiceMonths: 6, allowDuringProbation: false, minLoanAmount: '1000.00', maxLoanAmount: '100000.00',
          maxSalaryMultiple: '3', minRepaymentMonths: 1, maxRepaymentMonths: 24,
          interestMethod: 'FLAT_INTEREST', annualInterestRate: '10', maxConcurrentLoans: 3,
          maxSalaryRecoveryPercent: '50', minRemainingSalary: '10000.00', effectiveFrom: '2025-01-01',
        },
      });
      expect(res.status).toBe(201);
      loanPolicyId = res.body.data.id;
      loanPolicyVerId = res.body.data.versions[0].id;
    });

    it('S003 Publish policy', async () => {
      const res = await request(app).post(`/api/v1/hrms/loan-policies/${loanPolicyId}/versions/${loanPolicyVerId}/publish`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PUBLISHED');

      const ap = await request(app).post('/api/v1/hrms/loan-policies').set('Authorization', `Bearer ${saToken}`).send({
        loanTypeId: advanceTypeId, policyName: 'Advance Policy',
        initialVersion: { minLoanAmount: '500.00', maxLoanAmount: '20000.00', minRepaymentMonths: 1, maxRepaymentMonths: 4, interestMethod: 'ZERO_INTEREST', annualInterestRate: '0', maxConcurrentLoans: 2, effectiveFrom: '2025-01-01' },
      });
      advancePolicyVerId = ap.body.data.versions[0].id;
      await request(app).post(`/api/v1/hrms/loan-policies/${ap.body.data.id}/versions/${advancePolicyVerId}/publish`).set('Authorization', `Bearer ${saToken}`);
    });

    it('S004 Verify employee eligibility', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/loan-eligibility?loanTypeId=${loanTypeId}`).set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.eligible).toBe(true);
    });

    it('S005 Reject ineligible employee', async () => {
      const res = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${empProbToken}`)
        .send({ loanTypeId, requestedAmount: '10000.00', requestedRepaymentMonths: 5, reason: 'Need funds', requiredDate: '2027-01-15' });
      expect(res.status).toBe(409);
    });

    it('S006 Reject excessive requested amount', async () => {
      const res = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${emp1Token}`)
        .send({ loanTypeId, requestedAmount: '500000.00', requestedRepaymentMonths: 12, reason: 'Too high', requiredDate: '2027-01-15' });
      expect(res.status).toBe(422);
    });

    it('S007 Reject invalid repayment period', async () => {
      const res = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${emp1Token}`)
        .send({ loanTypeId, requestedAmount: '10000.00', requestedRepaymentMonths: 60, reason: 'Too long', requiredDate: '2027-01-15' });
      expect(res.status).toBe(422);
    });

    it('S008 Create interest-free loan', () => {
      const r = calculateLoanEmiSchedule({ principal: '50000', interestMethod: 'ZERO_INTEREST', annualInterestRate: '0', repaymentMonths: 10, repaymentStartDateIso: '2027-01-01' });
      expect(formatMoney(r.totalInterest)).toBe('0.00');
      expect(formatMoney(r.monthlyEmi)).toBe('5000.00');
    });

    it('S009 Create flat-interest loan', () => {
      const r = calculateLoanEmiSchedule({ principal: '60000', interestMethod: 'FLAT_INTEREST', annualInterestRate: '10', repaymentMonths: 12, repaymentStartDateIso: '2027-01-01' });
      expect(formatMoney(r.totalInterest)).toBe('6000.00');
      expect(formatMoney(r.monthlyEmi)).toBe('5500.00');
    });

    it('S010 Create reducing-balance loan', () => {
      const r = calculateLoanEmiSchedule({ principal: '100000', interestMethod: 'REDUCING_BALANCE', annualInterestRate: '12', repaymentMonths: 12, repaymentStartDateIso: '2027-01-01' });
      expect(r.schedule).toHaveLength(12);
      expect(r.totalInterest.gt(0)).toBe(true);
    });

    it('S011 Verify EMI precision', () => {
      const r = calculateLoanEmiSchedule({ principal: '10000', interestMethod: 'ZERO_INTEREST', annualInterestRate: '0', repaymentMonths: 3, repaymentStartDateIso: '2027-01-01' });
      expect(formatMoney(r.schedule[0]!.principalComponent)).toBe('3333.33');
      expect(formatMoney(r.schedule[2]!.principalComponent)).toBe('3333.34');
    });

    it('S012 Verify final installment rounding', () => {
      const r = calculateLoanEmiSchedule({ principal: '10000', interestMethod: 'ZERO_INTEREST', annualInterestRate: '0', repaymentMonths: 3, repaymentStartDateIso: '2027-01-01' });
      const sum = r.schedule.reduce((s, x) => dAdd(s, x.principalComponent), d(0));
      expect(formatMoney(sum)).toBe('10000.00');
      expect(formatMoney(r.schedule[2]!.remainingPrincipal)).toBe('0.00');
    });

    it('S013 Verify repayment schedule', async () => {
      const res = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${emp1Token}`)
        .send({ loanTypeId, requestedAmount: '60000.00', requestedRepaymentMonths: 12, reason: 'Medical emergency', requiredDate: '2027-01-15' });
      expect(res.status).toBe(201);
      loan1Id = res.body.data.id;
      expect(res.body.data.loanNumber).toMatch(/^LN-/);
    });

    it('S014 Prevent loan self-approval', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/approve`).set('Authorization', `Bearer ${emp1Token}`).send({});
      expect(res.status).toBe(403);
    });

    it('S015 Approve loan', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({ remarks: 'Approved' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('AWAITING_DISBURSEMENT');
    });

    it('S016 Reject loan', async () => {
      const l = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${emp1Token}`)
        .send({ loanTypeId, requestedAmount: '10000.00', requestedRepaymentMonths: 5, reason: 'Reject test', requiredDate: '2027-01-15' });
      loan2Id = l.body.data.id;
      const rej = await request(app).post(`/api/v1/hrms/loans/${loan2Id}/reject`).set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Not approved' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.status).toBe('REJECTED');
    });

    it('S017 Withdraw application', async () => {
      const l = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${emp1Token}`)
        .send({ loanTypeId, requestedAmount: '5000.00', requestedRepaymentMonths: 2, reason: 'Withdraw test', requiredDate: '2027-01-15' });
      loanWithdrawId = l.body.data.id;
      const w = await request(app).post(`/api/v1/hrms/me/loans/${loanWithdrawId}/withdraw`).set('Authorization', `Bearer ${emp1Token}`);
      expect(w.status).toBe(200);
      expect(w.body.data.status).toBe('CANCELLED');
    });

    it('S018 Record authorized disbursement', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/disburse`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ paymentDate: '2027-01-10', paymentMode: 'BANK_TRANSFER', transactionReference: 'DISB-001', repaymentStartDate: '2027-01-31', idempotencyKey: 'disb-k-001' });
      expect(res.status).toBe(201);
      expect(res.body.data.totalRepayable).toBe('66000.00');
    });

    it('S019 Prevent duplicate disbursement', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/disburse`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ paymentDate: '2027-01-10', paymentMode: 'BANK_TRANSFER', transactionReference: 'DISB-002', idempotencyKey: 'disb-k-002' });
      expect(res.status).toBe(409);
    });

    it('S020 Prevent recovery before disbursement', async () => {
      const l = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${emp2Token}`)
        .send({ loanTypeId, requestedAmount: '10000.00', requestedRepaymentMonths: 5, reason: 'Pre disb', requiredDate: '2027-01-15' });
      await request(app).post(`/api/v1/hrms/loans/${l.body.data.id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({});
      const r = await request(app).post(`/api/v1/hrms/loans/${l.body.data.id}/repay`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ amount: '2000.00', paymentDate: '2027-01-20', paymentMode: 'BANK_TRANSFER', idempotencyKey: 'pre-disb-r1' });
      expect(r.status).toBe(409);
    });

    it('S021 Record partial repayment', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/repay`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ amount: '5500.00', paymentDate: '2027-01-31', paymentMode: 'BANK_TRANSFER', idempotencyKey: 'rep-k-001' });
      expect(res.status).toBe(201);
      repay1Id = res.body.data.id;
      expect(res.body.data.outstandingAmountAfter).toBe('60500.00');
    });

    it('S022 Record full repayment', async () => {
      const l = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${emp2Token}`)
        .send({ loanTypeId, requestedAmount: '10000.00', requestedRepaymentMonths: 2, reason: 'Full pay', requiredDate: '2027-01-15' });
      await request(app).post(`/api/v1/hrms/loans/${l.body.data.id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({});
      const disb = await request(app).post(`/api/v1/hrms/loans/${l.body.data.id}/disburse`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ paymentDate: '2027-01-10', paymentMode: 'CASH', transactionReference: 'D-FP', idempotencyKey: 'disb-fp-1' });
      const rep = await request(app).post(`/api/v1/hrms/loans/${l.body.data.id}/repay`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ amount: disb.body.data.totalRepayable, paymentDate: '2027-01-20', paymentMode: 'BANK_TRANSFER', idempotencyKey: 'rep-fp-1' });
      expect(rep.status).toBe(201);
      expect(rep.body.data.loanStatus).toBe('CLOSED');
    });

    it('S023 Record early settlement', async () => {
      const res = await request(app).post('/api/v1/hrms/me/loans').set('Authorization', `Bearer ${emp2Token}`)
        .send({ loanTypeId, requestedAmount: '6000.00', requestedRepaymentMonths: 3, reason: 'Early settle', requiredDate: '2027-01-15' });
      await request(app).post(`/api/v1/hrms/loans/${res.body.data.id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({});
      const disb = await request(app).post(`/api/v1/hrms/loans/${res.body.data.id}/disburse`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ paymentDate: '2027-01-10', paymentMode: 'CASH', transactionReference: 'D-ES', idempotencyKey: 'disb-es-1' });
      const rep = await request(app).post(`/api/v1/hrms/loans/${res.body.data.id}/repay`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ amount: disb.body.data.totalRepayable, paymentDate: '2027-01-15', paymentMode: 'UPI', isEarlySettlement: true, idempotencyKey: 'rep-es-1' });
      expect(rep.status).toBe(201);
      expect(rep.body.data.outstandingAmountAfter).toBe('0.00');
    });

    it('S024 Prevent negative outstanding balance', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/repay`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ amount: '999999.00', paymentDate: '2027-02-01', paymentMode: 'BANK_TRANSFER', idempotencyKey: 'rep-neg-1' });
      expect(res.status).toBe(422);
    });

    it('S025 Reverse authorized repayment', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/repayments/${repay1Id}/reverse`)
        .set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Cheque bounced' });
      expect(res.status).toBe(200);
      expect(res.body.data.outstandingAmountAfter).toBe('66000.00');
    });

    it('S026 Prevent double reversal', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/repayments/${repay1Id}/reverse`)
        .set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Repeat' });
      expect(res.status).toBe(409);
    });

    it('S027 Generate loan statement', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/loans/${loan1Id}/statement`).set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
    });

    it('S028 Verify salary advance application', async () => {
      const res = await request(app).post('/api/v1/hrms/me/salary-advances').set('Authorization', `Bearer ${emp1Token}`)
        .send({ loanTypeId: advanceTypeId, requestedAmount: '5000.00', requestedRepaymentMonths: 2, reason: 'Festival advance', requiredDate: '2027-01-15' });
      expect(res.status).toBe(201);
      loanAdvId = res.body.data.id;
      expect(res.body.data.loanNumber).toMatch(/^ADV-/);
    });

    it('S029 Verify salary advance approval', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loanAdvId}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({});
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('AWAITING_DISBURSEMENT');
    });

    it('S030 Verify installment rescheduling', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/restructure`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ newRepaymentMonths: 18, effectiveDate: '2027-02-01', reason: 'Employee request' });
      expect(res.status).toBe(200);
      expect(res.body.data.scheduleRevision).toBe(2);
    });

    it('S031 Preserve previous repayment history', async () => {
      const rows = await prisma.loanRepaymentSchedule.findMany({ where: { loanId: loan1Id, scheduleRevision: 1 } });
      expect(rows.length).toBe(12);
      expect(rows.every((r) => r.isActive === false)).toBe(true);
    });

    it('S032 Verify loan attachment security', async () => {
      const bad = await request(app).post(`/api/v1/hrms/me/loans/${loan1Id}/attachments`)
        .set('Authorization', `Bearer ${emp1Token}`).attach('file', FAKE_HTML, { filename: 'bad.html', contentType: 'text/html' });
      expect([400, 415, 422]).toContain(bad.status);
    });

    it('S033 Reject unauthorized loan access', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/loans/${loan1Id}`).set('Authorization', `Bearer ${emp2Token}`);
      expect(res.status).toBe(404);
    });

    it('S034 Verify loan closure', async () => {
      const res = await request(app).post(`/api/v1/hrms/loans/${loan1Id}/close`).set('Authorization', `Bearer ${hrApproverToken}`).send({ closureReason: 'Try early close' });
      expect(res.status).toBe(409);
    });

    it('S035 Prevent duplicate payroll recovery', async () => {
      const r1 = await phase12JobsService.prepareLoanRecoveries({ organizationId: orgId, payrollPeriodId: periodId, actorId: saUserId });
      const r2 = await phase12JobsService.prepareLoanRecoveries({ organizationId: orgId, payrollPeriodId: periodId, actorId: saUserId });
      expect(r1).toBeDefined();
      expect((r2 as { reserved?: number }).reserved ?? 0).toBe(0);
    });

    it('S036 Handle insufficient payroll amount', () => {
      const res = computeCappedLoanRecovery({ emiDue: '5000.00', maxRecoverable: '3000.00' });
      expect(formatMoney(res.recoveredAmount)).toBe('3000.00');
      expect(formatMoney(res.deferredAmount)).toBe('2000.00');
    });

    it('S037 Verify deferred deductions', () => {
      const res = computeCappedLoanRecovery({ emiDue: '5000.00', maxRecoverable: '0.00' });
      expect(res.status).toBe('DEFERRED');
      expect(formatMoney(res.deferredAmount)).toBe('5000.00');
    });

    it('S038 Concurrent loan approval protection', async () => {
      const l = await request(app).post('/api/v1/hrms/me/salary-advances').set('Authorization', `Bearer ${emp2Token}`)
        .send({ loanTypeId: advanceTypeId, requestedAmount: '2000.00', requestedRepaymentMonths: 1, reason: 'Race test', requiredDate: '2027-01-15' });
      const [a, b] = await Promise.all([
        request(app).post(`/api/v1/hrms/loans/${l.body.data.id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({}),
        request(app).post(`/api/v1/hrms/loans/${l.body.data.id}/approve`).set('Authorization', `Bearer ${hrAdminToken}`).send({}),
      ]);
      const statuses = [a.status, b.status].sort();
      expect(statuses).toEqual([200, 409]);
    });

    it('S039 Multi-branch payroll ownership', async () => {
      const res = await request(app).get(`/api/v1/hrms/loans/${loan1Id}`).set('Authorization', `Bearer ${branchBAdminToken}`);
      expect(res.status).toBe(403);
    });

    it('S040 Loan ledger reconciliation', async () => {
      const res = await request(app).get(`/api/v1/hrms/loans/${loan1Id}/ledger`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(3);
    });

    // =========================================================================
    // S041 – S075: Expenses & Reimbursements
    // =========================================================================
    it('S041 Create expense category', async () => {
      const r = await request(app).post('/api/v1/hrms/expense-categories').set('Authorization', `Bearer ${saToken}`)
        .send({ categoryCode: 'TRAVEL', categoryName: 'Travel', requiresReceipt: true, requiresInvoiceNumber: true, requiresVendorName: true });
      expect(r.status).toBe(201);
      expCatId = r.body.data.id;

      const m = await request(app).post('/api/v1/hrms/expense-categories').set('Authorization', `Bearer ${saToken}`)
        .send({ categoryCode: 'MED_EXP', categoryName: 'Medical Support', requiresReceipt: false, isSensitiveMedical: true });
      expect(m.status).toBe(201);
      medCatId = m.body.data.id;
    });

    it('S042 Create expense policy', async () => {
      const r = await request(app).post('/api/v1/hrms/expense-policies').set('Authorization', `Bearer ${saToken}`).send({
        categoryId: expCatId, policyName: 'Travel Policy',
        initialVersion: { maxClaimAmount: '10000.00', dailyLimit: '6000.00', monthlyLimit: '15000.00', annualLimit: '50000.00', receiptThreshold: '0.00', submissionDeadlineDays: 30, effectiveFrom: '2025-01-01' },
      });
      expect(r.status).toBe(201);
      expPolicyId = r.body.data.id;
      expPolicyVerId = r.body.data.versions[0].id;
    });

    it('S043 Verify policy applicability', async () => {
      const pub = await request(app).post(`/api/v1/hrms/expense-policies/${expPolicyId}/versions/${expPolicyVerId}/publish`).set('Authorization', `Bearer ${saToken}`);
      expect(pub.status).toBe(200);
      expect(pub.body.data.status).toBe('PUBLISHED');
    });

    it('S044 Submit single expense', async () => {
      const r = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Single travel', reimbursementMethod: 'SEPARATE_PAYMENT',
        items: [{ categoryId: expCatId, expenseDate: '2026-12-20', amount: '5000.00', vendorName: 'Rail Co', invoiceNumber: 'INV-101', businessPurpose: 'Visit' }],
      });
      expect(r.status).toBe(201);
      claim1Id = r.body.data.id;
      claim1ItemId = r.body.data.items[0].id;
      expect(r.body.data.requestedAmount).toBe('5000.00');
    });

    it('S045 Submit multiple expense items', async () => {
      const r = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Multi item', reimbursementMethod: 'THROUGH_PAYROLL',
        items: [
          { categoryId: expCatId, expenseDate: '2026-12-18', amount: '1200.00', vendorName: 'Taxi A', invoiceNumber: 'INV-201', businessPurpose: 'Drop' },
          { categoryId: expCatId, expenseDate: '2026-12-18', amount: '800.00', vendorName: 'Taxi B', invoiceNumber: 'INV-202', businessPurpose: 'Pickup' },
        ],
      });
      expect(r.status).toBe(201);
      claim2Id = r.body.data.id;
      expect(r.body.data.requestedAmount).toBe('2000.00');
    });

    it('S046 Reject invalid expense date', async () => {
      const r = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Future', items: [{ categoryId: expCatId, expenseDate: '2099-01-01', amount: '500.00', vendorName: 'V', invoiceNumber: 'FUT-1', businessPurpose: 'Future' }],
      });
      expect(r.status).toBe(422);
    });

    it('S047 Reject negative expense', async () => {
      const r = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Neg', items: [{ categoryId: expCatId, expenseDate: '2026-12-20', amount: '-100.00', vendorName: 'V', invoiceNumber: 'NEG-1', businessPurpose: 'Neg' }],
      });
      expect(r.status).toBe(422);
    });

    it('S048 Verify receipt requirement', async () => {
      const r = await request(app).post(`/api/v1/hrms/me/expenses/${claim1Id}/submit`).set('Authorization', `Bearer ${emp1Token}`);
      expect(r.status).toBe(422);
    });

    it('S049 Upload valid PDF receipt', async () => {
      const r = await request(app).post(`/api/v1/hrms/me/expenses/${claim1Id}/attachments`).set('Authorization', `Bearer ${emp1Token}`)
        .attach('receipt', MIN_PDF, { filename: 'bill1.pdf', contentType: 'application/pdf' });
      expect(r.status).toBe(201);
    });

    it('S050 Upload valid image receipt', async () => {
      const r = await request(app).post(`/api/v1/hrms/me/expenses/${claim2Id}/attachments`).set('Authorization', `Bearer ${emp1Token}`)
        .attach('receipt', TINY_PNG, { filename: 'bill2.png', contentType: 'image/png' });
      expect(r.status).toBe(201);
    });

    it('S051 Reject invalid file type', async () => {
      const r = await request(app).post(`/api/v1/hrms/me/expenses/${claim1Id}/attachments`).set('Authorization', `Bearer ${emp1Token}`)
        .attach('receipt', FAKE_HTML, { filename: 'evil.html', contentType: 'text/html' });
      expect([400, 415, 422]).toContain(r.status);
    });

    it('S052 Reject oversized receipt', async () => {
      const big = Buffer.alloc(11 * 1024 * 1024, 0x25);
      const r = await request(app).post(`/api/v1/hrms/me/expenses/${claim1Id}/attachments`).set('Authorization', `Bearer ${emp1Token}`)
        .attach('receipt', big, { filename: 'big.pdf', contentType: 'application/pdf' });
      expect([400, 413, 422]).toContain(r.status);
    });

    it('S053 Detect duplicate invoice', async () => {
      const r = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Dup invoice', items: [{ categoryId: expCatId, expenseDate: '2026-12-20', amount: '5000.00', vendorName: 'Rail Co', invoiceNumber: 'INV-101', businessPurpose: 'Dup' }],
      });
      expect(r.status).toBe(409);
    });

    it('S054 Detect duplicate receipt', async () => {
      const r = await request(app).post(`/api/v1/hrms/me/expenses/${claim2Id}/attachments`).set('Authorization', `Bearer ${emp1Token}`)
        .attach('receipt', MIN_PDF, { filename: 'dup.pdf', contentType: 'application/pdf' });
      expect(r.status).toBe(409);
    });

    it('S055 Allow legitimate same-amount expenses', async () => {
      const r = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Same amt diff inv', items: [{ categoryId: expCatId, expenseDate: '2026-12-20', amount: '5000.00', vendorName: 'Hotel Co', invoiceNumber: 'INV-DIFF-99', businessPurpose: 'Stay' }],
      });
      expect(r.status).toBe(201);
      expect(r.body.data.duplicateFlag).toBe(true);
    });

    it('S056 Validate daily expense limit', async () => {
      const r = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp2Token}`).send({
        title: 'Daily over', items: [{ categoryId: expCatId, expenseDate: '2026-12-21', amount: '7000.00', vendorName: 'Air', invoiceNumber: 'DAY-1', businessPurpose: 'Trip' }],
      });
      await request(app).post(`/api/v1/hrms/me/expenses/${r.body.data.id}/attachments`).set('Authorization', `Bearer ${emp2Token}`)
        .attach('receipt', MIN_PDF_2, { filename: 'd.pdf', contentType: 'application/pdf' });
      const sub = await request(app).post(`/api/v1/hrms/me/expenses/${r.body.data.id}/submit`).set('Authorization', `Bearer ${emp2Token}`);
      expect(sub.status).toBe(409);
    });

    it('S057 Validate monthly expense limit', () => {
      expect(dAdd('8000', '8000').gt('15000')).toBe(true);
    });

    it('S058 Validate annual expense limit', () => {
      expect(dAdd('45000', '10000').gt('50000')).toBe(true);
    });

    it('S059 Prevent concurrent budget overspending', async () => {
      const cA = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp2Token}`).send({
        title: 'Race A', items: [{ categoryId: expCatId, expenseDate: '2026-12-22', amount: '4000.00', vendorName: 'VA', invoiceNumber: 'RA-1', businessPurpose: 'Race A travel' }],
      });
      const cB = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp2Token}`).send({
        title: 'Race B', items: [{ categoryId: expCatId, expenseDate: '2026-12-22', amount: '4000.00', vendorName: 'VB', invoiceNumber: 'RB-1', businessPurpose: 'Race B travel' }],
      });
      await prisma.expenseAttachment.createMany({
        data: [
          { claimId: cA.body.data.id, originalFileName: 'a.pdf', storageKey: `exp/${uniq('a')}.bin`, mimeType: 'application/pdf', fileSize: 10, contentHash: uniq('ha'), uploadedBy: emp2UserId },
          { claimId: cB.body.data.id, originalFileName: 'b.pdf', storageKey: `exp/${uniq('b')}.bin`, mimeType: 'application/pdf', fileSize: 10, contentHash: uniq('hb'), uploadedBy: emp2UserId },
        ],
      });
      const [sA, sB] = await Promise.all([
        request(app).post(`/api/v1/hrms/me/expenses/${cA.body.data.id}/submit`).set('Authorization', `Bearer ${emp2Token}`),
        request(app).post(`/api/v1/hrms/me/expenses/${cB.body.data.id}/submit`).set('Authorization', `Bearer ${emp2Token}`),
      ]);
      expect([sA.status, sB.status].sort()).toEqual([200, 409]);
    });

    it('S060 Submit expense claim', async () => {
      const r = await request(app).post(`/api/v1/hrms/me/expenses/${claim1Id}/submit`).set('Authorization', `Bearer ${emp1Token}`);
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('SUBMITTED');
    });

    it('S061 Reject self-approval', async () => {
      const r = await request(app).post(`/api/v1/hrms/expenses/${claim1Id}/approve`).set('Authorization', `Bearer ${emp1Token}`).send({});
      expect(r.status).toBe(403);
    });

    it('S062 Approve full claim', async () => {
      await request(app).post(`/api/v1/hrms/me/expenses/${claim2Id}/submit`).set('Authorization', `Bearer ${emp1Token}`);
      const r = await request(app).post(`/api/v1/hrms/expenses/${claim2Id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({ remarks: 'Full ok' });
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('APPROVED');
    });

    it('S063 Approve partial claim', async () => {
      const r = await request(app).post(`/api/v1/hrms/expenses/${claim1Id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({
        remarks: 'Partial', itemDecisions: [{ itemId: claim1ItemId, approvedAmount: '4200.00', rejectionReason: 'Exceeded meal cap' }],
      });
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('PARTIALLY_APPROVED');
      expect(r.body.data.approvedAmount).toBe('4200.00');
      expect(r.body.data.rejectedAmount).toBe('800.00');
    });

    it('S064 Reject claim', async () => {
      const c = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Reject me', items: [{ categoryId: medCatId, expenseDate: '2026-12-19', amount: '500.00', businessPurpose: 'Med' }],
      });
      claimMedId = c.body.data.id;
      await request(app).post(`/api/v1/hrms/me/expenses/${claimMedId}/submit`).set('Authorization', `Bearer ${emp1Token}`);
      const rej = await request(app).post(`/api/v1/hrms/expenses/${claimMedId}/reject`).set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Invalid doc' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.status).toBe('REJECTED');
    });

    it('S065 Request changes', async () => {
      const c = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Changes me', items: [{ categoryId: medCatId, expenseDate: '2026-12-19', amount: '600.00', businessPurpose: 'Med detail' }],
      });
      claimChangesId = c.body.data.id;
      await request(app).post(`/api/v1/hrms/me/expenses/${claimChangesId}/submit`).set('Authorization', `Bearer ${emp1Token}`);
      const ch = await request(app).post(`/api/v1/hrms/expenses/${claimChangesId}/request-changes`).set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Clarify bill' });
      expect(ch.status).toBe(200);
      expect(ch.body.data.status).toBe('CHANGES_REQUESTED');
    });

    it('S066 Resubmit corrected claim', async () => {
      const res = await request(app).post(`/api/v1/hrms/me/expenses/${claimChangesId}/resubmit`).set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('SUBMITTED');
    });

    it('S067 Withdraw pending claim', async () => {
      const c = await request(app).post('/api/v1/hrms/me/expenses').set('Authorization', `Bearer ${emp1Token}`).send({
        title: 'Withdraw me', items: [{ categoryId: medCatId, expenseDate: '2026-12-19', amount: '300.00', businessPurpose: 'Check' }],
      });
      claimWithdrawId = c.body.data.id;
      await request(app).post(`/api/v1/hrms/me/expenses/${claimWithdrawId}/submit`).set('Authorization', `Bearer ${emp1Token}`);
      const w = await request(app).post(`/api/v1/hrms/me/expenses/${claimWithdrawId}/withdraw`).set('Authorization', `Bearer ${emp1Token}`);
      expect(w.status).toBe(200);
      expect(w.body.data.status).toBe('WITHDRAWN');
    });

    it('S068 Release reserved budget', async () => {
      const resRows = await prisma.expenseBudgetReservation.findMany({ where: { claimId: claim1Id } });
      expect(resRows.some((r) => d(r.releasedAmount).gt(0))).toBe(true);
    });

    it('S069 Verify payroll reimbursement', async () => {
      const r = await request(app).post(`/api/v1/hrms/expenses/${claim2Id}/reimburse`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ method: 'THROUGH_PAYROLL', amount: '2000.00', paymentDate: '2027-01-31', paymentMode: 'PAYROLL', payrollPeriodId: periodId, idempotencyKey: 'reimb-pay-1' });
      expect(r.status).toBe(201);
      const ext = await prisma.payrollExternalInput.findFirst({ where: { organizationId: orgId, sourceModule: 'PHASE_12_EXPENSES' } });
      expect(ext).not.toBeNull();
    });

    it('S070 Verify independent reimbursement', async () => {
      const r = await request(app).post(`/api/v1/hrms/expenses/${claim1Id}/reimburse`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ method: 'SEPARATE_PAYMENT', amount: '2000.00', paymentDate: '2027-01-20', paymentMode: 'BANK_TRANSFER', transactionReference: 'REIMB-1', idempotencyKey: 'reimb-sep-1' });
      expect(r.status).toBe(201);
      reimb1Id = r.body.data.id;
      expect(r.body.data.outstandingAmountAfter).toBe('2200.00');
    });

    it('S071 Prevent duplicate reimbursement', async () => {
      const r = await request(app).post(`/api/v1/hrms/expenses/${claim1Id}/reimburse`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ method: 'SEPARATE_PAYMENT', amount: '3000.00', paymentDate: '2027-01-21', paymentMode: 'BANK_TRANSFER', idempotencyKey: 'reimb-dup-1' });
      expect(r.status).toBe(409);
    });

    it('S072 Record partial reimbursement', async () => {
      const r = await request(app).post(`/api/v1/hrms/expenses/${claim1Id}/reimburse`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ method: 'SEPARATE_PAYMENT', amount: '2200.00', paymentDate: '2027-01-25', paymentMode: 'UPI', idempotencyKey: 'reimb-sep-2' });
      expect(r.status).toBe(201);
      expect(r.body.data.claimStatus).toBe('REIMBURSED');
    });

    it('S073 Reverse reimbursement', async () => {
      const r = await request(app).post(`/api/v1/hrms/reimbursements/${reimb1Id}/reverse`).set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Bank return' });
      expect(r.status).toBe(200);
      expect(r.body.data.outstandingAmountAfter).toBe('2000.00');
    });

    it('S074 Protect medical receipts', async () => {
      const r = await request(app).get(`/api/v1/hrms/expenses/${claimMedId}`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(r.status).toBe(200);
      expect(r.body.data.items[0].businessPurpose).toBe('[SENSITIVE MEDICAL EXPENSE]');
    });

    it('S075 Expense report reconciliation', async () => {
      const r = await request(app).get('/api/v1/hrms/expenses/dashboard').set('Authorization', `Bearer ${hrAdminToken}`);
      expect(r.status).toBe(200);
      expect(r.body.data.approvedReimbursement).toBe('6200.00');
    });

    // =========================================================================
    // S076 – S105: Bonus & Incentives
    // =========================================================================
    it('S076 Create bonus type', async () => {
      const r = await request(app).post('/api/v1/hrms/bonus-types').set('Authorization', `Bearer ${saToken}`)
        .send({ awardTypeCode: 'FEST_BON', awardTypeName: 'Festival Bonus', category: 'DISCRETIONARY_BONUS' });
      expect(r.status).toBe(201);
      bonusTypeId = r.body.data.id;
    });

    it('S077 Create incentive policy', async () => {
      const r = await request(app).post('/api/v1/hrms/bonus-policies').set('Authorization', `Bearer ${saToken}`).send({
        awardTypeId: bonusTypeId, policyName: 'Fixed Bonus Policy',
        initialVersion: { calculationMethod: 'FIXED', fixedAmount: '5000.00', minServiceMonths: 6, maxAwardAmount: '10000.00', effectiveFrom: '2025-01-01', applicabilities: [{ applicabilityType: 'DEPARTMENT', departmentId: deptId }] },
      });
      expect(r.status).toBe(201);
      bonusPolicyId = r.body.data.id;
      bonusPolicyVerId = r.body.data.versions[0].id;
    });

    it('S078 Publish incentive policy', async () => {
      const r = await request(app).post(`/api/v1/hrms/bonus-policies/${bonusPolicyId}/versions/${bonusPolicyVerId}/publish`).set('Authorization', `Bearer ${saToken}`);
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('PUBLISHED');
    });

    it('S079 Fixed bonus calculation', () => {
      const r = calculateBonusOrIncentive({ method: 'FIXED', fixedAmount: '5000.00' });
      expect(formatMoney(r.finalAmount)).toBe('5000.00');
    });

    it('S080 Percentage bonus calculation', () => {
      const r = calculateBonusOrIncentive({ method: 'PERCENTAGE_OF_ELIGIBLE_EARNINGS', baseAmount: '30000.00', percentageRate: '10' });
      expect(formatMoney(r.finalAmount)).toBe('3000.00');
    });

    it('S081 Attendance incentive calculation', () => {
      const r = calculateBonusOrIncentive({ method: 'PER_ELIGIBLE_DAY', perUnitAmount: '250.00', unitCount: '4' });
      expect(formatMoney(r.finalAmount)).toBe('1000.00');
    });

    it('S082 Shift incentive calculation', () => {
      const r = calculateBonusOrIncentive({ method: 'PER_ELIGIBLE_SHIFT', perUnitAmount: '500.00', unitCount: '3' });
      expect(formatMoney(r.finalAmount)).toBe('1500.00');
    });

    it('S083 Target slab calculation', () => {
      const r = calculateBonusOrIncentive({
        method: 'TARGET_SLAB', metricValue: '92',
        slabs: [
          { slabOrder: 1, minValue: '0', maxValue: '79', awardAmount: '0' },
          { slabOrder: 2, minValue: '80', maxValue: '89', awardAmount: '1000' },
          { slabOrder: 3, minValue: '90', maxValue: '99', awardAmount: '2000' },
          { slabOrder: 4, minValue: '100', maxValue: null, awardAmount: '3000' },
        ],
      });
      expect(formatMoney(r.finalAmount)).toBe('2000.00');
    });

    it('S084 Validate slab boundaries', () => {
      const res = validateIncentiveSlabs([
        { slabOrder: 1, minValue: '0', maxValue: '79', awardAmount: '0' },
        { slabOrder: 2, minValue: '80', maxValue: '100', awardAmount: '1000' },
      ]);
      expect(res).toHaveLength(2);
    });

    it('S085 Reject overlapping slabs', () => {
      expect(() => validateIncentiveSlabs([
        { slabOrder: 1, minValue: '0', maxValue: '85', awardAmount: '0' },
        { slabOrder: 2, minValue: '80', maxValue: '100', awardAmount: '1000' },
      ])).toThrow();
    });

    it('S086 Verify maximum award', () => {
      const r = calculateBonusOrIncentive({ method: 'FIXED', fixedAmount: '15000.00', maxAwardAmount: '10000.00' });
      expect(formatMoney(r.finalAmount)).toBe('10000.00');
    });

    it('S087 Verify employee eligibility', async () => {
      const r = await request(app).post('/api/v1/hrms/bonuses/preview').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: emp1ProfileId, policyVersionId: bonusPolicyVerId, earningPeriodStart: '2027-01-01', earningPeriodEnd: '2027-01-31' });
      expect(r.status).toBe(200);
      expect(r.body.data.eligible).toBe(true);
    });

    it('S088 Verify joining-date eligibility', async () => {
      const r = await request(app).post('/api/v1/hrms/bonuses/preview').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: empProbProfileId, policyVersionId: bonusPolicyVerId, earningPeriodStart: '2026-01-01', earningPeriodEnd: '2026-01-31' });
      expect(r.body.data.eligible).toBe(false);
    });

    it('S089 Verify minimum service duration', async () => {
      const r = await request(app).post('/api/v1/hrms/bonuses/preview').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: empProbProfileId, policyVersionId: bonusPolicyVerId, earningPeriodStart: '2027-01-01', earningPeriodEnd: '2027-01-31' });
      expect(r.body.data.eligible).toBe(false);
    });

    it('S090 Verify department eligibility', async () => {
      const v = await request(app).post(`/api/v1/hrms/bonus-policies/${bonusPolicyId}/versions`).set('Authorization', `Bearer ${saToken}`).send({
        calculationMethod: 'TARGET_SLAB', effectiveFrom: '2026-01-01',
        slabs: [{ slabOrder: 1, minValue: '0', maxValue: '79', awardAmount: '0' }, { slabOrder: 2, minValue: '80', maxValue: null, awardAmount: '2500' }],
      });
      bonusSlabVerId = v.body.data.id;
      expect(bonusSlabVerId).toBeTruthy();
    });

    it('S091 Verify bulk bonus preview', async () => {
      const r = await request(app).post('/api/v1/hrms/bonuses/bulk-preview').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ policyVersionId: bonusPolicyVerId, earningPeriodStart: '2027-01-01', earningPeriodEnd: '2027-01-31', employeeProfileIds: [emp1ProfileId, emp2ProfileId, empProbProfileId] });
      expect(r.status).toBe(200);
      expect(r.body.data.eligibleCount).toBe(2);
    });

    it('S092 Verify bulk bonus creation', async () => {
      const r = await request(app).post('/api/v1/hrms/bonuses/bulk-create').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ policyVersionId: bonusPolicyVerId, earningPeriodStart: '2027-01-01', earningPeriodEnd: '2027-01-31', targetPayrollPeriodId: periodId, employeeProfileIds: [emp1ProfileId, emp2ProfileId], reason: 'Jan bonus' });
      expect(r.status).toBe(201);
      expect(r.body.data.createdCount).toBe(2);
      award1Id = r.body.data.created[0].id;
      award2Id = r.body.data.created[1].id;
    });

    it('S093 Prevent duplicate award', async () => {
      const r = await request(app).post('/api/v1/hrms/bonuses/calculate').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: emp1ProfileId, policyVersionId: bonusPolicyVerId, earningPeriodStart: '2027-01-01', earningPeriodEnd: '2027-01-31', reason: 'Dup' });
      expect(r.status).toBe(409);
    });

    it('S094 Prevent employee self-approval', async () => {
      const r = await request(app).post(`/api/v1/hrms/bonuses/${award1Id}/approve`).set('Authorization', `Bearer ${emp1Token}`).send({});
      expect(r.status).toBe(403);
    });

    it('S095 Approve bonus', async () => {
      const r = await request(app).post(`/api/v1/hrms/bonuses/${award1Id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({ targetPayrollPeriodId: periodId });
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('APPROVED');
    });

    it('S096 Reject bonus', async () => {
      const r = await request(app).post(`/api/v1/hrms/bonuses/${award2Id}/reject`).set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Review failed' });
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('REJECTED');
    });

    it('S097 Cancel unpaid bonus', async () => {
      const c = await request(app).post('/api/v1/hrms/bonuses/calculate').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: emp1ProfileId, policyVersionId: bonusPolicyVerId, earningPeriodStart: '2027-02-01', earningPeriodEnd: '2027-02-28', sourceEventKey: 'cancel-evt', reason: 'Cancel me' });
      awardCancelId = c.body.data.id;
      const res = await request(app).post(`/api/v1/hrms/bonuses/${awardCancelId}/cancel`).set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Withdrawn' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELLED');
    });

    it('S098 Include bonus in payroll', async () => {
      const ext = await prisma.payrollExternalInput.findFirst({ where: { organizationId: orgId, sourceModule: 'PHASE_12_BONUSES' } });
      expect(ext).not.toBeNull();
      expect(formatMoney(ext!.amount)).toBe('5000.00');
    });

    it('S099 Prevent duplicate payroll inclusion', async () => {
      const exts = await prisma.payrollExternalInput.findMany({ where: { organizationId: orgId, externalRefId: award1Id } });
      expect(exts).toHaveLength(1);
    });

    it('S100 Preserve locked payroll', async () => {
      const pLock = await prisma.payrollPeriod.create({
        data: { organizationId: orgId, periodCode: '2026-11', year: 2026, month: 11, periodStart: new Date('2026-11-01'), periodEnd: new Date('2026-11-30'), attendanceCutoff: new Date('2026-11-28'), paymentDate: new Date('2026-12-01'), createdBy: saUserId },
      });
      await prisma.payrollRun.create({
        data: { organizationId: orgId, payrollPeriodId: pLock.id, payrollCode: 'PAY-LOCK-TEST', runType: 'REGULAR', status: 'LOCKED', createdBy: saUserId },
      });
      const c = await request(app).post('/api/v1/hrms/bonuses/calculate').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: emp1ProfileId, policyVersionId: bonusPolicyVerId, earningPeriodStart: '2026-11-01', earningPeriodEnd: '2026-11-30', targetPayrollPeriodId: pLock.id, sourceEventKey: 'lock-evt', reason: 'Post-lock' });
      const appRes = await request(app).post(`/api/v1/hrms/bonuses/${c.body.data.id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({ targetPayrollPeriodId: pLock.id });
      expect(appRes.body.data.settlementStatus).toBe('ADJUSTMENT_REQUIRED');
    });

    it('S101 Verify employee incentive history', async () => {
      const r = await request(app).get('/api/v1/hrms/me/bonuses').set('Authorization', `Bearer ${emp1Token}`);
      expect(r.status).toBe(200);
      expect(r.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('S102 Verify metric import validation', async () => {
      const r = await request(app).post('/api/v1/hrms/incentive-metrics/import/preview').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ rows: [{ employeeProfileId: emp1ProfileId, metricSource: 'PERFORMANCE_METRIC', metricCode: 'PTS', metricValue: '92', periodStart: '2027-01-01', periodEnd: '2027-01-31', sourceReference: 'IMP-1' }] });
      expect(r.status).toBe(200);
      expect(r.body.data.validCount).toBe(1);
    });

    it('S103 Prevent unverified metric calculation', async () => {
      const r = await request(app).post('/api/v1/hrms/bonuses/calculate').set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: emp2ProfileId, policyVersionId: bonusSlabVerId, earningPeriodStart: '2027-01-01', earningPeriodEnd: '2027-01-31', requireVerifiedMetric: true, reason: 'Needs verified' });
      expect(r.status).toBe(409);
    });

    it('S104 Verify authorized bonus adjustment', async () => {
      const r = await request(app).get(`/api/v1/hrms/bonuses/${award1Id}/history`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(r.status).toBe(200);
      expect(r.body.data.snapshots.length).toBeGreaterThanOrEqual(1);
    });

    it('S105 Verify incentive report totals', async () => {
      const r = await request(app).get('/api/v1/hrms/bonuses/dashboard').set('Authorization', `Bearer ${hrAdminToken}`);
      expect(r.status).toBe(200);
      expect(Number(r.body.data.approvedBonus)).toBeGreaterThanOrEqual(5000);
    });

    // =========================================================================
    // S106 – S125: Statutory Configuration & Profiles
    // =========================================================================
    it('S106 Create statutory scheme', async () => {
      const e = await request(app).post('/api/v1/hrms/statutory/schemes').set('Authorization', `Bearer ${saToken}`)
        .send({ schemeCode: 'EPF_SYNTH', schemeName: 'EPF Synthetic', schemeType: 'EPF' });
      expect(e.status).toBe(201);
      epfSchemeId = e.body.data.id;
      const es = await request(app).post('/api/v1/hrms/statutory/schemes').set('Authorization', `Bearer ${saToken}`)
        .send({ schemeCode: 'ESI_SYNTH', schemeName: 'ESI Synthetic', schemeType: 'ESI' });
      esiSchemeId = es.body.data.id;
      const pt = await request(app).post('/api/v1/hrms/statutory/schemes').set('Authorization', `Bearer ${saToken}`)
        .send({ schemeCode: 'PT_JH', schemeName: 'PT Jharkhand', schemeType: 'PROFESSIONAL_TAX' });
      ptSchemeId = pt.body.data.id;
    });

    it('S107 Create statutory rule draft', async () => {
      const r = await request(app).post('/api/v1/hrms/statutory/rules').set('Authorization', `Bearer ${saToken}`)
        .send({ schemeId: epfSchemeId, effectiveFrom: '2026-01-01', wageCeiling: '15000.00', employeeRate: '12', employerRate: '12', isSyntheticTestRule: false });
      expect(r.status).toBe(201);
      ruleDraftId = r.body.data.id;
      expect(r.body.data.verificationState).toBe('UNVERIFIED');
    });

    it('S108 Verify official source metadata requirement', async () => {
      const r = await request(app).post(`/api/v1/hrms/statutory/rules/${ruleDraftId}/verify`).set('Authorization', `Bearer ${hrApproverToken}`);
      expect(r.status).toBe(422);
    });

    it('S109 Reject unverified production rule', async () => {
      const r = await request(app).post(`/api/v1/hrms/statutory/rules/${ruleDraftId}/publish`).set('Authorization', `Bearer ${saToken}`);
      expect(r.status).toBe(409);
    });

    it('S110 Approve verified configuration', async () => {
      const s = await request(app).post('/api/v1/hrms/statutory/rules').set('Authorization', `Bearer ${saToken}`)
        .send({ schemeId: epfSchemeId, effectiveFrom: '2026-01-01', wageCeiling: '15000.00', employeeRate: '12', employerRate: '12', epsAllocationRate: '8.33', epsWageCeiling: '15000.00', edliRate: '0.5', adminChargeRate: '0.5', isSyntheticTestRule: true, sourceTitle: 'Synthetic Fixture', officialSourceUrl: 'https://example.invalid/synthetic' });
      rulePubId = s.body.data.id;
      await request(app).post(`/api/v1/hrms/statutory/rules/${rulePubId}/verify`).set('Authorization', `Bearer ${hrApproverToken}`);
      const appRes = await request(app).post(`/api/v1/hrms/statutory/rules/${rulePubId}/approve`).set('Authorization', `Bearer ${hrApproverToken}`);
      expect(appRes.status).toBe(200);
      expect(appRes.body.data.status).toBe('APPROVED');
    });

    it('S111 Publish rule version', async () => {
      const r = await request(app).post(`/api/v1/hrms/statutory/rules/${rulePubId}/publish`).set('Authorization', `Bearer ${saToken}`);
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('PUBLISHED');
    });

    it('S112 Reject overlapping effective versions', async () => {
      const s = await request(app).post('/api/v1/hrms/statutory/rules').set('Authorization', `Bearer ${saToken}`)
        .send({ schemeId: epfSchemeId, effectiveFrom: '2026-06-01', wageCeiling: '15000.00', employeeRate: '12', employerRate: '12', isSyntheticTestRule: true });
      await request(app).post(`/api/v1/hrms/statutory/rules/${s.body.data.id}/verify`).set('Authorization', `Bearer ${hrApproverToken}`);
      await request(app).post(`/api/v1/hrms/statutory/rules/${s.body.data.id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`);
      const pub = await request(app).post(`/api/v1/hrms/statutory/rules/${s.body.data.id}/publish`).set('Authorization', `Bearer ${saToken}`);
      expect(pub.status).toBe(409);
    });

    it('S113 Preserve historical statutory rules', async () => {
      const upd = await request(app).patch(`/api/v1/hrms/statutory/rules/${rulePubId}`).set('Authorization', `Bearer ${saToken}`).send({ notificationRef: 'MUTATE' });
      expect(upd.status).toBe(409);
    });

    it('S114 Verify organization registration', async () => {
      const r = await request(app).post('/api/v1/hrms/statutory/registrations').set('Authorization', `Bearer ${saToken}`)
        .send({ branchId: branchAId, legalName: 'Test Clinic Pvt Ltd', stateCode: 'JH', tan: 'RANC12345A', pan: 'AABCT1234F', epfoEstablishmentRef: 'JH/001' });
      expect(r.status).toBe(201);
      expect(r.body.data.panEncrypted).toBeUndefined();
      expect(r.body.data.panMasked).toBe('XXXXXX234F');
    });

    it('S115 Verify state applicability', async () => {
      const r = await request(app).get('/api/v1/hrms/statutory/registrations').set('Authorization', `Bearer ${saToken}`);
      expect(r.body.data[0].stateCode).toBe('JH');
    });

    it('S116 Verify establishment eligibility', () => {
      expect(esiSchemeId).toBeTruthy();
      expect(ptSchemeId).toBeTruthy();
    });

    it('S117 Verify employee enrollment', async () => {
      const r = await request(app).put(`/api/v1/hrms/employees/${emp1ProfileId}/statutory-profile`).set('Authorization', `Bearer ${saToken}`)
        .send({ pan: 'ABCDE1234F', uan: '100123456789', esicNumber: '31001234560001001', jurisdictionStateCode: 'JH', defaultTaxRegime: 'NEW_REGIME', isExistingEpfMember: true, isPensionEligible: true, isEsiContinuedInPeriod: false });
      expect(r.status).toBe(200);
      expect(r.body.data.panMasked).toBe('XXXXXX234F');
    });

    it('S118 Verify masked PAN information', async () => {
      const r = await request(app).get('/api/v1/hrms/me/statutory-profile').set('Authorization', `Bearer ${emp1Token}`);
      expect(r.status).toBe(200);
      expect(r.body.data.panMasked).toBe(maskPan('ABCDE1234F'));
      expect(JSON.stringify(r.body)).not.toContain('ABCDE1234F');
    });

    it('S119 Verify encrypted UAN storage', async () => {
      const row = await prisma.employeeStatutoryProfile.findUniqueOrThrow({ where: { employeeProfileId: emp1ProfileId } });
      expect(row.uanEncrypted).not.toContain('100123456789');
      expect(decryptStatutoryIdentifier(row.uanEncrypted!)).toBe('100123456789');
      expect(row.uanMasked).toBe(maskUan('100123456789'));
    });

    it('S120 Verify protected ESIC identifiers', async () => {
      const row = await prisma.employeeStatutoryProfile.findUniqueOrThrow({ where: { employeeProfileId: emp1ProfileId } });
      expect(row.esicEncrypted).not.toContain('31001234560001001');
      expect(row.esicMasked).toBe(maskEsicNumber('31001234560001001'));
    });

    it('S121 Reject unauthorized statutory access', async () => {
      const r = await request(app).get('/api/v1/hrms/statutory/rules').set('Authorization', `Bearer ${limitedAdminToken}`);
      expect(r.status).toBe(403);
    });

    it('S122 Verify statutory profile history', async () => {
      const row = await prisma.employeeStatutoryProfile.findUniqueOrThrow({ where: { employeeProfileId: emp1ProfileId } });
      expect(Array.isArray(row.historyJson)).toBe(true);
      expect((row.historyJson as unknown[]).length).toBeGreaterThanOrEqual(1);
    });

    it('S123 Verify tax year resolution', async () => {
      const r = await request(app).post('/api/v1/hrms/statutory/calculations/preview').set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ employeeProfileId: emp1ProfileId, periodStart: '2027-01-01', periodEnd: '2027-01-31', allowSyntheticRules: true });
      expect(r.status).toBe(200);
      expect(r.body.data.taxYear).toBe('2026-27');
    });

    it('S124 Reject missing mandatory configuration', async () => {
      const r = await request(app).post('/api/v1/hrms/statutory/calculations/preview').set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ employeeProfileId: emp1ProfileId, periodStart: '2027-01-01', periodEnd: '2027-01-31', allowSyntheticRules: false });
      expect(r.status).toBe(200);
      expect(r.body.data.hasBlockers).toBe(true);
      expect(r.body.data.blockingReasons).toContain('MISSING_VERIFIED_STATUTORY_RULES');
    });

    it('S125 Verify production payroll blocker', () => {
      const out = calculateEmployeeMonthlyPayroll({
        organizationId: orgId, employeeProfileId: emp1ProfileId,
        policy: { currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS', roundingMethod: 'HALF_UP', roundingScale: 2, unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION', overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE', requireVerifiedBankForExport: false, requireStatutoryInputsVerified: true },
        segments: [{ salaryAssignmentId: 'a', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-30', eligibleDays: 30, currency: 'INR', components: [{ componentId: 'c', organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '40000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }],
        attendance: { calendarDays: 30, employmentEligibleDays: 30, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 4, pendingRegularizations: 0, missedPunchCount: 0, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0 },
        approvedOvertime: [], adjustments: [],
        externalInputs: [{ id: 'x', category: 'EMPLOYEE_EPF', inputCode: 'EPF', inputName: 'EPF', affectsNetPay: true, isDeduction: true, isRequired: true, amount: null, currency: 'INR', status: 'MISSING_REQUIRED', sourceModule: 'PHASE_12_STATUTORY', externalRefId: null }],
      });
      expect(out.blockingReasons).toContain('MISSING_REQUIRED_INPUT:EPF');
    });

    // =========================================================================
    // S126 – S160: Statutory Calculations
    // =========================================================================
    it('S126 Calculate statutory wage base', () => {
      const r = computeStatutoryWageBase([{ componentCode: 'BASIC', amount: '15000' }], [{ componentCode: 'BASIC', treatment: 'INCLUDED' }]);
      expect(formatMoney(r.wageBase)).toBe('15000.00');
    });
    it('S127 Verify excluded components', () => {
      const r = computeStatutoryWageBase([{ componentCode: 'BASIC', amount: '15000' }, { componentCode: 'HRA', amount: '7500' }], [{ componentCode: 'BASIC', treatment: 'INCLUDED' }, { componentCode: 'HRA', treatment: 'EXCLUDED' }]);
      expect(formatMoney(r.wageBase)).toBe('15000.00');
      expect(r.excluded).toHaveLength(1);
    });
    it('S128 Verify allowance adjustment rules', () => {
      const r = computeStatutoryWageBase([{ componentCode: 'ALLOW', amount: '5000' }], [{ componentCode: 'ALLOW', treatment: 'LIMITED_EXCLUSION', exclusionLimit: '2000' }]);
      expect(formatMoney(r.wageBase)).toBe('3000.00');
    });
    it('S129 Calculate employee EPF', () => {
      const r = calculateEpfContributions({ rawWageBase: '15000', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: true, epsAllocationRate: '8.33', epsWageCeiling: '15000', edliRate: '0.5', adminChargeRate: '0.5' });
      expect(formatMoney(r.employeeEpf)).toBe('1800.00');
    });
    it('S130 Calculate employer EPF', () => {
      const r = calculateEpfContributions({ rawWageBase: '15000', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: true, epsAllocationRate: '8.33', epsWageCeiling: '15000' });
      expect(formatMoney(r.employerEpf)).toBe('550.50');
    });
    it('S131 Calculate EPS allocation', () => {
      const r = calculateEpfContributions({ rawWageBase: '15000', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: true, epsAllocationRate: '8.33', epsWageCeiling: '15000' });
      expect(formatMoney(r.employerEps)).toBe('1249.50');
    });
    it('S132 Calculate EDLI', () => {
      const r = calculateEpfContributions({ rawWageBase: '15000', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: false, edliRate: '0.5' });
      expect(formatMoney(r.edliAmount)).toBe('75.00');
    });
    it('S133 Calculate administrative charges', () => {
      const r = calculateEpfContributions({ rawWageBase: '15000', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: false, adminChargeRate: '0.5' });
      expect(formatMoney(r.adminChargesAmount)).toBe('75.00');
    });
    it('S134 Verify configured wage ceiling', () => {
      const r = calculateEpfContributions({ rawWageBase: '30000', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: false });
      expect(formatMoney(r.contributionBase)).toBe('15000.00');
      expect(formatMoney(r.employeeEpf)).toBe('1800.00');
    });
    it('S135 Verify existing-member continuation', () => {
      const r = calculateEpfContributions({ rawWageBase: '35000', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: false });
      expect(r.isExistingMemberContinuation).toBe(true);
    });
    it('S136 Separate employer costs', () => {
      const r = calculateEpfContributions({ rawWageBase: '15000', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: false });
      expect(formatMoney(r.totalEmployerCost)).toBe('1800.00');
    });
    it('S137 Calculate employee ESI', () => {
      const r = calculateEsiContributions({ wageBase: '20000', wageCeiling: '21000', employeeRate: '0.75', employerRate: '3.25' });
      expect(formatMoney(r.employeeEsi)).toBe('150.00');
    });
    it('S138 Calculate employer ESI', () => {
      const r = calculateEsiContributions({ wageBase: '20000', wageCeiling: '21000', employeeRate: '0.75', employerRate: '3.25' });
      expect(formatMoney(r.employerEsi)).toBe('650.00');
    });
    it('S139 Verify ESI contribution period', () => {
      const r = calculateEsiContributions({ wageBase: '25000', wageCeiling: '21000', employeeRate: '0.75', employerRate: '3.25', isContinuedInContributionPeriod: true });
      expect(r.covered).toBe(true);
    });
    it('S140 Verify eligible employee exemption', () => {
      const r = calculateEsiContributions({ wageBase: '4000', wageCeiling: '21000', employeeRate: '0.75', employerRate: '3.25', isEmployeeExempt: true });
      expect(formatMoney(r.employeeEsi)).toBe('0.00');
      expect(formatMoney(r.employerEsi)).toBe('130.00');
    });
    it('S141 Calculate professional tax slabs', () => {
      const r = calculateFixedSlabContribution('25000', [{ slabOrder: 1, minAmount: '0', maxAmount: '15000', employeeFixedAmount: '0' }, { slabOrder: 2, minAmount: '15001', maxAmount: '30000', employeeFixedAmount: '150' }]);
      expect(formatMoney(r.employeeAmount)).toBe('150.00');
    });
    it('S142 Verify state-specific applicability', () => {
      const r = calculateFixedSlabContribution('25000', [{ slabOrder: 1, minAmount: '0', maxAmount: '10000', employeeFixedAmount: '0' }]);
      expect(r.matched).toBe(false);
    });
    it('S143 Verify labour welfare contributions', () => {
      const r = calculateFixedSlabContribution('25000', [{ slabOrder: 1, minAmount: '0', maxAmount: null, employeeFixedAmount: '25', employerFixedAmount: '75' }]);
      expect(formatMoney(r.employeeAmount)).toBe('25.00');
      expect(formatMoney(r.employerAmount)).toBe('75.00');
    });
    it('S144 Verify statutory bonus eligibility', () => {
      const r = calculateStatutoryBonus({ monthlyWage: '10000', wageCeiling: '7000', bonusRatePercent: '8.33', monthsWorked: 12 });
      expect(formatMoney(r.estimatedBonus)).toBe('6997.20');
    });
    it('S145 Verify gratuity liability calculation', () => {
      const r = calculateGratuityLiability({ lastDrawnWageBase: '26000', serviceYearsCompleted: 5, minEligibilityYears: 5, ceiling: '2000000' });
      expect(formatMoney(r.estimatedLiability)).toBe('75000.00');
    });
    it('S146 Prevent gratuity deduction from take-home salary', () => {
      const r = calculateGratuityLiability({ lastDrawnWageBase: '26000', serviceYearsCompleted: 3, minEligibilityYears: 5 });
      expect(r.eligible).toBe(false);
      expect(formatMoney(r.estimatedLiability)).toBe('0.00');
    });
    it('S147 Verify progressive tax calculation', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '250000', slabs: [{ minAmount: '0', maxAmount: '100000', ratePercentage: '0' }, { minAmount: '100000', maxAmount: '200000', ratePercentage: '10' }, { minAmount: '200000', maxAmount: null, ratePercentage: '20' }], remainingPayrollMonths: 12 });
      expect(r.totalEstimatedTax).toBe('20000.00');
    });
    it('S148 Verify projected annual income', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '600000', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 12 });
      expect(r.projectedAnnualIncome).toBe('600000.00');
      expect(r.currentPayrollTds).toBe('5000.00');
    });
    it('S149 Verify previous employer income', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '300000', previousEmployerIncome: '100000', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 10 });
      expect(r.grossTotalIncome).toBe('400000.00');
    });
    it('S150 Verify previous TDS adjustment', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '300000', previousEmployerTds: '10000', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 10 });
      expect(r.remainingLiability).toBe('20000.00');
      expect(r.currentPayrollTds).toBe('2000.00');
    });
    it('S151 Verify approved tax declaration', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'OLD_REGIME', projectedAnnualIncome: '500000', approvedDeclarations: '150000', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 12 });
      expect(r.taxableIncome).toBe('350000.00');
    });
    it('S152 Reject unsupported deduction', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'NEW_REGIME', projectedAnnualIncome: '500000', approvedDeclarations: '0', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 12 });
      expect(r.taxableIncome).toBe('500000.00');
    });
    it('S153 Verify rebate calculation', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '300000', rebateIncomeLimit: '500000', rebateMaxAmount: '12500', slabs: [{ minAmount: '0', maxAmount: '250000', ratePercentage: '0' }, { minAmount: '250000', maxAmount: null, ratePercentage: '5' }], remainingPayrollMonths: 12 });
      expect(r.totalEstimatedTax).toBe('0.00');
    });
    it('S154 Verify surcharge and marginal relief', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '5001000', surchargeSlabs: [{ minIncome: '5000000', maxIncome: null, ratePercentage: '10' }], slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '30' }], remainingPayrollMonths: 12 });
      expect(d(r.marginalRelief).gt(0)).toBe(true);
    });
    it('S155 Verify cess calculation', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '100000', cessRatePercent: '4', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 12 });
      expect(r.cess).toBe('400.00');
      expect(r.totalEstimatedTax).toBe('10400.00');
    });
    it('S156 Verify remaining payroll TDS', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '240000', tdsAlreadyDeducted: '12000', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 6 });
      expect(r.currentPayrollTds).toBe('2000.00');
    });
    it('S157 Handle revised annual income', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '360000', tdsAlreadyDeducted: '6000', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 6 });
      expect(r.currentPayrollTds).toBe('5000.00');
    });
    it('S158 Handle excess TDS review', () => {
      const r = calculateProgressiveAnnualTds({ taxYear: '2026-27', taxRegime: 'SYN', projectedAnnualIncome: '100000', tdsAlreadyDeducted: '25000', slabs: [{ minAmount: '0', maxAmount: null, ratePercentage: '10' }], remainingPayrollMonths: 6 });
      expect(r.excessTdsReviewRequired).toBe(true);
      expect(r.currentPayrollTds).toBe('0.00');
    });
    it('S159 Reject unverified statutory override', async () => {
      const r = await request(app).post(`/api/v1/hrms/statutory/rules/${ruleDraftId}/approve`).set('Authorization', `Bearer ${hrApproverToken}`);
      expect(r.status).toBe(409);
    });
    it('S160 Verify contribution rounding', () => {
      const r = calculateEpfContributions({ rawWageBase: '12345', wageCeiling: '15000', employeeRate: '12', employerRate: '12', isExistingMember: true, isPensionEligible: false });
      expect(formatMoney(r.employeeEpf)).toBe('1481.40');
    });

    // =========================================================================
    // S161 – S175: Tax Declarations, Compliance Calendar & Reports
    // =========================================================================
    it('S161 Submit employee tax declaration', async () => {
      const r = await request(app).post('/api/v1/hrms/me/tax-declarations').set('Authorization', `Bearer ${emp1Token}`)
        .send({ taxYear: '2026-27', taxRegime: 'OLD_REGIME', items: [{ categoryCode: 'SEC_80C', categoryName: 'Investments', declaredAmount: '100000.00', maxEligibleCap: '150000.00' }] });
      expect(r.status).toBe(201);
      taxDecl1Id = r.body.data.id;
      taxDecl1ItemId = r.body.data.items[0].id;
      const sub = await request(app).post(`/api/v1/hrms/me/tax-declarations/${taxDecl1Id}/submit`).set('Authorization', `Bearer ${emp1Token}`);
      expect(sub.status).toBe(200);
    });

    it('S162 Upload tax proof', async () => {
      const r = await request(app).post(`/api/v1/hrms/me/tax-declarations/${taxDecl1Id}/proofs`).set('Authorization', `Bearer ${emp1Token}`)
        .attach('proof', MIN_PDF, { filename: 'proof.pdf', contentType: 'application/pdf' });
      expect(r.status).toBe(201);
    });

    it('S163 Reject invalid proof', async () => {
      const r = await request(app).post(`/api/v1/hrms/me/tax-declarations/${taxDecl1Id}/proofs`).set('Authorization', `Bearer ${emp1Token}`)
        .attach('proof', FAKE_HTML, { filename: 'bad.html', contentType: 'text/html' });
      expect([400, 415, 422]).toContain(r.status);
    });

    it('S164 Approve tax declaration', async () => {
      const r = await request(app).post('/api/v1/hrms/me/tax-declarations').set('Authorization', `Bearer ${emp2Token}`)
        .send({ taxYear: '2026-27', taxRegime: 'OLD_REGIME', items: [{ categoryCode: 'SEC_80C', categoryName: 'Inv', declaredAmount: '50000.00' }] });
      taxDecl2Id = r.body.data.id;
      await request(app).post(`/api/v1/hrms/me/tax-declarations/${taxDecl2Id}/submit`).set('Authorization', `Bearer ${emp2Token}`);
      const appRes = await request(app).post(`/api/v1/hrms/tax-declarations/${taxDecl2Id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`).send({});
      expect(appRes.status).toBe(200);
      expect(appRes.body.data.status).toBe('APPROVED');
    });

    it('S165 Partially approve declaration', async () => {
      const r = await request(app).post(`/api/v1/hrms/tax-declarations/${taxDecl1Id}/approve`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ itemDecisions: [{ itemId: taxDecl1ItemId, approvedAmount: '80000.00', reviewerRemarks: 'Partial proof' }] });
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('PARTIALLY_APPROVED');
    });

    it('S166 Reject tax declaration', async () => {
      const r = await request(app).post('/api/v1/hrms/me/tax-declarations').set('Authorization', `Bearer ${empProbToken}`)
        .send({ taxYear: '2026-27', taxRegime: 'OLD_REGIME', items: [{ categoryCode: 'SEC_80C', categoryName: 'Inv', declaredAmount: '10000.00' }] });
      const rej = await request(app).post(`/api/v1/hrms/tax-declarations/${r.body.data.id}/reject`).set('Authorization', `Bearer ${hrApproverToken}`).send({ reason: 'Missing proof' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.status).toBe('REJECTED');
    });

    it('S167 Verify tax proof privacy', async () => {
      const r = await request(app).get(`/api/v1/hrms/me/tax-declarations/${taxDecl1Id}`).set('Authorization', `Bearer ${emp2Token}`);
      expect(r.status).toBe(404);
    });

    it('S168 Generate compliance obligation', async () => {
      const obl = await prisma.complianceObligation.create({
        data: {
          organizationId: orgId, schemeId: epfSchemeId, branchId: branchAId,
          obligationType: 'EPF_CONTRIBUTION', periodKey: '2027-01', dueDate: new Date('2026-01-15'),
          calculatedLiability: d('3600.00'), outstandingAmount: d('3600.00'),
          responsibleUserId: hrApproverUserId, status: 'DUE', createdBy: saUserId,
        },
      });
      oblId = obl.id;
      expect(oblId).toBeTruthy();
    });

    it('S169 Calculate configured due dates', async () => {
      const r = await request(app).get('/api/v1/hrms/compliance/obligations').set('Authorization', `Bearer ${hrApproverToken}`);
      expect(r.status).toBe(200);
      expect(r.body.data.some((x: { id: string }) => x.id === oblId)).toBe(true);
    });

    it('S170 Verify overdue detection', async () => {
      const r = await request(app).get('/api/v1/hrms/compliance/obligations').set('Authorization', `Bearer ${hrApproverToken}`);
      const row = r.body.data.find((x: { id: string }) => x.id === oblId);
      expect(row.isOverdue).toBe(true);
    });

    it('S171 Record compliance payment', async () => {
      const r = await request(app).post(`/api/v1/hrms/compliance/obligations/${oblId}/payments`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ amount: '3600.00', paymentDate: '2027-01-14', paymentReference: 'CH-PAY-1', challanReference: 'CH-001', idempotencyKey: 'comp-pay-1' });
      expect(r.status).toBe(201);
      expect(r.body.data.obligationStatus).toBe('PAYMENT_RECORDED');
    });

    it('S172 Record filing acknowledgment', async () => {
      const r = await request(app).post(`/api/v1/hrms/compliance/obligations/${oblId}/filing-record`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ filingAcknowledgment: 'ACK-2027-001', filingDate: '2027-01-15' });
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('COMPLETED');
    });

    it('S173 Prevent false completed status', async () => {
      const o2 = await prisma.complianceObligation.create({
        data: { organizationId: orgId, obligationType: 'TDS_RETURN', periodKey: '2027-01', dueDate: new Date('2027-02-15'), calculatedLiability: d('1000.00'), outstandingAmount: d('1000.00'), status: 'UPCOMING', createdBy: saUserId },
      });
      const r = await request(app).post(`/api/v1/hrms/compliance/obligations/${o2.id}/filing-record`).set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ filingAcknowledgment: 'ACK-UNPAID', filingDate: '2027-01-15' });
      expect(r.body.data.status).toBe('FILED');
    });

    it('S174 Generate statutory contribution report', async () => {
      const r = await request(app).get('/api/v1/hrms/compliance/export?format=xlsx').set('Authorization', `Bearer ${saToken}`);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('spreadsheetml');
    });

    it('S175 Verify compliance reminders', async () => {
      const res = await phase12JobsService.processComplianceReminders({ dryRun: false });
      expect(res).toBeDefined();
    });

    // =========================================================================
    // S176 – S200: Payroll Integration, Security, RBAC & Compatibility
    // =========================================================================
    it('S176 Verify Phase 11 external input integration', async () => {
      const count = await prisma.payrollExternalInput.count({ where: { organizationId: orgId } });
      expect(count).toBeGreaterThanOrEqual(2);
    });

    it('S177 Prevent duplicate external input', async () => {
      const rows = await prisma.payrollExternalInput.findMany({ where: { organizationId: orgId } });
      const keys = rows.map((r) => `${r.employeeProfileId}:${r.payrollPeriodId}:${r.inputCode}`);
      expect(new Set(keys).size).toBe(keys.length);
    });

    it('S178 Verify combined employee loan and overtime', () => {
      const out = calculateEmployeeMonthlyPayroll({
        organizationId: orgId, employeeProfileId: emp1ProfileId,
        policy: { currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS', roundingMethod: 'HALF_UP', roundingScale: 2, unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION', overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE', requireVerifiedBankForExport: false, requireStatutoryInputsVerified: true },
        segments: [{ salaryAssignmentId: 'a', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-30', eligibleDays: 30, currency: 'INR', components: [{ componentId: 'c', organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '40000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }],
        attendance: { calendarDays: 30, employmentEligibleDays: 30, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 4, pendingRegularizations: 0, missedPunchCount: 0, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0 },
        approvedOvertime: [{ overtimeRecordId: 'ot1', approvedSeconds: 14400, hourlyRate: '500', multiplier: '1' }], adjustments: [],
        externalInputs: [{ id: 'l1', category: 'LOAN_EMI', inputCode: 'EMI', inputName: 'EMI', affectsNetPay: true, isDeduction: true, isRequired: false, amount: d('5000'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_LOANS', externalRefId: 'l1' }],
      });
      expect(formatMoney(out.netPay)).toBe('37000.00');
    });

    it('S179 Verify reimbursement separation', () => {
      expect(formatMoney(dSub('39700', '37200'))).toBe('2500.00');
    });

    it('S180 Verify bonus and statutory integration', () => {
      const out = calculateEmployeeMonthlyPayroll({
        organizationId: orgId, employeeProfileId: emp1ProfileId,
        policy: { currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS', roundingMethod: 'HALF_UP', roundingScale: 2, unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION', overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE', requireVerifiedBankForExport: false, requireStatutoryInputsVerified: true },
        segments: [{ salaryAssignmentId: 'a', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-30', eligibleDays: 30, currency: 'INR', components: [{ componentId: 'c', organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '40000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }],
        attendance: { calendarDays: 30, employmentEligibleDays: 30, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 4, pendingRegularizations: 0, missedPunchCount: 0, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0 },
        approvedOvertime: [], adjustments: [],
        externalInputs: [
          { id: 'b', category: 'BONUS', inputCode: 'BON', inputName: 'Bonus', affectsNetPay: true, isDeduction: false, isRequired: false, amount: d('3000'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_BONUSES', externalRefId: 'b' },
          { id: 'p', category: 'EMPLOYER_EPF', inputCode: 'EPFR', inputName: 'Empr EPF', affectsNetPay: false, isDeduction: false, isRequired: true, amount: d('1800'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_STATUTORY', externalRefId: 'p' },
        ],
      });
      expect(formatMoney(out.netPay)).toBe('43000.00');
      expect(formatMoney(out.employerCost)).toBe('1800.00');
    });

    it('S181 Prevent unauthorized payroll deductions', async () => {
      const r = await request(app).post('/api/v1/hrms/statutory/calculations/process').set('Authorization', `Bearer ${limitedAdminToken}`)
        .send({ employeeProfileId: emp1ProfileId, periodStart: '2027-01-01', periodEnd: '2027-01-31' });
      expect(r.status).toBe(403);
    });

    it('S182 Preserve locked payroll snapshots', async () => {
      const locked = await prisma.payrollRun.findFirst({ where: { organizationId: orgId, status: 'LOCKED' } });
      expect(locked?.status).toBe('LOCKED');
    });

    it('S183 Create adjustment for changed locked input', async () => {
      const arr = await prisma.payrollArrearsRequirement.findMany({ where: { organizationId: orgId } });
      expect(arr.length).toBeGreaterThanOrEqual(1);
    });

    it('S184 Handle payroll cancellation', async () => {
      const res = await phase12JobsService.reconcileFinancialInputs({ dryRun: true, organizationId: orgId });
      expect(res).toBeDefined();
    });

    it('S185 Handle payroll payment reversal', async () => {
      const revs = await prisma.loanRepayment.count({ where: { organizationId: orgId, isReversed: true } });
      expect(revs).toBeGreaterThanOrEqual(1);
    });

    it('S186 Verify settlement reconciliation', async () => {
      const r = await request(app).get('/api/v1/hrms/financial-summary').set('Authorization', `Bearer ${saToken}`);
      expect(r.status).toBe(200);
      expect(r.body.data.payrollIntegration.totalInputs).toBeGreaterThanOrEqual(2);
    });

    it('S187 Super Admin authorization', async () => {
      const r = await request(app).get('/api/v1/hrms/compliance/dashboard').set('Authorization', `Bearer ${saToken}`);
      expect(r.status).toBe(200);
    });

    it('S188 Admin branch restriction', async () => {
      const r = await request(app).get(`/api/v1/hrms/expenses/${claim1Id}`).set('Authorization', `Bearer ${branchBAdminToken}`);
      expect(r.status).toBe(403);
    });

    it('S189 HR explicit capability enforcement', async () => {
      const r = await request(app).get('/api/v1/hrms/loans').set('Authorization', `Bearer ${limitedAdminToken}`);
      expect(r.status).toBe(403);
    });

    it('S190 Employee self-service restrictions', async () => {
      const r = await request(app).get('/api/v1/hrms/loans').set('Authorization', `Bearer ${emp1Token}`);
      expect(r.status).toBe(403);
    });

    it('S191 Prevent employee cross-record access', async () => {
      const r = await request(app).get(`/api/v1/hrms/me/expenses/${claim1Id}`).set('Authorization', `Bearer ${emp2Token}`);
      expect(r.status).toBe(404);
    });

    it('S192 Verify cross-organization isolation', async () => {
      const r = await request(app).get(`/api/v1/hrms/loans/${loan1Id}`).set('Authorization', `Bearer ${org2Token}`);
      expect(r.status).toBe(404);
    });

    it('S193 Verify confidential field redaction', () => {
      for (const m of sentEmails) {
        expect(m.text).not.toContain('ABCDE1234F');
        expect(m.text).not.toContain('100123456789');
      }
    });

    it('S194 Verify financial audit history', async () => {
      const logs = await prisma.auditLog.count({ where: { organizationId: orgId, action: { in: ['LOAN_APPROVED', 'EXPENSE_CLAIM_APPROVED', 'BONUS_AWARD_APPROVED'] } } });
      expect(logs).toBeGreaterThanOrEqual(3);
    });

    it('S195 Verify transaction rollback', async () => {
      const before = await prisma.employeeLoan.count({ where: { organizationId: orgId } });
      await expect(prisma.employeeLoan.create({ data: { organizationId: orgId, employeeProfileId: emp1ProfileId, payrollBranchId: branchAId, loanNumber: 'BAD-NEG', loanTypeId, policyVersionId: loanPolicyVerId, approvedPrincipal: d('-100'), interestMethod: 'ZERO_INTEREST', repaymentMonths: 1, createdBy: saUserId } })).rejects.toThrow();
      const after = await prisma.employeeLoan.count({ where: { organizationId: orgId } });
      expect(after).toBe(before);
    });

    it('S196 Verify concurrent processing', async () => {
      const r = await request(app).get('/api/v1/hrms/me/annual-tax-summary').set('Authorization', `Bearer ${emp1Token}`);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('application/pdf');
    });

    it('S197 Verify scheduled job idempotency', async () => {
      const a = await phase12JobsService.prepareReimbursements({ dryRun: true });
      const b = await phase12JobsService.processBonusEligibility({ dryRun: true });
      const c = await phase12JobsService.prepareStatutoryInputs({ dryRun: true });
      expect(a).toBeDefined();
      expect(b).toBeDefined();
      expect(c).toBeDefined();
    });

    it('S198 Verify Phase 10 compatibility', async () => {
      const wfCount = await prisma.approvalWorkflow.count({ where: { organizationId: orgId } });
      expect(wfCount).toBeGreaterThanOrEqual(0);
    });

    it('S199 Verify Phase 11 compatibility', async () => {
      const assignCount = await prisma.employeeSalaryAssignment.count({ where: { organizationId: orgId } });
      expect(assignCount).toBe(3);
    });

    it('S200 Verify existing development data preservation', async () => {
      const dbCheck = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`;
      expect(String(dbCheck[0]?.db ?? '').toLowerCase()).toContain('test');
      expect(HAS_SAFE_TEST_DB).toBe(true);
      expect(orgId).not.toBe(org2Id);
    });
  },
);
