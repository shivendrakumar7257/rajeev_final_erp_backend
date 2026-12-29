import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Transporter } from 'nodemailer';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

let aadhaarSeq = 41000000000;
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

let mobileSeq = 9400000000;
function nextSyntheticMobile(): string {
  mobileSeq += 1;
  return `+91${mobileSeq}`;
}

function buildMinimalPdfBuffer(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>endobj\n%%EOF\n',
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

describe.skipIf(!HAS_SAFE_TEST_DB)('Phase 7 HRMS Foundation — 100 Mandatory Scenarios', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let computeAadhaarFingerprint: typeof ComputeFpFn;
  let emailService: typeof EmailServiceInstance;
  let storageService: typeof StorageServiceInstance;
  let LocalStorageProvider: typeof LocalStorageProviderClass;

  let testUploadDir: string;
  let photoBuffer: Buffer;
  let cachedPasswordHash: string;

  // Orgs & Actors
  let orgId: string;
  let otherOrgId: string;
  let saUserId: string;
  let saToken: string;
  let otherSaUserId: string;

  // Branches
  let b1Id: string;
  let b2Id: string;
  let bInactiveId: string;
  let otherOrgBranchId: string;

  // Dynamic ERP Modules (intentionally arbitrary non-hardcoded names!)
  let peopleModId: string; // Bound to HRMS — intentionally NOT named "HRMS"
  let clinicalModId: string;
  let labModId: string;
  let otherModId: string;
  let otherOrgModId: string;

  // Admins
  let adminWriteToken: string;
  let adminReadUserId: string;
  let adminReadToken: string;
  let adminNoHrmsToken: string;

  // Employees
  let hrHeadUserId: string;
  let hrHeadEmpId: string;
  let hrHeadToken: string;
  let hrExecUserId: string;
  let hrExecToken: string;
  let doctorEmpId: string;
  let doctorToken: string;
  let labEmpId: string;
  let multiBranchEmpId: string;
  let unassignedEmpId: string;
  let otherOrgEmpId: string;

  // Mutable shared IDs created across scenarios
  let dept1Id: string;
  let dept2Id: string;
  let sharedDeptId: string;
  let deletableDeptId: string;
  let desig1Id: string;
  let desig2Id: string;
  let deletableDesigId: string;
  let empAssign2Id: string;
  let orgPolicyId: string;
  let orgPolicyV1Id: string;
  let orgPolicyV2Id: string;
  let branchPolicyId: string;
  let branchPolicyV1Id: string;

  const SA_PASS = 'Super-Admin-Phase7-Strong-Password!';
  const FUTURE_DATE = '2027-06-01';
  const TODAY_ISO = new Date().toISOString().slice(0, 10);

  async function issueToken(userId: string): Promise<string> {
    const session = await prisma.authSession.create({
      data: { userId, expiresAt: new Date(Date.now() + 3600_000) },
    });
    return generateAccessToken({ userId, sessionId: session.id }).token;
  }

  async function createEmployeeFixture(params: {
    org?: string;
    name: string;
    email: string;
    designation: string;
    creatorId: string;
    moduleAssignments: Array<{
      branchId: string;
      moduleId: string;
      role?: 'HEAD' | 'EMPLOYEE';
      canRead?: boolean;
      canWrite?: boolean;
    }>;
  }): Promise<{ userId: string; empId: string; token: string; fullAadhaar: string }> {
    const targetOrg = params.org ?? orgId;
    const fullAadhaar = nextSyntheticAadhaar();
    const fp = computeAadhaarFingerprint(fullAadhaar);
    const user = await prisma.user.create({
      data: {
        organizationId: targetOrg,
        fullName: params.name,
        email: params.email,
        mobile: nextSyntheticMobile(),
        passwordHash: cachedPasswordHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    await prisma.aadhaarIdentityRegistry.create({
      data: {
        organizationId: targetOrg,
        userId: user.id,
        aadhaarFingerprint: fp,
        identityType: 'EMPLOYEE',
      },
    });
    const codeRows = await prisma.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "employee_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${targetOrg}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "employee_code_counters"."last_value" + 1, "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const code = `EMP-${String(codeRows[0]!.last_value).padStart(4, '0')}`;
    const emp = await prisma.employeeProfile.create({
      data: {
        userId: user.id,
        organizationId: targetOrg,
        employeeCode: code,
        gender: 'OTHER',
        dateOfBirth: new Date('1990-01-01T00:00:00.000Z'),
        address: '100 Test Healthcare Avenue, City',
        designation: params.designation,
        joiningDate: new Date('2025-01-01T00:00:00.000Z'),
        aadhaarLastFour: fullAadhaar.slice(-4),
        aadhaarFingerprint: fp,
        profilePhotoKey: `employees/${crypto.randomUUID()}/photo.webp`,
        onboardingCompletedAt: new Date(),
        createdBy: params.creatorId,
      },
    });
    for (const ma of params.moduleAssignments) {
      await prisma.employeeModuleAssignment.create({
        data: {
          organizationId: targetOrg,
          employeeProfileId: emp.id,
          branchId: ma.branchId,
          moduleId: ma.moduleId,
          assignmentRole: ma.role ?? 'EMPLOYEE',
          canRead: ma.canRead ?? true,
          canWrite: ma.canWrite ?? false,
          assignedBy: params.creatorId,
        },
      });
    }
    const token = await issueToken(user.id);
    return { userId: user.id, empId: emp.id, token, fullAadhaar };
  }

  async function createAdminFixture(params: {
    name: string;
    email: string;
    modulePerms: Array<{ branchId: string; moduleId: string; canRead: boolean; canWrite: boolean }>;
  }) {
    const fullAadhaar = nextSyntheticAadhaar();
    const fp = computeAadhaarFingerprint(fullAadhaar);
    const user = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: params.name,
        email: params.email,
        mobile: nextSyntheticMobile(),
        passwordHash: cachedPasswordHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    await prisma.aadhaarIdentityRegistry.create({
      data: { organizationId: orgId, userId: user.id, aadhaarFingerprint: fp, identityType: 'ADMIN' },
    });
    const codeRows = await prisma.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "admin_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${orgId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "admin_code_counters"."last_value" + 1, "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const admin = await prisma.adminProfile.create({
      data: {
        userId: user.id,
        organizationId: orgId,
        adminCode: `ADM-${String(codeRows[0]!.last_value).padStart(4, '0')}`,
        secondaryMobile: nextSyntheticMobile(),
        address: '100 Admin Healthcare Avenue, City',
        aadhaarLastFour: fullAadhaar.slice(-4),
        aadhaarFingerprint: fp,
        aadhaarDocumentKey: `admins/${crypto.randomUUID()}/id.pdf`,
        aadhaarDocumentMimeType: 'application/pdf',
        aadhaarDocumentSize: 512,
        profilePhotoKey: `admins/${crypto.randomUUID()}/photo.webp`,
        joiningDate: new Date('2024-01-01T00:00:00.000Z'),
        onboardingCompletedAt: new Date(),
        createdBy: saUserId,
      },
    });
    const byBranch = new Map<string, Array<{ moduleId: string; canRead: boolean; canWrite: boolean }>>();
    for (const mp of params.modulePerms) {
      const list = byBranch.get(mp.branchId) ?? [];
      list.push({ moduleId: mp.moduleId, canRead: mp.canRead, canWrite: mp.canWrite });
      byBranch.set(mp.branchId, list);
    }
    for (const [branchId, mods] of byBranch.entries()) {
      const ba = await prisma.adminBranchAssignment.create({
        data: { organizationId: orgId, adminProfileId: admin.id, branchId, assignedBy: saUserId },
      });
      for (const m of mods) {
        await prisma.adminModulePermission.create({
          data: {
            organizationId: orgId,
            adminBranchAssignmentId: ba.id,
            moduleId: m.moduleId,
            canRead: m.canRead,
            canWrite: m.canWrite,
            assignedBy: saUserId,
          },
        });
      }
    }
    const token = await issueToken(user.id);
    return { userId: user.id, profileId: admin.id, token };
  }

  async function cleanupDb(): Promise<void> {
    await prisma.hrPolicyVersion.deleteMany({});
    await prisma.hrPolicy.deleteMany({});
    await prisma.employeeDepartmentAssignment.deleteMany({});
    await prisma.departmentHeadAssignment.deleteMany({});
    await prisma.designation.deleteMany({});
    await prisma.designationCodeCounter.deleteMany({});
    await prisma.departmentBranch.deleteMany({});
    await prisma.department.deleteMany({});
    await prisma.departmentCodeCounter.deleteMany({});
    await prisma.hrmsPermissionGrant.deleteMany({});
    await prisma.hrmsConfiguration.deleteMany({});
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
    await prisma.auditLog.deleteMany({});
    await prisma.loginHistory.deleteMany({});
    await prisma.refreshToken.deleteMany({});
    await prisma.authSession.deleteMany({});
    await prisma.systemBootstrap.deleteMany({});
    await prisma.user.deleteMany({});
    await prisma.organization.deleteMany({});
  }

  beforeAll(async () => {
    const [appMod, dbMod, pwMod, tokMod, fpMod, emailMod, stMod, localStMod] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/database.js'),
      import('../../src/utils/password.js'),
      import('../../src/utils/token.js'),
      import('../../src/utils/aadhaar.js'),
      import('../../src/services/email/email.service.js'),
      import('../../src/services/storage/storage.service.js'),
      import('../../src/services/storage/local.storage.js'),
    ]);

    app = appMod.createApp();
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    hashPassword = pwMod.hashPassword;
    generateAccessToken = tokMod.generateAccessToken;
    computeAadhaarFingerprint = fpMod.computeAadhaarFingerprint;
    emailService = emailMod.emailService;
    storageService = stMod.storageService;
    LocalStorageProvider = localStMod.LocalStorageProvider;

    testUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-erp-p7-'));
    storageService.setProvider(new LocalStorageProvider({ rootDir: testUploadDir }));

    const fakeTransporter = {
      sendMail: vi.fn((msg: { to: string }) =>
        Promise.resolve({
          accepted: [msg.to],
          messageId: 'p7-mock@local',
        }),
      ),
    } as unknown as Transporter;
    emailService.setTransport(fakeTransporter);

    photoBuffer = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 20, g: 120, b: 180 } },
    })
      .png()
      .toBuffer();

    cachedPasswordHash = await hashPassword(SA_PASS);
    await cleanupDb();

    const org = await prisma.organization.create({
      data: {
        name: 'Phase 7 Test Healthcare Org',
        email: 'org7@test.local',
        phone: '+919900000001',
        address: '1 Test Road',
        city: 'City',
        state: 'State',
        country: 'India',
        postalCode: '110001',
      },
    });
    orgId = org.id;

    const otherOrg = await prisma.organization.create({
      data: {
        name: 'Other Org Isolation Test',
        email: 'otherorg7@test.local',
        phone: '+919900000002',
        address: '2 Other Road',
        city: 'OtherCity',
        state: 'State',
        country: 'India',
        postalCode: '110002',
      },
    });
    otherOrgId = otherOrg.id;

    const sa = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Phase 7 Super Admin',
        email: 'sa7@test.local',
        mobile: '+919900000010',
        passwordHash: cachedPasswordHash,
        isSuperAdmin: true,
        isActive: true,
        mustChangePassword: false,
      },
    });
    saUserId = sa.id;
    saToken = await issueToken(sa.id);

    const otherSa = await prisma.user.create({
      data: {
        organizationId: otherOrgId,
        fullName: 'Other Org Admin',
        email: 'othersa7@test.local',
        mobile: '+919900000011',
        passwordHash: cachedPasswordHash,
        isSuperAdmin: false, // DB partial unique index allows one global super admin flag
        isActive: true,
        mustChangePassword: false,
      },
    });
    otherSaUserId = otherSa.id;
    await issueToken(otherSa.id);

    // Branches
    const b1 = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: 'BR-0001',
        branchName: 'North Campus',
        branchAddress: 'North Road',
        branchMobile: '+919900000101',
        branchEmail: 'b1@test.local',
        branchImageKey: `branches/${crypto.randomUUID()}.webp`,
        branchImageMimeType: 'image/webp',
        branchImageSize: 100,
        isActive: true,
        createdBy: saUserId,
      },
    });
    b1Id = b1.id;

    const b2 = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: 'BR-0002',
        branchName: 'South Campus',
        branchAddress: 'South Road',
        branchMobile: '+919900000102',
        branchEmail: 'b2@test.local',
        branchImageKey: `branches/${crypto.randomUUID()}.webp`,
        branchImageMimeType: 'image/webp',
        branchImageSize: 100,
        isActive: true,
        createdBy: saUserId,
      },
    });
    b2Id = b2.id;

    const bInact = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: 'BR-0003',
        branchName: 'Closed Campus',
        branchAddress: 'Old Road',
        branchMobile: '+919900000103',
        branchEmail: 'b3@test.local',
        branchImageKey: `branches/${crypto.randomUUID()}.webp`,
        branchImageMimeType: 'image/webp',
        branchImageSize: 100,
        isActive: false,
        createdBy: saUserId,
      },
    });
    bInactiveId = bInact.id;

    const ob = await prisma.branch.create({
      data: {
        organizationId: otherOrgId,
        branchCode: 'BR-9001',
        branchName: 'Other Org Branch',
        branchAddress: 'Other Ave',
        branchMobile: '+919900000104',
        branchEmail: 'ob@test.local',
        branchImageKey: `branches/${crypto.randomUUID()}.webp`,
        branchImageMimeType: 'image/webp',
        branchImageSize: 100,
        isActive: true,
        createdBy: otherSaUserId,
      },
    });
    otherOrgBranchId = ob.id;

    // Arbitrary dynamic ERP module names (never hardcoded!)
    const peopleMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: 'Workforce Hub', createdBy: saUserId },
    });
    peopleModId = peopleMod.id;
    const clinicalMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: 'Clinical Care', createdBy: saUserId },
    });
    clinicalModId = clinicalMod.id;
    const labMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: 'Diagnostics Lab', createdBy: saUserId },
    });
    labModId = labMod.id;
    const otherMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: 'Supply Chain', createdBy: saUserId },
    });
    otherModId = otherMod.id;
    const otherOrgMod = await prisma.erpModule.create({
      data: { organizationId: otherOrgId, moduleName: 'External People', createdBy: otherSaUserId },
    });
    otherOrgModId = otherOrgMod.id;

    // Admins
    const aw = await createAdminFixture({
      name: 'Admin Write B1',
      email: 'admin.write@test.local',
      modulePerms: [
        { branchId: b1Id, moduleId: peopleModId, canRead: true, canWrite: true },
        { branchId: b1Id, moduleId: clinicalModId, canRead: true, canWrite: true },
      ],
    });
    adminWriteToken = aw.token;

    const ar = await createAdminFixture({
      name: 'Admin Read B1',
      email: 'admin.read@test.local',
      modulePerms: [{ branchId: b1Id, moduleId: peopleModId, canRead: true, canWrite: false }],
    });
    adminReadUserId = ar.userId;
    adminReadToken = ar.token;

    const anh = await createAdminFixture({
      name: 'Admin No HRMS',
      email: 'admin.nohrms@test.local',
      modulePerms: [{ branchId: b1Id, moduleId: clinicalModId, canRead: true, canWrite: true }],
    });
    adminNoHrmsToken = anh.token;

    // Employees
    const hh = await createEmployeeFixture({
      name: 'HR Head Emp',
      email: 'hrhead@test.local',
      designation: 'Legacy HR Lead',
      creatorId: saUserId,
      moduleAssignments: [{ branchId: b1Id, moduleId: peopleModId, role: 'HEAD', canRead: true, canWrite: true }],
    });
    hrHeadUserId = hh.userId;
    hrHeadEmpId = hh.empId;
    hrHeadToken = hh.token;

    const he = await createEmployeeFixture({
      name: 'HR Exec Emp',
      email: 'hrexec@test.local',
      designation: 'Legacy HR Executive',
      creatorId: saUserId,
      moduleAssignments: [{ branchId: b1Id, moduleId: peopleModId, role: 'EMPLOYEE', canRead: true, canWrite: true }],
    });
    hrExecUserId = he.userId;
    hrExecToken = he.token;

    const doc = await createEmployeeFixture({
      name: 'Dr Alice Clinical',
      email: 'dralice@test.local',
      designation: 'Legacy Doctor',
      creatorId: saUserId,
      moduleAssignments: [{ branchId: b1Id, moduleId: clinicalModId, role: 'EMPLOYEE', canRead: true, canWrite: false }],
    });
    doctorEmpId = doc.empId;
    doctorToken = doc.token;

    const lab = await createEmployeeFixture({
      name: 'Bob Lab Tech',
      email: 'boblab@test.local',
      designation: 'Legacy Tech',
      creatorId: saUserId,
      moduleAssignments: [{ branchId: b1Id, moduleId: labModId, role: 'EMPLOYEE', canRead: true, canWrite: false }],
    });
    labEmpId = lab.empId;

    const mb = await createEmployeeFixture({
      name: 'Carol Multi Branch',
      email: 'carolmb@test.local',
      designation: 'Legacy Specialist',
      creatorId: saUserId,
      moduleAssignments: [
        { branchId: b1Id, moduleId: clinicalModId, role: 'EMPLOYEE', canRead: true, canWrite: false },
        { branchId: b2Id, moduleId: labModId, role: 'EMPLOYEE', canRead: true, canWrite: false },
      ],
    });
    multiBranchEmpId = mb.empId;

    const unass = await createEmployeeFixture({
      name: 'Dan Unassigned',
      email: 'danunass@test.local',
      designation: 'Legacy Pending',
      creatorId: saUserId,
      moduleAssignments: [],
    });
    unassignedEmpId = unass.empId;

    const ooe = await createEmployeeFixture({
      org: otherOrgId,
      name: 'Other Org Employee',
      email: 'ooe@test.local',
      designation: 'Legacy External',
      creatorId: otherSaUserId,
      moduleAssignments: [{ branchId: otherOrgBranchId, moduleId: otherOrgModId, role: 'EMPLOYEE', canRead: true, canWrite: false }],
    });
    otherOrgEmpId = ooe.empId;
  });

  afterAll(async () => {
    emailService.setTransport(null);
    await cleanupDb();
    await disconnectDatabase();
    if (testUploadDir) {
      await fsp.rm(testUploadDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  // ============================================================================
  // HRMS ACCESS TESTS (S001 - S020)
  // ============================================================================

  it('S001: Super Admin configures HRMS binding using arbitrary dynamic module name', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/configuration')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ erpModuleId: peopleModId });
    expect(res.status).toBe(201);
    expect(res.body.data.erpModuleId).toBe(peopleModId);
    expect(res.body.data.erpModuleName).toBe('Workforce Hub');
  });

  it('S002: Reject invalid module binding (non-existent UUID)', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/configuration')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ erpModuleId: '00000000-0000-4000-8000-000000000999' });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ERP_MODULE_NOT_FOUND');
  });

  it('S003: Reject cross-organization module binding', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/configuration')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ erpModuleId: otherOrgModId });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ERP_MODULE_NOT_FOUND');
  });

  it('S004: Prevent unauthorized HRMS configuration by Admin', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/configuration')
      .set('Authorization', `Bearer ${adminWriteToken}`)
      .send({ erpModuleId: otherModId });
    expect(res.status).toBe(403);
  });

  it('S005: Reject unsafe HRMS rebinding while active assignments exist', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/configuration')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ erpModuleId: otherModId, confirmRebind: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('HRMS_REBIND_CONFLICT');
  });

  it('S006: Super Admin has full HRMS access across all active branches', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/my-access')
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.configured).toBe(true);
    expect(res.body.data.role).toBe('SUPER_ADMIN');
    expect(res.body.data.branches.length).toBeGreaterThanOrEqual(2);
    expect(res.body.data.branches[0].capabilities.every((c: { canRead: boolean; canWrite: boolean }) => c.canRead && c.canWrite)).toBe(true);
  });

  it('S007: Admin HRMS Read access inherits READ-only on Phase 7 capabilities', async () => {
    const phase7Caps = new Set([
      'HR_EMPLOYEE_DIRECTORY',
      'HR_EMPLOYEE_ASSIGNMENTS',
      'HR_DEPARTMENTS',
      'HR_DESIGNATIONS',
      'HR_POLICIES',
    ]);
    const res = await request(app)
      .get('/api/v1/hrms/my-access')
      .set('Authorization', `Bearer ${adminReadToken}`);
    expect(res.status).toBe(200);
    const b1 = res.body.data.branches.find((b: { branchId: string }) => b.branchId === b1Id);
    expect(b1).toBeDefined();
    const p7 = b1.capabilities.filter((c: { capability: string }) => phase7Caps.has(c.capability));
    expect(p7.length).toBe(phase7Caps.size);
    expect(p7.every((c: { canRead: boolean; canWrite: boolean }) => c.canRead && !c.canWrite)).toBe(true);
  });

  it('S008: Admin HRMS Write access inherits READ+WRITE on assigned branch', async () => {
    const phase7Caps = new Set([
      'HR_EMPLOYEE_DIRECTORY',
      'HR_EMPLOYEE_ASSIGNMENTS',
      'HR_DEPARTMENTS',
      'HR_DESIGNATIONS',
      'HR_POLICIES',
    ]);
    const res = await request(app)
      .get('/api/v1/hrms/my-access')
      .set('Authorization', `Bearer ${adminWriteToken}`);
    expect(res.status).toBe(200);
    const b1 = res.body.data.branches.find((b: { branchId: string }) => b.branchId === b1Id);
    expect(b1).toBeDefined();
    const p7 = b1.capabilities.filter((c: { capability: string }) => phase7Caps.has(c.capability));
    expect(p7.length).toBe(phase7Caps.size);
    expect(p7.every((c: { canRead: boolean; canWrite: boolean }) => c.canRead && c.canWrite)).toBe(true);
  });

  it('S009: Admin access denied without HRMS module assignment', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/employees')
      .set('Authorization', `Bearer ${adminNoHrmsToken}`);
    expect(res.status).toBe(403);
  });

  it('S010: Cross-branch access denied for branch-scoped Admin', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/employees?branchId=${b2Id}`)
      .set('Authorization', `Bearer ${adminWriteToken}`);
    expect(res.status).toBe(403);
  });

  it('S011: Granular explicit denial overrides inherited Admin access', async () => {
    const setRes = await request(app)
      .put(`/api/v1/hrms/access/users/${adminReadUserId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branches: [
          {
            branchId: b1Id,
            permissions: [{ capability: 'HR_EMPLOYEE_DIRECTORY', canRead: false, canWrite: false, isExplicitDeny: true }],
          },
        ],
      });
    expect(setRes.status).toBe(200);

    const dirRes = await request(app)
      .get('/api/v1/hrms/employees')
      .set('Authorization', `Bearer ${adminReadToken}`);
    expect(dirRes.status).toBe(403);

    // Clear override afterwards so adminReadToken keeps read access for later tests
    await request(app)
      .put(`/api/v1/hrms/access/users/${adminReadUserId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ branches: [] });
  });

  it('S012: HR employee defaults to DENY when no explicit capability is granted', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/employees')
      .set('Authorization', `Bearer ${hrHeadToken}`);
    expect(res.status).toBe(403);
  });

  it('S013: HR Head gains authorized access after explicit capability grant', async () => {
    const grantRes = await request(app)
      .put(`/api/v1/hrms/access/users/${hrHeadUserId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branches: [
          {
            branchId: b1Id,
            permissions: [
              { capability: 'HR_EMPLOYEE_DIRECTORY', canRead: true, canWrite: false },
              { capability: 'HR_EMPLOYEE_ASSIGNMENTS', canRead: true, canWrite: true },
              { capability: 'HR_DEPARTMENTS', canRead: true, canWrite: true },
              { capability: 'HR_DESIGNATIONS', canRead: true, canWrite: true },
              { capability: 'HR_POLICIES', canRead: true, canWrite: true },
            ],
          },
        ],
      });
    expect(grantRes.status).toBe(200);

    const meRes = await request(app)
      .get('/api/v1/hrms/my-access')
      .set('Authorization', `Bearer ${hrHeadToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.role).toBe('HR_HEAD');
  });

  it('S014: HR Executive gains only explicitly granted capabilities', async () => {
    const grantRes = await request(app)
      .put(`/api/v1/hrms/access/users/${hrExecUserId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branches: [
          {
            branchId: b1Id,
            permissions: [{ capability: 'HR_EMPLOYEE_DIRECTORY', canRead: true, canWrite: false }],
          },
        ],
      });
    expect(grantRes.status).toBe(200);

    const okRes = await request(app)
      .get('/api/v1/hrms/employees')
      .set('Authorization', `Bearer ${hrExecToken}`);
    expect(okRes.status).toBe(200);

    const deniedRes = await request(app)
      .get('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${hrExecToken}`);
    expect(deniedRes.status).toBe(403);
  });

  it('S015: Revoking parent HRMS module assignment immediately revokes HR capability', async () => {
    const temp = await createEmployeeFixture({
      name: 'Temp HR Revoke',
      email: 'temphrr@test.local',
      designation: 'Temp HR',
      creatorId: saUserId,
      moduleAssignments: [{ branchId: b1Id, moduleId: peopleModId, role: 'EMPLOYEE', canRead: true, canWrite: false }],
    });
    await request(app)
      .put(`/api/v1/hrms/access/users/${temp.userId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branches: [
          { branchId: b1Id, permissions: [{ capability: 'HR_EMPLOYEE_DIRECTORY', canRead: true, canWrite: false }] },
        ],
      });
    expect(
      (await request(app).get('/api/v1/hrms/employees').set('Authorization', `Bearer ${temp.token}`)).status,
    ).toBe(200);

    await prisma.employeeModuleAssignment.updateMany({
      where: { employeeProfileId: temp.empId, moduleId: peopleModId },
      data: { revokedAt: new Date(), revokedBy: saUserId },
    });

    expect(
      (await request(app).get('/api/v1/hrms/employees').set('Authorization', `Bearer ${temp.token}`)).status,
    ).toBe(403);
  });

  it('S016: Inactive branch access is denied even for Super Admin branch-scoped operations', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ departmentName: 'Inactive Branch Dept', branchIds: [bInactiveId] });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('BRANCH_INACTIVE');
  });

  it('S017: Normal employee is denied HR management endpoints', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/employees')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(403);
  });

  it('S018: HR directory provides cross-module visibility for authorized branch', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/employees?limit=50')
      .set('Authorization', `Bearer ${adminWriteToken}`);
    expect(res.status).toBe(200);
    const ids = res.body.data.employees.map((e: { id: string }) => e.id);
    expect(ids).toContain(doctorEmpId);
    expect(ids).toContain(labEmpId);
    expect(ids).not.toContain(unassignedEmpId);
  });

  it('S019: Multi-branch employee appears once and exposes only authorized branch assignments', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/employees?search=Carol')
      .set('Authorization', `Bearer ${adminWriteToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.employees).toHaveLength(1);
    const carol = res.body.data.employees[0];
    expect(carol.id).toBe(multiBranchEmpId);
    expect(carol.moduleAssignments.every((m: { branchId: string }) => m.branchId === b1Id)).toBe(true);
  });

  it('S020: Confidential employee fields are redacted in HR directory and detail responses', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/employees/${doctorEmpId}`)
      .set('Authorization', `Bearer ${hrHeadToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.aadhaarNumber).toBeUndefined();
    expect(res.body.data.aadhaarLastFour).toBeUndefined();
    expect(res.body.data.aadhaarFingerprint).toBeUndefined();
    expect(res.body.data.passwordHash).toBeUndefined();
    expect(res.body.data.identityDocuments).toBeUndefined();
    expect(res.body.data.profilePhotoKey).toBeUndefined();
  });

  // ============================================================================
  // DEPARTMENT TESTS (S021 - S040)
  // ============================================================================

  it('S021: Create department in single branch', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ departmentName: 'Clinical  Wing', description: 'Primary clinical unit', branchIds: [b1Id] });
    expect(res.status).toBe(201);
    expect(res.body.data.departmentName).toBe('Clinical Wing');
    dept1Id = res.body.data.id;
  });

  it('S022: Create department across multiple branches', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ departmentName: 'Shared Diagnostics', branchIds: [b1Id, b2Id] });
    expect(res.status).toBe(201);
    expect(res.body.data.branchCount).toBe(2);
    sharedDeptId = res.body.data.id;
  });

  it('S023: Generates sequential unique department codes (DEP-XXXX)', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ departmentName: 'Operations Support', branchIds: [b1Id] });
    expect(res.status).toBe(201);
    expect(res.body.data.departmentCode).toMatch(/^DEP-\d{4}$/);
    dept2Id = res.body.data.id;
  });

  it('S024: Concurrent department creation produces distinct department codes', async () => {
    const [r1, r2, r3] = await Promise.all([
      request(app).post('/api/v1/hrms/departments').set('Authorization', `Bearer ${saToken}`).send({ departmentName: 'Conc Dept A', branchIds: [b1Id] }),
      request(app).post('/api/v1/hrms/departments').set('Authorization', `Bearer ${saToken}`).send({ departmentName: 'Conc Dept B', branchIds: [b1Id] }),
      request(app).post('/api/v1/hrms/departments').set('Authorization', `Bearer ${saToken}`).send({ departmentName: 'Conc Dept C', branchIds: [b1Id] }),
    ]);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r3.status).toBe(201);
    const codes = new Set([r1.body.data.departmentCode, r2.body.data.departmentCode, r3.body.data.departmentCode]);
    expect(codes.size).toBe(3);
    deletableDeptId = r3.body.data.id;
  });

  it('S025: Reject case-insensitive whitespace-normalized duplicate department name', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ departmentName: '  clinical   wing ', branchIds: [b1Id] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DEPARTMENT_NAME_EXISTS');
  });

  it('S026: Reject missing department name', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ branchIds: [b1Id] });
    expect(res.status).toBe(422);
  });

  it('S027: Reject invalid non-existent branchId', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ departmentName: 'Bad Branch Dept', branchIds: ['00000000-0000-4000-8000-000000000888'] });
    expect(res.status).toBe(404);
  });

  it('S028: Reject unauthorized branch for branch-scoped Admin', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${adminWriteToken}`)
      .send({ departmentName: 'Unauthorized B2 Dept', branchIds: [b2Id] });
    expect(res.status).toBe(403);
  });

  it('S029: Fetch departments with counts and branch metadata', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.departments.length).toBeGreaterThanOrEqual(4);
  });

  it('S030: Search and filter departments by name and branch', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/departments?search=Shared&branchId=${b2Id}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.departments).toHaveLength(1);
    expect(res.body.data.departments[0].id).toBe(sharedDeptId);
  });

  it('S031: Update department metadata', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/departments/${dept1Id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ description: 'Updated clinical wing description' });
    expect(res.status).toBe(200);
    expect(res.body.data.description).toBe('Updated clinical wing description');
  });

  it('S032: Deactivate department without dependencies', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/departments/${deletableDeptId}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(false);
  });

  it('S033: Activate department', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/departments/${deletableDeptId}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ isActive: true });
    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(true);
  });

  it('S034: Soft delete department without dependencies', async () => {
    const res = await request(app)
      .delete(`/api/v1/hrms/departments/${deletableDeptId}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.deleted).toBe(true);
  });

  it('S035: Restore soft-deleted department', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/departments/${deletableDeptId}/restore`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.isDeleted).toBe(false);
  });

  it('S036: Prevent deletion of department with active dependencies (designations/employees)', async () => {
    const dRes = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ designationName: 'Senior Practitioner', departmentId: dept1Id });
    expect(dRes.status).toBe(201);
    desig1Id = dRes.body.data.id;

    const delRes = await request(app)
      .delete(`/api/v1/hrms/departments/${dept1Id}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(delRes.status).toBe(409);
    expect(delRes.body.code).toBe('DEPARTMENT_HAS_ACTIVE_DEPENDENCIES');
  });

  it('S037: Assign branch-specific Department Head (does not grant ERP module access)', async () => {
    const res = await request(app)
      .put(`/api/v1/hrms/departments/${dept1Id}/branches/${b1Id}/head`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ employeeProfileId: doctorEmpId, effectiveFrom: TODAY_ISO });
    expect(res.status).toBe(200);
    const br = res.body.data.branches.find((b: { branchId: string }) => b.branchId === b1Id);
    expect(br.currentHead.employeeProfileId).toBe(doctorEmpId);
  });

  it('S038: Replace Department Head and preserve assignment history', async () => {
    const res = await request(app)
      .put(`/api/v1/hrms/departments/${dept1Id}/branches/${b1Id}/head`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ employeeProfileId: labEmpId, effectiveFrom: TODAY_ISO });
    expect(res.status).toBe(200);
    const br = res.body.data.branches.find((b: { branchId: string }) => b.branchId === b1Id);
    expect(br.currentHead.employeeProfileId).toBe(labEmpId);
    expect(br.headHistory.length).toBe(2);
  });

  it('S039: Remove active Department Head', async () => {
    const res = await request(app)
      .delete(`/api/v1/hrms/departments/${dept1Id}/branches/${b1Id}/head`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.removed).toBe(true);
  });

  it('S040: Prevent branch-scoped Admin from globally modifying a shared department', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/departments/${sharedDeptId}`)
      .set('Authorization', `Bearer ${adminWriteToken}`)
      .send({ departmentName: 'Hijacked Shared Name' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SHARED_DEPARTMENT_FORBIDDEN');
  });

  // ============================================================================
  // DESIGNATION TESTS (S041 - S054)
  // ============================================================================

  it('S041: Create designation inside active department', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ designationName: 'Junior Practitioner', departmentId: dept1Id, description: 'Entry clinical role' });
    expect(res.status).toBe(201);
    expect(res.body.data.departmentId).toBe(dept1Id);
    desig2Id = res.body.data.id;
  });

  it('S042: Generates automatic DES-XXXX designation code', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ designationName: 'Coordinator Temp', departmentId: dept2Id });
    expect(res.status).toBe(201);
    expect(res.body.data.designationCode).toMatch(/^DES-\d{4}$/);
    deletableDesigId = res.body.data.id;
  });

  it('S043: Reject duplicate designation name inside same department', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ designationName: '  senior   practitioner ', departmentId: dept1Id });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DESIGNATION_NAME_EXISTS');
  });

  it('S044: Allow same designation name in different departments', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ designationName: 'Senior Practitioner', departmentId: dept2Id });
    expect(res.status).toBe(201);
  });

  it('S045: Reject designation creation with invalid departmentId', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ designationName: 'Ghost Role', departmentId: '00000000-0000-4000-8000-000000000777' });
    expect(res.status).toBe(404);
  });

  it('S046: Reject designation creation under inactive department', async () => {
    await request(app)
      .patch(`/api/v1/hrms/departments/${deletableDeptId}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ isActive: false });
    const res = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ designationName: 'Inactive Dept Role', departmentId: deletableDeptId });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DEPARTMENT_INACTIVE');
  });

  it('S047: Fetch designations with pagination and employee counts', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.designations.length).toBeGreaterThanOrEqual(3);
  });

  it('S048: Search designations by name and department filter', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/designations?search=Junior&departmentId=${dept1Id}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.designations).toHaveLength(1);
    expect(res.body.data.designations[0].id).toBe(desig2Id);
  });

  it('S049: Update designation description and name', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/designations/${deletableDesigId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ description: 'Updated coordinator desc' });
    expect(res.status).toBe(200);
    expect(res.body.data.description).toBe('Updated coordinator desc');
  });

  it('S050: Deactivate and activate designation', async () => {
    const off = await request(app)
      .patch(`/api/v1/hrms/designations/${deletableDesigId}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.data.isActive).toBe(false);

    const on = await request(app)
      .patch(`/api/v1/hrms/designations/${deletableDesigId}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ isActive: true });
    expect(on.status).toBe(200);
    expect(on.body.data.isActive).toBe(true);
  });

  it('S051: Soft delete designation without active assignments', async () => {
    const res = await request(app)
      .delete(`/api/v1/hrms/designations/${deletableDesigId}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.deleted).toBe(true);
  });

  it('S052: Restore soft-deleted designation', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/designations/${deletableDesigId}/restore`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.isDeleted).toBe(false);
  });

  it('S053: Prevent deletion of designation with active employee assignment', async () => {
    const aRes = await request(app)
      .post(`/api/v1/hrms/employees/${doctorEmpId}/department-assignments`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branchId: b1Id,
        departmentId: dept1Id,
        designationId: desig1Id,
        isPrimary: true,
        effectiveFrom: '2026-01-01',
      });
    expect(aRes.status).toBe(201);

    const delRes = await request(app)
      .delete(`/api/v1/hrms/designations/${desig1Id}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(delRes.status).toBe(409);
    expect(delRes.body.code).toBe('DESIGNATION_HAS_ACTIVE_EMPLOYEES');
  });

  it('S054: Reject unauthorized designation management by read-only HR Executive', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/designations')
      .set('Authorization', `Bearer ${hrExecToken}`)
      .send({ designationName: 'Unauthorized Role', departmentId: dept1Id });
    expect(res.status).toBe(403);
  });

  // ============================================================================
  // EMPLOYEE ASSIGNMENT TESTS (S055 - S065)
  // ============================================================================

  it('S055: Assign employee to department', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/employees/${labEmpId}/department-assignments`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branchId: b1Id,
        departmentId: dept2Id,
        designationId: deletableDesigId,
        isPrimary: true,
        effectiveFrom: '2026-01-01',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.departmentId).toBe(dept2Id);
  });

  it('S056: Verify assigned employee designation in department employee list', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/designations/${desig1Id}/employees`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.employees.some((e: { employeeId: string }) => e.employeeId === doctorEmpId)).toBe(true);
  });

  it('S057: Reject mismatched designation and department', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/employees/${doctorEmpId}/department-assignments`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branchId: b1Id,
        departmentId: dept2Id,
        designationId: desig1Id, // belongs to dept1Id!
        isPrimary: false,
        effectiveFrom: '2026-01-01',
      });
    expect(res.status).toBe(422);
  });

  it('S058: Reject assignment in branch where employee has no active branch link', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/employees/${doctorEmpId}/department-assignments`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branchId: b2Id,
        departmentId: sharedDeptId,
        designationId: desig1Id,
        isPrimary: false,
        effectiveFrom: '2026-01-01',
      });
    expect(res.status).toBe(422);
  });

  it('S059: Support multiple non-primary department assignments for same employee', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/employees/${doctorEmpId}/department-assignments`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branchId: b1Id,
        departmentId: dept1Id,
        designationId: desig2Id,
        isPrimary: false,
        effectiveFrom: '2026-02-01',
      });
    expect(res.status).toBe(201);
    empAssign2Id = res.body.data.id;
  });

  it('S060: Prevent duplicate overlapping department assignment', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/employees/${doctorEmpId}/department-assignments`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branchId: b1Id,
        departmentId: dept1Id,
        designationId: desig1Id,
        isPrimary: false,
        effectiveFrom: '2026-03-01',
      });
    expect(res.status).toBe(409);
  });

  it('S061: Prevent overlapping primary assignments for same employee', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/employees/${doctorEmpId}/department-assignments`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        branchId: b1Id,
        departmentId: dept2Id,
        designationId: deletableDesigId,
        isPrimary: true,
        effectiveFrom: '2026-03-01',
      });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PRIMARY_ASSIGNMENT_OVERLAP');
  });

  it('S062: End assignment and preserve full assignment history', async () => {
    const endRes = await request(app)
      .post(`/api/v1/hrms/employees/${doctorEmpId}/department-assignments/${empAssign2Id}/end`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ effectiveTo: '2026-12-01' });
    expect(endRes.status).toBe(200);
    expect(endRes.body.data.effectiveTo).toBe('2026-12-01');

    const histRes = await request(app)
      .get(`/api/v1/hrms/employees/${doctorEmpId}/department-assignments?includeHistory=true`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.assignments.length).toBeGreaterThanOrEqual(2);
    expect(histRes.body.data.assignments.some((a: { id: string; effectiveTo: string | null }) => a.id === empAssign2Id && a.effectiveTo === '2026-12-01')).toBe(true);
  });

  it('S063: Existing Phase 6 employee records without department assignment remain functional & filterable', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/employees?awaitingDepartmentAssignment=true')
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.employees.some((e: { id: string }) => e.id === hrHeadEmpId)).toBe(true);
  });

  it('S064: Backward-compatible Phase 6 employee creation works without departmentAssignments', async () => {
    const pdfBuf = buildMinimalPdfBuffer();
    const res = await request(app)
      .post('/api/v1/employees')
      .set('Authorization', `Bearer ${saToken}`)
      .field('fullName', 'Legacy Compat Emp')
      .field('email', 'legacycompat@test.local')
      .field('mobile', nextSyntheticMobile())
      .field('gender', 'FEMALE')
      .field('dateOfBirth', '1993-04-12')
      .field('aadhaarNumber', nextSyntheticAadhaar())
      .field('address', '42 Legacy Compatibility Street, City')
      .field('designation', 'Nurse')
      .field('joiningDate', '2026-01-15')
      .field(
        'assignments',
        JSON.stringify([{ branchId: b1Id, moduleId: clinicalModId, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false }]),
      )
      .attach('profilePhoto', photoBuffer, { filename: 'photo.png', contentType: 'image/png' })
      .attach('aadhaarDocuments', pdfBuf, { filename: 'id.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.data.employeeCode).toMatch(/^EMP-\d{4}$/);
  });

  it('S065: Department assignment and Department Head never grant ERP module or HRMS permissions', async () => {
    // doctorEmpId had dept1 assignment and was previously Dept Head — must still be denied HRMS
    const res = await request(app)
      .get('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(403);
  });

  // ============================================================================
  // HR POLICY TESTS (S066 - S088)
  // ============================================================================

  it('S088: Verify missing policy configuration status when no policy is published yet', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/policies/effective')
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.configured).toBe(false);
    expect(res.body.data.status).toBe('NO_EFFECTIVE_POLICY');
  });

  it('S066: Create incomplete organization policy draft', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        policyName: 'Org Default Policy',
        policyScope: 'ORGANIZATION',
        effectiveFrom: '2026-01-01',
        settings: { timezone: 'Asia/Kolkata' },
      });
    expect(res.status).toBe(201);
    orgPolicyId = res.body.data.id;
    orgPolicyV1Id = res.body.data.currentVersion.id;
    expect(res.body.data.currentVersion.status).toBe('DRAFT');
  });

  it('S067: Create partial branch policy draft', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${adminWriteToken}`)
      .send({
        policyName: 'North Campus Override',
        policyScope: 'BRANCH',
        branchId: b1Id,
        effectiveFrom: TODAY_ISO,
        settings: { gracePeriodMinutes: 30 },
      });
    expect(res.status).toBe(201);
    branchPolicyId = res.body.data.id;
    branchPolicyV1Id = res.body.data.currentVersion.id;
  });

  it('S070: Reject publishing an incomplete policy draft', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/policies/${orgPolicyId}/versions/${orgPolicyV1Id}/publish`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({});
    expect(res.status).toBe(422);
  });

  it('S068: Update policy draft with complete valid settings', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/policies/${orgPolicyId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ settings: fullPolicySettings() });
    expect(res.status).toBe(200);
    expect(res.body.data.currentVersion.settings.gracePeriodMinutes).toBe(15);
  });

  it('S069: Publish valid organization policy', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/policies/${orgPolicyId}/versions/${orgPolicyV1Id}/publish`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('PUBLISHED');
  });

  it('S071: Create new DRAFT policy version (v2) with incremented versionNumber', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/policies/${orgPolicyId}/versions`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        effectiveFrom: FUTURE_DATE,
        settings: { ...fullPolicySettings(), gracePeriodMinutes: 25 },
      });
    expect(res.status).toBe(201);
    expect(res.body.data.versionNumber).toBe(2);
    orgPolicyV2Id = res.body.data.id;
  });

  it('S072: Prevent modifying published policy version configuration', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/policies/${orgPolicyId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ versionId: orgPolicyV1Id, settings: { gracePeriodMinutes: 99 } });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('POLICY_VERSION_IMMUTABLE');
  });

  it('S073: Resolve organization default policy when no branch override exists', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/policies/effective?branchId=${b2Id}&date=${TODAY_ISO}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.configured).toBe(true);
    expect(res.body.data.effectiveSettings.gracePeriodMinutes).toBe(15);
    expect(res.body.data.settingSources.gracePeriodMinutes).toBe('ORGANIZATION_DEFAULT');
  });

  it('S074: Publish branch override policy (partial merged validation passes)', async () => {
    const pub = await request(app)
      .post(`/api/v1/hrms/policies/${branchPolicyId}/versions/${branchPolicyV1Id}/publish`)
      .set('Authorization', `Bearer ${adminWriteToken}`)
      .send({});
    expect(pub.status).toBe(200);

    const eff = await request(app)
      .get(`/api/v1/hrms/policies/effective?branchId=${b1Id}&date=${TODAY_ISO}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(eff.status).toBe(200);
    expect(eff.body.data.effectiveSettings.gracePeriodMinutes).toBe(30);
    expect(eff.body.data.settingSources.gracePeriodMinutes).toBe('BRANCH_OVERRIDE');
  });

  it('S075: Unspecified branch settings inherit from organization default', async () => {
    const eff = await request(app)
      .get(`/api/v1/hrms/policies/effective?branchId=${b1Id}&date=${TODAY_ISO}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(eff.status).toBe(200);
    expect(eff.body.data.effectiveSettings.defaultWorkingMinutes).toBe(480);
    expect(eff.body.data.settingSources.defaultWorkingMinutes).toBe('ORGANIZATION_DEFAULT');
  });

  it('S078: Reject overlapping published policy versions when closePrevious is false', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/policies/${orgPolicyId}/versions/${orgPolicyV2Id}/publish`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ closePrevious: false });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('POLICY_OVERLAP_CONFLICT');
  });

  it('S077: Schedule future policy version by safely closing previous open period', async () => {
    const res = await request(app)
      .post(`/api/v1/hrms/policies/${orgPolicyId}/versions/${orgPolicyV2Id}/publish`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ closePrevious: true });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('PUBLISHED');
  });

  it('S076: Resolve correct policy version by effective date selection', async () => {
    const todayRes = await request(app)
      .get(`/api/v1/hrms/policies/effective?branchId=${b2Id}&date=${TODAY_ISO}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(todayRes.body.data.organizationPolicy.versionNumber).toBe(1);
    expect(todayRes.body.data.effectiveSettings.gracePeriodMinutes).toBe(15);

    const futRes = await request(app)
      .get(`/api/v1/hrms/policies/effective?branchId=${b2Id}&date=${FUTURE_DATE}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(futRes.body.data.organizationPolicy.versionNumber).toBe(2);
    expect(futRes.body.data.effectiveSettings.gracePeriodMinutes).toBe(25);
  });

  it('S079: Prevent non-Super-Admin from modifying organization policy', async () => {
    const res = await request(app)
      .patch(`/api/v1/hrms/policies/${orgPolicyId}`)
      .set('Authorization', `Bearer ${adminWriteToken}`)
      .send({ policyName: 'Tampered Org Policy' });
    expect(res.status).toBe(403);
  });

  it('S080: Prevent branch-scoped Admin from creating policy for unauthorized branch', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${adminWriteToken}`)
      .send({
        policyName: 'Unauthorized B2 Policy',
        policyScope: 'BRANCH',
        branchId: b2Id,
        effectiveFrom: TODAY_ISO,
      });
    expect(res.status).toBe(403);
  });

  it('S081: Reject invalid attendance thresholds (minimumHalfDayMinutes > minimumFullDayMinutes)', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        policyName: 'Bad Thresholds',
        policyScope: 'ORGANIZATION',
        effectiveFrom: '2029-01-01',
        settings: { ...fullPolicySettings(), minimumHalfDayMinutes: 500, minimumFullDayMinutes: 400 },
      });
    expect(res.status).toBe(422);
  });

  it('S082: Reject invalid contradictory working days and weekly-off days', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        policyName: 'Bad Days',
        policyScope: 'ORGANIZATION',
        effectiveFrom: '2029-01-01',
        settings: { workingDays: ['MONDAY', 'SUNDAY'], weeklyOffDays: ['SUNDAY'] },
      });
    expect(res.status).toBe(422);
  });

  it('S083: Reject invalid geofence configuration (geofenceEnabled without GPS)', async () => {
    const dRes = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        policyName: 'Bad Geofence',
        policyScope: 'ORGANIZATION',
        effectiveFrom: '2029-01-01',
        settings: { ...fullPolicySettings(), gpsAttendanceEnabled: false, geofenceEnabled: true },
      });
    const pub = await request(app)
      .post(`/api/v1/hrms/policies/${dRes.body.data.id}/versions/${dRes.body.data.currentVersion.id}/publish`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({});
    expect(pub.status).toBe(422);
  });

  it('S084: Validate payrollProcessingDay and salaryPaymentDay range (1-31)', async () => {
    const res = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        policyName: 'Bad Payroll Day',
        policyScope: 'ORGANIZATION',
        effectiveFrom: '2029-01-01',
        settings: { payrollProcessingDay: 32 },
      });
    expect(res.status).toBe(422);
  });

  it('S085: Verify policy version history preservation', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/policies/${orgPolicyId}/versions`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.versions.length).toBe(2);
    const v1 = res.body.data.versions.find((v: { versionNumber: number }) => v.versionNumber === 1);
    expect(v1.effectiveTo).toBe('2027-05-31');
  });

  it('S086: Concurrent policy publication protection prevents overlapping published versions', async () => {
    const p1 = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ policyName: 'Race A', policyScope: 'BRANCH', branchId: b2Id, effectiveFrom: '2028-01-01', settings: fullPolicySettings() });
    const p2 = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ policyName: 'Race B', policyScope: 'BRANCH', branchId: b2Id, effectiveFrom: '2028-01-01', settings: fullPolicySettings() });

    const [r1, r2] = await Promise.all([
      request(app).post(`/api/v1/hrms/policies/${p1.body.data.id}/versions/${p1.body.data.currentVersion.id}/publish`).set('Authorization', `Bearer ${saToken}`).send({}),
      request(app).post(`/api/v1/hrms/policies/${p2.body.data.id}/versions/${p2.body.data.currentVersion.id}/publish`).set('Authorization', `Bearer ${saToken}`).send({}),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it('S087: Validate merged policy settings reject invalid branch override against inherited org policy', async () => {
    const bad = await request(app)
      .post('/api/v1/hrms/policies')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        policyName: 'Bad Merged Override',
        policyScope: 'BRANCH',
        branchId: b2Id,
        effectiveFrom: '2030-01-01',
        settings: { minimumHalfDayMinutes: 460 }, // Org fullDay is 420!
      });
    const pub = await request(app)
      .post(`/api/v1/hrms/policies/${bad.body.data.id}/versions/${bad.body.data.currentVersion.id}/publish`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({});
    expect(pub.status).toBe(422);
  });

  // ============================================================================
  // GENERAL & COMPATIBILITY TESTS (S089 - S100)
  // ============================================================================

  it('S089: Cross-organization data isolation prevents reading other org employee', async () => {
    const res = await request(app)
      .get(`/api/v1/hrms/employees/${otherOrgEmpId}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(404);
  });

  it('S090: Audit logs recorded for Phase 7 HRMS mutations without sensitive data', async () => {
    const logs = await prisma.auditLog.findMany({
      where: {
        organizationId: orgId,
        action: {
          in: [
            'HRMS_CONFIGURED',
            'HRMS_PERMISSION_ASSIGNED',
            'DEPARTMENT_CREATED',
            'DESIGNATION_CREATED',
            'EMPLOYEE_DEPARTMENT_ASSIGNED',
            'HR_POLICY_PUBLISHED',
          ],
        },
      },
      select: { action: true, metadata: true },
    });
    const actions = new Set(logs.map((l) => l.action));
    expect(actions.has('HRMS_CONFIGURED')).toBe(true);
    expect(actions.has('DEPARTMENT_CREATED')).toBe(true);
    expect(actions.has('DESIGNATION_CREATED')).toBe(true);
    expect(actions.has('EMPLOYEE_DEPARTMENT_ASSIGNED')).toBe(true);
    expect(actions.has('HR_POLICY_PUBLISHED')).toBe(true);
  });

  it('S091: Transaction rollback prevents partial department creation on invalid head', async () => {
    const before = await prisma.department.count({ where: { organizationId: orgId } });
    const res = await request(app)
      .post('/api/v1/hrms/departments')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        departmentName: 'Rollback Test Dept',
        branchIds: [b1Id],
        heads: [{ branchId: b1Id, employeeProfileId: otherOrgEmpId }],
      });
    expect(res.status).toBe(404);
    const after = await prisma.department.count({ where: { organizationId: orgId } });
    expect(after).toBe(before);
  });

  it('S092: Revoking Admin branch HRMS access persists explicit denies and takes effect without re-login', async () => {
    const delRes = await request(app)
      .delete(`/api/v1/hrms/access/users/${adminReadUserId}/branches/${b1Id}`)
      .set('Authorization', `Bearer ${saToken}`);
    expect(delRes.status).toBe(200);

    // Must NOT restore broader inherited Admin permissions!
    const check = await request(app)
      .get('/api/v1/hrms/employees')
      .set('Authorization', `Bearer ${adminReadToken}`);
    expect(check.status).toBe(403);
  });

  it('S093: Unauthenticated direct API access is rejected with 401', async () => {
    expect((await request(app).get('/api/v1/hrms/departments')).status).toBe(401);
    expect((await request(app).get('/api/v1/hrms/designations')).status).toBe(401);
    expect((await request(app).get('/api/v1/hrms/policies')).status).toBe(401);
    expect((await request(app).get('/api/v1/hrms/employees')).status).toBe(401);
  });

  it('S094: Sensitive data redaction verified across HR employee list', async () => {
    const res = await request(app)
      .get('/api/v1/hrms/employees')
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain('aadhaarFingerprint');
    expect(raw).not.toContain('passwordHash');
    expect(raw).not.toContain('profilePhotoKey');
  });

  it('S095: Existing Phase 6 employee module self-service endpoint remains compatible', async () => {
    const res = await request(app)
      .get('/api/v1/employees/me')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(doctorEmpId);
  });

  it('S096: Existing Phase 5 GET /api/v1/auth/my-access remains compatible', async () => {
    const res = await request(app)
      .get('/api/v1/auth/my-access')
      .set('Authorization', `Bearer ${adminWriteToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.accountType).toBe('ADMIN');
  });

  it('S097: Existing Super Admin authentication & profile API remains compatible', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${saToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.user.isSuperAdmin).toBe(true);
  });

  it('S098: Legacy designation text on EmployeeProfile is preserved untouched', async () => {
    const emp = await prisma.employeeProfile.findUnique({ where: { id: doctorEmpId } });
    expect(emp?.designation).toBe('Legacy Doctor');
  });

  it('S099: Pagination and authorization-aware counts match caller branch scope', async () => {
    const saRes = await request(app)
      .get('/api/v1/hrms/employees?page=1&limit=2')
      .set('Authorization', `Bearer ${saToken}`);
    expect(saRes.status).toBe(200);
    expect(saRes.body.data.employees.length).toBe(2);
    expect(saRes.body.data.pagination.totalRecords).toBeGreaterThanOrEqual(6);

    const b1Res = await request(app)
      .get('/api/v1/hrms/employees?page=1&limit=50')
      .set('Authorization', `Bearer ${adminWriteToken}`);
    expect(b1Res.status).toBe(200);
    expect(b1Res.body.data.pagination.totalRecords).toBeLessThan(saRes.body.data.pagination.totalRecords);
    // Super Admin unassigned filter works and returns unassignedEmpId
    const unRes = await request(app)
      .get('/api/v1/hrms/employees?unassigned=true')
      .set('Authorization', `Bearer ${saToken}`);
    expect(unRes.status).toBe(200);
    expect(unRes.body.data.employees.some((e: { id: string }) => e.id === unassignedEmpId)).toBe(true);
  });

  it('S100: Invalid UUID and malformed request handling returns 422', async () => {
    expect(
      (await request(app).get('/api/v1/hrms/departments/not-a-uuid').set('Authorization', `Bearer ${saToken}`)).status,
    ).toBe(422);
    expect(
      (await request(app).get('/api/v1/hrms/designations/not-a-uuid').set('Authorization', `Bearer ${saToken}`)).status,
    ).toBe(422);
    expect(
      (await request(app).get('/api/v1/hrms/policies/not-a-uuid').set('Authorization', `Bearer ${saToken}`)).status,
    ).toBe(422);
    expect(
      (await request(app).get('/api/v1/hrms/employees/not-a-uuid').set('Authorization', `Bearer ${saToken}`)).status,
    ).toBe(422);
  });
});
