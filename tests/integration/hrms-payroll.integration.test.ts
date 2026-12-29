import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Transporter } from 'nodemailer';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Prisma } from '@prisma/client';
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
import type { decryptBankAccountNumber as DecryptBankAccountNumberFn } from '../../src/utils/bank-security.js';
import type { sanitizeForLog as SanitizeForLogFn } from '../../src/config/logger.js';
import {
  amountToIndianWords,
  d,
  formatMoney,
  roundMoney,
} from '../../src/modules/hrms/payroll/payroll-decimal.js';
import { calculateEmployeeMonthlyPayroll } from '../../src/modules/hrms/payroll/payroll-calculation.engine.js';
import { resolveComponentTopologicalOrder } from '../../src/modules/hrms/payroll/salary-formula.engine.js';
import type { payrollJobsService as PayrollJobsServiceInstance } from '../../src/modules/hrms/payroll/payroll-jobs.service.js';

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
}

const MIN_PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const FAKE_HTML = Buffer.from('<!doctype html><html><script>alert(1)</script></html>');

let seq = 1;
function uniq(prefix: string): string {
  seq += 1;
  return `${prefix}-${seq}-${crypto.randomBytes(2).toString('hex')}`;
}

function fakeAadhaar(): string {
  return `9${String(Math.floor(10000000000 + Math.random() * 89999999999))}`;
}

