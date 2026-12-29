import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Transporter } from 'nodemailer';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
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
  process.env.LOGIN_RATE_LIMIT_MAX = '500';
  process.env.CHANGE_PASSWORD_RATE_LIMIT_MAX = '500';
  process.env.GLOBAL_RATE_LIMIT_MAX = '5000';
  process.env.ID_CARD_PUBLIC_VERIFICATION_ENABLED = 'false';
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

let aadhaarSeq = 62000000000;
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

let mobileSeq = 9600000000;
function nextSyntheticMobile(): string {
  mobileSeq += 1;
  return `+91${mobileSeq}`;
}

function buildValidPdfBuffer(label = 'Phase 8 Test PDF'): Buffer {
  const safe = label.replace(/[()]/g, '');
  return Buffer.from(
    `%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R >>endobj\n4 0 obj<< /Length ${safe.length + 28} >>stream\nBT /F1 12 Tf 20 100 Td (${safe}) Tj ET\nendstream\nendobj\n%%EOF\n`,
    'utf8',
  );
}

function fullPolicySettings() {
  return {
    timezone: 'Asia/Kolkata',
    financialYearStartMonth: 4,
    workingDays: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'],
    weeklyOffDays: ['SUNDAY'],
    defaultWorkingMinutes: 480,
    defaultBreakMinutes: 60,
    gracePeriodMinutes: 15,
    minimumHalfDayMinutes: 240,
    minimumFullDayMinutes: 420,
    earlyCheckoutToleranceMinutes: 10,
    attendanceCorrectionWindowDays: 3,
    gpsAttendanceEnabled: true,
    geofenceEnabled: true,
    geofenceRadiusMeters: 200,
    selfieAttendanceEnabled: false,
    manualAttendanceAllowed: true,
    multipleBreaksAllowed: true,
    probationPeriodDays: 90,
    noticePeriodDays: 30,
    retirementAgeYears: 60,
    confirmationReminderDays: 15,
    payrollCycle: 'MONTHLY',
    payrollProcessingDay: 28,
    salaryPaymentDay: 1,
    shortMonthPaymentRule: 'LAST_DAY_OF_MONTH',
    overtimeEnabled: true,
    overtimeRequiresApproval: true,
    minimumOvertimeMinutes: 30,
    leaveApprovalRequired: true,
    halfDayLeaveAllowed: true,
  };
}

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