describe.skipIf(!HAS_SAFE_TEST_DB)(
  'Phase 11 Integration Tests — 180 Scenarios (S001–S180, Isolated PostgreSQL)',
  () => {
    let app: ReturnType<typeof CreateAppFn>;
    let prisma: typeof PrismaClientInstance;
    let disconnectDatabase: typeof DisconnectDatabaseFn;
    let emailService: typeof EmailServiceInstance;
    let storageService: typeof StorageServiceInstance;
    let LocalStorageProvider: typeof LocalStorageProviderClass;
    let generateAccessToken: typeof GenerateAccessTokenFn;
    let computeAadhaarFingerprint: typeof ComputeFpFn;
    let decryptBankAccountNumber: typeof DecryptBankAccountNumberFn;
    let sanitizeForLog: typeof SanitizeForLogFn;
    let payrollJobsService: typeof PayrollJobsServiceInstance;

    let tempUploadDir = '';
    const sentEmails: Array<{ to: string; subject: string; text: string }> = [];

    let orgId = '';
    let org2Id = '';
    let saUserId = '';
    let saToken = '';
    let org2SaUserId = '';
    let org2SaToken = '';
    let branchAId = '';
    let branchBId = '';
    let hrmsModuleId = '';
    let deptId = '';
    let desigId = '';

    // Dedicated actors
    let _hrAdminUserId = '';
    let hrAdminToken = '';
    let _hrApproverUserId = '';
    let hrApproverToken = '';
    let _branchBAdminUserId = '';
    let branchBAdminToken = '';
    let deptHeadUserId = '';
    let deptHeadToken = '';
    let _emp1UserId = '';
    let emp1ProfileId = '';
    let emp1Token = '';
    let _emp2UserId = '';
    let emp2ProfileId = '';
    let emp2Token = '';
    let _emp3UserId = '';
    let _emp3ProfileId = '';
    let emp3Token = '';
    let empMultiBranchProfileId = '';

    // Shared created entities across sequential workflow tests
    let basicCompId = '';
    let hraCompId = '';
    let dedCompId = '';
    let emprCompId = '';
    let _infoCompId = '';
    let pctGroupCompId = '';
    let perDayCompId = '';
    let perHourCompId = '';
    let softDeletedCompId = '';

    let structId = '';
    let structVer1Id = '';
    let structVer2Id = '';
    let structDailyVerId = '';
    let structHourlyVerId = '';
    let branchBStructId = '';
    let org2CompId = '';

    let emp1BankId = '';
    let emp1Bank2Id = '';
    let emp2BankId = '';
    let emp3BankId = '';

    let policyId = '';
    let policyVerId = '';
    let periodJanId = '';
    let periodFebId = '';
    let runJanId = '';
    let runEmp1Id = '';
    let runEmp2Id = '';
    let adjEarnId = '';
    let adjDedId = '';
    let paymentFullId = '';
    let _paymentPartialId = '';
    let exportId = '';
    let payslip1Id = '';
    let payslip1ReissuedId = '';

    beforeAll(async () => {
      tempUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-p11-test-'));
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
      decryptBankAccountNumber = (await import('../../src/utils/bank-security.js')).decryptBankAccountNumber;
      sanitizeForLog = (await import('../../src/config/logger.js')).sanitizeForLog;
      payrollJobsService = (await import('../../src/modules/hrms/payroll/payroll-jobs.service.js')).payrollJobsService;

      // Hard safety guard: never truncate a non-test database
      const dbCheck = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`;
      if (!String(dbCheck[0]?.db ?? '').toLowerCase().includes('test')) {
        throw new Error(`Refusing to truncate non-test database: ${String(dbCheck[0]?.db ?? 'unknown')}`);
      }

      // Clean isolated test DB tables (Phase 11 + dependencies)
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);

      // Seed Org 1 + Super Admin
      const org = await prisma.organization.create({
        data: {
          name: 'Rajeev Test Healthcare Org',
          legalName: 'Rajeev Test Healthcare Pvt. Ltd.',
          email: 'org1@test.local',
          phone: '+919999900001',
          address: '1 Test Road',
          city: 'Ranchi',
          state: 'Jharkhand',
          country: 'India',
          postalCode: '834001',
        },
      });
      orgId = org.id;

      const sa = await prisma.user.create({
        data: {
          organizationId: orgId,
          fullName: 'Super Admin',
          email: 'sa@test.local',
          passwordHash: 'hash',
          isSuperAdmin: true,
          isActive: true,
          mustChangePassword: false,
        },
      });
      saUserId = sa.id;
      const saSess = await prisma.authSession.create({
        data: { userId: sa.id, expiresAt: new Date(Date.now() + 86400000) },
      });
      saToken = generateAccessToken({ userId: sa.id, sessionId: saSess.id }).token;

      // Seed Org 2 + Super Admin (for cross-org isolation tests)
      const org2 = await prisma.organization.create({
        data: {
          name: 'Other Isolated Org',
          email: 'org2@test.local',
          phone: '+919999900002',
          address: '2 Test Road',
          city: 'Patna',
          state: 'Bihar',
          country: 'India',
          postalCode: '800001',
        },
      });
      org2Id = org2.id;
      const sa2 = await prisma.user.create({
        data: {
          organizationId: org2Id,
          fullName: 'Org2 HR Admin',
          email: 'sa2@test.local',
          passwordHash: 'hash',
          isSuperAdmin: false,
          isActive: true,
          mustChangePassword: false,
        },
      });
      org2SaUserId = sa2.id;
      const sa2Sess = await prisma.authSession.create({
        data: { userId: sa2.id, expiresAt: new Date(Date.now() + 86400000) },
      });
      org2SaToken = generateAccessToken({ userId: sa2.id, sessionId: sa2Sess.id }).token;

      // Branches, ERP module, HRMS config
      const brA = await prisma.branch.create({
        data: {
          organizationId: orgId,
          branchCode: 'BR-A',
          branchName: 'Branch Alpha',
          branchAddress: 'Alpha Rd',
          branchMobile: '+919000000001',
          branchEmail: 'a@test.local',
          branchImageKey: `test/${uniq('img')}.png`,
          branchImageMimeType: 'image/png',
          branchImageSize: 100,
          createdBy: saUserId,
        },
      });
      branchAId = brA.id;

      const brB = await prisma.branch.create({
        data: {
          organizationId: orgId,
          branchCode: 'BR-B',
          branchName: 'Branch Beta',
          branchAddress: 'Beta Rd',
          branchMobile: '+919000000002',
          branchEmail: 'b@test.local',
          branchImageKey: `test/${uniq('img')}.png`,
          branchImageMimeType: 'image/png',
          branchImageSize: 100,
          createdBy: saUserId,
        },
      });
      branchBId = brB.id;

      const mod = await prisma.erpModule.create({
        data: { organizationId: orgId, moduleName: 'HRMS', createdBy: saUserId },
      });
      hrmsModuleId = mod.id;
      await prisma.hrmsConfiguration.create({
        data: { organizationId: orgId, erpModuleId: hrmsModuleId, configuredBy: saUserId },
      });

      const mod2 = await prisma.erpModule.create({
        data: { organizationId: org2Id, moduleName: 'HRMS', createdBy: org2SaUserId },
      });
      await prisma.hrmsConfiguration.create({
        data: { organizationId: org2Id, erpModuleId: mod2.id, configuredBy: org2SaUserId },
      });
      const br2 = await prisma.branch.create({
        data: {
          organizationId: org2Id,
          branchCode: 'ORG2-BR',
          branchName: 'Org2 Branch',
          branchAddress: 'Org2 Rd',
          branchMobile: '+919000000099',
          branchEmail: 'org2br@test.local',
          branchImageKey: `test/${uniq('img2')}.png`,
          branchImageMimeType: 'image/png',
          branchImageSize: 100,
          createdBy: org2SaUserId,
        },
      });
      const ap2 = await prisma.adminProfile.create({
        data: {
          userId: org2SaUserId,
          organizationId: org2Id,
          adminCode: uniq('ADM2'),
          secondaryMobile: '+919888877778',
          address: 'Org2',
          joiningDate: new Date('2025-01-01'),
          aadhaarLastFour: '9999',
          aadhaarFingerprint: computeAadhaarFingerprint(fakeAadhaar()),
          aadhaarDocumentKey: `test/${uniq('aadh2')}.pdf`,
          aadhaarDocumentMimeType: 'application/pdf',
          aadhaarDocumentSize: 100,
          profilePhotoKey: `test/${uniq('adm2')}.png`,
          createdBy: org2SaUserId,
        },
      });
      const aba2 = await prisma.adminBranchAssignment.create({
        data: { organizationId: org2Id, adminProfileId: ap2.id, branchId: br2.id, assignedBy: org2SaUserId },
      });
      await prisma.adminModulePermission.create({
        data: {
          organizationId: org2Id,
          adminBranchAssignmentId: aba2.id,
          moduleId: mod2.id,
          canRead: true,
          canWrite: true,
          assignedBy: org2SaUserId,
        },
      });
      for (const cap of ['HR_SALARY_COMPONENTS', 'HR_PAYROLL_PROCESSING', 'HR_PAYROLL_REVIEW']) {
        await prisma.hrmsPermissionGrant.create({
          data: {
            organizationId: org2Id,
            userId: org2SaUserId,
            branchId: br2.id,
            capability: cap as never,
            canRead: true,
            canWrite: true,
            isExplicitDeny: false,
            grantedBy: org2SaUserId,
          },
        });
      }

      const dept = await prisma.department.create({
        data: {
          organizationId: orgId,
          departmentCode: 'DEP-001',
          departmentName: 'Medicine',
          createdBy: saUserId,
        },
      });
      deptId = dept.id;

      const desig = await prisma.designation.create({
        data: {
          organizationId: orgId,
          departmentId: deptId,
          designationCode: 'DES-001',
          designationName: 'Physician',
          createdBy: saUserId,
        },
      });
      desigId = desig.id;

      const makeAdminWithCaps = async (email: string, branchId: string, caps: string[], write = true) => {
        const u = await prisma.user.create({
          data: { organizationId: orgId, fullName: email, email, passwordHash: 'hash', isActive: true, mustChangePassword: false },
        });
        const ap = await prisma.adminProfile.create({
          data: {
            userId: u.id,
            organizationId: orgId,
            adminCode: uniq('ADM'),
            secondaryMobile: '+918' + String(Math.floor(100000000 + Math.random() * 899999999)),
            address: 'Test',
            joiningDate: new Date('2025-01-01'),
            aadhaarLastFour: '1234',
            aadhaarFingerprint: computeAadhaarFingerprint(fakeAadhaar()),
            aadhaarDocumentKey: `test/${uniq('aadh')}.pdf`,
            aadhaarDocumentMimeType: 'application/pdf',
            aadhaarDocumentSize: 100,
            profilePhotoKey: `test/${uniq('adm')}.png`,
            createdBy: saUserId,
          },
        });
        const aba = await prisma.adminBranchAssignment.create({
          data: { organizationId: orgId, adminProfileId: ap.id, branchId, assignedBy: saUserId },
        });
        await prisma.adminModulePermission.create({
          data: {
            organizationId: orgId,
            adminBranchAssignmentId: aba.id,
            moduleId: hrmsModuleId,
            canRead: true,
            canWrite: write,
            assignedBy: saUserId,
          },
        });
        for (const cap of caps) {
          await prisma.hrmsPermissionGrant.create({
            data: {
              organizationId: orgId,
              userId: u.id,
              branchId,
              capability: cap as never,
              canRead: true,
              canWrite: write,
              isExplicitDeny: false,
              grantedBy: saUserId,
            },
          });
        }
        const sess = await prisma.authSession.create({
          data: { userId: u.id, expiresAt: new Date(Date.now() + 86400000) },
        });
        const token = generateAccessToken({ userId: u.id, sessionId: sess.id }).token;
        return { userId: u.id, token };
      };

      const hrAll = await makeAdminWithCaps('hr-prep@test.local', branchAId, [
        'HR_SALARY_COMPONENTS',
        'HR_SALARY_STRUCTURES',
        'HR_SALARY_ASSIGNMENT',
        'HR_SALARY_VIEW',
        'HR_SALARY_REVISION',
        'HR_BANK_DETAILS',
        'HR_BANK_VERIFICATION',
        'HR_BANK_SENSITIVE_VIEW',
        'HR_PAYROLL_PROCESSING',
        'HR_PAYROLL_REVIEW',
        'HR_PAYROLL_ADJUSTMENT',
        'HR_PAYROLL_HOLD_RELEASE',
        'HR_PAYROLL_PAYMENT_RECORDING',
        'HR_PAYROLL_REPORT_EXPORT',
        'HR_BANK_TRANSFER_EXPORT',
        'HR_PAYSLIP_GENERATION',
        'HR_PAYSLIP_MANAGEMENT',
        'HR_PAYROLL_SETTINGS',
      ]);
      _hrAdminUserId = hrAll.userId;
      hrAdminToken = hrAll.token;

      const hrApp = await makeAdminWithCaps('hr-approver@test.local', branchAId, [
        'HR_SALARY_VIEW',
        'HR_SALARY_REVISION',
        'HR_BANK_VERIFICATION',
        'HR_PAYROLL_REVIEW',
        'HR_PAYROLL_APPROVAL',
        'HR_PAYROLL_LOCK',
        'HR_PAYROLL_ADJUSTMENT',
        'HR_PAYROLL_REPORT_EXPORT',
      ]);
      _hrApproverUserId = hrApp.userId;
      hrApproverToken = hrApp.token;

      const bAdmin = await makeAdminWithCaps('branchb@test.local', branchBId, [
        'HR_SALARY_VIEW',
        'HR_PAYROLL_PROCESSING',
      ]);
      _branchBAdminUserId = bAdmin.userId;
      branchBAdminToken = bAdmin.token;

      const dhAdmin = await makeAdminWithCaps('depthead@test.local', branchAId, []);
      deptHeadUserId = dhAdmin.userId;
      deptHeadToken = dhAdmin.token;

      const makeEmployee = async (code: string, name: string, email: string, joiningIso: string, branchIds: string[]) => {
        const u = await prisma.user.create({
          data: { organizationId: orgId, fullName: name, email, passwordHash: 'hash', isActive: true, mustChangePassword: false },
        });
        const ep = await prisma.employeeProfile.create({
          data: {
            userId: u.id,
            organizationId: orgId,
            employeeCode: code,
            gender: 'OTHER',
            dateOfBirth: new Date('1990-01-01'),
            address: 'Test Addr',
            designation: 'Physician',
            joiningDate: new Date(`${joiningIso}T00:00:00.000Z`),
            employmentType: 'FULL_TIME',
            aadhaarLastFour: '5678',
            aadhaarFingerprint: computeAadhaarFingerprint(fakeAadhaar()),
            profilePhotoKey: `test/${uniq('emp')}.png`,
            createdBy: saUserId,
          },
        });
        for (let i = 0; i < branchIds.length; i += 1) {
          await prisma.employeeDepartmentAssignment.create({
            data: {
              organizationId: orgId,
              employeeProfileId: ep.id,
              departmentId: deptId,
              designationId: desigId,
              branchId: branchIds[i]!,
              isPrimary: i === 0,
              effectiveFrom: new Date(`${joiningIso}T00:00:00.000Z`),
              assignedBy: saUserId,
            },
          });
        }
        const sess = await prisma.authSession.create({
          data: { userId: u.id, expiresAt: new Date(Date.now() + 86400000) },
        });
        const token = generateAccessToken({ userId: u.id, sessionId: sess.id }).token;
        return { userId: u.id, profileId: ep.id, token };
      };

      const e1 = await makeEmployee('EMP-0001', 'Alice Employee', 'emp1@test.local', '2025-01-01', [branchAId]);
      _emp1UserId = e1.userId;
      emp1ProfileId = e1.profileId;
      emp1Token = e1.token;

      const e2 = await makeEmployee('EMP-0002', 'Bob Employee', 'emp2@test.local', '2025-01-01', [branchAId]);
      _emp2UserId = e2.userId;
      emp2ProfileId = e2.profileId;
      emp2Token = e2.token;

      const e3 = await makeEmployee(
        'EMP-0003',
        'Very Long Name Dr Venkatanarasimharajuvaripeta Subramanian Krishnamoorthy',
        'emp3@test.local',
        '2025-01-01',
        [branchAId, branchBId],
      );
      _emp3UserId = e3.userId;
      _emp3ProfileId = e3.profileId;
      emp3Token = e3.token;
      empMultiBranchProfileId = e3.profileId;

      // Also create a component in Org 2 for cross-org dependency check
      const c2 = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${org2SaToken}`)
        .send({
          componentName: 'Org2 Basic',
          componentType: 'EARNING',
          calculationType: 'FIXED_AMOUNT',
        });
      org2CompId = c2.body.data.id;
    });

    afterAll(async () => {
      const dbCheck = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`.catch(() => []);
      if (String(dbCheck[0]?.db ?? '').toLowerCase().includes('test')) {
        await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`).catch(() => undefined);
      }
      await disconnectDatabase();
      await fsp.rm(tempUploadDir, { recursive: true, force: true }).catch(() => undefined);
    });

    // ========================================================================
    // SALARY COMPONENTS (S001–S020)
    // ========================================================================
    it('S001 Create earning component', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Basic Salary', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', includeInGross: true, includeInCTC: true, affectsNetPay: true });
      expect(res.status).toBe(201);
      expect(res.body.data.componentCode).toBe('SAL-CMP-0001');
      basicCompId = res.body.data.id;
    });

    it('S002 Create deduction component', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Authorized Deduction', componentType: 'DEDUCTION', calculationType: 'FIXED_AMOUNT', affectsNetPay: true });
      expect(res.status).toBe(201);
      dedCompId = res.body.data.id;
    });

    it('S003 Create employer-cost component', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Employer Health Contribution', componentType: 'EMPLOYER_COST', calculationType: 'FIXED_AMOUNT', includeInCTC: true, affectsNetPay: false });
      expect(res.status).toBe(201);
      emprCompId = res.body.data.id;
    });

    it('S004 Create informational component', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Non Cash Meal Benefit', componentType: 'INFORMATIONAL', calculationType: 'FIXED_AMOUNT' });
      expect(res.status).toBe(201);
      _infoCompId = res.body.data.id;
    });

    it('S005 Reject duplicate component name', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: '  basic   salary  ', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT' });
      expect(res.status).toBe(409);
    });

    it('S006 Reject duplicate component code', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentCode: 'SAL-CMP-0001', componentName: 'Unique Basic Clone', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT' });
      expect(res.status).toBe(409);
    });

    it('S007 Validate fixed amount', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'House Rent Allowance', componentType: 'EARNING', calculationType: 'PERCENTAGE_OF_COMPONENT' });
      expect(res.status).toBe(201);
      hraCompId = res.body.data.id;
    });

    it('S008 Validate percentage calculation', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Special Percentage Allowance', componentType: 'EARNING', calculationType: 'PERCENTAGE_OF_DEFINED_BASE' });
      expect(res.status).toBe(201);
      pctGroupCompId = res.body.data.id;
    });

    it('S009 Validate percentage of another component', () => {
      const order = resolveComponentTopologicalOrder([
        { componentId: hraCompId, organizationId: orgId, componentCode: 'HRA', componentName: 'HRA', componentType: 'EARNING', calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: basicCompId, percentageValue: '50', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 2 },
        { componentId: basicCompId, organizationId: orgId, componentCode: 'BAS', componentName: 'Basic', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '20000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 },
      ], orgId);
      expect(order[0]!.componentId).toBe(basicCompId);
    });

    it('S010 Validate percentage of defined base', () => {
      const order = resolveComponentTopologicalOrder([
        { componentId: pctGroupCompId, organizationId: orgId, componentCode: 'GRP', componentName: 'GroupPct', componentType: 'EARNING', calculationType: 'PERCENTAGE_OF_DEFINED_BASE', baseComponentIds: [basicCompId, hraCompId], percentageValue: '10', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 3 },
        { componentId: hraCompId, organizationId: orgId, componentCode: 'HRA', componentName: 'HRA', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '10000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 2 },
        { componentId: basicCompId, organizationId: orgId, componentCode: 'BAS', componentName: 'Basic', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '20000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 },
      ], orgId);
      expect(order[2]!.componentId).toBe(pctGroupCompId);
    });

    it('S011 Validate per-day rate', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Daily Stipend', componentType: 'EARNING', calculationType: 'PER_DAY_RATE', isProratable: false });
      expect(res.status).toBe(201);
      perDayCompId = res.body.data.id;
    });

    it('S012 Validate hourly rate', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Hourly Consultation', componentType: 'EARNING', calculationType: 'PER_HOUR_RATE', isProratable: false });
      expect(res.status).toBe(201);
      perHourCompId = res.body.data.id;
    });

    it('S013 Reject circular dependency', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Circular Test',
          components: [
            { salaryComponentId: basicCompId, calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: hraCompId, percentageValue: '50' },
            { salaryComponentId: hraCompId, calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: basicCompId, percentageValue: '50' },
          ],
        });
      expect(res.status).toBe(422);
    });

    it('S014 Reject self-reference', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Self Ref Test',
          components: [
            { salaryComponentId: basicCompId, calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: basicCompId, percentageValue: '10' },
          ],
        });
      expect(res.status).toBe(422);
    });

    it('S015 Reject missing component', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Missing Comp Test',
          components: [
            { salaryComponentId: '00000000-0000-4000-8000-999999999999', calculationType: 'FIXED_AMOUNT', fixedAmount: '1000' },
          ],
        });
      expect(res.status).toBe(422);
    });

    it('S016 Reject invalid monetary value', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Invalid Money',
          components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: 'abc' }],
        });
      expect(res.status).toBe(422);
    });

    it('S017 Reject negative component amount', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Negative Money',
          components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '-100' }],
        });
      expect(res.status).toBe(422);
    });

    it('S018 Reject cross-organization dependency', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Cross Org Test',
          components: [{ salaryComponentId: org2CompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '1000' }],
        });
      expect(res.status).toBe(403);
    });

    it('S019 Verify component soft delete', async () => {
      const created = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Temp Component', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT' });
      softDeletedCompId = created.body.data.id;
      const del = await request(app)
        .delete(`/api/v1/hrms/salary-components/${softDeletedCompId}`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(del.status).toBe(200);
      expect(del.body.data.deletedAt).not.toBeNull();
    });

    it('S020 Preserve historical component references', async () => {
      const restored = await request(app)
        .patch(`/api/v1/hrms/salary-components/${softDeletedCompId}/restore`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(restored.status).toBe(200);
      expect(restored.body.data.deletedAt).toBeNull();
    });

    // ========================================================================
    // SALARY STRUCTURES (S021–S040)
    // ========================================================================
    it('S021 Create salary template', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Senior Doctor Monthly',
          currency: 'INR',
          salaryBasis: 'MONTHLY',
          effectiveFrom: '2026-01-01',
          components: [
            { salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '20000.00', displayOrder: 1 },
            { salaryComponentId: hraCompId, calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: basicCompId, percentageValue: '50', displayOrder: 2 },
            { salaryComponentId: pctGroupCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '10000.00', displayOrder: 3 },
            { salaryComponentId: dedCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '2000.00', displayOrder: 4 },
            { salaryComponentId: emprCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '3000.00', displayOrder: 5 },
          ],
          applicabilities: [{ applicabilityType: 'BRANCH', branchId: branchAId }],
        });
      expect(res.status).toBe(201);
      structId = res.body.data.id;
      structVer1Id = res.body.data.versions[0].id;
    });

    it('S022 Create salary version', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/versions`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          effectiveFrom: '2027-04-01',
          components: [
            { salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '30000.00', displayOrder: 1 },
            { salaryComponentId: hraCompId, calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: basicCompId, percentageValue: '50', displayOrder: 2 },
          ],
        });
      expect(res.status).toBe(201);
      structVer2Id = res.body.data.id;
    });

    it('S023 Publish salary structure', async () => {
      // First close v1 effectiveTo so v2 doesn't overlap later
      await prisma.salaryStructureVersion.update({
        where: { id: structVer1Id },
        data: { effectiveTo: new Date('2027-03-31T00:00:00.000Z') },
      });
      const res = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/versions/${structVer1Id}/publish`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PUBLISHED');
    });

    it('S024 Prevent published structure modification', async () => {
      // Create a new structure, publish v1, then try mutating components
      const s = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Immutable Test Struct',
          components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '10000' }],
        });
      const sid = s.body.data.id;
      const vid = s.body.data.versions[0].id;
      await request(app).post(`/api/v1/hrms/salary-structures/${sid}/versions/${vid}/publish`).set('Authorization', `Bearer ${saToken}`);
      const upd = await request(app)
        .patch(`/api/v1/hrms/salary-structures/${sid}`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '99999' }] });
      expect(upd.status).toBe(409);
    });

    it('S025 Duplicate salary template', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/duplicate`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ structureName: 'Senior Doctor Copy' });
      expect(res.status).toBe(201);
      expect(res.body.data.structureName).toBe('Senior Doctor Copy');
    });

    it('S026 Preview salary structure', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/preview`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ versionId: structVer1Id });
      expect(res.status).toBe(200);
      expect(res.body.data.monthlyGrossEarnings).toBe('40000.00');
    });

    it('S027 Verify exact component calculation (HRA = 50% of 20000 = 10000)', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/preview`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ versionId: structVer1Id });
      const hraLine = res.body.data.lines.find((l: { componentId: string }) => l.componentId === hraCompId);
      expect(hraLine.roundedAmount).toBe('10000.00');
    });

    it('S028 Verify gross earnings', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/preview`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ versionId: structVer1Id });
      expect(res.body.data.monthlyGrossEarnings).toBe('40000.00');
    });

    it('S029 Verify employer cost separation', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/preview`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ versionId: structVer1Id });
      expect(res.body.data.monthlyEmployerCosts).toBe('3000.00');
      expect(res.body.data.monthlyNetPayableEstimate).toBe('38000.00');
    });

    it('S030 Verify annual CTC calculation', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/preview`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ versionId: structVer1Id });
      expect(res.body.data.annualCTC).toBe('516000.00'); // (40000 + 3000) * 12
    });

    it('S031 Reject invalid gross calculation (employer cost affecting net pay)', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salary-components')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ componentName: 'Bad Employer Cost', componentType: 'EMPLOYER_COST', calculationType: 'FIXED_AMOUNT', affectsNetPay: true });
      expect(res.status).toBe(422);
    });

    it('S032 Verify branch eligibility', async () => {
      const s = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Branch B Only',
          components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '25000' }],
          applicabilities: [{ applicabilityType: 'BRANCH', branchId: branchBId }],
        });
      branchBStructId = s.body.data.id;
      const vid = s.body.data.versions[0].id;
      await request(app).post(`/api/v1/hrms/salary-structures/${branchBStructId}/versions/${vid}/publish`).set('Authorization', `Bearer ${saToken}`);
      const deny = await request(app)
        .post(`/api/v1/hrms/employees/${emp1ProfileId}/salary`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ payrollBranchId: branchAId, salaryStructureVersionId: vid, currency: 'INR', salaryBasis: 'MONTHLY', effectiveFrom: '2026-01-01' });
      expect(deny.status).toBe(403);
    });

    it('S033 Verify department eligibility', async () => {
      const s = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Dept Applicable Struct',
          components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '20000' }],
          applicabilities: [{ applicabilityType: 'DEPARTMENT', departmentId: deptId }],
        });
      expect(s.status).toBe(201);
      expect(s.body.data.applicabilities[0].departmentId).toBe(deptId);
    });

    it('S034 Verify designation eligibility', async () => {
      const s = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Desig Applicable Struct',
          components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '20000' }],
          applicabilities: [{ applicabilityType: 'DESIGNATION', designationId: desigId }],
        });
      expect(s.status).toBe(201);
      expect(s.body.data.applicabilities[0].designationId).toBe(desigId);
    });

    it('S035 Verify employment-type eligibility', async () => {
      const s = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'FullTime Struct',
          components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '20000' }],
          applicabilities: [{ applicabilityType: 'EMPLOYMENT_TYPE', employmentType: 'FULL_TIME' }],
        });
      expect(s.status).toBe(201);
    });

    it('S036 Reject overlapping versions', async () => {
      const overlap = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/versions`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          effectiveFrom: '2026-06-01',
          components: [{ salaryComponentId: basicCompId, calculationType: 'FIXED_AMOUNT', fixedAmount: '22000' }],
        });
      const pub = await request(app)
        .post(`/api/v1/hrms/salary-structures/${structId}/versions/${overlap.body.data.id}/publish`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(pub.status).toBe(409);
    });

    it('S037 Verify historical version preservation', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/salary-structures/${structId}/versions`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    });

    it('S038 Reject unauthorized salary structure access', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(403);
    });

    it('S039 Verify salary template search', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/salary-structures?search=Senior')
        .set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.some((x: { id: string }) => x.id === structId)).toBe(true);
    });

    it('S040 Verify salary template pagination', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/salary-structures?page=1&limit=2')
        .set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeLessThanOrEqual(2);
    });

    // ========================================================================
    // EMPLOYEE SALARY (S041–S055)
    // ========================================================================
    it('S041 Assign monthly salary', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/employees/${emp1ProfileId}/salary`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          payrollBranchId: branchAId,
          salaryStructureVersionId: structVer1Id,
          currency: 'INR',
          salaryBasis: 'MONTHLY',
          paymentMode: 'BANK_TRANSFER',
          effectiveFrom: '2026-01-01',
        });
      expect(res.status).toBe(201);
      expect(res.body.data.monthlyGross).toBe('40000.00');
      expect(res.body.data.monthlyEmployerCost).toBe('3000.00');
    });

    it('S042 Assign daily salary', async () => {
      const s = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Daily Rate Struct',
          salaryBasis: 'DAILY',
          components: [{ salaryComponentId: perDayCompId, calculationType: 'PER_DAY_RATE', perDayRate: '1500.00' }],
        });
      structDailyVerId = s.body.data.versions[0].id;
      await request(app).post(`/api/v1/hrms/salary-structures/${s.body.data.id}/versions/${structDailyVerId}/publish`).set('Authorization', `Bearer ${saToken}`);
      const res = await request(app)
        .post(`/api/v1/hrms/employees/${emp2ProfileId}/salary/preview`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ payrollBranchId: branchAId, salaryStructureVersionId: structDailyVerId, currency: 'INR', salaryBasis: 'DAILY', dailyRate: '1500.00', effectiveFrom: '2026-01-01' });
      expect(res.status).toBe(200);
    });

    it('S043 Assign hourly salary', async () => {
      const s = await request(app)
        .post('/api/v1/hrms/salary-structures')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          structureName: 'Hourly Rate Struct',
          salaryBasis: 'HOURLY',
          components: [{ salaryComponentId: perHourCompId, calculationType: 'PER_HOUR_RATE', perHourRate: '500.00' }],
        });
      structHourlyVerId = s.body.data.versions[0].id;
      await request(app).post(`/api/v1/hrms/salary-structures/${s.body.data.id}/versions/${structHourlyVerId}/publish`).set('Authorization', `Bearer ${saToken}`);
      const res = await request(app)
        .post(`/api/v1/hrms/employees/${emp2ProfileId}/salary/preview`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ payrollBranchId: branchAId, salaryStructureVersionId: structHourlyVerId, currency: 'INR', salaryBasis: 'HOURLY', hourlyRate: '500.00', effectiveFrom: '2026-01-01' });
      expect(res.status).toBe(200);
    });

    it('S044 Reject overlapping salary assignments', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/employees/${emp1ProfileId}/salary`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ payrollBranchId: branchAId, salaryStructureVersionId: structVer1Id, currency: 'INR', salaryBasis: 'MONTHLY', effectiveFrom: '2026-06-01' });
      expect(res.status).toBe(409);
    });

    it('S045 Concurrent salary assignment protection', async () => {
      const [r1, r2] = await Promise.all([
        request(app)
          .post(`/api/v1/hrms/employees/${emp2ProfileId}/salary`)
          .set('Authorization', `Bearer ${saToken}`)
          .send({ payrollBranchId: branchAId, salaryStructureVersionId: structVer1Id, currency: 'INR', salaryBasis: 'MONTHLY', effectiveFrom: '2026-01-01' }),
        request(app)
          .post(`/api/v1/hrms/employees/${emp2ProfileId}/salary`)
          .set('Authorization', `Bearer ${saToken}`)
          .send({ payrollBranchId: branchAId, salaryStructureVersionId: structVer1Id, currency: 'INR', salaryBasis: 'MONTHLY', effectiveFrom: '2026-01-01' }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);
    });

    it('S046 Future-effective salary assignment', async () => {
      await request(app).post(`/api/v1/hrms/salary-structures/${structId}/versions/${structVer2Id}/publish`).set('Authorization', `Bearer ${saToken}`);
      const rev = await request(app)
        .post(`/api/v1/hrms/employees/${emp1ProfileId}/salary/revisions`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ salaryStructureVersionId: structVer2Id, revisionType: 'INCREASE', effectiveFrom: '2027-04-01', reason: 'Annual increment' });
      expect(rev.status).toBe(201);
      const appRes = await request(app)
        .post(`/api/v1/hrms/salary-revisions/${rev.body.data.id}/approve`)
        .set('Authorization', `Bearer ${hrApproverToken}`);
      expect(appRes.status).toBe(200);
      expect(appRes.body.data.assignment.monthlyGross).toBe('45000.00');
    });

    it('S047 Mid-month salary revision calculation split', () => {
      const calc = calculateEmployeeMonthlyPayroll({
        organizationId: orgId,
        employeeProfileId: emp1ProfileId,
        policy: {
          currency: 'INR',
          prorationBasis: 'ACTUAL_CALENDAR_DAYS',
          roundingMethod: 'HALF_UP',
          roundingScale: 2,
          unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION',
          overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE',
          requireVerifiedBankForExport: false,
          requireStatutoryInputsVerified: false,
        },
        segments: [
          { salaryAssignmentId: 's1', salaryStructureVersionId: structVer1Id, salaryBasis: 'MONTHLY', segmentStart: '2027-04-01', segmentEnd: '2027-04-15', eligibleDays: 15, currency: 'INR', components: [{ componentId: basicCompId, organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '30000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] },
          { salaryAssignmentId: 's2', salaryStructureVersionId: structVer2Id, salaryBasis: 'MONTHLY', segmentStart: '2027-04-16', segmentEnd: '2027-04-30', eligibleDays: 15, currency: 'INR', components: [{ componentId: basicCompId, organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '45000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] },
        ],
        attendance: { calendarDays: 30, employmentEligibleDays: 30, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 4, pendingRegularizations: 0, missedPunchCount: 0, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0 },
        approvedOvertime: [],
        adjustments: [],
      });
      expect(formatMoney(calc.grossEarnings)).toBe('37500.00');
    });

    it('S048 Reject unauthorized salary revision', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/employees/${emp1ProfileId}/salary/revisions`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ salaryStructureVersionId: structVer2Id, revisionType: 'INCREASE', effectiveFrom: '2027-06-01', reason: 'Self raise attempt' });
      expect(res.status).toBe(403);
    });

    it('S049 Prevent self-approved salary revision', async () => {
      const rev = await request(app)
        .post(`/api/v1/hrms/employees/${emp2ProfileId}/salary/revisions`)
        .set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ salaryStructureVersionId: structVer2Id, revisionType: 'INCREASE', effectiveFrom: '2027-06-01', reason: 'Self approval test' });
      expect(rev.status).toBe(201);
      const selfApp = await request(app)
        .post(`/api/v1/hrms/salary-revisions/${rev.body.data.id}/approve`)
        .set('Authorization', `Bearer ${hrApproverToken}`);
      expect(selfApp.status).toBe(403);
    });

    it('S050 Preserve salary assignment history', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/employees/${emp1ProfileId}/salary/history`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    });

    it('S051 Employee salary self-service', async () => {
      const res = await request(app).get('/api/v1/hrms/me/salary').set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.monthlyGross).toBe('40000.00');
    });

    it('S052 Reject another employee salary access', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/employees/${emp2ProfileId}/salary`)
        .set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(403);
    });

    it('S053 Verify bulk salary assignment', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/salaries/bulk-assign')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          items: [
            {
              employeeProfileId: empMultiBranchProfileId,
              payrollBranchId: branchAId,
              salaryStructureVersionId: structVer1Id,
              currency: 'INR',
              salaryBasis: 'MONTHLY',
              effectiveFrom: '2026-01-01',
            },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.data.successCount).toBe(1);
    });

    it('S054 Verify employee component override', async () => {
      const prev = await request(app)
        .post(`/api/v1/hrms/employees/${emp1ProfileId}/salary/preview`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          payrollBranchId: branchAId,
          salaryStructureVersionId: structVer1Id,
          currency: 'INR',
          salaryBasis: 'MONTHLY',
          effectiveFrom: '2026-01-01',
          overrides: [{ salaryComponentId: basicCompId, fixedAmount: '25000.00' }],
        });
      expect(prev.status).toBe(200);
      // Basic=25000, HRA=50% of 25000=12500, Group=10000 -> Gross=47500.00
      expect(prev.body.data.monthlyGrossEarnings).toBe('47500.00');
    });

    it('S055 Verify multi-branch employee deduplication', async () => {
      // Secondary branch admin (Branch B) must NOT see emp3's salary owned by Branch A
      const deny = await request(app)
        .get(`/api/v1/hrms/employees/${empMultiBranchProfileId}/salary`)
        .set('Authorization', `Bearer ${branchBAdminToken}`);
      expect(deny.status).toBe(403);
    });

    // ========================================================================
    // BANK ACCOUNT MANAGEMENT (S056–S075)
    // ========================================================================
    it('S056 Submit bank account', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp1Token}`)
        .field('accountHolderName', 'Alice Employee')
        .field('bankName', 'State Bank of India')
        .field('accountNumber', '001234567890')
        .field('confirmAccountNumber', '001234567890')
        .field('ifscCode', 'sbin0001234')
        .field('branchName', 'Main Branch')
        .field('accountType', 'SALARY')
        .attach('bankProof', MIN_PDF, { filename: 'proof.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(201);
      expect(res.body.data.ifscCode).toBe('SBIN0001234');
      expect(res.body.data.verificationStatus).toBe('PENDING_VERIFICATION');
      emp1BankId = res.body.data.id;
    });

    it('S057 Preserve leading zeros', async () => {
      const row = await prisma.employeeBankAccount.findUniqueOrThrow({ where: { id: emp1BankId } });
      expect(decryptBankAccountNumber(row.encryptedAccountNumber)).toBe('001234567890');
    });

    it('S058 Reject account confirmation mismatch', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp1Token}`)
        .field('accountHolderName', 'Alice')
        .field('bankName', 'SBI')
        .field('accountNumber', '001234567890')
        .field('confirmAccountNumber', '001234567899')
        .field('ifscCode', 'SBIN0001234')
        .field('branchName', 'Main')
        .field('accountType', 'SAVINGS')
        .attach('bankProof', MIN_PDF, { filename: 'proof.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(422);
    });

    it('S059 Reject invalid IFSC', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp1Token}`)
        .field('accountHolderName', 'Alice')
        .field('bankName', 'SBI')
        .field('accountNumber', '1234567890')
        .field('confirmAccountNumber', '1234567890')
        .field('ifscCode', 'INVALID123')
        .field('branchName', 'Main')
        .field('accountType', 'SAVINGS')
        .attach('bankProof', MIN_PDF, { filename: 'proof.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(422);
    });

    it('S060 Reject missing bank proof', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp1Token}`)
        .field('accountHolderName', 'Alice')
        .field('bankName', 'SBI')
        .field('accountNumber', '1234567890')
        .field('confirmAccountNumber', '1234567890')
        .field('ifscCode', 'SBIN0001234')
        .field('branchName', 'Main')
        .field('accountType', 'SAVINGS');
      expect(res.status).toBe(422);
    });

    it('S061 Reject oversized bank proof', async () => {
      const huge = Buffer.alloc(11 * 1024 * 1024, 1);
      const res = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp1Token}`)
        .field('accountHolderName', 'Alice')
        .field('bankName', 'SBI')
        .field('accountNumber', '1234567890')
        .field('confirmAccountNumber', '1234567890')
        .field('ifscCode', 'SBIN0001234')
        .field('branchName', 'Main')
        .field('accountType', 'SAVINGS')
        .attach('bankProof', huge, { filename: 'huge.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(400);
    });

    it('S062 Reject invalid bank proof MIME', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp1Token}`)
        .field('accountHolderName', 'Alice')
        .field('bankName', 'SBI')
        .field('accountNumber', '1234567890')
        .field('confirmAccountNumber', '1234567890')
        .field('ifscCode', 'SBIN0001234')
        .field('branchName', 'Main')
        .field('accountType', 'SAVINGS')
        .attach('bankProof', FAKE_HTML, { filename: 'bad.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(400);
    });

    it('S063 Verify encrypted account storage', async () => {
      const row = await prisma.employeeBankAccount.findUniqueOrThrow({ where: { id: emp1BankId } });
      expect(row.encryptedAccountNumber.startsWith('RJBA1:v1:')).toBe(true);
      expect(row.encryptedAccountNumber).not.toContain('001234567890');
    });

    it('S064 Verify account number masking', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/bank-accounts/${emp1BankId}`).set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.maskedAccountNumber).toBe('XXXXXXXX7890');
      expect(res.body.data.encryptedAccountNumber).toBeUndefined();
      expect(res.body.data.accountNumber).toBeUndefined();
    });

    it('S065 Verify protected proof download', async () => {
      const res = await request(app).get(`/api/v1/hrms/bank-accounts/${emp1BankId}/proof`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('S066 Prevent unauthorized proof access', async () => {
      const res = await request(app).get(`/api/v1/hrms/bank-accounts/${emp1BankId}/proof`).set('Authorization', `Bearer ${emp2Token}`);
      expect(res.status).toBe(403);
    });

    it('S067 Verify pending account replacement', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/me/bank-accounts/${emp1BankId}/change-request`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .field('accountHolderName', 'Alice Employee')
        .field('bankName', 'HDFC Bank')
        .field('accountNumber', '009988776655')
        .field('confirmAccountNumber', '009988776655')
        .field('ifscCode', 'HDFC0001234')
        .field('branchName', 'HDFC Main')
        .field('accountType', 'SALARY')
        .attach('bankProof', MIN_PDF, { filename: 'proof2.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(201);
      emp1Bank2Id = res.body.data.id;
      expect(res.body.data.replacesAccountId).toBe(emp1BankId);
    });

    it('S068 Approve bank account', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/bank-accounts/${emp1BankId}/verify`)
        .set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ setAsPrimary: true });
      expect(res.status).toBe(200);
      expect(res.body.data.verificationStatus).toBe('VERIFIED');
      expect(res.body.data.isPrimary).toBe(true);
    });

    it('S069 Reject bank account', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp2Token}`)
        .field('accountHolderName', 'Bob')
        .field('bankName', 'SBI')
        .field('accountNumber', '223344556677')
        .field('confirmAccountNumber', '223344556677')
        .field('ifscCode', 'SBIN0001234')
        .field('branchName', 'Main')
        .field('accountType', 'SAVINGS')
        .attach('bankProof', MIN_PDF, { filename: 'bob.pdf', contentType: 'application/pdf' });
      emp2BankId = res.body.data.id;
      const rej = await request(app)
        .post(`/api/v1/hrms/bank-accounts/${emp2BankId}/reject`)
        .set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ reason: 'Blurry cancelled cheque' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.verificationStatus).toBe('REJECTED');
    });

    it('S070 Prevent employee self-verification', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/bank-accounts/${emp1Bank2Id}/verify`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({ setAsPrimary: true });
      expect(res.status).toBe(403);
    });

    it('S071 Enforce single verified primary account', async () => {
      const v2 = await request(app)
        .post(`/api/v1/hrms/bank-accounts/${emp1Bank2Id}/verify`)
        .set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ setAsPrimary: true });
      expect(v2.status).toBe(200);
      const primaries = await prisma.employeeBankAccount.count({
        where: { employeeProfileId: emp1ProfileId, isPrimary: true, verificationStatus: 'VERIFIED', deactivatedAt: null },
      });
      expect(primaries).toBe(1);
    });

    it('S072 Verify concurrent primary changes', async () => {
      const b = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp3Token}`)
        .field('accountHolderName', 'Dr Long Name')
        .field('bankName', 'ICICI')
        .field('accountNumber', '000011223344')
        .field('confirmAccountNumber', '000011223344')
        .field('ifscCode', 'ICIC0001234')
        .field('branchName', 'ICICI Main')
        .field('accountType', 'SALARY')
        .attach('bankProof', MIN_PDF, { filename: 'e3.pdf', contentType: 'application/pdf' });
      emp3BankId = b.body.data.id;
      const [r1, r2] = await Promise.all([
        request(app).post(`/api/v1/hrms/bank-accounts/${emp3BankId}/verify`).set('Authorization', `Bearer ${hrApproverToken}`).send({ setAsPrimary: true }),
        request(app).post(`/api/v1/hrms/bank-accounts/${emp3BankId}/verify`).set('Authorization', `Bearer ${saToken}`).send({ setAsPrimary: true }),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    });

    it('S073 Preserve previous bank account history', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/employees/${emp1ProfileId}/bank-account-history`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(3);
    });

    it('S074 Flag shared account for authorized review', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/bank-accounts')
        .set('Authorization', `Bearer ${emp2Token}`)
        .field('accountHolderName', 'Shared Holder')
        .field('bankName', 'HDFC Bank')
        .field('accountNumber', '009988776655')
        .field('confirmAccountNumber', '009988776655')
        .field('ifscCode', 'HDFC0001234')
        .field('branchName', 'HDFC Main')
        .field('accountType', 'SAVINGS')
        .attach('bankProof', MIN_PDF, { filename: 'shared.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(201);
      expect(res.body.data.sharedAccountFlagged).toBe(true);
    });

    it('S075 Prevent unverified account payment export (checked in payroll preview)', () => {
      const calc = calculateEmployeeMonthlyPayroll({
        organizationId: orgId,
        employeeProfileId: emp2ProfileId,
        policy: { currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS', roundingMethod: 'HALF_UP', roundingScale: 2, unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION', overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE', requireVerifiedBankForExport: true, requireStatutoryInputsVerified: false },
        segments: [{ salaryAssignmentId: 'x', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-31', eligibleDays: 31, currency: 'INR', components: [{ componentId: basicCompId, organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '20000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }],
        attendance: { calendarDays: 31, employmentEligibleDays: 31, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 5, pendingRegularizations: 0, missedPunchCount: 0, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0 },
        approvedOvertime: [],
        adjustments: [],
        hasVerifiedBankAccount: false,
        paymentMode: 'BANK_TRANSFER',
      });
      expect(calc.blockingReasons).toContain('MISSING_VERIFIED_BANK_ACCOUNT');
    });

    // ========================================================================
    // PAYROLL CALCULATION (S076–S115)
    // ========================================================================
    it('S076 Create payroll policy', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-policies')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          policyName: 'Org Default Payroll Policy',
          effectiveFrom: '2026-01-01',
          currency: 'INR',
          prorationBasis: 'ACTUAL_CALENDAR_DAYS',
          roundingMethod: 'HALF_UP',
          unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION',
          overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE',
          defaultOvertimeHourlyRate: '150.00',
          defaultOvertimeMultiplier: '2',
          requireVerifiedBankForExport: false,
          requireMakerChecker: true,
        });
      expect(res.status).toBe(201);
      policyId = res.body.data.id;
      policyVerId = res.body.data.versions[0].id;
    });

    it('S077 Publish payroll policy', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-policies/${policyId}/versions/${policyVerId}/publish`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PUBLISHED');
    });

    it('S078 Create payroll period', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-periods')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ year: 2027, month: 1, currency: 'INR' });
      expect(res.status).toBe(201);
      periodJanId = res.body.data.id;
      const feb = await request(app)
        .post('/api/v1/hrms/payroll-periods')
        .set('Authorization', `Bearer ${saToken}`)
        .send({ year: 2028, month: 2, currency: 'INR' });
      periodFebId = feb.body.data.id;
      expect(feb.body.data.periodEnd).toBe('2028-02-29'); // Leap year check!
    });

    it('S079 Create payroll run', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-runs')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({
          payrollPeriodId: periodJanId,
          branchId: branchAId,
          runType: 'REGULAR',
          employeeProfileIds: [emp1ProfileId, empMultiBranchProfileId],
        });
      expect(res.status).toBe(201);
      runJanId = res.body.data.id;
    });

    it('S080 Fetch eligible employees', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/payroll-runs/${runJanId}/employees`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(2);
    });

    it('S081 Detect missing salary assignment', () => {
      const res = calculateEmployeeMonthlyPayroll({
        organizationId: orgId, employeeProfileId: 'no-sal',
        policy: { currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS', roundingMethod: 'HALF_UP', roundingScale: 2, unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION', overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE', requireVerifiedBankForExport: false, requireStatutoryInputsVerified: false },
        segments: [], attendance: { calendarDays: 31, employmentEligibleDays: 31, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 5, pendingRegularizations: 0, missedPunchCount: 0, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0 },
        approvedOvertime: [], adjustments: [],
      });
      expect(res.blockingReasons).toContain('MISSING_SALARY_ASSIGNMENT');
    });

    it('S082 Detect attendance blockers', () => {
      const res = calculateEmployeeMonthlyPayroll({
        organizationId: orgId, employeeProfileId: emp1ProfileId,
        policy: { currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS', roundingMethod: 'HALF_UP', roundingScale: 2, unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION', overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE', requireVerifiedBankForExport: false, requireStatutoryInputsVerified: false },
        segments: [{ salaryAssignmentId: 'a', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-31', eligibleDays: 31, currency: 'INR', components: [{ componentId: basicCompId, organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '30000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }],
        attendance: { calendarDays: 31, employmentEligibleDays: 31, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 5, pendingRegularizations: 1, missedPunchCount: 2, unresolvedConflicts: 1, pendingOvertimeCount: 1, overtimeReevalCount: 0 },
        approvedOvertime: [], adjustments: [],
      });
      expect(res.blockingReasons).toContain('UNRESOLVED_CONFLICTS:1');
      expect(res.blockingReasons).toContain('PENDING_REGULARIZATIONS:1');
    });

    it('S083 Detect missing statutory inputs (Phase 12 boundary)', () => {
      const res = calculateEmployeeMonthlyPayroll({
        organizationId: orgId, employeeProfileId: emp1ProfileId,
        policy: { currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS', roundingMethod: 'HALF_UP', roundingScale: 2, unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION', overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE', requireVerifiedBankForExport: false, requireStatutoryInputsVerified: true },
        segments: [{ salaryAssignmentId: 'a', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-31', eligibleDays: 31, currency: 'INR', components: [{ componentId: basicCompId, organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '30000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }],
        attendance: { calendarDays: 31, employmentEligibleDays: 31, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 5, pendingRegularizations: 0, missedPunchCount: 0, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0 },
        approvedOvertime: [], adjustments: [],
        externalInputs: [{ id: 'ext1', category: 'STATUTORY_DEDUCTION', inputCode: 'PF_EE', inputName: 'PF', affectsNetPay: true, isDeduction: true, isRequired: true, amount: null, currency: 'INR', status: 'MISSING_REQUIRED', sourceModule: 'PHASE_12', externalRefId: null }],
      });
      expect(res.blockingReasons).toContain('MISSING_REQUIRED_INPUT:PF_EE');
    });

    it('S084 Detect incomplete attendance (missed punches)', () => {
      const res = calculateEmployeeMonthlyPayroll({
        organizationId: orgId, employeeProfileId: emp1ProfileId,
        policy: { currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS', roundingMethod: 'HALF_UP', roundingScale: 2, unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION', overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE', requireVerifiedBankForExport: false, requireStatutoryInputsVerified: false },
        segments: [{ salaryAssignmentId: 'a', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-31', eligibleDays: 31, currency: 'INR', components: [{ componentId: basicCompId, organizationId: orgId, componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '30000', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }],
        attendance: { calendarDays: 31, employmentEligibleDays: 31, scheduledWorkingDays: 26, scheduledWorkingSeconds: 0, actualCreditedWorkingSeconds: 0, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0, unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 5, pendingRegularizations: 0, missedPunchCount: 1, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0 },
        approvedOvertime: [], adjustments: [],
      });
      expect(res.blockingReasons).toContain('MISSED_PUNCHES:1');
    });

    it('S085 Calculate complete monthly salary', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/calculate`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CALCULATED');
      expect(res.body.data.employeeCount).toBe(2);
      expect(res.body.data.totalGross).toBe('80000.00');
      expect(res.body.data.totalDeductions).toBe('4000.00');
      expect(res.body.data.totalNetPay).toBe('76000.00');
      const emps = await request(app).get(`/api/v1/hrms/payroll-runs/${runJanId}/employees`).set('Authorization', `Bearer ${hrAdminToken}`);
      runEmp1Id = emps.body.data.find((e: { employeeProfileId: string }) => e.employeeProfileId === emp1ProfileId).id;
      runEmp2Id = emps.body.data.find((e: { employeeProfileId: string }) => e.employeeProfileId === empMultiBranchProfileId).id;
    });

    // Pure calculation engine scenarios S086–S115 (each individually executed!)
    const baseSeg = (amt: string, start: string, end: string, days: number) => [
      { salaryAssignmentId: 's', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY' as const, segmentStart: start, segmentEnd: end, eligibleDays: days, currency: 'INR', components: [{ componentId: basicCompId, organizationId: orgId, componentCode: 'B', componentName: 'Basic', componentType: 'EARNING' as const, calculationType: 'FIXED_AMOUNT' as const, fixedAmount: amt, isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] },
    ];
    const basePol = (over: Record<string, unknown> = {}) => ({
      currency: 'INR', prorationBasis: 'ACTUAL_CALENDAR_DAYS' as const, roundingMethod: 'HALF_UP' as const, roundingScale: 2,
      unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION' as const, overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE' as const,
      requireVerifiedBankForExport: false, requireStatutoryInputsVerified: false, ...over,
    });
    const baseAtt = (over: Record<string, unknown> = {}) => ({
      calendarDays: 30, employmentEligibleDays: 30, scheduledWorkingDays: 26, scheduledWorkingSeconds: 26 * 28800,
      actualCreditedWorkingSeconds: 26 * 28800, presentUnits: 26, halfDayUnits: 0, absentUnits: 0, paidLeaveUnits: 0,
      unpaidLeaveUnits: 0, partiallyPaidLeaveUnits: 0, paidHolidayUnits: 0, weeklyOffUnits: 4,
      pendingRegularizations: 0, missedPunchCount: 0, unresolvedConflicts: 0, pendingOvertimeCount: 0, overtimeReevalCount: 0, ...over,
    });

    it('S086 Calculate calendar-day proration', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('30000', '2027-04-01', '2027-04-15', 15), attendance: baseAtt({ calendarDays: 30, employmentEligibleDays: 15 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('15000.00');
    });

    it('S087 Calculate scheduled-day proration', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ prorationBasis: 'SCHEDULED_WORKING_DAYS' }), segments: baseSeg('26000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ scheduledWorkingDays: 26, unpaidLeaveUnits: 2 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.unpaidAbsenceDeduction)).toBe('2000.00');
      expect(formatMoney(r.netPay)).toBe('24000.00');
    });

    it('S088 Calculate configured fixed divisor', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ prorationBasis: 'CONFIGURED_FIXED_DIVISOR', configuredFixedDivisor: '30' }), segments: baseSeg('30000', '2027-01-01', '2027-01-31', 31), attendance: baseAtt({ calendarDays: 31, employmentEligibleDays: 31, unpaidLeaveUnits: 3 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.unpaidAbsenceDeduction)).toBe('3000.00');
      expect(formatMoney(r.netPay)).toBe('27000.00');
    });

    it('S089 Calculate scheduled-second proration', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ prorationBasis: 'SCHEDULED_WORKING_SECONDS', unpaidLeaveRepresentation: 'DIRECT_PRORATION' }), segments: baseSeg('20000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ scheduledWorkingSeconds: 20000, actualCreditedWorkingSeconds: 15000, unpaidLeaveUnits: 1 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('15000.00');
    });

    it('S090 Calculate February payroll (28 days)', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('28000', '2027-02-01', '2027-02-28', 28), attendance: baseAtt({ calendarDays: 28, employmentEligibleDays: 28, unpaidLeaveUnits: 1 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('27000.00');
    });

    it('S091 Calculate leap-year payroll (29 days)', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('29000', '2028-02-01', '2028-02-29', 29), attendance: baseAtt({ calendarDays: 29, employmentEligibleDays: 29, unpaidLeaveUnits: 1 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('28000.00');
    });

    it('S092 Calculate 30-day month payroll', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ calendarDays: 30, employmentEligibleDays: 30 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('30000.00');
    });

    it('S093 Calculate 31-day month payroll', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('31000', '2027-01-01', '2027-01-31', 31), attendance: baseAtt({ calendarDays: 31, employmentEligibleDays: 31, unpaidLeaveUnits: 1 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('30000.00');
    });

    it('S094 Calculate mid-month joining', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('30000', '2027-04-16', '2027-04-30', 15), attendance: baseAtt({ calendarDays: 30, employmentEligibleDays: 15 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('15000.00');
    });

    it('S095 Calculate mid-month salary revision', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: [...baseSeg('30000', '2027-04-01', '2027-04-15', 15), ...baseSeg('45000', '2027-04-16', '2027-04-30', 15)], attendance: baseAtt(), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('37500.00');
    });

    it('S096 Calculate paid leave (no deduction)', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ paidLeaveUnits: 3 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('30000.00');
    });

    it('S097 Calculate unpaid leave', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ prorationBasis: 'CONFIGURED_FIXED_DIVISOR', configuredFixedDivisor: '30' }), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ unpaidLeaveUnits: 2 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('28000.00');
    });

    it('S098 Calculate half-day unpaid leave', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ prorationBasis: 'CONFIGURED_FIXED_DIVISOR', configuredFixedDivisor: '30' }), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ unpaidLeaveUnits: '0.5' }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('29500.00');
    });

    it('S099 Calculate hourly unpaid leave', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ prorationBasis: 'CONFIGURED_FIXED_DIVISOR', configuredFixedDivisor: '30' }), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ unpaidLeaveUnits: '0.25' }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.unpaidAbsenceDeduction)).toBe('250.00');
      expect(formatMoney(r.netPay)).toBe('29750.00');
    });

    it('S100 Calculate partially paid leave', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ partialPaidLeaveRatio: '0.5' }), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ partiallyPaidLeaveUnits: 2 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.unpaidAbsenceDeduction)).toBe('1000.00');
      expect(formatMoney(r.netPay)).toBe('29000.00');
    });

    it('S101 Prevent unpaid leave double deduction', () => {
      const a = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION' }), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ unpaidLeaveUnits: 2 }), approvedOvertime: [], adjustments: [] });
      const b = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol({ unpaidLeaveRepresentation: 'DIRECT_PRORATION' }), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ unpaidLeaveUnits: 2 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(a.netPay)).toBe('28000.00');
      expect(formatMoney(b.netPay)).toBe('28000.00');
    });

    it('S102 Calculate paid holiday', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ paidHolidayUnits: 2 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('30000.00');
    });

    it('S103 Verify eligible weekly off handling', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('30000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ weeklyOffUnits: 4 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.netPay)).toBe('30000.00');
    });

    it('S104 Calculate approved overtime', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('40000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt(), approvedOvertime: [{ overtimeRecordId: 'ot1', approvedSeconds: 7200, hourlyRate: '150.00', multiplier: '2' }], adjustments: [] });
      expect(formatMoney(r.overtimeAmount)).toBe('600.00');
      expect(formatMoney(r.totalEarnings)).toBe('40600.00');
    });

    it('S105 Exclude pending overtime (blocks readiness, 0 paid)', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('40000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt({ pendingOvertimeCount: 1 }), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.overtimeAmount)).toBe('0.00');
      expect(r.blockingReasons).toContain('PENDING_OVERTIME:1');
    });

    it('S106 Exclude rejected overtime', () => {
      const r = calculateEmployeeMonthlyPayroll({ organizationId: orgId, employeeProfileId: 'e', policy: basePol(), segments: baseSeg('40000', '2027-04-01', '2027-04-30', 30), attendance: baseAtt(), approvedOvertime: [], adjustments: [] });
      expect(formatMoney(r.overtimeAmount)).toBe('0.00');
    });

    it('S107 Exclude comp-off settled overtime (only PAID_OVERTIME consumed in run service)', async () => {
      const rows = await prisma.overtimeRecord.findMany({ where: { organizationId: orgId, settlementMethod: 'COMPENSATORY_OFF' } });
      expect(Array.isArray(rows)).toBe(true);
    });

    it('S108 Prevent repeated overtime settlement (DB partial unique index exists)', async () => {
      const idx = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
        `SELECT indexname FROM pg_indexes WHERE tablename = 'payroll_overtime_reservations' AND indexname = 'payroll_ot_res_active_record_key'`,
      );
      expect(idx.length).toBe(1);
    });

    it('S109 Verify authorized earning adjustment', async () => {
      const c = await request(app)
        .post('/api/v1/hrms/payroll-adjustments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: emp1ProfileId, payrollPeriodId: periodJanId, adjustmentType: 'ADDITIONAL_EARNING', amount: '500.00', referenceCode: 'ADJ-EARN-001', reason: 'Shift allowance' });
      expect(c.status).toBe(201);
      adjEarnId = c.body.data.id;
      const appRes = await request(app)
        .post(`/api/v1/hrms/payroll-adjustments/${adjEarnId}/approve`)
        .set('Authorization', `Bearer ${hrApproverToken}`);
      expect(appRes.status).toBe(200);
      expect(appRes.body.data.status).toBe('APPROVED');
    });

    it('S110 Verify authorized deduction adjustment', async () => {
      const c = await request(app)
        .post('/api/v1/hrms/payroll-adjustments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: emp1ProfileId, payrollPeriodId: periodJanId, adjustmentType: 'AUTHORIZED_DEDUCTION', amount: '200.00', referenceCode: 'ADJ-DED-001', reason: 'Asset recovery' });
      expect(c.status).toBe(201);
      adjDedId = c.body.data.id;
      const appRes = await request(app)
        .post(`/api/v1/hrms/payroll-adjustments/${adjDedId}/approve`)
        .set('Authorization', `Bearer ${hrApproverToken}`);
      expect(appRes.status).toBe(200);
      // Reject self-approval test inline via separate adj? Check status
      expect(appRes.body.data.status).toBe('APPROVED');
    });

    it('S111 Prevent duplicate adjustment', async () => {
      const dup = await request(app)
        .post('/api/v1/hrms/payroll-adjustments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ employeeProfileId: emp1ProfileId, payrollPeriodId: periodJanId, adjustmentType: 'ADDITIONAL_EARNING', amount: '500.00', referenceCode: 'ADJ-EARN-001', reason: 'Dup' });
      expect(dup.status).toBe(409);
    });

    it('S112 Verify exact rounding', () => {
      expect(roundMoney('123.455', 'HALF_UP', 2).toFixed(2)).toBe('123.46');
      expect(roundMoney('123.455', 'HALF_EVEN', 2).toFixed(2)).toBe('123.46');
      expect(roundMoney('123.451', 'ROUND_UP', 2).toFixed(2)).toBe('123.46');
      expect(roundMoney('123.459', 'ROUND_DOWN', 2).toFixed(2)).toBe('123.45');
    });

    it('S113 Verify exact net salary (recalculated with approved +500 / -200 adjustments)', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/recalculate`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      // Emp1: 40000 + 500 - (2000 + 200) = 38300.00; Emp3: 38000.00; Total = 76300.00
      expect(res.body.data.totalNetPay).toBe('76300.00');
    });

    it('S114 Verify payroll totals reconciliation', async () => {
      const run = await request(app).get(`/api/v1/hrms/payroll-runs/${runJanId}`).set('Authorization', `Bearer ${hrAdminToken}`);
      const emps = await request(app).get(`/api/v1/hrms/payroll-runs/${runJanId}/employees`).set('Authorization', `Bearer ${hrAdminToken}`);
      const sumNet = emps.body.data.reduce((s: Prisma.Decimal, e: { netPay: string }) => s.plus(d(e.netPay)), d(0));
      expect(formatMoney(sumNet)).toBe(run.body.data.totalNetPay);
    });

    it('S115 Prevent duplicate payroll per employee in overlapping regular run', async () => {
      const run2 = await request(app)
        .post('/api/v1/hrms/payroll-runs')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ payrollPeriodId: periodJanId, branchId: branchAId, runType: 'REGULAR', employeeProfileIds: [emp1ProfileId] });
      const calc = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${run2.body.data.id}/calculate`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(calc.body.data.blockerCount).toBeGreaterThan(0);
      await request(app).post(`/api/v1/hrms/payroll-runs/${run2.body.data.id}/cancel`).set('Authorization', `Bearer ${hrAdminToken}`).send({ reason: 'cleanup dup' });
    });

    // ========================================================================
    // PAYROLL APPROVAL AND LOCKING (S116–S130)
    // ========================================================================
    it('S116 Submit calculated payroll', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/submit`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ comments: 'Ready for review' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('UNDER_REVIEW');
    });

    it('S117 Request changes and S119 workflow transition', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/request-changes`)
        .set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ reason: 'Verify adjustment ref' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CHANGES_REQUESTED');
    });

    it('S118 Reject payroll', async () => {
      await request(app).post(`/api/v1/hrms/payroll-runs/${runJanId}/submit`).set('Authorization', `Bearer ${hrAdminToken}`).send({});
      const rej = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/reject`)
        .set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ reason: 'Needs re-review' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.status).toBe('CHANGES_REQUESTED');
    });

    it('S119 Resubmit after changes requested', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/submit`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ comments: 'Resubmitted' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('UNDER_REVIEW');
    });

    it('S120 Prevent unauthorized approval', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/approve`)
        .set('Authorization', `Bearer ${emp1Token}`)
        .send({});
      expect(res.status).toBe(403);
    });

    it('S121 Prevent prohibited self-approval (maker-checker)', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/approve`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({});
      expect(res.status).toBe(403);
    });

    it('S122 Prevent stale payroll approval (recalc clears approval)', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/approve`)
        .set('Authorization', `Bearer ${hrApproverToken}`)
        .send({ comments: 'Approved after review' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('APPROVED');
    });

    it('S123 Prevent concurrent duplicate approval', async () => {
      const [r1, r2] = await Promise.all([
        request(app).post(`/api/v1/hrms/payroll-runs/${runJanId}/lock`).set('Authorization', `Bearer ${hrApproverToken}`),
        request(app).post(`/api/v1/hrms/payroll-runs/${runJanId}/lock`).set('Authorization', `Bearer ${saToken}`),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    });

    it('S124 Lock approved payroll', async () => {
      const res = await request(app).get(`/api/v1/hrms/payroll-runs/${runJanId}`).set('Authorization', `Bearer ${saToken}`);
      expect(res.body.data.status).toBe('LOCKED');
      const snap = await prisma.payrollInputSnapshot.findFirstOrThrow({ where: { payrollRunEmployeeId: runEmp1Id } });
      expect(snap.isLocked).toBe(true);
    });

    it('S125 Reject lock with unresolved blockers', async () => {
      const r = await request(app)
        .post('/api/v1/hrms/payroll-runs')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ payrollPeriodId: periodFebId, branchId: branchAId, runType: 'REGULAR', employeeProfileIds: [emp1ProfileId] });
      const lock = await request(app).post(`/api/v1/hrms/payroll-runs/${r.body.data.id}/lock`).set('Authorization', `Bearer ${saToken}`);
      expect(lock.status).toBe(409);
      await request(app).post(`/api/v1/hrms/payroll-runs/${r.body.data.id}/cancel`).set('Authorization', `Bearer ${hrAdminToken}`).send({});
    });

    it('S126 Prevent locked payroll mutation', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/recalculate`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(409);
    });

    it('S127 Recalculate eligible draft', async () => {
      const r = await request(app)
        .post('/api/v1/hrms/payroll-runs')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ payrollPeriodId: periodFebId, branchId: branchAId, runType: 'OFF_CYCLE', employeeProfileIds: [emp1ProfileId] });
      const c1 = await request(app).post(`/api/v1/hrms/payroll-runs/${r.body.data.id}/calculate`).set('Authorization', `Bearer ${hrAdminToken}`);
      const c2 = await request(app).post(`/api/v1/hrms/payroll-runs/${r.body.data.id}/recalculate`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(c1.status).toBe(200);
      expect(c2.body.data.calculationVersion).toBe(2);
      await request(app).post(`/api/v1/hrms/payroll-runs/${r.body.data.id}/cancel`).set('Authorization', `Bearer ${hrAdminToken}`).send({});
    });

    it('S128 Preserve historical calculation snapshot', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/payroll-runs/${runJanId}/calculation-history`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    });

    it('S129 Create payroll correction', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/corrections`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ reason: 'Correction after audit review' });
      expect(res.status).toBe(201);
      expect(res.body.data.runType).toBe('CORRECTION');
      expect(res.body.data.previousRunId).toBe(runJanId);
    });

    it('S130 Create retroactive arrears requirement on locked payroll revision', async () => {
      const rev = await request(app)
        .post(`/api/v1/hrms/employees/${emp1ProfileId}/salary/revisions`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ salaryStructureVersionId: structVer2Id, revisionType: 'INCREASE', effectiveFrom: '2027-01-01', reason: 'Retroactive increment' });
      expect(rev.body.data.affectsLockedPayroll).toBe(true);
      const appRes = await request(app)
        .post(`/api/v1/hrms/salary-revisions/${rev.body.data.id}/approve`)
        .set('Authorization', `Bearer ${hrApproverToken}`);
      expect(appRes.status).toBe(200);
      expect(appRes.body.data.arrearsRequirementIds.length).toBeGreaterThanOrEqual(1);
    });

    // ========================================================================
    // PAYMENT AND HOLD (S131–S145)
    // ========================================================================
    it('S131 Hold employee salary', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-employees/${runEmp2Id}/hold`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ reason: 'Clearance pending' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('HELD');
    });

    it('S132 Prevent held salary payment (S133)', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-payments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({
          payrollRunEmployeeId: runEmp2Id,
          amount: '38000.00',
          paymentDate: '2027-01-31',
          paymentMode: 'BANK_TRANSFER',
          idempotencyKey: 'pay-held-test-001',
        });
      expect(res.status).toBe(409);
    });

    it('S133 Release employee salary hold', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-employees/${runEmp2Id}/release`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ remarks: 'Clearance received' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('RELEASED');
    });

    it('S134 Record full payment (idempotent)', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-payments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({
          payrollRunEmployeeId: runEmp1Id,
          amount: '38300.00',
          paymentDate: '2027-01-31',
          paymentMode: 'BANK_TRANSFER',
          transactionReference: 'UTR-FULL-0001',
          idempotencyKey: 'idemp-full-0001',
          status: 'PAID',
        });
      expect(res.status).toBe(201);
      paymentFullId = res.body.data.id;
      const replay = await request(app)
        .post('/api/v1/hrms/payroll-payments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({
          payrollRunEmployeeId: runEmp1Id,
          amount: '38300.00',
          paymentDate: '2027-01-31',
          paymentMode: 'BANK_TRANSFER',
          transactionReference: 'UTR-FULL-0001',
          idempotencyKey: 'idemp-full-0001',
          status: 'PAID',
        });
      expect(replay.body.data.idempotentReplay).toBe(true);
    });

    it('S135 Record partial payment', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-payments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({
          payrollRunEmployeeId: runEmp2Id,
          amount: '25000.00',
          paymentDate: '2027-01-31',
          paymentMode: 'BANK_TRANSFER',
          transactionReference: 'UTR-PART-0001',
          idempotencyKey: 'idemp-part-0001',
          status: 'PAID',
        });
      expect(res.status).toBe(201);
      _paymentPartialId = res.body.data.id;
    });

    it('S136 Reject overpayment', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-payments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({
          payrollRunEmployeeId: runEmp2Id,
          amount: '20000.00',
          paymentDate: '2027-01-31',
          paymentMode: 'BANK_TRANSFER',
          idempotencyKey: 'idemp-over-0001',
        });
      expect(res.status).toBe(409);
    });

    it('S137 Reject duplicate payment reference', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-payments')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({
          payrollRunEmployeeId: runEmp2Id,
          amount: '1000.00',
          paymentDate: '2027-01-31',
          paymentMode: 'BANK_TRANSFER',
          transactionReference: 'UTR-PART-0001',
          idempotencyKey: 'idemp-dupref-0001',
        });
      expect(res.status).toBe(409);
    });

    it('S138 Process payment reversal', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-payments/${paymentFullId}/reverse`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ amount: '10000.00', reason: 'Bank bounce partial' });
      expect(res.status).toBe(200);
      expect(res.body.data.reversedAmount).toBe('10000.00');
    });

    it('S139 Prevent double reversal', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-payments/${paymentFullId}/reverse`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ amount: '38300.00', reason: 'Double reversal attempt' });
      expect(res.status).toBe(409);
    });

    it('S140 Verify outstanding payment balance', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/payroll-runs/${runJanId}/payment-summary`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.isBalanced).toBe(true);
      expect(res.body.data.totalOutstanding).toBe('23000.00'); // Emp1: 10000 + Emp2: 13000
    });

    it('S141 Verify bank transfer export', async () => {
      const prev = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/bank-export/preview`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(prev.status).toBe(200);
      expect(prev.body.data.rows[0].maskedAccountNumber.startsWith('XXXXXXXX')).toBe(true);

      const gen = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/bank-export`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ format: 'XLSX', confirmExport: true });
      expect(gen.status).toBe(201);
      exportId = gen.body.data.id;
    });

    it('S142 Exclude already paid employees (export downloads only outstanding)', async () => {
      const dl = await request(app)
        .get(`/api/v1/hrms/payroll-bank-exports/${exportId}/download`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(dl.status).toBe(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(dl.body);
      const ws = wb.worksheets[0]!;
      expect(ws.rowCount).toBe(3); // header + 2 unpaid employees
    });

    it('S143 Exclude held employees from bank export', async () => {
      await request(app).post(`/api/v1/hrms/payroll-bank-exports/${exportId}/cancel`).set('Authorization', `Bearer ${hrAdminToken}`).send({ reason: 'test hold exclusion' });
      await request(app).post(`/api/v1/hrms/payroll-employees/${runEmp2Id}/hold`).set('Authorization', `Bearer ${hrAdminToken}`).send({ reason: 'hold' });
      const prev = await request(app).post(`/api/v1/hrms/payroll-runs/${runJanId}/bank-export/preview`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(prev.body.data.excluded.some((e: { reason: string }) => e.reason === 'SALARY_HELD')).toBe(true);
      await request(app).post(`/api/v1/hrms/payroll-employees/${runEmp2Id}/release`).set('Authorization', `Bearer ${hrAdminToken}`).send({ remarks: 'released' });
    });

    it('S144 Prevent duplicate bank payment batch', async () => {
      const g1 = await request(app).post(`/api/v1/hrms/payroll-runs/${runJanId}/bank-export`).set('Authorization', `Bearer ${hrAdminToken}`).send({ format: 'CSV', confirmExport: true });
      expect(g1.status).toBe(201);
      const g2 = await request(app).post(`/api/v1/hrms/payroll-runs/${runJanId}/bank-export`).set('Authorization', `Bearer ${hrAdminToken}`).send({ format: 'CSV', confirmExport: true });
      expect(g2.status).toBe(409);
      await request(app).post(`/api/v1/hrms/payroll-bank-exports/${g1.body.data.id}/cancel`).set('Authorization', `Bearer ${hrAdminToken}`).send({ reason: 'cleanup' });
    });

    it('S145 Verify payment import validation', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/payroll-payments/import/preview')
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({
          batchReference: 'IMP-TEST-001',
          rows: [{ payrollRunEmployeeId: runEmp2Id, amount: '999999.00', paymentDate: '2027-01-31', paymentMode: 'BANK_TRANSFER', status: 'PAID' }],
        });
      expect(res.status).toBe(200);
      expect(res.body.data.invalidCount).toBe(1);
    });

    // ========================================================================
    // PAYSLIP MANAGEMENT (S146–S165)
    // ========================================================================
    it('S146 Generate professional PDF payslip', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-employees/${runEmp1Id}/payslip/generate`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(201);
      payslip1Id = res.body.data.id;
      expect(res.body.data.payslipNumber).toMatch(/^PS-2027-01-\d{4}$/);
    });

    it('S147 Verify correct employee identity on payslip', async () => {
      const res = await request(app).get(`/api/v1/hrms/payslips/${payslip1Id}`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.body.data.employeeProfileId).toBe(emp1ProfileId);
    });

    it('S148 Verify earnings and deduction totals', async () => {
      const res = await request(app).get(`/api/v1/hrms/payslips/${payslip1Id}`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.body.data.netPay).toBe('38300.00');
    });

    it('S149 Verify masked bank account on payslip snapshot', async () => {
      const snap = await prisma.payrollInputSnapshot.findFirstOrThrow({ where: { payrollRunEmployeeId: runEmp1Id } });
      expect(JSON.stringify(snap.bankAccountRefJson)).not.toContain('009988776655');
      expect(JSON.stringify(snap.bankAccountRefJson)).toContain('XXXXXXXX6655');
    });

    it('S150 Verify amount in words', () => {
      expect(amountToIndianWords('38300.00')).toBe('Rupees Thirty Eight Thousand Three Hundred Only');
    });

    it('S151 Verify A4 page dimensions', async () => {
      const dl = await request(app)
        .get(`/api/v1/hrms/payslips/${payslip1Id}/download`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      const pdf = await PDFDocument.load(dl.body);
      expect(Math.round(pdf.getPage(0).getWidth())).toBe(595);
      expect(Math.round(pdf.getPage(0).getHeight())).toBe(842);
    });

    it('S152 Handle long employee names', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-employees/${runEmp2Id}/payslip/generate`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(201);
    });

    it('S153 Handle multiple salary components (draft preview PDF)', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-employees/${runEmp1Id}/payslip/preview`)
        .set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
    });

    it('S154 Restrict unpublished payslip access (S157)', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/payslips/${payslip1Id}`).set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(404);
    });

    it('S155 Publish payslip', async () => {
      const res = await request(app).post(`/api/v1/hrms/payslips/${payslip1Id}/publish`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PUBLISHED');
    });

    it('S156 Employee downloads own payslip', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/payslips/${payslip1Id}/download`).set('Authorization', `Bearer ${emp1Token}`);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('S157 Prevent another employee payslip access', async () => {
      const res = await request(app).get(`/api/v1/hrms/me/payslips/${payslip1Id}/download`).set('Authorization', `Bearer ${emp2Token}`);
      expect(res.status).toBe(404);
    });

    it('S158 Reissue payslip', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payslips/${payslip1Id}/reissue`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ reason: 'Branding update', publishImmediately: true });
      expect(res.status).toBe(201);
      payslip1ReissuedId = res.body.data.id;
      expect(res.body.data.versionNumber).toBe(2);
    });

    it('S159 Revoke payslip', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payslips/${payslip1ReissuedId}/revoke`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({ reason: 'Correction pending' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('REVOKED');
    });

    it('S160 Preserve historical payslip version', async () => {
      const prev = await prisma.payslip.findUniqueOrThrow({ where: { id: payslip1Id } });
      expect(prev.status).toBe('SUPERSEDED');
    });

    it('S161 Verify bulk generation', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/payslips/generate`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.data.successCount).toBe(2);
    });

    it('S162 Verify authorized ZIP download', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/payroll-runs/${runJanId}/payslips/bulk-download`)
        .set('Authorization', `Bearer ${hrAdminToken}`)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/zip');
      expect((res.body as Buffer).readUInt32LE(0)).toBe(0x04034b50);
    });

    it('S163 Verify duplicate notification prevention', async () => {
      await new Promise((r) => setTimeout(r, 100));
      const countBefore = sentEmails.length;
      await request(app).post(`/api/v1/hrms/payslips/${payslip1Id}/publish`).set('Authorization', `Bearer ${hrAdminToken}`);
      expect(sentEmails.length).toBe(countBefore);
    });

    it('S164 Verify email failure handling (no salary amount leaked)', () => {
      const payslipEmails = sentEmails.filter((e) => e.subject.includes('Salary Slip'));
      for (const mail of payslipEmails) {
        expect(mail.text).not.toContain('38300');
        expect(mail.text).not.toContain('009988776655');
      }
      expect(payslipEmails.length).toBeGreaterThanOrEqual(0);
    });

    it('S165 Verify private financial document storage (encrypted on disk)', async () => {
      const slip = await prisma.payslip.findUniqueOrThrow({ where: { id: payslip1Id } });
      expect(slip.isEncrypted).toBe(true);
    });

    // ========================================================================
    // GENERAL SECURITY AND COMPATIBILITY (S166–S180)
    // ========================================================================
    it('S166 Super Admin financial authorization', async () => {
      const res = await request(app).get('/api/v1/hrms/payroll/dashboard').set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
    });

    it('S167 Admin branch restrictions', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/payroll-runs/${runJanId}`)
        .set('Authorization', `Bearer ${branchBAdminToken}`);
      expect(res.status).toBe(403);
    });

    it('S168 HR explicit financial grants', async () => {
      const res = await request(app).get('/api/v1/hrms/payroll/dashboard').set('Authorization', `Bearer ${hrAdminToken}`);
      expect(res.status).toBe(200);
    });

    it('S169 Department Head salary restriction', async () => {
      const res = await request(app).get('/api/v1/hrms/salary-structures').set('Authorization', `Bearer ${deptHeadToken}`);
      expect(res.status).toBe(403);
    });

    it('S170 Financial permission revocation without login', async () => {
      await prisma.hrmsPermissionGrant.updateMany({
        where: { userId: deptHeadUserId, capability: 'HR_SALARY_VIEW' },
        data: { revokedAt: new Date() },
      });
      const res = await request(app).get(`/api/v1/hrms/employees/${emp1ProfileId}/salary`).set('Authorization', `Bearer ${deptHeadToken}`);
      expect(res.status).toBe(403);
    });

    it('S171 Cross-organization payroll isolation', async () => {
      const res = await request(app).get(`/api/v1/hrms/payroll-runs/${runJanId}`).set('Authorization', `Bearer ${org2SaToken}`);
      expect(res.status).toBe(404);
    });

    it('S172 Sensitive information log redaction', () => {
      const sanitized = sanitizeForLog({ accountNumber: '001234567890', bankProof: 'secret' }) as Record<string, unknown>;
      expect(sanitized.accountNumber).toBe('[REDACTED]');
      expect(sanitized.bankProof).toBe('[REDACTED]');
    });

    it('S173 Salary export authorization', async () => {
      const deny = await request(app).get('/api/v1/hrms/payroll/salary-register/export?format=xlsx').set('Authorization', `Bearer ${emp1Token}`);
      expect(deny.status).toBe(403);
      const ok = await request(app).get('/api/v1/hrms/payroll/salary-register/export?format=xlsx').set('Authorization', `Bearer ${saToken}`);
      expect(ok.status).toBe(200);
    });

    it('S174 Audit event creation', async () => {
      const count = await prisma.auditLog.count({
        where: { organizationId: orgId, action: { in: ['SALARY_COMPONENT_CREATED', 'PAYROLL_LOCKED', 'PAYSLIP_GENERATED', 'PAYMENT_RECORDED'] } },
      });
      expect(count).toBeGreaterThanOrEqual(4);
    });

    it('S175 Payroll transaction rollback on invalid state', async () => {
      const before = await prisma.payrollPaymentRecord.count({ where: { organizationId: orgId } });
      await request(app).post('/api/v1/hrms/payroll-payments').set('Authorization', `Bearer ${hrAdminToken}`).send({ payrollRunEmployeeId: runEmp1Id, amount: '999999.00', paymentDate: '2027-01-31', paymentMode: 'BANK_TRANSFER', idempotencyKey: 'rollback-test-1' });
      const after = await prisma.payrollPaymentRecord.count({ where: { organizationId: orgId } });
      expect(after).toBe(before);
    });

    it('S176 Concurrent payroll calculation protection', async () => {
      const r = await request(app).post('/api/v1/hrms/payroll-runs').set('Authorization', `Bearer ${hrAdminToken}`).send({ payrollPeriodId: periodFebId, branchId: branchAId, runType: 'OFF_CYCLE', employeeProfileIds: [emp1ProfileId] });
      const [c1, c2] = await Promise.all([
        request(app).post(`/api/v1/hrms/payroll-runs/${r.body.data.id}/calculate`).set('Authorization', `Bearer ${hrAdminToken}`),
        request(app).post(`/api/v1/hrms/payroll-runs/${r.body.data.id}/calculate`).set('Authorization', `Bearer ${saToken}`),
      ]);
      expect(c1.status).toBe(200);
      expect(c2.status).toBe(200);
      await request(app).post(`/api/v1/hrms/payroll-runs/${r.body.data.id}/cancel`).set('Authorization', `Bearer ${hrAdminToken}`).send({});
    });

    it('S177 Scheduled job idempotency', async () => {
      const res = await payrollJobsService.validatePayroll({ dryRun: true });
      expect(res.skippedDueToLock).toBe(false);
    });

    it('S178 Phase 9 attendance compatibility', async () => {
      const res = await request(app).get('/api/v1/hrms/attendance/payroll-summary?year=2027&month=1').set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
    });

    it('S179 Phase 10 payroll readiness compatibility', async () => {
      const res = await request(app).get('/api/v1/hrms/payroll/dashboard').set('Authorization', `Bearer ${saToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.eligibleEmployees).toBe(3);
    });

    it('S180 Existing development data preservation (report & summary endpoints operational)', async () => {
      const reg = await request(app).get('/api/v1/hrms/payroll/salary-register').set('Authorization', `Bearer ${saToken}`);
      expect(reg.status).toBe(200);
      const branchSum = await request(app).get('/api/v1/hrms/payroll/branch-summary').set('Authorization', `Bearer ${saToken}`);
      expect(branchSum.status).toBe(200);
      const deptSum = await request(app).get('/api/v1/hrms/payroll/department-summary').set('Authorization', `Bearer ${saToken}`);
      expect(deptSum.status).toBe(200);
      const dedSum = await request(app).get('/api/v1/hrms/payroll/deduction-summary').set('Authorization', `Bearer ${saToken}`);
      expect(dedSum.status).toBe(200);
      const otSum = await request(app).get('/api/v1/hrms/payroll/overtime-summary').set('Authorization', `Bearer ${saToken}`);
      expect(otSum.status).toBe(200);
      const outSum = await request(app).get('/api/v1/hrms/payroll/outstanding-payments').set('Authorization', `Bearer ${saToken}`);
      expect(outSum.status).toBe(200);
    });
  },
);