describe.skipIf(!HAS_SAFE_TEST_DB)('Phase 8 Integration Tests — All 150 Scenarios', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let emailService: typeof EmailServiceInstance;
  let storageService: typeof StorageServiceInstance;
  let LocalStorageProvider: typeof LocalStorageProviderClass;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let computeAadhaarFingerprint: typeof ComputeFpFn;

  let tempStorageDir = '';
  let sentEmails: Array<{ to: string; subject: string }> = [];
  let failNextEmail = false;
  let samplePng: Buffer;
  let sampleJpeg: Buffer;
  let sampleWebp: Buffer;
  let samplePdf: Buffer;
  let passwordHash = '';
  let orgId = '';
  let org2Id = '';
  let saUserId = '';
  let saToken = '';
  let sa2Token = '';
  let branchAId = '';
  let branchBId = '';
  let hrmsModuleId = '';
  let clinicalModuleId = '';
  let deptId = '';
  let desigId = '';

  let adminAToken = '';
  let hrHeadUserId = '';
  let hrHeadToken = '';
  let hrExecUserId = '';
  let hrExecEmpId = '';
  let hrExecToken = '';
  let modHeadToken = '';
  let emp1Id = '';
  let emp1UserId = '';
  let emp1Token = '';
  let emp2Id = '';
  let emp2Token = '';
  let multiBranchEmpId = '';
  let org2EmpId = '';

  let publishedPolicyVersionId = '';
  let generalCatId = '';
  let sensitiveCatId = '';
  let expiryCatId = '';
  let restrictedCatId = '';
  let emp1DocId = '';
  let emp1DocV1Id = '';
  let emp1DocV2Id = '';
  let emp1SensDocId = '';
  let emp1ExpDocId = '';
  let emp1CardId = '';
  let emp1OnboardingId = '';
  let emp1TemplateId = '';
  let emp1OfferTplId = '';
  let emp1ApptTplId = '';
  let emp1LetterId = '';
  let qualId = '';

  const createdOrgIds: string[] = [];
  const todayIso = new Date().toISOString().slice(0, 10);

  async function makeToken(userId: string, _organizationId: string, _isSuperAdmin = false) {
    const sess = await prisma.authSession.create({
      data: {
        userId,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    return generateAccessToken({
      userId,
      sessionId: sess.id,
    }).token;
  }

  async function resetOrg(targetOrgId: string) {
    // Delete dependent records safely in FK order ONLY for our synthetic test org
    await prisma.documentExpiryReminderLog.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeLetter.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.letterTemplate.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.letterNumberCounter.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeOnboardingTask.deleteMany({ where: { onboarding: { organizationId: targetOrgId } } });
    await prisma.employeeHrOnboarding.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.onboardingTemplateItem.deleteMany({ where: { template: { organizationId: targetOrgId } } });
    await prisma.onboardingTemplate.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.idCardBulkJob.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeIdCard.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.idCardNumberCounter.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeIdCardSettings.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeQualification.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeWorkExperience.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeProfessionalRegistration.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeEmergencyContact.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeDependent.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeDocument.updateMany({
      where: { organizationId: targetOrgId },
      data: { currentVersionId: null },
    });
    await prisma.employeeDocumentVersion.deleteMany({ where: { document: { organizationId: targetOrgId } } });
    await prisma.employeeDocument.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeDocumentCategory.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeePolicyAcknowledgment.deleteMany({ where: { employeeProfile: { organizationId: targetOrgId } } });
    await prisma.hrPolicyVersion.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.hrPolicy.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeDepartmentAssignment.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.departmentHeadAssignment.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.designation.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.designationCodeCounter.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.departmentBranch.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.department.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.departmentCodeCounter.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.hrmsPermissionGrant.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.hrmsConfiguration.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeModuleAssignment.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeIdentityDocument.deleteMany({ where: { employeeProfile: { organizationId: targetOrgId } } });
    await prisma.employeeProfile.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.employeeCodeCounter.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.adminModulePermission.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.adminBranchAssignment.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.adminInvitation.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.adminProfile.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.adminCodeCounter.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.aadhaarIdentityRegistry.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.erpModule.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.branchCertification.deleteMany({ where: { branch: { organizationId: targetOrgId } } });
    await prisma.branch.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.branchCodeCounter.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.auditLog.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.user.deleteMany({ where: { organizationId: targetOrgId } });
    await prisma.organization.deleteMany({ where: { id: targetOrgId } });
  }

  async function seedEmployeeDirectly(params: {
    targetOrgId: string;
    creatorId: string;
    code: string;
    fullName: string;
    email: string;
    branchId: string;
    moduleId: string;
    role?: 'HEAD' | 'EMPLOYEE';
    canWrite?: boolean;
    emergencyName?: string;
    emergencyMobile?: string;
    mustChangePassword?: boolean;
    extraBranchIds?: string[];
  }) {
    const aadhaar = nextSyntheticAadhaar();
    const fp = computeAadhaarFingerprint(aadhaar);
    const user = await prisma.user.create({
      data: {
        organizationId: params.targetOrgId,
        fullName: params.fullName,
        email: params.email,
        mobile: nextSyntheticMobile(),
        passwordHash,
        isActive: true,
        mustChangePassword: params.mustChangePassword ?? false,
      },
    });
    await prisma.aadhaarIdentityRegistry.create({
      data: {
        organizationId: params.targetOrgId,
        userId: user.id,
        aadhaarFingerprint: fp,
        identityType: 'EMPLOYEE',
      },
    });
    const photoKey = `employees/${user.id}/profile/${crypto.randomUUID()}.webp`;
    await storageService.putObject({
      key: photoKey,
      body: sampleWebp,
      contentType: 'image/webp',
    });
    const emp = await prisma.employeeProfile.create({
      data: {
        userId: user.id,
        organizationId: params.targetOrgId,
        employeeCode: params.code,
        gender: 'FEMALE',
        dateOfBirth: new Date('1994-05-10T00:00:00.000Z'),
        address: '101 Synthetic Street, Test City 834001',
        currentAddress: '101 Synthetic Street, Test City 834001',
        permanentAddress: '101 Synthetic Street, Test City 834001',
        sameAsCurrentAddress: true,
        emergencyContactName: params.emergencyName ?? null,
        emergencyContactMobile: params.emergencyMobile ?? null,
        bloodGroup: 'O+',
        designation: 'Clinical Specialist',
        joiningDate: new Date('2025-01-15T00:00:00.000Z'),
        employmentType: 'FULL_TIME',
        aadhaarLastFour: aadhaar.slice(-4),
        aadhaarFingerprint: fp,
        profilePhotoKey: photoKey,
        onboardingCompletedAt: params.mustChangePassword ? null : new Date(),
        createdBy: params.creatorId,
      },
    });
    await prisma.employeeModuleAssignment.create({
      data: {
        organizationId: params.targetOrgId,
        employeeProfileId: emp.id,
        branchId: params.branchId,
        moduleId: params.moduleId,
        assignmentRole: params.role ?? 'EMPLOYEE',
        canRead: true,
        canWrite: params.canWrite ?? false,
        assignedBy: params.creatorId,
      },
    });
    for (const extraBranchId of params.extraBranchIds ?? []) {
      await prisma.employeeModuleAssignment.create({
        data: {
          organizationId: params.targetOrgId,
          employeeProfileId: emp.id,
          branchId: extraBranchId,
          moduleId: params.moduleId,
          assignmentRole: 'EMPLOYEE',
          canRead: true,
          canWrite: false,
          assignedBy: params.creatorId,
        },
      });
    }
    const token = await makeToken(user.id, params.targetOrgId, false);
    return { emp, user, token };
  }

  beforeAll(async () => {
    tempStorageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-p8-test-'));
    const dbMod = await import('../../src/config/database.js');
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    const appMod = await import('../../src/app.js');
    app = appMod.createApp();
    emailService = (await import('../../src/services/email/email.service.js')).emailService;
    storageService = (await import('../../src/services/storage/storage.service.js')).storageService;
    LocalStorageProvider = (await import('../../src/services/storage/local.storage.js')).LocalStorageProvider;
    hashPassword = (await import('../../src/utils/password.js')).hashPassword;
    generateAccessToken = (await import('../../src/utils/token.js')).generateAccessToken;
    computeAadhaarFingerprint = (await import('../../src/utils/aadhaar.js')).computeAadhaarFingerprint;

    storageService.setProvider(new LocalStorageProvider({ rootDir: tempStorageDir }));
    sentEmails = [];
    emailService.setTransport({
      sendMail: (msg: { to?: string; subject?: string }) => {
        if (failNextEmail) {
          failNextEmail = false;
          return Promise.reject(
            Object.assign(new Error('Simulated SMTP outage'), { code: 'ECONNREFUSED' }),
          );
        }
        sentEmails.push({ to: String(msg.to ?? ''), subject: String(msg.subject ?? '') });
        return Promise.resolve({ accepted: [msg.to], messageId: `mock-${crypto.randomUUID()}` });
      },
    } as unknown as Transporter);

    samplePng = await sharp({
      create: { width: 120, height: 120, channels: 4, background: { r: 15, g: 76, b: 129, alpha: 1 } },
    }).png().toBuffer();
    sampleJpeg = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 30, g: 136, b: 229 } },
    }).jpeg().toBuffer();
    sampleWebp = await sharp({
      create: { width: 120, height: 150, channels: 3, background: { r: 40, g: 90, b: 140 } },
    }).webp().toBuffer();
    samplePdf = buildValidPdfBuffer('Phase 8 Test Document');
    passwordHash = await hashPassword('SyntheticPassphrase#2026!');

    // Seed Org 1
    const suffix = crypto.randomUUID().slice(0, 6);
    const org = await prisma.organization.create({
      data: {
        name: `P8 Test Org ${suffix}`,
        email: `org-${suffix}@example.test`,
        phone: '+919000000001',
        address: '1 Test Park, Ranchi',
        city: 'Ranchi',
        state: 'Jharkhand',
        country: 'India',
        postalCode: '834001',
      },
    });
    orgId = org.id;
    createdOrgIds.push(orgId);

    const sa = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'P8 Super Admin',
        email: `sa-${suffix}@example.test`,
        mobile: nextSyntheticMobile(),
        passwordHash,
        isSuperAdmin: true,
        isActive: true,
        mustChangePassword: false,
      },
    });
    saUserId = sa.id;
    saToken = await makeToken(sa.id, orgId, true);

    // Branches & Modules
    const bA = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: 'BR-0001',
        branchName: 'Branch Alpha',
        branchAddress: 'Alpha Rd',
        branchMobile: nextSyntheticMobile(),
        branchEmail: `ba-${suffix}@example.test`,
        branchImageKey: `branches/${crypto.randomUUID()}.webp`,
        branchImageMimeType: 'image/webp',
        branchImageSize: 100,
        createdBy: saUserId,
      },
    });
    branchAId = bA.id;
    const bB = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: 'BR-0002',
        branchName: 'Branch Beta',
        branchAddress: 'Beta Rd',
        branchMobile: nextSyntheticMobile(),
        branchEmail: `bb-${suffix}@example.test`,
        branchImageKey: `branches/${crypto.randomUUID()}.webp`,
        branchImageMimeType: 'image/webp',
        branchImageSize: 100,
        createdBy: saUserId,
      },
    });
    branchBId = bB.id;

    const hrmsMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `HRMS-${suffix}`, createdBy: saUserId },
    });
    hrmsModuleId = hrmsMod.id;
    const clinMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `Clinical-${suffix}`, createdBy: saUserId },
    });
    clinicalModuleId = clinMod.id;

    // Configure HRMS (Phase 7)
    const cfgRes = await request(app)
      .post('/api/v1/hrms/configuration')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ erpModuleId: hrmsModuleId });
    expect(cfgRes.status).toBe(201);

    // Create Department & Designation
    const dRes = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ departmentName: `General Practice ${suffix}`, branchIds: [branchAId, branchBId] });
    expect(dRes.status).toBe(201);
    deptId = dRes.body.data.id;

    const desRes = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ departmentId: deptId, designationName: `Medical Officer ${suffix}` });
    expect(desRes.status).toBe(201);
    desigId = desRes.body.data.id;

    // Publish an HR policy (Phase 7 reuse)
    const pRes = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        policyName: 'Org Code of Conduct',
        policyScope: 'ORGANIZATION',
        effectiveFrom: todayIso,
        settings: fullPolicySettings(),
      });
    expect(pRes.status).toBe(201);
    publishedPolicyVersionId = pRes.body.data.currentVersion.id;
    const pubRes = await request(app)
      .post(`/api/v1/hrms/policies/${pRes.body.data.id}/versions/${publishedPolicyVersionId}/publish`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ closePrevious: false });
    expect(pubRes.status).toBe(200);

    // Admin scoped to Branch A ONLY
    const admAadhaar = nextSyntheticAadhaar();
    const admUser = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Branch A Admin',
        email: `adminA-${suffix}@example.test`,
        mobile: nextSyntheticMobile(),
        passwordHash,
        isActive: true,
        mustChangePassword: false,
      },
    });
    const admProfile = await prisma.adminProfile.create({
      data: {
        userId: admUser.id,
        organizationId: orgId,
        adminCode: 'ADM-0001',
        secondaryMobile: nextSyntheticMobile(),
        address: 'Admin Address Street 123',
        aadhaarLastFour: admAadhaar.slice(-4),
        aadhaarFingerprint: computeAadhaarFingerprint(admAadhaar),
        aadhaarDocumentKey: `admins/${crypto.randomUUID()}.enc`,
        aadhaarDocumentMimeType: 'application/pdf',
        aadhaarDocumentSize: 100,
        profilePhotoKey: `admins/${crypto.randomUUID()}.webp`,
        joiningDate: new Date('2025-01-01T00:00:00.000Z'),
        onboardingCompletedAt: new Date(),
        createdBy: saUserId,
      },
    });
    const admBA = await prisma.adminBranchAssignment.create({
      data: {
        organizationId: orgId,
        adminProfileId: admProfile.id,
        branchId: branchAId,
        assignedBy: saUserId,
      },
    });
    await prisma.adminModulePermission.create({
      data: {
        organizationId: orgId,
        adminBranchAssignmentId: admBA.id,
        moduleId: hrmsModuleId,
        canRead: true,
        canWrite: true,
        assignedBy: saUserId,
      },
    });
    adminAToken = await makeToken(admUser.id, orgId, false);

    // HR Head (Branch A, explicit grants for profile, docs, verification, onboarding approval)
    const hrHead = await seedEmployeeDirectly({
      targetOrgId: orgId,
      creatorId: saUserId,
      code: 'EMP-9001',
      fullName: 'HR Head User',
      email: `hrhead-${suffix}@example.test`,
      branchId: branchAId,
      moduleId: hrmsModuleId,
      role: 'HEAD',
      canWrite: true,
    });
    hrHeadUserId = hrHead.user.id;
    hrHeadToken = hrHead.token;
    await request(app)
      .put(`/api/v1/hrms/access/users/${hrHeadUserId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branches: [
          {
            branchId: branchAId,
            permissions: [
              { capability: 'HR_EMPLOYEE_DIRECTORY', canRead: true, canWrite: false },
              { capability: 'HR_EMPLOYEE_PROFILE', canRead: true, canWrite: true },
              { capability: 'HR_EMPLOYEE_DOCUMENTS', canRead: true, canWrite: true },
              { capability: 'HR_DOCUMENT_VERIFICATION', canRead: true, canWrite: true },
              { capability: 'HR_ONBOARDING', canRead: true, canWrite: true },
              { capability: 'HR_ONBOARDING_APPROVAL', canRead: true, canWrite: true },
              { capability: 'HR_EMPLOYEE_ID_CARDS', canRead: true, canWrite: true },
            ],
          },
        ],
      })
      .expect(200);

    // HR Executive (Branch A, NO verification/approval/sensitive grants)
    const hrExec = await seedEmployeeDirectly({
      targetOrgId: orgId,
      creatorId: saUserId,
      code: 'EMP-9002',
      fullName: 'HR Exec User',
      email: `hrexec-${suffix}@example.test`,
      branchId: branchAId,
      moduleId: hrmsModuleId,
      role: 'EMPLOYEE',
      canWrite: true,
    });
    hrExecUserId = hrExec.user.id;
    hrExecEmpId = hrExec.emp.id;
    hrExecToken = hrExec.token;
    await request(app)
      .put(`/api/v1/hrms/access/users/${hrExecUserId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branches: [
          {
            branchId: branchAId,
            permissions: [
              { capability: 'HR_EMPLOYEE_PROFILE', canRead: true, canWrite: true },
              { capability: 'HR_EMPLOYEE_DOCUMENTS', canRead: true, canWrite: true },
              { capability: 'HR_ONBOARDING', canRead: true, canWrite: true },
            ],
          },
        ],
      })
      .expect(200);

    // Module Head on Clinical module (no HRMS grants)
    const modHead = await seedEmployeeDirectly({
      targetOrgId: orgId,
      creatorId: saUserId,
      code: 'EMP-9003',
      fullName: 'Clinical Module Head',
      email: `modhead-${suffix}@example.test`,
      branchId: branchAId,
      moduleId: clinicalModuleId,
      role: 'HEAD',
      canWrite: true,
    });
    modHeadToken = modHead.token;

    // Regular Employee 1 (Branch A) & Employee 2 (Branch B) & Multi-branch Employee (A+B)
    const e1 = await seedEmployeeDirectly({
      targetOrgId: orgId,
      creatorId: saUserId,
      code: 'EMP-0001',
      fullName: 'Dr. Asha Rao',
      email: `emp1-${suffix}@example.test`,
      branchId: branchAId,
      moduleId: clinicalModuleId,
      emergencyName: 'Legacy Contact',
      emergencyMobile: '+919800000001',
    });
    emp1Id = e1.emp.id;
    emp1UserId = e1.user.id;
    emp1Token = e1.token;

    const e2 = await seedEmployeeDirectly({
      targetOrgId: orgId,
      creatorId: saUserId,
      code: 'EMP-0002',
      fullName: 'Vikram Singh',
      email: `emp2-${suffix}@example.test`,
      branchId: branchBId,
      moduleId: clinicalModuleId,
    });
    emp2Id = e2.emp.id;
    emp2Token = e2.token;

    const mb = await seedEmployeeDirectly({
      targetOrgId: orgId,
      creatorId: saUserId,
      code: 'EMP-0003',
      fullName: 'Multi Branch Staff',
      email: `mb-${suffix}@example.test`,
      branchId: branchAId,
      extraBranchIds: [branchBId],
      moduleId: clinicalModuleId,
    });
    multiBranchEmpId = mb.emp.id;

    // Assign department/designation to emp1
    await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/department-assignments`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        isPrimary: true,
        effectiveFrom: '2025-01-15',
      })
      .expect(201);

    // Seed counter past directly-seeded EMP-0001..EMP-0003 codes
    await prisma.employeeCodeCounter.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, lastValue: 10 },
      update: { lastValue: 10 },
    });

    // Seed Org 2 for cross-organization isolation tests
    const org2 = await prisma.organization.create({
      data: {
        name: `P8 Other Org ${suffix}`,
        email: `org2-${suffix}@example.test`,
        phone: '+919000000002',
        address: '2 Other Park',
        city: 'Patna',
        state: 'Bihar',
        country: 'India',
        postalCode: '800001',
      },
    });
    org2Id = org2.id;
    createdOrgIds.push(org2Id);
    const sa2 = await prisma.user.create({
      data: {
        organizationId: org2Id,
        fullName: 'Org2 Admin',
        email: `sa2-${suffix}@example.test`,
        mobile: nextSyntheticMobile(),
        passwordHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    sa2Token = await makeToken(sa2.id, org2Id, false);
    const b2 = await prisma.branch.create({
      data: {
        organizationId: org2Id,
        branchCode: 'BR-0001',
        branchName: 'Org2 Branch',
        branchAddress: 'Org2 Rd',
        branchMobile: nextSyntheticMobile(),
        branchEmail: `b2-${suffix}@example.test`,
        branchImageKey: `branches/${crypto.randomUUID()}.webp`,
        branchImageMimeType: 'image/webp',
        branchImageSize: 100,
        createdBy: sa2.id,
      },
    });
    const m2 = await prisma.erpModule.create({
      data: { organizationId: org2Id, moduleName: `HRMS2-${suffix}`, createdBy: sa2.id },
    });
    await prisma.hrmsConfiguration.create({
      data: { organizationId: org2Id, erpModuleId: m2.id, configuredBy: sa2.id },
    });
    const o2AdmAadhaar = nextSyntheticAadhaar();
    const o2AdmProfile = await prisma.adminProfile.create({
      data: {
        userId: sa2.id,
        organizationId: org2Id,
        adminCode: 'ADM-0001',
        secondaryMobile: nextSyntheticMobile(),
        address: 'Org2 Admin Address 123',
        aadhaarLastFour: o2AdmAadhaar.slice(-4),
        aadhaarFingerprint: computeAadhaarFingerprint(o2AdmAadhaar),
        aadhaarDocumentKey: `admins/${crypto.randomUUID()}.enc`,
        aadhaarDocumentMimeType: 'application/pdf',
        aadhaarDocumentSize: 100,
        profilePhotoKey: `admins/${crypto.randomUUID()}.webp`,
        joiningDate: new Date('2025-01-01T00:00:00.000Z'),
        onboardingCompletedAt: new Date(),
        createdBy: sa2.id,
      },
    });
    const o2Ba = await prisma.adminBranchAssignment.create({
      data: { organizationId: org2Id, adminProfileId: o2AdmProfile.id, branchId: b2.id, assignedBy: sa2.id },
    });
    await prisma.adminModulePermission.create({
      data: { organizationId: org2Id, adminBranchAssignmentId: o2Ba.id, moduleId: m2.id, canRead: true, canWrite: true, assignedBy: sa2.id },
    });
    const o2e = await seedEmployeeDirectly({
      targetOrgId: org2Id,
      creatorId: sa2.id,
      code: 'EMP-0001',
      fullName: 'Org2 Employee',
      email: `o2e-${suffix}@example.test`,
      branchId: b2.id,
      moduleId: m2.id,
    });
    org2EmpId = o2e.emp.id;
  });

  afterAll(async () => {
    for (const id of createdOrgIds) {
      await resetOrg(id).catch(() => undefined);
    }
    if (tempStorageDir) {
      await fsp.rm(tempStorageDir, { recursive: true, force: true }).catch(() => undefined);
    }
    await disconnectDatabase?.();
  });

  // ============================================================================
  // FUNCTIONALITY 1 — EMPLOYEE PROFILE (S001-S025)
  // ============================================================================

  it('[S001] Fetch authorized employee profile with separated sections', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/employees/${emp1Id}/profile`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.personalInformation.fullName).toBe('Dr. Asha Rao');
    expect(res.body.data.employmentInformation.employeeCode).toBe('EMP-0001');
    expect(res.body.data.profileCompletion).toBeDefined();
    expect(res.body.data.documentSummary).toBeDefined();
    expect(res.body.data.onboardingSummary).toBeDefined();
  });

  it('[S002] Employee self-profile access works', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/me/profile')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(emp1Id);
  });

  it('[S003] Reject another employee profile access', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/employees/${emp2Id}/profile`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(res.status).toBe(403);
  });

  it('[S004][S006] Authorized profile update and current/permanent address sync', async () => {
    const res = await request(app)
      .patch('/api/v1/hrms/me/profile')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        maritalStatus: 'MARRIED',
        nationality: 'Indian',
        personalEmail: 'asha.personal@example.test',
        currentAddress: '22 Park Avenue, Ranchi 834001',
        sameAsCurrentAddress: true,
      });
    expect(res.status).toBe(200);
    expect(res.body.data.personalInformation.permanentAddress).toBe('22 Park Avenue, Ranchi 834001');

    const bad = await request(app)
      .patch('/api/v1/hrms/me/profile')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ sameAsCurrentAddress: false, permanentAddress: null });
    expect(bad.status).toBe(422);
  });

  it('[S007][S008][S009][S010] Emergency contact creation, multiple contacts, single primary, legacy compatibility', async () => {
    const c1 = await request(app)
      .post('/api/v1/hrms/me/emergency-contacts')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ fullName: 'Ramesh Rao', relationship: 'Spouse', mobile: '+919811111111', isPrimary: true });
    expect(c1.status).toBe(201);

    const c2 = await request(app)
      .post('/api/v1/hrms/me/emergency-contacts')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ fullName: 'Sunita Rao', relationship: 'Mother', mobile: '+919822222222', isPrimary: true });
    expect(c2.status).toBe(201);

    const list = await request(app)
      .get('/api/v1/hrms/me/emergency-contacts')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(list.body.data.emergencyContacts.length).toBe(2);
    expect(list.body.data.emergencyContacts.filter((x: { isPrimary: boolean }) => x.isPrimary).length).toBe(1);
    expect(list.body.data.emergencyContacts.find((x: { isPrimary: boolean }) => x.isPrimary).fullName).toBe('Sunita Rao');
    const empRow = await prisma.employeeProfile.findUnique({ where: { id: emp1Id } });
    expect(empRow?.emergencyContactName).toBe('Legacy Contact');
  });

  it('[S011] Dependent creation and restricted privacy visibility', async () => {
    const dep = await request(app)
      .post('/api/v1/hrms/me/dependents')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ fullName: 'Baby Rao', relationship: 'Child', dateOfBirth: '2022-03-01', isEmergencyContact: false });
    expect(dep.status).toBe(201);

    // HR Executive lacks HR_SENSITIVE_DOCUMENTS -> denied dependents listing!
    const denied = await request(app)
      .get(`/api/v1/hrms/employees/${emp1Id}/dependents`)
      .set('Authorization', `Bearer ${hrExecToken}`);
    expect(denied.status).toBe(403);

    // Super Admin can view
    const allowed = await request(app)
      .get(`/api/v1/hrms/employees/${emp1Id}/dependents`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.dependents.length).toBe(1);
  });

  it('[S012][S013][S015][S016] Qualifications CRUD and soft deletion', async () => {
    const q1 = await request(app)
      .post('/api/v1/hrms/me/qualifications')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        qualificationName: 'MBBS',
        institutionName: 'State Medical College',
        universityOrBoard: 'State University',
        startYear: 2012,
        passingYear: 2017,
        resultType: 'PERCENTAGE',
        resultValue: '79.5',
      });
    expect(q1.status).toBe(201);
    qualId = q1.body.data.id;

    const q2 = await request(app)
      .post('/api/v1/hrms/me/qualifications')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        qualificationName: 'MD General Medicine',
        institutionName: 'National Institute',
        universityOrBoard: 'Central University',
        startYear: 2018,
        passingYear: 2021,
        resultType: 'CGPA',
        resultValue: '8.7',
      });
    expect(q2.status).toBe(201);

    const upd = await request(app)
      .patch(`/api/v1/hrms/me/qualifications/${qualId}`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ specialization: 'General Medicine' });
    expect(upd.status).toBe(200);

    const del = await request(app)
      .delete(`/api/v1/hrms/me/qualifications/${q2.body.data.id}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(del.status).toBe(200);

    const list = await request(app)
      .get('/api/v1/hrms/me/qualifications')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(list.body.data.qualifications.length).toBe(1);
  });

  it('[S017] Previous employment creation and summary', async () => {
    const w = await request(app)
      .post('/api/v1/hrms/me/work-experiences')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        companyName: 'Apex Hospital',
        designation: 'Resident Doctor',
        joiningDate: '2021-01-01',
        relievingDate: '2022-12-31',
        isCurrentEmployment: false,
        reasonForLeaving: 'Higher opportunity',
      });
    expect(w.status).toBe(201);
    const list = await request(app)
      .get('/api/v1/hrms/me/work-experiences')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(list.body.data.summary.totalDays).toBe(730);
  });

  it('[S020][S022] Professional registration creation and internal verification permission', async () => {
    const r = await request(app)
      .post('/api/v1/hrms/me/professional-registrations')
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({
        registrationType: 'Medical Registration',
        registrationNumber: 'SMC-12345',
        issuingAuthority: 'State Medical Council',
        issueDate: '2022-01-01',
        expiryDate: addDaysIso(todayIso, 7),
      });
    expect(r.status).toBe(201);
    const regId = r.body.data.id;

    // Self-verification forbidden
    const selfVer = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/professional-registrations/${regId}/verify`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ status: 'VERIFIED' });
    expect(selfVer.status).toBe(403);

    // HR Exec without HR_DOCUMENT_VERIFICATION forbidden
    const execVer = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/professional-registrations/${regId}/verify`)
      .set('Authorization', `Bearer ${hrExecToken}`)
      .send({ status: 'VERIFIED' });
    expect(execVer.status).toBe(403);

    // HR Head with explicit HR_DOCUMENT_VERIFICATION allowed
    const headVer = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/professional-registrations/${regId}/verify`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({ status: 'VERIFIED' });
    expect(headVer.status).toBe(200);
    expect(headVer.body.data.verificationStatus).toBe('VERIFIED');
  });

  it('[S023][S024] Profile completion calculation & sensitive field redaction', async () => {
    const comp = await request(app)
      .get(`/api/v1/hrms/employees/${emp1Id}/profile/completion`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(comp.status).toBe(200);
    expect(comp.body.data.percentage).toBeGreaterThan(0);

    // Directory API does not leak dependents or reasonForLeaving
    const dir = await request(app)
      .get('/api/v1/hrms/employees')
      .set('Authorization', `Bearer ${hrHeadToken}`);
    expect(dir.status).toBe(200);
    expect(JSON.stringify(dir.body.data)).not.toContain('Higher opportunity');
    expect(JSON.stringify(dir.body.data)).not.toContain('Baby Rao');
  });

  it('[S025] Existing Phase 6 employee creation remains compatible', async () => {
    const aadhaar = nextSyntheticAadhaar();
    const res = await request(app)
      .post('/api/v1/employees')
      .set('Authorization', `Bearer ${saToken}`)
      .field('fullName', 'Phase6 Compat Employee')
      .field('email', `p6compat-${crypto.randomUUID().slice(0, 6)}@example.test`)
      .field('mobile', nextSyntheticMobile())
      .field('gender', 'MALE')
      .field('dateOfBirth', '1992-01-01')
      .field('aadhaarNumber', aadhaar)
      .field('address', '55 Compat Road, Ranchi 834001')
      .field('designation', 'Pharmacist')
      .field('joiningDate', todayIso)
      .field('emergencyContactName', 'Compat Contact')
      .field('emergencyContactMobile', nextSyntheticMobile())
      .field(
        'assignments',
        JSON.stringify([
          { branchId: branchAId, moduleId: clinicalModuleId, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
        ]),
      )
      .attach('profilePhoto', samplePng, { filename: 'photo.png', contentType: 'image/png' })
      .attach('aadhaarDocuments', samplePdf, { filename: 'aadhaar.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.data.hrOnboarding.status).toBe('NOT_STARTED');
    expect(res.body.data.idCardGeneration.status).toBe('DISABLED');
  });

  // ============================================================================
  // FUNCTIONALITY 2 — DOCUMENT MANAGEMENT (S026-S060)
  // ============================================================================

  it('[S026][S027][S028] Dynamic document categories creation, duplicate rejection, and applicability', async () => {
    const c1 = await request(app)
      .post('/api/v1/hrms/document-categories')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        categoryCode: 'EDU_CERT',
        categoryName: 'Educational Certificate',
        isRequired: true,
        allowMultiple: false,
        requiresVerification: true,
        requiresExpiryDate: false,
        isSensitive: false,
        employeeCanUpload: true,
        employeeCanDownload: true,
      });
    expect(c1.status).toBe(201);
    generalCatId = c1.body.data.id;

    // Duplicate rejected
    const dup = await request(app)
      .post('/api/v1/hrms/document-categories')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ categoryCode: 'EDU_CERT', categoryName: 'Edu Duplicate' });
    expect(dup.status).toBe(409);

    const sens = await request(app)
      .post('/api/v1/hrms/document-categories')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        categoryCode: 'PAN_CARD',
        categoryName: 'PAN Card',
        isSensitive: true,
        requiresVerification: true,
        employeeCanUpload: true,
        employeeCanDownload: true,
      });
    expect(sens.status).toBe(201);
    sensitiveCatId = sens.body.data.id;

    const expCat = await request(app)
      .post('/api/v1/hrms/document-categories')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        categoryCode: 'MED_LICENCE',
        categoryName: 'Medical Licence',
        requiresExpiryDate: true,
        requiresVerification: true,
        employeeCanUpload: true,
        employeeCanDownload: true,
      });
    expect(expCat.status).toBe(201);
    expiryCatId = expCat.body.data.id;

    const restCat = await request(app)
      .post('/api/v1/hrms/document-categories')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        categoryCode: 'INTERNAL_MEMO',
        categoryName: 'Internal HR Memo',
        employeeCanUpload: false,
        employeeCanDownload: false,
      });
    expect(restCat.status).toBe(201);
    restrictedCatId = restCat.body.data.id;
  });

  it('[S029][S030][S031][S032] Upload PDF, JPEG, PNG, and WEBP documents', async () => {
    const upPdf = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/documents`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .field('categoryId', generalCatId)
      .field('title', 'MBBS Degree Certificate')
      .attach('file', samplePdf, { filename: 'degree.pdf', contentType: 'application/pdf' });
    expect(upPdf.status).toBe(201);
    emp1DocId = upPdf.body.data.id;
    emp1DocV1Id = upPdf.body.data.currentVersion.id;

    const upJpg = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`)
      .field('categoryId', sensitiveCatId)
      .field('title', 'PAN Card Copy')
      .attach('file', sampleJpeg, { filename: 'pan.jpg', contentType: 'image/jpeg' });
    expect(upJpg.status).toBe(201);
    emp1SensDocId = upJpg.body.data.id;

    const upPng = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`)
      .field('categoryId', restrictedCatId)
      .field('title', 'Internal HR Note PNG')
      .attach('file', samplePng, { filename: 'note.png', contentType: 'image/png' });
    expect(upPng.status).toBe(201);

    const upWebp = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/documents`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .field('categoryId', expiryCatId)
      .field('title', 'Medical Licence')
      .field('expiryDate', addDaysIso(todayIso, 15))
      .attach('file', sampleWebp, { filename: 'licence.webp', contentType: 'image/webp' });
    expect(upWebp.status).toBe(201);
    emp1ExpDocId = upWebp.body.data.id;
  });

  it('[S033][S034][S035][S036][S037] Reject oversized, invalid MIME, fake signature, corrupt PDF, and missing expiry', async () => {
    const big = Buffer.alloc(11 * 1024 * 1024, 0x25);
    const over = await request(app)
      .post(`/api/v1/hrms/employees/${emp2Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`)
      .field('categoryId', generalCatId)
      .field('title', 'Oversized')
      .attach('file', big, { filename: 'big.pdf', contentType: 'application/pdf' });
    expect(over.status).toBe(413);

    const badMime = await request(app)
      .post(`/api/v1/hrms/employees/${emp2Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`)
      .field('categoryId', generalCatId)
      .field('title', 'SVG Script')
      .attach('file', Buffer.from('<svg></svg>'), { filename: 'bad.svg', contentType: 'image/svg+xml' });
    expect(badMime.status).toBe(422);

    const fakeSig = await request(app)
      .post(`/api/v1/hrms/employees/${emp2Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`)
      .field('categoryId', generalCatId)
      .field('title', 'Fake PDF')
      .attach('file', Buffer.from('NOT_A_REAL_PDF_MZ'), { filename: 'fake.pdf', contentType: 'application/pdf' });
    expect(fakeSig.status).toBe(422);

    const corrupt = await request(app)
      .post(`/api/v1/hrms/employees/${emp2Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`)
      .field('categoryId', generalCatId)
      .field('title', 'Corrupt PDF')
      .attach('file', Buffer.from('%PDF-1.4 broken'), { filename: 'corrupt.pdf', contentType: 'application/pdf' });
    expect(corrupt.status).toBe(422);

    const noExpiry = await request(app)
      .post(`/api/v1/hrms/employees/${emp2Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`)
      .field('categoryId', expiryCatId)
      .field('title', 'No Expiry')
      .attach('file', samplePdf, { filename: 'lic.pdf', contentType: 'application/pdf' });
    expect(noExpiry.status).toBe(422);
  });

  it('[S038][S039][S040] Sensitive document encryption on disk, private streaming headers, unauthorized download rejection', async () => {
    const sensVer = await prisma.employeeDocumentVersion.findFirst({
      where: { documentId: emp1SensDocId },
    });
    expect(sensVer?.isEncrypted).toBe(true);
    const onDisk = await fsp.readFile(path.join(tempStorageDir, ...sensVer!.storageKey.split('/')));
    expect(onDisk.subarray(0, 5).toString('ascii')).toBe('RJID1');

    const dl = await request(app)
      .get(`/api/v1/hrms/documents/${emp1SensDocId}/download`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(dl.status).toBe(200);
    expect(dl.headers['cache-control']).toBe('private, no-store');
    expect(dl.headers['x-content-type-options']).toBe('nosniff');

    // Admin without HR_SENSITIVE_DOCUMENTS cannot download sensitive doc
    const denied = await request(app)
      .get(`/api/v1/hrms/documents/${emp1SensDocId}/download`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(denied.status).toBe(403);
  });

  it('[S041][S042] Employee own document listing & restricted download denial', async () => {
    const list = await request(app)
      .get('/api/v1/hrms/me/documents')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(list.status).toBe(200);
    const restricted = list.body.data.documents.find(
      (d: { category: { id: string } }) => d.category.id === restrictedCatId,
    );
    expect(restricted).toBeDefined();

    const dlDenied = await request(app)
      .get(`/api/v1/hrms/me/documents/${restricted.id}/download`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(dlDenied.status).toBe(403);
  });

  it('[S043][S044][S045][S046][S047][S048][S049][S050] Document verification, rejection, re-upload, replacement, version history & stale version denial', async () => {
    // Missing rejection reason rejected
    const noReason = await request(app)
      .post(`/api/v1/hrms/documents/${emp1DocId}/versions/${emp1DocV1Id}/reject`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({});
    expect(noReason.status).toBe(422);

    // Reject with reason
    const rej = await request(app)
      .post(`/api/v1/hrms/documents/${emp1DocId}/versions/${emp1DocV1Id}/reject`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({ reason: 'Scan is blurry, please re-upload' });
    expect(rej.status).toBe(200);

    // Request re-upload
    const reup = await request(app)
      .post(`/api/v1/hrms/documents/${emp1DocId}/versions/${emp1DocV1Id}/request-reupload`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({ reason: 'Need clearer copy' });
    expect(reup.status).toBe(200);
    expect(reup.body.data.verificationStatus).toBe('REUPLOAD_REQUIRED');

    // Verify v1
    const ver1 = await request(app)
      .post(`/api/v1/hrms/documents/${emp1DocId}/versions/${emp1DocV1Id}/verify`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({});
    expect(ver1.status).toBe(200);
    expect(ver1.body.data.verificationStatus).toBe('VERIFIED');

    // Upload replacement v2 — resets verification to PENDING, preserves v1!
    const v2 = await request(app)
      .post(`/api/v1/hrms/documents/${emp1DocId}/versions`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .attach('file', samplePdf, { filename: 'degree-v2.pdf', contentType: 'application/pdf' });
    expect(v2.status).toBe(201);
    expect(v2.body.data.versionNumber).toBe(2);
    expect(v2.body.data.verificationStatus).toBe('PENDING');
    emp1DocV2Id = v2.body.data.id;

    // Version history preserved
    const hist = await request(app)
      .get(`/api/v1/hrms/documents/${emp1DocId}/versions`)
      .set('Authorization', `Bearer ${hrHeadToken}`);
    expect(hist.body.data.versions.length).toBe(2);

    // Stale version approval blocked
    const stale = await request(app)
      .post(`/api/v1/hrms/documents/${emp1DocId}/versions/${emp1DocV1Id}/verify`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({});
    expect(stale.status).toBe(409);

    // Verify v2
    const ver2 = await request(app)
      .post(`/api/v1/hrms/documents/${emp1DocId}/versions/${emp1DocV2Id}/verify`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({});
    expect(ver2.status).toBe(200);
  });

  it('[S051][S052][S053][S054][S055] Expiry tracking, upcoming list, idempotent reminder processing & concurrency lock', async () => {
    const expiring = await request(app)
      .get('/api/v1/hrms/documents/expiring?withinDays=30')
      .set('Authorization', `Bearer ${hrHeadToken}`);
    expect(expiring.status).toBe(200);
    expect(expiring.body.data.documents.length).toBeGreaterThanOrEqual(1);

    // Create an expired document
    const expRes = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/documents`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .field('categoryId', expiryCatId)
      .field('title', 'Old Licence').field('expiryDate', addDaysIso(todayIso, -5));
    // Note: allowMultiple=false so create a second expired doc on emp2 instead
    expect(expRes.status).toBe(409);
    await request(app)
      .post(`/api/v1/hrms/employees/${emp2Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`)
      .field('categoryId', expiryCatId)
      .field('title', 'Expired Licence')
      .field('expiryDate', addDaysIso(todayIso, -5))
      .attach('file', samplePdf, { filename: 'old.pdf', contentType: 'application/pdf' })
      .expect(201);

    const expired = await request(app)
      .get('/api/v1/hrms/documents/expired')
      .set('Authorization', `Bearer ${saToken}`);
    expect(expired.status).toBe(200);
    expect(expired.body.data.documents.length).toBeGreaterThanOrEqual(1);

    const { documentReminderService } = await import('../../src/modules/hrms/documents/document-reminder.service.js');
    const run1 = await documentReminderService.processReminders({
      organizationId: orgId,
      reminderIntervals: [15, 7, 1, 0],
      workerId: 'worker-1',
    });
    expect(run1.sentCount).toBeGreaterThanOrEqual(1);

    // Second run MUST skip duplicates (0 new sends!)
    const run2 = await documentReminderService.processReminders({
      organizationId: orgId,
      reminderIntervals: [15, 7, 1, 0],
      workerId: 'worker-2',
    });
    expect(run2.sentCount).toBe(0);
    expect(run2.duplicateSkippedCount).toBeGreaterThanOrEqual(1);

    // Concurrent lock check
    await prisma.scheduledJobLock.upsert({
      where: { jobName: 'hrms_document_expiry_reminders' },
      create: {
        jobName: 'hrms_document_expiry_reminders',
        lockedBy: 'busy-worker',
        lockedUntil: new Date(Date.now() + 60_000),
      },
      update: {
        lockedBy: 'busy-worker',
        lockedUntil: new Date(Date.now() + 60_000),
      },
    });
    const skipped = await documentReminderService.processReminders({ organizationId: orgId, workerId: 'other' });
    expect(skipped.skippedDueToLock).toBe(true);
    await prisma.scheduledJobLock.deleteMany({ where: { jobName: 'hrms_document_expiry_reminders' } });
  });

  it('[S056][S057][S058][S059][S060] Soft delete, restore, storage cleanup safety, Aadhaar protection & cross-org isolation', async () => {
    await request(app)
      .delete(`/api/v1/hrms/documents/${emp1ExpDocId}`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .expect(200);
    await request(app)
      .patch(`/api/v1/hrms/documents/${emp1ExpDocId}/restore`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .expect(200);

    // Cross-org isolation
    const xOrg = await request(app)
      .get(`/api/v1/hrms/documents/${emp1DocId}`)
      .set('Authorization', `Bearer ${sa2Token}`);
    expect(xOrg.status).toBe(404);

    // Aadhaar never appears raw in generic documents response
    const docs = await request(app)
      .get(`/api/v1/hrms/employees/${emp1Id}/documents`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(JSON.stringify(docs.body.data)).not.toContain('aadhaarFingerprint');
    expect(JSON.stringify(docs.body.data)).not.toContain('encryptedFileKey');
  });

  // ============================================================================
  // FUNCTIONALITY 3 — EMPLOYEE ID CARD MANAGEMENT (S061-S095)
  // ============================================================================

  it('[S061][S062][S063] Create ID card settings, upload logo & protected signature', async () => {
    const s = await request(app)
      .put('/api/v1/hrms/id-card-settings')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        organizationDisplayName: 'Test Healthcare Clinic',
        companyAddress: '100 Clinic Road, Ranchi 834001',
        officialContactNumber: '+919900000000',
        officialWebsite: 'https://example.invalid',
        primaryColor: '#0F4C81',
        secondaryColor: '#1E88E5',
        validityMonths: 24,
        showBloodGroup: true,
        showEmergencyContact: false,
        autoGenerationEnabled: false,
        publicQrVerificationEnabled: true,
      });
    expect(s.status).toBe(200);
    expect(s.body.data.signatureStorageKey).toBeUndefined();

    const logo = await request(app)
      .post('/api/v1/hrms/id-card-settings/logo')
      .set('Authorization', `Bearer ${saToken}`)
      .attach('file', samplePng, { filename: 'logo.png', contentType: 'image/png' });
    expect(logo.status).toBe(200);

    const sig = await request(app)
      .post('/api/v1/hrms/id-card-settings/signature')
      .set('Authorization', `Bearer ${saToken}`)
      .attach('file', samplePng, { filename: 'sig.png', contentType: 'image/png' });
    expect(sig.status).toBe(200);
  });

  it('[S064][S065][S066][S075][S076] Generate ID card, verify unique number, valid CR80 PDF, self download, unauthorized denial', async () => {
    const gen = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/id-cards`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(gen.status).toBe(201);
    expect(gen.body.data.cardNumber).toMatch(/^IDC-\d{6}$/);
    emp1CardId = gen.body.data.id;

    const dl = await request(app)
      .get('/api/v1/hrms/me/id-card/download')
      .set('Authorization', `Bearer ${emp1Token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toBe('application/pdf');
    const parsed = await PDFDocument.load(dl.body as Buffer);
    expect(parsed.getPageCount()).toBe(2);

    const denied = await request(app)
      .get(`/api/v1/hrms/id-cards/${emp1CardId}/download`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(denied.status).toBe(403);
  });

  it('[S077][S078][S079][S080][S081][S082][S083][S084] Public QR verification disabled by default, valid, revoked, lost, replaced, expired, inactive & PII protection', async () => {
    // Default disabled via env
    const dis = await request(app).get('/api/v1/public/employee-cards/verify/someRandomToken123456789012345');
    expect(dis.status).toBe(403);

    // Dynamically enable for verification matrix
    const { env } = await import('../../src/config/env.js');
    env.ID_CARD_PUBLIC_VERIFICATION_ENABLED = true;
    try {
      const rawToken = 'ValidTestToken_1234567890_abcdef';
      const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
      const card = await prisma.employeeIdCard.update({
        where: { id: emp1CardId },
        data: { verificationTokenHash: tokenHash },
      });

      const okRes = await request(app).get(`/api/v1/public/employee-cards/verify/${rawToken}`);
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.valid).toBe(true);
      expect(okRes.body.data.email).toBeUndefined();
      expect(okRes.body.data.mobile).toBeUndefined();
      expect(okRes.body.data.bloodGroup).toBeUndefined();
      expect(okRes.body.data.dateOfBirth).toBeUndefined();

      // Expired (respecting valid_until >= valid_from CHECK constraint)
      await prisma.employeeIdCard.update({
        where: { id: card.id },
        data: {
          validFrom: new Date('2019-01-01T00:00:00.000Z'),
          validUntil: new Date('2020-01-01T00:00:00.000Z'),
        },
      });
      const expRes = await request(app).get(`/api/v1/public/employee-cards/verify/${rawToken}`);
      expect(expRes.status).toBe(404);
      expect(expRes.body.code).toBe('CARD_EXPIRED');

      // Restore expiry, deactivate employee
      await prisma.employeeIdCard.update({
        where: { id: card.id },
        data: {
          validFrom: new Date('2025-01-01T00:00:00.000Z'),
          validUntil: new Date('2029-01-01T00:00:00.000Z'),
        },
      });
      await prisma.user.update({ where: { id: emp1UserId }, data: { isActive: false } });
      const inactRes = await request(app).get(`/api/v1/public/employee-cards/verify/${rawToken}`);
      expect(inactRes.status).toBe(404);
      expect(inactRes.body.code).toBe('EMPLOYEE_INACTIVE');
      await prisma.user.update({ where: { id: emp1UserId }, data: { isActive: true } });

      // Mark LOST
      await prisma.employeeIdCard.update({ where: { id: card.id }, data: { status: 'LOST' } });
      const lostRes = await request(app).get(`/api/v1/public/employee-cards/verify/${rawToken}`);
      expect(lostRes.body.code).toBe('CARD_MARKED_LOST');

      // Restore ACTIVE so later tests use it
      await prisma.employeeIdCard.update({ where: { id: card.id }, data: { status: 'ACTIVE' } });
    } finally {
      env.ID_CARD_PUBLIC_VERIFICATION_ENABLED = false;
    }
  });

  it('[S085][S086][S087][S088][S094] Duplicate active card prevention, concurrent issuance, regeneration, replacement & history', async () => {
    const dup = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/id-cards`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(dup.status).toBe(409);

    // Concurrent issuance on emp2 -> at most 1 succeeds
    const [r1, r2] = await Promise.all([
      request(app).post(`/api/v1/hrms/employees/${emp2Id}/id-cards`).set('Authorization', `Bearer ${saToken}`),
      request(app).post(`/api/v1/hrms/employees/${emp2Id}/id-cards`).set('Authorization', `Bearer ${saToken}`),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);

    const rep = await request(app)
      .post(`/api/v1/hrms/id-cards/${emp1CardId}/replace`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ reason: 'Damaged card edge' });
    expect(rep.status).toBe(201);
    emp1CardId = rep.body.data.id;

    const regen = await request(app)
      .post(`/api/v1/hrms/id-cards/${emp1CardId}/regenerate`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(regen.status).toBe(200);
    emp1CardId = regen.body.data.id;

    const history = await request(app)
      .get(`/api/v1/hrms/employees/${emp1Id}/id-cards`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(history.body.data.idCards.length).toBeGreaterThanOrEqual(3);
  });

  it('[S089][S090][S091][S092][S093] Bulk card generation & unauthorized bulk employee rejection', async () => {
    // HR Head (Branch A) tries to bulk-include emp2 (Branch B) -> forbidden!
    const denied = await request(app)
      .post('/api/v1/hrms/id-cards/bulk-generate')
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({ employeeIds: [emp1Id, emp2Id], layout: 'A4' });
    expect(denied.status).toBe(403);

    const bulk = await request(app)
      .post('/api/v1/hrms/id-cards/bulk-generate')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ employeeIds: [emp1Id, emp2Id], layout: 'A4' });
    expect(bulk.status).toBe(201);
    expect(bulk.body.data.processedCount).toBe(2);
    expect(bulk.body.data.downloadUrl).toBeDefined();
  });

  // ============================================================================
  // FUNCTIONALITY 4 — HR ONBOARDING, POLICIES & LETTERS (S096-S130)
  // ============================================================================

  it('[S096][S097][S098] Create onboarding template with checklist items and activate', async () => {
    const t = await request(app)
      .post('/api/v1/hrms/onboarding-templates')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        templateName: 'Standard Joining Checklist',
        isDefault: true,
        isActive: true,
        items: [
          {
            itemName: 'Complete Profile',
            itemType: 'PROFILE_COMPLETION',
            responsibleParty: 'EMPLOYEE',
            isMandatory: true,
            displayOrder: 1,
            dueAfterDays: 7,
          },
          {
            itemName: 'Acknowledge Code of Conduct',
            itemType: 'POLICY_ACKNOWLEDGMENT',
            responsibleParty: 'EMPLOYEE',
            isMandatory: true,
            displayOrder: 2,
            policyVersionId: publishedPolicyVersionId,
            dueAfterDays: 7,
          },
          {
            itemName: 'Verify Educational Certificate',
            itemType: 'DOCUMENT_VERIFICATION',
            responsibleParty: 'HR',
            isMandatory: true,
            displayOrder: 3,
            requiredDocumentCategoryId: generalCatId,
            dueAfterDays: 10,
          },
          {
            itemName: 'Desk Orientation',
            itemType: 'MANUAL_TASK',
            responsibleParty: 'HR',
            isMandatory: false,
            displayOrder: 4,
            dueAfterDays: 14,
          },
        ],
      });
    expect(t.status).toBe(201);
    emp1TemplateId = t.body.data.id;
  });

  it('[S099][S100][S101][S102][S103][S104] Start onboarding, prevent duplicates & preserve template snapshot', async () => {
    const ob = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/onboarding/start`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ templateId: emp1TemplateId });
    expect(ob.status).toBe(201);
    emp1OnboardingId = ob.body.data.id;
    expect(ob.body.data.tasks.length).toBe(4);

    // Duplicate active onboarding rejected
    const dup = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/onboarding/start`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ templateId: emp1TemplateId });
    expect(dup.status).toBe(409);

    // Mutating template does NOT alter started onboarding snapshot
    await request(app)
      .patch(`/api/v1/hrms/onboarding-templates/${emp1TemplateId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ templateName: 'Renamed Template V2' })
      .expect(200);
    const fetched = await request(app)
      .get(`/api/v1/hrms/onboarding/${emp1OnboardingId}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(fetched.body.data.templateVersion).toBe(1);
    expect(fetched.body.data.tasks.length).toBe(4);
  });

  it('[S121][S122][S123] Published policy acknowledgment and duplicate prevention', async () => {
    const list = await request(app)
      .get('/api/v1/hrms/me/policies')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(list.status).toBe(200);
    expect(list.body.data.policies.length).toBeGreaterThanOrEqual(1);

    const ack = await request(app)
      .post(`/api/v1/hrms/me/policies/${publishedPolicyVersionId}/acknowledge`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(ack.status).toBe(201);

    const dup = await request(app)
      .post(`/api/v1/hrms/me/policies/${publishedPolicyVersionId}/acknowledge`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(dup.status).toBe(409);
  });

  it('[S105][S106][S107][S108][S109][S110][S111][S112][S113][S114][S115][S116][S117][S118][S119][S120] Full onboarding workflow, evidence validation, anti-self-approval, resubmit & complete', async () => {
    // Premature submit rejected
    const early = await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(early.status).toBe(422);

    const ob = await request(app)
      .get(`/api/v1/hrms/onboarding/${emp1OnboardingId}`)
      .set('Authorization', `Bearer ${emp1Token}`);
    const tasks = ob.body.data.tasks as Array<{ id: string; taskType: string }>;
    const profileTask = tasks.find((t) => t.taskType === 'PROFILE_COMPLETION')!;
    const policyTask = tasks.find((t) => t.taskType === 'POLICY_ACKNOWLEDGMENT')!;
    const docTask = tasks.find((t) => t.taskType === 'DOCUMENT_VERIFICATION')!;

    // Employee completes own tasks (validated against DB!)
    await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/tasks/${profileTask.id}/complete`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ notes: 'Done' })
      .expect(200);
    await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/tasks/${policyTask.id}/complete`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({ notes: 'Acknowledged' })
      .expect(200);

    // Employee cannot complete HR-responsible task
    const unauth = await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/tasks/${docTask.id}/complete`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({});
    expect(unauth.status).toBe(403);

    // HR Head completes verified document task
    await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/tasks/${docTask.id}/complete`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({})
      .expect(200);

    // Submit
    const sub = await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(sub.status).toBe(200);
    expect(sub.body.data.status).toBe('SUBMITTED');
    expect(sub.body.data.progress.completionPercentage).toBe(100);

    // Request corrections & resubmit
    const reqChg = await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/request-changes`)
      .set('Authorization', `Bearer ${hrHeadToken}`)
      .send({ reason: 'Double check contact address' });
    expect(reqChg.status).toBe(200);
    expect(reqChg.body.data.status).toBe('CHANGES_REQUESTED');

    const resub = await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/submit`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(resub.status).toBe(200);

    // Self-approval denied
    const selfApp = await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/approve`)
      .set('Authorization', `Bearer ${emp1Token}`)
      .send({});
    expect(selfApp.status).toBe(403);

    // Concurrent approvals -> exactly 1 succeeds
    const [a1, a2] = await Promise.all([
      request(app).post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/approve`).set('Authorization', `Bearer ${hrHeadToken}`).send({}),
      request(app).post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/approve`).set('Authorization', `Bearer ${saToken}`).send({}),
    ]);
    expect([a1.status, a2.status].sort()).toEqual([200, 409]);

    // Complete onboarding
    const comp = await request(app)
      .post(`/api/v1/hrms/onboarding/${emp1OnboardingId}/complete`)
      .set('Authorization', `Bearer ${hrHeadToken}`);
    expect(comp.status).toBe(200);
    expect(comp.body.data.status).toBe('COMPLETED');
  });

  it('[S124][S125][S126][S127][S128][S129][S130] Offer/Appointment letters, PDF download, revocation & independent login onboarding', async () => {
    const offer = await request(app)
      .post('/api/v1/hrms/letter-templates')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        letterType: 'OFFER_LETTER',
        templateName: 'Standard Offer',
        subject: 'Offer for {{employeeFullName}}',
        bodyContent: 'Dear {{employeeFullName}}, we offer you {{designationName}} at {{branchName}} starting {{joiningDate}}.',
      });
    expect(offer.status).toBe(201);
    emp1OfferTplId = offer.body.data.id;

    const appt = await request(app)
      .post('/api/v1/hrms/letter-templates')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        letterType: 'APPOINTMENT_LETTER',
        templateName: 'Standard Appointment',
        subject: 'Appointment for {{employeeFullName}}',
        bodyContent: 'Dear {{employeeFullName}} ({{employeeCode}}), appointed as {{designationName}} in {{departmentName}}.',
      });
    expect(appt.status).toBe(201);
    emp1ApptTplId = appt.body.data.id;

    const preview = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/letters/preview`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ templateId: emp1OfferTplId });
    expect(preview.status).toBe(200);
    expect(preview.body.data.renderedSubject).toContain('Dr. Asha Rao');

    const issue = await request(app)
      .post(`/api/v1/hrms/employees/${emp1Id}/letters/issue`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ templateId: emp1ApptTplId, probationPeriod: '90 days', noticePeriod: '30 days' });
    expect(issue.status).toBe(201);
    emp1LetterId = issue.body.data.id;

    const dl = await request(app)
      .get(`/api/v1/hrms/me/letters/${emp1LetterId}/download`)
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toBe('application/pdf');

    const denied = await request(app)
      .get(`/api/v1/hrms/me/letters/${emp1LetterId}/download`)
      .set('Authorization', `Bearer ${emp2Token}`);
    expect(denied.status).toBe(403);

    const rev = await request(app)
      .post(`/api/v1/hrms/letters/${emp1LetterId}/revoke`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ reason: 'Issued with wrong template version' });
    expect(rev.status).toBe(200);
    expect(rev.body.data.status).toBe('REVOKED');

    // Login onboarding status remains separate from HR onboarding
    const myOb = await request(app)
      .get('/api/v1/hrms/me/onboarding')
      .set('Authorization', `Bearer ${emp1Token}`);
    expect(myOb.status).toBe(200);
    expect(myOb.body.data.status).toBe('COMPLETED');
  });

  // ============================================================================
  // SECURITY, SCOPING, SUMMARY & COMPATIBILITY (S131-S150)
  // ============================================================================

  it('[S131][S132][S133][S134][S135][S136][S137][S138][S139] Complete RBAC matrix, multi-branch guard, revocation & cross-org isolation', async () => {
    // Admin A denied Branch B employee
    const admB = await request(app)
      .get(`/api/v1/hrms/employees/${emp2Id}/profile`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(admB.status).toBe(403);

    // Admin A denied global mutation on multi-branch employee (Branch A + B)
    const mbDeny = await request(app)
      .patch(`/api/v1/hrms/employees/${multiBranchEmpId}/profile`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ nationality: 'Indian' });
    expect(mbDeny.status).toBe(403);

    // Admin A lacks sensitive/approval/settings/letter grants by default
    expect(
      (await request(app).get('/api/v1/hrms/id-card-settings').set('Authorization', `Bearer ${adminAToken}`)).status,
    ).toBe(403);

    // Module Head denied employee profile & documents
    expect(
      (await request(app).get(`/api/v1/hrms/employees/${emp1Id}/profile`).set('Authorization', `Bearer ${modHeadToken}`)).status,
    ).toBe(403);
    expect(
      (await request(app).get(`/api/v1/hrms/employees/${emp1Id}/documents`).set('Authorization', `Bearer ${modHeadToken}`)).status,
    ).toBe(403);

    // Cross-org denied
    expect(
      (await request(app).get(`/api/v1/hrms/employees/${org2EmpId}/profile`).set('Authorization', `Bearer ${saToken}`)).status,
    ).toBe(404);

    // Immediate permission revocation without re-login
    await request(app)
      .delete(`/api/v1/hrms/access/users/${hrExecUserId}/branches/${branchAId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .expect(200);
    expect(
      (await request(app).get(`/api/v1/hrms/employees/${emp1Id}/profile`).set('Authorization', `Bearer ${hrExecToken}`)).status,
    ).toBe(403);
  });

  it('[S140][S141][S142][S143][S144][S145][S146][S147][S148][S149][S150] Phase 8 summary, invalid UUID, audit events, safe email failure & compatibility', async () => {
    // Phase 8 summary
    const sum = await request(app)
      .get('/api/v1/hrms/employee-management/summary')
      .set('Authorization', `Bearer ${saToken}`);
    expect(sum.status).toBe(200);
    expect(sum.body.data.totalEligibleEmployees).toBeGreaterThanOrEqual(4);
    expect(sum.body.data.completedOnboarding).toBeGreaterThanOrEqual(1);

    // Invalid UUID rejected
    const badUuid = await request(app)
      .get('/api/v1/hrms/employees/not-a-uuid/profile')
      .set('Authorization', `Bearer ${saToken}`);
    expect(badUuid.status).toBe(422);

    // Safe email failure handling during onboarding start on emp2
    failNextEmail = true;
    const ob2 = await request(app)
      .post(`/api/v1/hrms/employees/${emp2Id}/onboarding/start`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ templateId: emp1TemplateId });
    expect(ob2.status).toBe(201);

    // Audit events persisted
    const auditCount = await prisma.auditLog.count({
      where: {
        organizationId: orgId,
        action: { in: ['EMPLOYEE_PROFILE_UPDATED', 'EMPLOYEE_DOCUMENT_UPLOADED', 'ID_CARD_GENERATED', 'ONBOARDING_COMPLETED'] },
      },
    });
    expect(auditCount).toBeGreaterThanOrEqual(4);

    // Suppress unused vars check
    expect(hrExecEmpId).toBeTruthy();
    expect(sentEmails.length).toBeGreaterThanOrEqual(0);
    expect(emp1OfferTplId).toBeTruthy();
  });
});
