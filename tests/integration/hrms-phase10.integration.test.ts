import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Transporter } from 'nodemailer';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { setTrustedClockForTesting as SetClockFn } from '../../src/modules/hrms/attendance/clock.js';
import type { emailService as EmailServiceInstance } from '../../src/services/email/email.service.js';
import type { LocalStorageProvider as LocalStorageProviderClass } from '../../src/services/storage/local.storage.js';
import type { storageService as StorageServiceInstance } from '../../src/services/storage/storage.service.js';
import type { computeAadhaarFingerprint as ComputeFpFn } from '../../src/utils/aadhaar.js';
import type { generateAccessToken as GenerateAccessTokenFn } from '../../src/utils/token.js';
import type { leaveLedgerService as LeaveLedgerSvc } from '../../src/modules/hrms/leaves/leave-ledger.service.js';
import type { overtimeService as OvertimeSvc } from '../../src/modules/hrms/overtime/overtime.service.js';
import type { effectiveAttendanceService as EffectiveAttSvc } from '../../src/modules/hrms/phase10/effective-attendance.service.js';
import type { employeeAvailabilityService as EmpAvailSvc } from '../../src/modules/hrms/phase10/availability.service.js';
import type { runWithJobLock as RunWithJobLockFn } from '../../src/modules/hrms/phase10/phase10.helpers.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const DEV_DB_URL = process.env.DATABASE_URL;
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
  process.env.GLOBAL_RATE_LIMIT_MAX = '20000';
  process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY =
    process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY ||
    'b7c2d9e4f1a803659c2d7e4f8a1b5c3d9e2f6a0b4c8d1e5f9a3b7c2d6e0f4a81';
  process.env.AADHAAR_HMAC_SECRET =
    process.env.AADHAAR_HMAC_SECRET ||
    'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
}

const MIN_PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const FAKE_HTML = Buffer.from('<!doctype html><html><script>alert(1)</script></html>');

let seq = 1;
function uniq(prefix: string): string {
  seq += 1;
  return `${prefix}-${seq}-${crypto.randomBytes(2).toString('hex')}`;
}

describe.skipIf(!HAS_SAFE_TEST_DB)(
  'Phase 10 Integration Tests — 160 Scenarios (S001–S160, Isolated PostgreSQL)',
  () => {
    let app: ReturnType<typeof CreateAppFn>;
    let prisma: typeof PrismaClientInstance;
    let disconnectDatabase: typeof DisconnectDatabaseFn;
    let emailService: typeof EmailServiceInstance;
    let storageService: typeof StorageServiceInstance;
    let LocalStorageProvider: typeof LocalStorageProviderClass;
    let generateAccessToken: typeof GenerateAccessTokenFn;
    let computeAadhaarFingerprint: typeof ComputeFpFn;
    let setClock: typeof SetClockFn;
    let leaveLedgerService: typeof LeaveLedgerSvc;
    let overtimeService: typeof OvertimeSvc;
    let effectiveAttendanceService: typeof EffectiveAttSvc;
    let employeeAvailabilityService: typeof EmpAvailSvc;
    let runWithJobLock: typeof RunWithJobLockFn;

    let tempUploadDir = '';
    const sentEmails: Array<{ to: string; subject: string }> = [];

    let orgId = '';
    let org2Id = '';
    let saUserId = '';
    let saToken = '';
    let org2SaToken = '';
    let branchAId = '';
    let branchBId = '';
    let branchACode = '';
    let hrmsModuleId = '';
    let deptId = '';
    let dept2Id = '';
    let desigId = '';

    let adminAUserId = '';
    let adminAToken = '';
    let hrUserId = '';
    let hrToken = '';
    let hrLimitedUserId = '';
    let hrLimitedToken = '';
    let _mgrUserId = '';
    let mgrEmpId = '';
    let mgrToken = '';
    let deptHeadUserId = '';
    let deptHeadEmpId = '';
    let _deptHeadToken = '';
    let emp1UserId = '';
    let emp1Id = '';
    let emp1Token = '';
    let emp2UserId = '';
    let emp2Id = '';
    let emp2Token = '';
    let _probEmpUserId = '';
    let probEmpId = '';
    let probEmpToken = '';
    let shiftId = '';
    let shiftVerId = '';
    let nightShiftId = '';
    let nightShiftVerId = '';
    let breakTypePaidId = '';
    let breakTypeUnpaidId = '';

    // Shared mutable test state for sequential business flows
    let regWorkflowId = '';
    let leaveWorkflowId = '';
    let defaultLeaveTypeId = '';
    let unpaidLeaveTypeId = '';
    let partialLeaveTypeId = '';
    let defaultLeavePolicyId = '';
    let defaultLeavePolicyVerId = '';
    let encashLeaveTypeId = '';
    let defaultOtPolicyId = '';
    let defaultOtPolicyVerId = '';
    let holidayCalendarId = '';
    let orgHolidayId = '';
    let branchHolidayId = '';
    let optHoliday1Id = '';
    let optHoliday2Id = '';

    const FIXED_NOW = new Date('2026-12-29T06:30:00.000Z'); // 2026-12-29 12:00 IST

    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    async function makeSessionToken(userId: string, _organizationId: string, _isSuperAdmin = false): Promise<string> {
      const sess = await prisma.authSession.create({
        data: { userId, expiresAt: new Date(Date.now() + 86400_000) },
      });
      return generateAccessToken({ userId, sessionId: sess.id }).token;
    }

    async function makeEmployee(opts: {
      orgId: string;
      branchId: string;
      departmentId: string;
      designationId: string;
      joiningDate: string;
      employmentType?: 'FULL_TIME' | 'PROBATION' | 'CONTRACT' | 'PART_TIME';
      reportingManagerId?: string | null;
      fullName: string;
    }) {
      const code = uniq('EMP');
      const user = await prisma.user.create({
        data: {
          organizationId: opts.orgId,
          fullName: opts.fullName,
          email: `${code.toLowerCase()}@test.local`,
          mobile: `+919${String(Math.floor(100000000 + Math.random() * 899999999))}`,
          passwordHash: 'test-hash-not-used',
          isActive: true,
          mustChangePassword: false,
        },
      });
      const fp = computeAadhaarFingerprint(`${String(Math.floor(100000 + Math.random() * 899999))}${String(Math.floor(100000 + Math.random() * 899999))}`);
      const emp = await prisma.employeeProfile.create({
        data: {
          userId: user.id,
          organizationId: opts.orgId,
          employeeCode: code,
          gender: 'MALE',
          dateOfBirth: new Date('1990-01-01T00:00:00.000Z'),
          address: 'Test Address',
          designation: 'Staff',
          joiningDate: new Date(`${opts.joiningDate}T00:00:00.000Z`),
          employmentType: opts.employmentType ?? 'FULL_TIME',
          reportingManagerId: opts.reportingManagerId ?? null,
          aadhaarLastFour: '1234',
          aadhaarFingerprint: fp,
          profilePhotoKey: `test/photo/${crypto.randomUUID()}.webp`,
          createdBy: saUserId,
        },
      });
      await prisma.employeeDepartmentAssignment.create({
        data: {
          organizationId: opts.orgId,
          employeeProfileId: emp.id,
          branchId: opts.branchId,
          departmentId: opts.departmentId,
          designationId: opts.designationId,
          isPrimary: true,
          effectiveFrom: new Date(`${opts.joiningDate}T00:00:00.000Z`),
          assignedBy: saUserId,
        },
      });
      const token = await makeSessionToken(user.id, opts.orgId, false);
      return { user, emp, token };
    }

    async function createAttDayWithSession(opts: {
      empId: string;
      branchId: string;
      dutyDate: string;
      checkInIso: string;
      checkOutIso?: string | null;
      userId: string;
      requiredSeconds?: number;
      extraSeconds?: number;
      hasMissedPunch?: boolean;
      dutyType?: 'REGULAR' | 'WEEKLY_OFF';
      withBreak?: { startedAt: string; endedAt: string; isPaid: boolean };
    }) {
      const dutyD = new Date(`${opts.dutyDate}T00:00:00.000Z`);
      const ci = new Date(opts.checkInIso);
      const co = opts.checkOutIso ? new Date(opts.checkOutIso) : null;
      const gross = co ? Math.max(0, Math.floor((co.getTime() - ci.getTime()) / 1000)) : 0;
      const unpaidBreak =
        opts.withBreak && !opts.withBreak.isPaid
          ? Math.floor((new Date(opts.withBreak.endedAt).getTime() - new Date(opts.withBreak.startedAt).getTime()) / 1000)
          : 0;
      const paidBreak =
        opts.withBreak && opts.withBreak.isPaid
          ? Math.floor((new Date(opts.withBreak.endedAt).getTime() - new Date(opts.withBreak.startedAt).getTime()) / 1000)
          : 0;
      const net = Math.max(0, gross - unpaidBreak);
      const reqSec = opts.requiredSeconds ?? 28800;
      const extraSec = opts.extraSeconds ?? Math.max(0, net - reqSec);

      const day = await prisma.attendanceDay.upsert({
        where: { employeeProfileId_dutyDate: { employeeProfileId: opts.empId, dutyDate: dutyD } },
        create: {
          organizationId: orgId,
          employeeProfileId: opts.empId,
          branchId: opts.branchId,
          dutyDate: dutyD,
          timezone: 'Asia/Kolkata',
          scheduledSeconds: reqSec,
          requiredWorkingSeconds: reqSec,
          grossWorkingSeconds: gross,
          totalBreakSeconds: paidBreak + unpaidBreak,
          paidBreakSeconds: paidBreak,
          unpaidBreakSeconds: unpaidBreak,
          netWorkingSeconds: net,
          extraWorkingSeconds: extraSec,
          hasMissedPunch: Boolean(opts.hasMissedPunch),
          attendanceStatus: opts.hasMissedPunch ? 'INCOMPLETE' : net >= 25200 ? 'PRESENT' : 'HALF_DAY',
          operationalState: opts.hasMissedPunch ? 'MISSED_CHECKOUT' : 'FINALIZED',
          finalizedAt: opts.hasMissedPunch ? null : new Date('2026-12-28T20:00:00.000Z'),
        },
        update: {
          grossWorkingSeconds: gross,
          netWorkingSeconds: net,
          extraWorkingSeconds: extraSec,
          hasMissedPunch: Boolean(opts.hasMissedPunch),
          finalizedAt: opts.hasMissedPunch ? null : new Date('2026-12-28T20:00:00.000Z'),
        },
      });
      const session = await prisma.attendanceSession.create({
        data: {
          attendanceDayId: day.id,
          organizationId: orgId,
          employeeProfileId: opts.empId,
          branchId: opts.branchId,
          checkInAt: ci,
          checkOutAt: co,
          status: opts.hasMissedPunch ? 'MISSED_CHECKOUT' : 'FINALIZED',
          checkInSource: 'WEB',
          checkOutSource: co ? 'WEB' : null,
          grossSeconds: gross,
          paidBreakSeconds: paidBreak,
          unpaidBreakSeconds: unpaidBreak,
          netWorkingSeconds: net,
        },
      });
      const punch = await prisma.attendancePunch.create({
        data: {
          organizationId: orgId,
          attendanceSessionId: session.id,
          employeeProfileId: opts.empId,
          punchType: 'CHECK_IN',
          occurredAt: ci,
          source: 'WEB',
          recordedBy: opts.userId,
        },
      });
      if (opts.withBreak) {
        await prisma.attendanceBreak.create({
          data: {
            organizationId: orgId,
            employeeProfileId: opts.empId,
            attendanceSessionId: session.id,
            breakTypeId: opts.withBreak.isPaid ? breakTypePaidId : breakTypeUnpaidId,
            startedAt: new Date(opts.withBreak.startedAt),
            endedAt: new Date(opts.withBreak.endedAt),
            durationSeconds: paidBreak + unpaidBreak,
            isPaid: opts.withBreak.isPaid,
          },
        });
      }
      return { day, session, punch };
    }

    async function ensurePublishedWorkflow(requestType: string, steps: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) {
      const created = await request(app)
        .post('/api/v1/hrms/approval-workflows')
        .set(auth(saToken))
        .send({
          requestType,
          workflowName: `${requestType} WF ${uniq('W')}`,
          isDefault: true,
          effectiveFrom: '2026-01-01',
          minimumApprovalLevels: steps.length,
          steps,
          ...extra,
        });
      expect(created.status).toBe(201);
      const wfId = created.body.data.id as string;
      const verId = created.body.data.versions[0].id as string;
      const pub = await request(app)
        .post(`/api/v1/hrms/approval-workflows/${wfId}/versions/${verId}/publish`)
        .set(auth(saToken));
      expect(pub.status).toBe(200);
      return { wfId, verId };
    }

    beforeAll(async () => {
      const appMod = await import('../../src/app.js');
      const dbMod = await import('../../src/config/database.js');
      const emailMod = await import('../../src/services/email/email.service.js');
      const storageMod = await import('../../src/services/storage/storage.service.js');
      const localMod = await import('../../src/services/storage/local.storage.js');
      const tokenMod = await import('../../src/utils/token.js');
      const aadhaarMod = await import('../../src/utils/aadhaar.js');
      const clockMod = await import('../../src/modules/hrms/attendance/clock.js');
      const ledgerMod = await import('../../src/modules/hrms/leaves/leave-ledger.service.js');
      const otMod = await import('../../src/modules/hrms/overtime/overtime.service.js');
      const effMod = await import('../../src/modules/hrms/phase10/effective-attendance.service.js');
      const availMod = await import('../../src/modules/hrms/phase10/availability.service.js');
      const helperMod = await import('../../src/modules/hrms/phase10/phase10.helpers.js');

      app = appMod.createApp();
      prisma = dbMod.prisma;
      disconnectDatabase = dbMod.disconnectDatabase;
      emailService = emailMod.emailService;
      storageService = storageMod.storageService;
      LocalStorageProvider = localMod.LocalStorageProvider;
      generateAccessToken = tokenMod.generateAccessToken;
      computeAadhaarFingerprint = aadhaarMod.computeAadhaarFingerprint;
      setClock = clockMod.setTrustedClockForTesting;
      leaveLedgerService = ledgerMod.leaveLedgerService;
      overtimeService = otMod.overtimeService;
      effectiveAttendanceService = effMod.effectiveAttendanceService;
      employeeAvailabilityService = availMod.employeeAvailabilityService;
      runWithJobLock = helperMod.runWithJobLock;

      tempUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-p10-test-'));
      storageService.setProvider(new LocalStorageProvider({ rootDir: tempUploadDir }));
      emailService.setTransport({
        sendMail: (mail: { to: string; subject: string }) => {
          sentEmails.push({ to: mail.to, subject: mail.subject });
          return Promise.resolve({ accepted: [mail.to], messageId: `mock-${crypto.randomUUID()}` });
        },
      } as unknown as Transporter);

      setClock({ now: () => FIXED_NOW });

      // Ensure clean Phase 10 test orgs (never touches dev DB)
      const org1 = await prisma.organization.create({
        data: {
          name: `P10 Test Hospital ${uniq('ORG')}`,
          email: `p10-${uniq('org')}@test.local`,
          phone: '+919999990001',
          address: 'Test Rd',
          city: 'Ranchi',
          state: 'Jharkhand',
          country: 'India',
          postalCode: '834001',
          timezone: 'Asia/Kolkata',
        },
      });
      orgId = org1.id;

      const org2 = await prisma.organization.create({
        data: {
          name: `P10 Other Hospital ${uniq('ORG2')}`,
          email: `p10-${uniq('org2')}@test.local`,
          phone: '+919999990002',
          address: 'Other Rd',
          city: 'Delhi',
          state: 'Delhi',
          country: 'India',
          postalCode: '110001',
          timezone: 'Asia/Kolkata',
        },
      });
      org2Id = org2.id;

      // Reuse existing Super Admin in isolated test DB if present (users_single_super_admin_idx enforces 1 global SA)
      let sa = await prisma.user.findFirst({ where: { isSuperAdmin: true } });
      if (sa) {
        orgId = sa.organizationId;
      } else {
        sa = await prisma.user.create({
          data: {
            organizationId: orgId,
            fullName: 'P10 Super Admin',
            email: `p10-sa-${uniq('u')}@test.local`,
            passwordHash: 'test-hash',
            isSuperAdmin: true,
            isActive: true,
            mustChangePassword: false,
          },
        });
      }
      saUserId = sa.id;
      saToken = await makeSessionToken(sa.id, orgId, true);

      // For Org2 cross-organization isolation test, create a non-SA user with full org2 HRMS permissions
      const org2User = await prisma.user.create({
        data: {
          organizationId: org2Id,
          fullName: 'Org2 HR Manager',
          email: `p10-o2hr-${uniq('u')}@test.local`,
          passwordHash: 'test-hash',
          isSuperAdmin: false,
          isActive: true,
          mustChangePassword: false,
        },
      });
      const org2Branch = await prisma.branch.create({
        data: {
          organizationId: org2Id,
          branchCode: uniq('O2').toUpperCase().slice(0, 12),
          branchName: 'Org2 Branch',
          branchAddress: 'Org2 Addr',
          branchMobile: '+919800000099',
          branchEmail: `o2b-${uniq('b')}@test.local`,
          branchImageKey: `test/br/${crypto.randomUUID()}.webp`,
          branchImageMimeType: 'image/webp',
          branchImageSize: 100,
          createdBy: org2User.id,
        },
      });
      const org2Mod = await prisma.erpModule.create({
        data: { organizationId: org2Id, moduleName: `HRMS ${uniq('M2')}`, createdBy: org2User.id },
      });
      await prisma.hrmsConfiguration.create({
        data: { organizationId: org2Id, erpModuleId: org2Mod.id, configuredBy: org2User.id },
      });
      const org2Emp = await prisma.employeeProfile.create({
        data: {
          userId: org2User.id,
          organizationId: org2Id,
          employeeCode: uniq('O2E'),
          gender: 'MALE',
          dateOfBirth: new Date('1990-01-01T00:00:00.000Z'),
          address: 'Org2',
          designation: 'HR',
          joiningDate: new Date('2025-01-01T00:00:00.000Z'),
          aadhaarLastFour: '9999',
          aadhaarFingerprint: computeAadhaarFingerprint(`${String(Math.floor(100000 + Math.random() * 899999))}${String(Math.floor(100000 + Math.random() * 899999))}`),
          profilePhotoKey: `test/photo/${crypto.randomUUID()}.webp`,
          createdBy: org2User.id,
        },
      });
      await prisma.employeeModuleAssignment.create({
        data: { organizationId: org2Id, employeeProfileId: org2Emp.id, branchId: org2Branch.id, moduleId: org2Mod.id, assignmentRole: 'HEAD', canRead: true, canWrite: true, assignedBy: org2User.id },
      });
      for (const cap of ['HR_LEAVE_TYPE_MANAGEMENT', 'HR_ATTENDANCE_REGULARIZATION'] as const) {
        await prisma.hrmsPermissionGrant.create({
          data: { organizationId: org2Id, userId: org2User.id, branchId: org2Branch.id, capability: cap, canRead: true, canWrite: true, grantedBy: org2User.id },
        });
      }
      org2SaToken = await makeSessionToken(org2User.id, org2Id, false);

      branchACode = uniq('BRA').toUpperCase().slice(0, 12);
      const branchA = await prisma.branch.create({
        data: {
          organizationId: orgId,
          branchCode: branchACode,
          branchName: `Branch A ${branchACode}`,
          branchAddress: 'Addr A',
          branchMobile: '+919800000001',
          branchEmail: `ba-${uniq('b')}@test.local`,
          branchImageKey: `test/br/${crypto.randomUUID()}.webp`,
          branchImageMimeType: 'image/webp',
          branchImageSize: 100,
          createdBy: saUserId,
        },
      });
      branchAId = branchA.id;

      const branchBCode = uniq('BRB').toUpperCase().slice(0, 12);
      const branchB = await prisma.branch.create({
        data: {
          organizationId: orgId,
          branchCode: branchBCode,
          branchName: `Branch B ${branchBCode}`,
          branchAddress: 'Addr B',
          branchMobile: '+919800000002',
          branchEmail: `bb-${uniq('b')}@test.local`,
          branchImageKey: `test/br/${crypto.randomUUID()}.webp`,
          branchImageMimeType: 'image/webp',
          branchImageSize: 100,
          createdBy: saUserId,
        },
      });
      branchBId = branchB.id;

      const existingHrmsCfg = await prisma.hrmsConfiguration.findUnique({ where: { organizationId: orgId } });
      if (existingHrmsCfg) {
        hrmsModuleId = existingHrmsCfg.erpModuleId;
      } else {
        const hrmsMod = await prisma.erpModule.create({
          data: { organizationId: orgId, moduleName: `HRMS ${uniq('M')}`, createdBy: saUserId },
        });
        hrmsModuleId = hrmsMod.id;
        await prisma.hrmsConfiguration.create({
          data: { organizationId: orgId, erpModuleId: hrmsModuleId, configuredBy: saUserId },
        });
      }

      const dept = await prisma.department.create({
        data: {
          organizationId: orgId,
          departmentCode: uniq('DEPT'),
          departmentName: `Cardiology ${uniq('D')}`,
          createdBy: saUserId,
        },
      });
      deptId = dept.id;
      const dept2 = await prisma.department.create({
        data: {
          organizationId: orgId,
          departmentCode: uniq('DEPT'),
          departmentName: `Emergency ${uniq('D')}`,
          createdBy: saUserId,
        },
      });
      dept2Id = dept2.id;
      const deptBranchA = await prisma.departmentBranch.create({
        data: { organizationId: orgId, departmentId: deptId, branchId: branchAId, assignedBy: saUserId },
      });
      const desig = await prisma.designation.create({
        data: {
          organizationId: orgId,
          departmentId: deptId,
          designationCode: uniq('DES'),
          designationName: `Nurse ${uniq('N')}`,
          createdBy: saUserId,
        },
      });
      desigId = desig.id;

      // Branch A Admin (NO explicit approval/sensitive grants by default!)
      const adminUser = await prisma.user.create({
        data: {
          organizationId: orgId,
          fullName: 'Branch A Admin',
          email: `admin-a-${uniq('u')}@test.local`,
          passwordHash: 'test-hash',
          isActive: true,
          mustChangePassword: false,
        },
      });
      adminAUserId = adminUser.id;
      const adminProf = await prisma.adminProfile.create({
        data: {
          userId: adminAUserId,
          organizationId: orgId,
          adminCode: uniq('ADM'),
          secondaryMobile: '+919700000001',
          address: 'Admin Addr',
          aadhaarLastFour: '1111',
          aadhaarFingerprint: computeAadhaarFingerprint(`${String(Math.floor(100000 + Math.random() * 899999))}${String(Math.floor(100000 + Math.random() * 899999))}`),
          aadhaarDocumentKey: `test/adm/${crypto.randomUUID()}.pdf`,
          aadhaarDocumentMimeType: 'application/pdf',
          aadhaarDocumentSize: 100,
          profilePhotoKey: `test/adm/${crypto.randomUUID()}.webp`,
          joiningDate: new Date('2025-01-01T00:00:00.000Z'),
          createdBy: saUserId,
        },
      });
      const aba = await prisma.adminBranchAssignment.create({
        data: { organizationId: orgId, adminProfileId: adminProf.id, branchId: branchAId, assignedBy: saUserId },
      });
      await prisma.adminModulePermission.create({
        data: {
          organizationId: orgId,
          adminBranchAssignmentId: aba.id,
          moduleId: hrmsModuleId,
          canRead: true,
          canWrite: true,
          assignedBy: saUserId,
        },
      });
      adminAToken = await makeSessionToken(adminAUserId, orgId, false);

      // Manager, Dept Head, HR Full, HR Limited, Emp1, Emp2, Probation Emp
      const mgr = await makeEmployee({ orgId, branchId: branchAId, departmentId: deptId, designationId: desigId, joiningDate: '2025-01-01', fullName: 'Manager One' });
      _mgrUserId = mgr.user.id; mgrEmpId = mgr.emp.id; mgrToken = mgr.token;

      const dhead = await makeEmployee({ orgId, branchId: branchAId, departmentId: deptId, designationId: desigId, joiningDate: '2025-01-01', fullName: 'Dept Head' });
      deptHeadUserId = dhead.user.id; deptHeadEmpId = dhead.emp.id; _deptHeadToken = dhead.token;
      await prisma.departmentHeadAssignment.create({
        data: {
          organizationId: orgId,
          departmentBranchId: deptBranchA.id,
          employeeProfileId: deptHeadEmpId,
          effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
          assignedBy: saUserId,
        },
      });

      const hrFull = await makeEmployee({ orgId, branchId: branchAId, departmentId: deptId, designationId: desigId, joiningDate: '2025-01-01', fullName: 'HR Officer' });
      hrUserId = hrFull.user.id; hrToken = hrFull.token;
      await prisma.employeeModuleAssignment.create({
        data: { organizationId: orgId, employeeProfileId: hrFull.emp.id, branchId: branchAId, moduleId: hrmsModuleId, assignmentRole: 'HEAD', canRead: true, canWrite: true, assignedBy: saUserId },
      });
      const hrCaps = [
        'HR_ATTENDANCE_REGULARIZATION', 'HR_ATTENDANCE_CORRECTION_APPROVAL',
        'HR_OVERTIME_MANAGEMENT', 'HR_OVERTIME_APPROVAL', 'HR_OVERTIME_POLICY',
        'HR_LEAVE_TYPE_MANAGEMENT', 'HR_LEAVE_POLICY_MANAGEMENT', 'HR_LEAVE_MANAGEMENT',
        'HR_LEAVE_APPROVAL', 'HR_LEAVE_BALANCE_MANAGEMENT', 'HR_LEAVE_BALANCE_ADJUSTMENT',
        'HR_COMP_OFF_MANAGEMENT', 'HR_COMP_OFF_APPROVAL', 'HR_HOLIDAY_MANAGEMENT',
        'HR_HOLIDAY_APPROVAL', 'HR_PHASE10_REPORT_EXPORT', 'HR_LEAVE_SENSITIVE_DOCUMENTS',
        'HR_LEAVE_ENCASHMENT_APPROVAL',
      ] as const;
      for (const cap of hrCaps) {
        await prisma.hrmsPermissionGrant.create({
          data: { organizationId: orgId, userId: hrUserId, branchId: branchAId, capability: cap, canRead: true, canWrite: true, grantedBy: saUserId },
        });
      }

      const hrLim = await makeEmployee({ orgId, branchId: branchAId, departmentId: deptId, designationId: desigId, joiningDate: '2025-01-01', fullName: 'HR Limited' });
      hrLimitedUserId = hrLim.user.id; hrLimitedToken = hrLim.token;
      await prisma.employeeModuleAssignment.create({
        data: { organizationId: orgId, employeeProfileId: hrLim.emp.id, branchId: branchAId, moduleId: hrmsModuleId, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false, assignedBy: saUserId },
      });
      await prisma.hrmsPermissionGrant.create({
        data: { organizationId: orgId, userId: hrLimitedUserId, branchId: branchAId, capability: 'HR_LEAVE_MANAGEMENT', canRead: true, canWrite: false, grantedBy: saUserId },
      });

      const e1 = await makeEmployee({ orgId, branchId: branchAId, departmentId: deptId, designationId: desigId, joiningDate: '2026-01-01', reportingManagerId: mgrEmpId, fullName: 'Employee One' });
      emp1UserId = e1.user.id; emp1Id = e1.emp.id; emp1Token = e1.token;
      // Also assign emp1 to Branch B for multi-branch tests
      await prisma.employeeModuleAssignment.create({
        data: { organizationId: orgId, employeeProfileId: emp1Id, branchId: branchBId, moduleId: hrmsModuleId, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false, assignedBy: saUserId },
      });

      const e2 = await makeEmployee({ orgId, branchId: branchAId, departmentId: deptId, designationId: desigId, joiningDate: '2026-01-01', reportingManagerId: mgrEmpId, fullName: 'Employee Two' });
      emp2UserId = e2.user.id; emp2Id = e2.emp.id; emp2Token = e2.token;

      const ep = await makeEmployee({ orgId, branchId: branchAId, departmentId: deptId, designationId: desigId, joiningDate: '2026-11-01', employmentType: 'PROBATION', reportingManagerId: mgrEmpId, fullName: 'Probation Emp' });
      _probEmpUserId = ep.user.id; probEmpId = ep.emp.id; probEmpToken = ep.token;

      // Shifts & Break Types
      const sh = await prisma.shift.create({
        data: { organizationId: orgId, shiftCode: uniq('SH'), shiftName: `Day Shift ${uniq('S')}`, shiftType: 'FIXED', createdBy: saUserId },
      });
      shiftId = sh.id;
      const sv = await prisma.shiftVersion.create({
        data: { shiftId, versionNumber: 1, startTime: '09:00', endTime: '17:00', endsNextDay: false, effectiveFrom: new Date('2026-01-01T00:00:00.000Z'), overtimeEligible: true, createdBy: saUserId },
      });
      shiftVerId = sv.id;

      const nsh = await prisma.shift.create({
        data: { organizationId: orgId, shiftCode: uniq('NSH'), shiftName: `Night Shift ${uniq('S')}`, shiftType: 'FIXED', createdBy: saUserId },
      });
      nightShiftId = nsh.id;
      const nsv = await prisma.shiftVersion.create({
        data: { shiftId: nightShiftId, versionNumber: 1, startTime: '22:00', endTime: '06:00', endsNextDay: true, effectiveFrom: new Date('2026-01-01T00:00:00.000Z'), overtimeEligible: true, createdBy: saUserId },
      });
      nightShiftVerId = nsv.id;

      const btPaid = await prisma.breakType.create({
        data: { organizationId: orgId, breakName: `Tea ${uniq('B')}`, defaultDurationMinutes: 15, isPaid: true, createdBy: saUserId },
      });
      breakTypePaidId = btPaid.id;
      const btUnpaid = await prisma.breakType.create({
        data: { organizationId: orgId, breakName: `Lunch ${uniq('B')}`, defaultDurationMinutes: 30, isPaid: false, createdBy: saUserId },
      });
      breakTypeUnpaidId = btUnpaid.id;

      // Org HR Policy with 7-day correction window & Sat/Sun weekly off (reuse if already exists in test DB)
      const existingOrgPolVer = await prisma.hrPolicyVersion.findFirst({
        where: { organizationId: orgId, status: 'PUBLISHED', policy: { policyScope: 'ORGANIZATION' } },
      });
      if (!existingOrgPolVer) {
        const hrPol = await prisma.hrPolicy.create({
          data: { organizationId: orgId, policyScope: 'ORGANIZATION', policyName: 'P10 HR Policy', createdBy: saUserId },
        });
        await prisma.hrPolicyVersion.create({
          data: {
            organizationId: orgId,
            policyId: hrPol.id,
            versionNumber: 1,
            status: 'PUBLISHED',
            effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            timezone: 'Asia/Kolkata',
            weeklyOffDaysConfigured: true,
            weeklyOffDays: ['SATURDAY', 'SUNDAY'],
            attendanceCorrectionWindowDays: 7,
            defaultWorkingMinutes: 480,
            minimumFullDayMinutes: 420,
            minimumHalfDayMinutes: 240,
            gracePeriodMinutes: 10,
            earlyCheckoutToleranceMinutes: 10,
            overtimeEnabled: true,
            overtimeRequiresApproval: true,
            minimumOvertimeMinutes: 30,
            createdBy: saUserId,
            publishedBy: saUserId,
            publishedAt: FIXED_NOW,
          },
        });
      }
    });

    beforeEach(() => {
      setClock({ now: () => FIXED_NOW });
    });

    afterAll(async () => {
      setClock(null);
      await fsp.rm(tempUploadDir, { recursive: true, force: true }).catch(() => undefined);
      await disconnectDatabase();
    });

    // =========================================================================
    // APPROVAL WORKFLOWS (S001–S015)
    // =========================================================================

    it('S001 Create approval workflow', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/approval-workflows')
        .set(auth(saToken))
        .send({
          requestType: 'ATTENDANCE_REGULARIZATION',
          workflowName: 'Single Step Regularization',
          isDefault: true,
          effectiveFrom: '2026-01-01',
          minimumApprovalLevels: 1,
          steps: [{ stepOrder: 1, stepName: 'HR Review', approverType: 'AUTHORIZED_HR' }],
        });
      expect(res.status).toBe(201);
      expect(res.body.data.versions).toHaveLength(1);
      regWorkflowId = res.body.data.id;
    });

    it('S002 Create multi-level workflow', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/approval-workflows')
        .set(auth(saToken))
        .send({
          requestType: 'LEAVE',
          workflowName: 'Multi-Level Leave WF',
          isDefault: true,
          effectiveFrom: '2026-01-01',
          minimumApprovalLevels: 2,
          steps: [
            { stepOrder: 1, stepName: 'Manager Approval', approverType: 'REPORTING_MANAGER' },
            { stepOrder: 2, stepName: 'HR Final Approval', approverType: 'AUTHORIZED_HR' },
          ],
        });
      expect(res.status).toBe(201);
      expect(res.body.data.versions[0].steps).toHaveLength(2);
      leaveWorkflowId = res.body.data.id;
    });

    it('S003 Publish workflow version', async () => {
      const wf = await prisma.approvalWorkflow.findUniqueOrThrow({
        where: { id: regWorkflowId },
        include: { versions: true },
      });
      const res = await request(app)
        .post(`/api/v1/hrms/approval-workflows/${regWorkflowId}/versions/${wf.versions[0]!.id}/publish`)
        .set(auth(saToken));
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PUBLISHED');

      const lwf = await prisma.approvalWorkflow.findUniqueOrThrow({
        where: { id: leaveWorkflowId },
        include: { versions: true },
      });
      const pubLeave = await request(app)
        .post(`/api/v1/hrms/approval-workflows/${leaveWorkflowId}/versions/${lwf.versions[0]!.id}/publish`)
        .set(auth(saToken));
      expect(pubLeave.status).toBe(200);
    });

    it('S004 Resolve branch-level workflow', async () => {
      const branchWf = await ensurePublishedWorkflow(
        'LEAVE',
        [{ stepOrder: 1, stepName: 'Branch Head', approverType: 'AUTHORIZED_HR' }],
        { branchId: branchBId, isDefault: false },
      );
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const resolved = await approvalWorkflowService.resolveWorkflowVersion(orgId, 'LEAVE', branchBId, null, '2026-12-29', null);
      expect(resolved?.workflowId).toBe(branchWf.wfId);
    });

    it('S005 Resolve department-level workflow', async () => {
      const deptWf = await ensurePublishedWorkflow(
        'LEAVE',
        [{ stepOrder: 1, stepName: 'Dept Head', approverType: 'DEPARTMENT_HEAD' }],
        { departmentId: dept2Id, isDefault: false },
      );
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const resolved = await approvalWorkflowService.resolveWorkflowVersion(orgId, 'LEAVE', branchAId, dept2Id, '2026-12-29', null);
      expect(resolved?.workflowId).toBe(deptWf.wfId);
    });

    it('S006 Reject unauthorized workflow creation', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/approval-workflows')
        .set(auth(emp1Token))
        .send({
          requestType: 'LEAVE',
          workflowName: 'Unauthorized WF',
          steps: [{ stepOrder: 1, stepName: 'X', approverType: 'SUPER_ADMIN' }],
        });
      expect(res.status).toBe(403);
    });

    it('S007 Prevent self-approval', async () => {
      const wf = await ensurePublishedWorkflow('HOLIDAY_DUTY', [
        { stepOrder: 1, stepName: 'SA', approverType: 'SUPER_ADMIN' },
      ]);
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const ar = await prisma.$transaction((tx) =>
        approvalWorkflowService.submitForApproval(tx, {
          organizationId: orgId,
          requestType: 'HOLIDAY_DUTY',
          entityType: 'TestEntity',
          entityId: crypto.randomUUID(),
          requesterUserId: emp1UserId,
          requesterEmployeeId: emp1Id,
          branchId: branchAId,
          summary: 'Self approval test',
          explicitWorkflowId: wf.wfId,
        }),
      );
      const res = await request(app)
        .post(`/api/v1/hrms/approvals/${ar.id}/approve`)
        .set(auth(emp1Token))
        .send({ comment: 'Trying self approve' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    });

    it('S008 Prevent out-of-order approval', async () => {
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const ar = await prisma.$transaction((tx) =>
        approvalWorkflowService.submitForApproval(tx, {
          organizationId: orgId,
          requestType: 'LEAVE',
          entityType: 'TestEntity',
          entityId: crypto.randomUUID(),
          requesterUserId: emp1UserId,
          requesterEmployeeId: emp1Id,
          branchId: branchAId,
          summary: 'Out of order test',
          explicitWorkflowId: leaveWorkflowId,
        }),
      );
      // HR tries to approve step 2 before Manager approves step 1
      const res = await request(app)
        .post(`/api/v1/hrms/approvals/${ar.id}/approve`)
        .set(auth(hrToken))
        .send({ comment: 'Skipping manager' });
      expect(res.status).toBe(403);
    });

    it('S009 Prevent duplicate approval', async () => {
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const ar = await prisma.$transaction((tx) =>
        approvalWorkflowService.submitForApproval(tx, {
          organizationId: orgId,
          requestType: 'LEAVE',
          entityType: 'TestEntity',
          entityId: crypto.randomUUID(),
          requesterUserId: emp1UserId,
          requesterEmployeeId: emp1Id,
          branchId: branchAId,
          summary: 'Duplicate approve test',
          explicitWorkflowId: regWorkflowId,
        }),
      );
      const r1 = await request(app).post(`/api/v1/hrms/approvals/${ar.id}/approve`).set(auth(hrToken)).send({});
      expect(r1.status).toBe(200);
      const r2 = await request(app).post(`/api/v1/hrms/approvals/${ar.id}/approve`).set(auth(hrToken)).send({});
      expect(r2.status).toBe(409);
    });

    it('S010 Handle concurrent approval', async () => {
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const ar = await prisma.$transaction((tx) =>
        approvalWorkflowService.submitForApproval(tx, {
          organizationId: orgId,
          requestType: 'LEAVE',
          entityType: 'TestEntity',
          entityId: crypto.randomUUID(),
          requesterUserId: emp1UserId,
          requesterEmployeeId: emp1Id,
          branchId: branchAId,
          summary: 'Concurrent approve test',
          explicitWorkflowId: regWorkflowId,
        }),
      );
      const [a, b] = await Promise.all([
        request(app).post(`/api/v1/hrms/approvals/${ar.id}/approve`).set(auth(hrToken)).send({}),
        request(app).post(`/api/v1/hrms/approvals/${ar.id}/approve`).set(auth(saToken)).send({}),
      ]);
      const statuses = [a.status, b.status].sort();
      expect(statuses).toEqual([200, 409]);
    });

    it('S011 Preserve historical workflow snapshot', async () => {
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const ar = await prisma.$transaction((tx) =>
        approvalWorkflowService.submitForApproval(tx, {
          organizationId: orgId,
          requestType: 'LEAVE',
          entityType: 'TestEntity',
          entityId: crypto.randomUUID(),
          requesterUserId: emp1UserId,
          requesterEmployeeId: emp1Id,
          branchId: branchAId,
          summary: 'Snapshot test',
          explicitWorkflowId: leaveWorkflowId,
        }),
      );
      const origSnap = ar.workflowSnapshot as { versionNumber: number };
      const v2 = await request(app)
        .post(`/api/v1/hrms/approval-workflows/${leaveWorkflowId}/versions`)
        .set(auth(saToken))
        .send({
          effectiveFrom: '2026-01-01',
          minimumApprovalLevels: 1,
          steps: [{ stepOrder: 1, stepName: 'SA Only', approverType: 'SUPER_ADMIN' }],
        });
      expect(v2.status).toBe(201);
      await request(app)
        .post(`/api/v1/hrms/approval-workflows/${leaveWorkflowId}/versions/${v2.body.data.id}/publish`)
        .set(auth(saToken));

      const after = await prisma.approvalRequest.findUniqueOrThrow({ where: { id: ar.id } });
      expect((after.workflowSnapshot as { versionNumber: number }).versionNumber).toBe(origSnap.versionNumber);
      expect(after.totalSteps).toBe(2);

      // Re-publish v1 as default 2-step leave workflow for later scenarios
      const v1 = await prisma.approvalWorkflowVersion.findFirstOrThrow({
        where: { workflowId: leaveWorkflowId, versionNumber: 1 },
      });
      await request(app)
        .post(`/api/v1/hrms/approval-workflows/${leaveWorkflowId}/versions/${v1.id}/publish`)
        .set(auth(saToken));
    });

    it('S012 Reject unauthorized approver', async () => {
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const ar = await prisma.$transaction((tx) =>
        approvalWorkflowService.submitForApproval(tx, {
          organizationId: orgId,
          requestType: 'LEAVE',
          entityType: 'TestEntity',
          entityId: crypto.randomUUID(),
          requesterUserId: emp1UserId,
          requesterEmployeeId: emp1Id,
          branchId: branchAId,
          summary: 'Unauthorized approver test',
          explicitWorkflowId: regWorkflowId,
        }),
      );
      const res = await request(app).post(`/api/v1/hrms/approvals/${ar.id}/approve`).set(auth(emp2Token)).send({});
      expect(res.status).toBe(403);
    });

    it('S013 Handle missing approver', async () => {
      const missingWf = await ensurePublishedWorkflow(
        'COMPENSATORY_OFF',
        [{ stepOrder: 1, stepName: 'Dept Head Only', approverType: 'DEPARTMENT_HEAD' }],
        { isDefault: false },
      );
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      await expect(
        prisma.$transaction((tx) =>
          approvalWorkflowService.submitForApproval(tx, {
            organizationId: orgId,
            requestType: 'COMPENSATORY_OFF',
            entityType: 'TestEntity',
            entityId: crypto.randomUUID(),
            requesterUserId: emp1UserId,
            requesterEmployeeId: emp1Id,
            branchId: branchAId,
            departmentId: dept2Id, // No department head assigned!
            summary: 'Missing approver test',
            explicitWorkflowId: missingWf.wfId,
          }),
        ),
      ).rejects.toMatchObject({ code: 'APPROVAL_APPROVER_MISSING' });
    });

    it('S014 Reassign authorized approver', async () => {
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const ar = await prisma.$transaction((tx) =>
        approvalWorkflowService.submitForApproval(tx, {
          organizationId: orgId,
          requestType: 'LEAVE',
          entityType: 'TestEntity',
          entityId: crypto.randomUUID(),
          requesterUserId: emp1UserId,
          requesterEmployeeId: emp1Id,
          branchId: branchAId,
          summary: 'Reassign test',
          explicitWorkflowId: regWorkflowId,
        }),
      );
      const res = await request(app)
        .post(`/api/v1/hrms/approvals/${ar.id}/reassign`)
        .set(auth(saToken))
        .send({ targetUserId: deptHeadUserId, reason: 'Primary approver on leave' });
      expect(res.status).toBe(200);
      expect(res.body.data.steps[0].assignedUserId).toBe(deptHeadUserId);
    });

    it('S015 Verify approval escalation', async () => {
      const { approvalWorkflowService } = await import('../../src/modules/hrms/approvals/approval.service.js');
      const ar = await prisma.$transaction((tx) =>
        approvalWorkflowService.submitForApproval(tx, {
          organizationId: orgId,
          requestType: 'LEAVE',
          entityType: 'TestEntity',
          entityId: crypto.randomUUID(),
          requesterUserId: emp1UserId,
          requesterEmployeeId: emp1Id,
          branchId: branchAId,
          summary: 'Escalation test',
          explicitWorkflowId: regWorkflowId,
        }),
      );
      const res = await request(app)
        .post(`/api/v1/hrms/approvals/${ar.id}/escalate`)
        .set(auth(hrToken))
        .send({ reason: 'SLA breached' });
      expect(res.status).toBe(200);
      expect(res.body.data.steps[0].escalatedAt).toBeTruthy();
    });

    // =========================================================================
    // ATTENDANCE REGULARIZATION (S016–S045)
    // =========================================================================

    it('S016 Submit missed check-in', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-27',
          correctionType: 'MISSED_CHECKIN',
          requestedCheckInAt: '2026-12-27T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-27T11:30:00.000Z',
          reason: 'Badge reader offline at arrival',
          submitImmediately: true,
        });
      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('IN_REVIEW');
    });

    it('S017 Submit missed checkout', async () => {
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-28',
        checkInIso: '2026-12-28T03:30:00.000Z',
        checkOutIso: null,
        hasMissedPunch: true,
        userId: emp1UserId,
      });
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          attendanceDayId: att.day.id,
          attendanceSessionId: att.session.id,
          dutyDate: '2026-12-28',
          correctionType: 'MISSED_CHECKOUT',
          requestedCheckOutAt: '2026-12-28T11:30:00.000Z',
          reason: 'Power outage at checkout terminal',
          submitImmediately: false,
        });
      expect(res.status).toBe(201);
      expect(res.body.data.correctionType).toBe('MISSED_CHECKOUT');
    });

    it('S018 Correct incorrect check-in', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-26',
          correctionType: 'INCORRECT_CHECKIN',
          requestedCheckInAt: '2026-12-26T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-26T11:30:00.000Z',
          reason: 'Wrong check-in timestamp captured',
        });
      expect(res.status).toBe(201);
    });

    it('S019 Correct incorrect checkout', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-25',
          correctionType: 'INCORRECT_CHECKOUT',
          requestedCheckInAt: '2026-12-25T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-25T11:30:00.000Z',
          reason: 'Wrong checkout timestamp captured',
        });
      expect(res.status).toBe(201);
    });

    it('S020 Correct incomplete break', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-24',
          correctionType: 'MISSING_BREAK',
          items: [
            {
              itemType: 'BREAK',
              breakTypeId: breakTypeUnpaidId,
              requestedStartAt: '2026-12-24T07:00:00.000Z',
              requestedEndAt: '2026-12-24T07:30:00.000Z',
              isPaidBreak: false,
            },
          ],
          reason: 'Forgot to punch lunch break',
        });
      expect(res.status).toBe(201);
      expect(res.body.data.items).toHaveLength(1);
    });

    it('S021 Submit missing attendance', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-27',
          correctionType: 'MISSING_ATTENDANCE',
          requestedCheckInAt: '2026-12-27T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-27T11:30:00.000Z',
          reason: 'External camp duty all day',
        });
      expect(res.status).toBe(201);
      expect(res.body.data.attendanceDayId).toBeNull();
    });

    it('S022 Reject future punch', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-29',
          correctionType: 'MISSED_CHECKOUT',
          requestedCheckOutAt: '2026-12-30T11:30:00.000Z',
          reason: 'Trying future timestamp',
        });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('FUTURE_PUNCH_FORBIDDEN');
    });

    it('S023 Reject invalid interval', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-26',
          correctionType: 'TECHNICAL_ISSUE',
          requestedCheckInAt: '2026-12-26T12:00:00.000Z',
          requestedCheckOutAt: '2026-12-26T04:00:00.000Z',
          reason: 'End before start',
        });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_TIME_INTERVAL');
    });

    it('S024 Reject overlapping corrections', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-26',
          correctionType: 'TECHNICAL_ISSUE',
          items: [
            { itemType: 'SESSION', requestedStartAt: '2026-12-26T03:00:00.000Z', requestedEndAt: '2026-12-26T08:00:00.000Z' },
            { itemType: 'SESSION', requestedStartAt: '2026-12-26T07:00:00.000Z', requestedEndAt: '2026-12-26T11:00:00.000Z' },
          ],
          reason: 'Overlapping session items',
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('OVERLAPPING_CORRECTION_INTERVAL');
    });

    it('S025 Reject expired correction window', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-01', // > 7 days ago
          correctionType: 'OFFICIAL_OUTSIDE_DUTY',
          requestedCheckInAt: '2026-12-01T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-01T11:30:00.000Z',
          reason: 'Too late request without exception',
        });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('CORRECTION_WINDOW_EXPIRED');
    });

    it('S026 Reject duplicate pending correction', async () => {
      // emp1 already has pending MISSED_CHECKIN for 2026-12-27 from S016
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-27',
          correctionType: 'MISSED_CHECKIN',
          requestedCheckInAt: '2026-12-27T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-27T11:30:00.000Z',
          reason: 'Duplicate pending attempt',
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DUPLICATE_PENDING_REGULARIZATION');
    });

    it('S027 Verify night shift correction', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-25',
          correctionType: 'TECHNICAL_ISSUE',
          requestedCheckInAt: '2026-12-25T16:30:00.000Z', // 22:00 IST
          requestedCheckOutAt: '2026-12-26T00:30:00.000Z', // 06:00 IST next day
          reason: 'Overnight emergency shift correction',
        });
      expect(res.status).toBe(201);
    });

    it('S028 Verify split-shift correction', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-24',
          correctionType: 'TECHNICAL_ISSUE',
          items: [
            { itemType: 'SESSION', requestedStartAt: '2026-12-24T02:30:00.000Z', requestedEndAt: '2026-12-24T06:30:00.000Z' },
            { itemType: 'SESSION', requestedStartAt: '2026-12-24T10:30:00.000Z', requestedEndAt: '2026-12-24T14:30:00.000Z' },
          ],
          reason: 'Split OPD morning and evening segments',
        });
      expect(res.status).toBe(201);
      expect(res.body.data.items).toHaveLength(2);
    });

    let uploadedRegId = '';
    let uploadedRegAttId = '';
    it('S029 Verify supporting document upload', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .field('branchId', branchAId)
        .field('dutyDate', '2026-12-26')
        .field('correctionType', 'OFFICIAL_OUTSIDE_DUTY')
        .field('reason', 'Conference duty certificate attached')
        .attach('file', MIN_PDF, { filename: 'proof.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(201);
      expect(res.body.data.attachments).toHaveLength(1);
      uploadedRegId = res.body.data.id;
      uploadedRegAttId = res.body.data.attachments[0].id;
    });

    it('S030 Reject unauthorized document download', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/regularizations/${uploadedRegId}/attachments/${uploadedRegAttId}`)
        .set(auth(emp1Token));
      expect(res.status).toBe(403);
    });

    it('S031 Approve attendance correction', async () => {
      const created = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-23',
          correctionType: 'MISSING_ATTENDANCE',
          requestedCheckInAt: '2026-12-23T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-23T11:30:00.000Z',
          reason: 'Approve correction test',
          submitImmediately: true,
        });
      expect(created.status).toBe(201);
      const appRes = await request(app)
        .post(`/api/v1/hrms/regularizations/${created.body.data.id}/approve`)
        .set(auth(hrToken))
        .send({ comment: 'Verified' });
      expect(appRes.status).toBe(200);
      expect(appRes.body.data.request.status).toBe('APPROVED');
      expect(appRes.body.data.request.adjustment).toBeTruthy();
    });

    it('S032 Reject attendance correction', async () => {
      const created = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-22',
          correctionType: 'TECHNICAL_ISSUE',
          requestedCheckInAt: '2026-12-22T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-22T11:30:00.000Z',
          reason: 'Will be rejected',
          submitImmediately: true,
        });
      const rej = await request(app)
        .post(`/api/v1/hrms/regularizations/${created.body.data.id}/reject`)
        .set(auth(hrToken))
        .send({ reason: 'Insufficient evidence provided' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.request.status).toBe('REJECTED');
    });

    it('S033 Withdraw pending correction', async () => {
      const created = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-22',
          correctionType: 'MISSED_CHECKIN',
          requestedCheckInAt: '2026-12-22T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-22T11:30:00.000Z',
          reason: 'Will withdraw',
          submitImmediately: true,
        });
      const wd = await request(app)
        .post(`/api/v1/hrms/me/regularizations/${created.body.data.id}/withdraw`)
        .set(auth(emp2Token));
      expect(wd.status).toBe(200);
      expect(wd.body.data.status).toBe('WITHDRAWN');
    });

    let changesReqId = '';
    it('S034 Request correction changes', async () => {
      const created = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .send({
          branchId: branchAId,
          dutyDate: '2026-12-25',
          correctionType: 'MISSED_CHECKIN',
          requestedCheckInAt: '2026-12-25T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-25T11:30:00.000Z',
          reason: 'Needs clarification',
          submitImmediately: true,
        });
      changesReqId = created.body.data.id;
      const rc = await request(app)
        .post(`/api/v1/hrms/regularizations/${changesReqId}/request-changes`)
        .set(auth(hrToken))
        .send({ comment: 'Please clarify exact arrival gate' });
      expect(rc.status).toBe(200);
      expect(rc.body.data.request.status).toBe('CHANGES_REQUESTED');
    });

    it('S035 Resubmit correction request', async () => {
      const upd = await request(app)
        .patch(`/api/v1/hrms/me/regularizations/${changesReqId}`)
        .set(auth(emp2Token))
        .send({ reason: 'Arrived via Main Emergency Gate at 09:00 IST' });
      expect(upd.status).toBe(200);
      const res = await request(app)
        .post(`/api/v1/hrms/me/regularizations/${changesReqId}/resubmit`)
        .set(auth(emp2Token));
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('IN_REVIEW');
    });

    it('S036 Preserve original immutable punches', async () => {
      const att = await createAttDayWithSession({
        empId: emp2Id,
        branchId: branchAId,
        dutyDate: '2026-12-28',
        checkInIso: '2026-12-28T04:00:00.000Z',
        checkOutIso: '2026-12-28T11:00:00.000Z',
        userId: emp2UserId,
      });
      // Attempt raw DB mutation on attendance_punches -> must fail via immutability trigger!
      await expect(
        prisma.$executeRaw`UPDATE "attendance_punches" SET "occurred_at" = NOW() WHERE "id" = ${att.punch.id}::uuid`,
      ).rejects.toThrow();

      const reg = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .send({
          attendanceDayId: att.day.id,
          attendanceSessionId: att.session.id,
          dutyDate: '2026-12-28',
          correctionType: 'INCORRECT_CHECKIN',
          requestedCheckInAt: '2026-12-28T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-28T11:30:00.000Z',
          reason: 'Original punch stays untouched',
          submitImmediately: true,
        });
      expect(reg.status).toBe(201);
      const appRes = await request(app)
        .post(`/api/v1/hrms/regularizations/${reg.body.data.id}/approve`)
        .set(auth(hrToken))
        .send({});
      expect(appRes.status).toBe(200);
      const punchAfter = await prisma.attendancePunch.findUniqueOrThrow({ where: { id: att.punch.id } });
      expect(punchAfter.occurredAt.toISOString()).toBe('2026-12-28T04:00:00.000Z');
    });

    it('S037 Recalculate effective net working time', async () => {
      const att = await prisma.attendanceDay.findUniqueOrThrow({
        where: { employeeProfileId_dutyDate: { employeeProfileId: emp2Id, dutyDate: new Date('2026-12-28T00:00:00.000Z') } },
      });
      expect(att.netWorkingSeconds).toBe(28800); // 8 hours adjusted
    });

    it('S038 Recalculate late arrival', async () => {
      const roster = await prisma.dutyRoster.create({
        data: {
          organizationId: orgId,
          branchId: branchAId,
          rosterName: uniq('ROS'),
          periodStart: new Date('2026-12-20T00:00:00.000Z'),
          periodEnd: new Date('2026-12-29T00:00:00.000Z'),
          status: 'PUBLISHED',
          createdBy: saUserId,
          publishedBy: saUserId,
          publishedAt: FIXED_NOW,
        },
      });
      const entry = await prisma.dutyRosterEntry.create({
        data: {
          organizationId: orgId,
          rosterId: roster.id,
          employeeProfileId: emp2Id,
          branchId: branchAId,
          shiftId,
          shiftVersionId: shiftVerId,
          dutyDate: new Date('2026-12-24T00:00:00.000Z'),
          scheduledStartAt: new Date('2026-12-24T03:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-24T11:30:00.000Z'),
          timezone: 'Asia/Kolkata',
          isPublishedActive: true,
          shiftSnapshot: { shiftType: 'FIXED', gracePeriodMinutes: 10, earlyExitToleranceMinutes: 10, minimumFullDayMinutes: 420, minimumHalfDayMinutes: 240 },
          assignedBy: saUserId,
        },
      });
      await prisma.dutyRosterSegment.create({
        data: {
          organizationId: orgId,
          rosterEntryId: entry.id,
          employeeProfileId: emp2Id,
          segmentOrder: 1,
          scheduledStartAt: new Date('2026-12-24T03:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-24T11:30:00.000Z'),
          isPublishedActive: true,
        },
      });
      const reg = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .send({
          branchId: branchAId,
          rosterEntryId: entry.id,
          dutyDate: '2026-12-24',
          correctionType: 'MISSING_ATTENDANCE',
          requestedCheckInAt: '2026-12-24T04:00:00.000Z', // 30 min late
          requestedCheckOutAt: '2026-12-24T11:30:00.000Z',
          reason: 'Late arrival recalculation check',
          submitImmediately: true,
        });
      const appRes = await request(app).post(`/api/v1/hrms/regularizations/${reg.body.data.id}/approve`).set(auth(hrToken)).send({});
      expect(appRes.status).toBe(200);
      const day = await prisma.attendanceDay.findUniqueOrThrow({
        where: { employeeProfileId_dutyDate: { employeeProfileId: emp2Id, dutyDate: new Date('2026-12-24T00:00:00.000Z') } },
      });
      expect(day.isLate).toBe(true);
      expect(day.lateSeconds).toBe(1800);
    });

    it('S039 Recalculate early departure', async () => {
      const roster = await prisma.dutyRoster.findFirstOrThrow({ where: { organizationId: orgId, status: 'PUBLISHED' } });
      const entry = await prisma.dutyRosterEntry.create({
        data: {
          organizationId: orgId,
          rosterId: roster.id,
          employeeProfileId: emp2Id,
          branchId: branchAId,
          shiftId,
          shiftVersionId: shiftVerId,
          dutyDate: new Date('2026-12-29T00:00:00.000Z'),
          scheduledStartAt: new Date('2026-12-29T00:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-29T06:00:00.000Z'),
          timezone: 'Asia/Kolkata',
          isPublishedActive: true,
          shiftSnapshot: { shiftType: 'FIXED', gracePeriodMinutes: 10, earlyExitToleranceMinutes: 10, minimumFullDayMinutes: 240, minimumHalfDayMinutes: 120 },
          assignedBy: saUserId,
        },
      });
      await prisma.dutyRosterSegment.create({
        data: {
          organizationId: orgId,
          rosterEntryId: entry.id,
          employeeProfileId: emp2Id,
          segmentOrder: 1,
          scheduledStartAt: new Date('2026-12-29T00:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-29T06:00:00.000Z'),
          isPublishedActive: true,
        },
      });
      const reg = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp2Token))
        .send({
          branchId: branchAId,
          rosterEntryId: entry.id,
          dutyDate: '2026-12-29',
          correctionType: 'MISSING_ATTENDANCE',
          requestedCheckInAt: '2026-12-29T00:30:00.000Z',
          requestedCheckOutAt: '2026-12-29T05:00:00.000Z', // 60 min early
          reason: 'Early exit recalculation check',
          submitImmediately: true,
        });
      const appRes = await request(app).post(`/api/v1/hrms/regularizations/${reg.body.data.id}/approve`).set(auth(hrToken)).send({});
      expect(appRes.status).toBe(200);
      const day = await prisma.attendanceDay.findUniqueOrThrow({
        where: { employeeProfileId_dutyDate: { employeeProfileId: emp2Id, dutyDate: new Date('2026-12-29T00:00:00.000Z') } },
      });
      expect(day.isEarlyExit).toBe(true);
      expect(day.earlyExitSeconds).toBe(3600);
    });

    it('S040 Prevent stale correction approval', async () => {
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-23',
        checkInIso: '2026-12-23T03:30:00.000Z',
        checkOutIso: '2026-12-23T11:30:00.000Z',
        userId: emp1UserId,
      });
      const reg = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          attendanceDayId: att.day.id,
          dutyDate: '2026-12-23',
          correctionType: 'INCORRECT_CHECKOUT',
          requestedCheckOutAt: '2026-12-23T12:00:00.000Z',
          reason: 'Stale approval check',
          submitImmediately: true,
        });
      // Mutate source attendance updatedAt AFTER submission
      await new Promise((r) => setTimeout(r, 20));
      await prisma.attendanceDay.update({
        where: { id: att.day.id },
        data: { reviewReason: 'Changed after submission' },
      });
      const appRes = await request(app).post(`/api/v1/hrms/regularizations/${reg.body.data.id}/approve`).set(auth(hrToken)).send({});
      expect(appRes.status).toBe(409);
      expect(appRes.body.code).toBe('STALE_REGULARIZATION_APPROVAL');
    });

    it('S041 Prevent duplicate adjustment', async () => {
      const approved = await prisma.attendanceRegularizationRequest.findFirstOrThrow({
        where: { organizationId: orgId, status: 'APPROVED' },
      });
      const res = await request(app).post(`/api/v1/hrms/regularizations/${approved.id}/approve`).set(auth(hrToken)).send({});
      expect(res.status).toBe(409);
    });

    it('S042 Verify correction transaction rollback', async () => {
      const { regularizationService } = await import('../../src/modules/hrms/regularization/regularization.service.js');
      const approved = await prisma.attendanceRegularizationRequest.findFirstOrThrow({
        where: { organizationId: orgId, status: 'APPROVED' },
      });
      const beforeCount = await prisma.attendanceAdjustment.count({ where: { organizationId: orgId } });
      await expect(
        prisma.$transaction((tx) =>
          regularizationService.applyApprovedAdjustmentTx(
            tx,
            approved.id,
            { userId: hrUserId, organizationId: orgId, isSuperAdmin: false },
            { requestId: 'rb', ipAddress: '127.0.0.1', userAgent: 'vitest' },
          ),
        ),
      ).rejects.toMatchObject({ code: 'DUPLICATE_ADJUSTMENT' });
      expect(await prisma.attendanceAdjustment.count({ where: { organizationId: orgId } })).toBe(beforeCount);
    });

    it('S043 Verify adjustment history', async () => {
      const adj = await prisma.attendanceAdjustment.findFirstOrThrow({ where: { organizationId: orgId } });
      const res = await request(app)
        .get(`/api/v1/hrms/attendance/${adj.attendanceDayId}/adjustments`)
        .set(auth(hrToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data[0].versions.length).toBeGreaterThanOrEqual(1);
    });

    it('S044 Verify manual attendance compatibility', async () => {
      const day = await prisma.attendanceDay.findFirstOrThrow({
        where: { organizationId: orgId, employeeProfileId: emp2Id },
      });
      const res = await request(app).get(`/api/v1/hrms/attendance/${day.id}/effective`).set(auth(hrToken));
      expect(res.status).toBe(200);
      expect(res.body.data.rawAttendanceDay.id).toBe(day.id);
      expect(res.body.data.effectiveAttendanceDay).toBeTruthy();
    });

    it('S045 Verify adjustment overtime reconciliation', async () => {
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-22',
        checkInIso: '2026-12-22T03:30:00.000Z',
        checkOutIso: '2026-12-22T13:30:00.000Z', // 10h
        userId: emp1UserId,
        requiredSeconds: 28800,
        extraSeconds: 7200,
      });
      const polRes = await request(app)
        .post('/api/v1/hrms/overtime-policies')
        .set(auth(saToken))
        .send({
          policyName: `Default OT ${uniq('OT')}`,
          version: {
            effectiveFrom: '2026-01-01',
            minimumOvertimeMinutes: 30,
            approvalRequired: false,
            roundingMode: 'NONE',
            roundingIntervalMinutes: 1,
            settlementMethod: 'PAID_OVERTIME',
            weekdayMultiplier: '1.5',
            weeklyOffMultiplier: '2.0',
            holidayMultiplier: '2.0',
            nightDutyMultiplier: '1.25',
            compOffExpiryDays: 60,
          },
        });
      expect(polRes.status).toBe(201);
      defaultOtPolicyId = polRes.body.data.id;
      defaultOtPolicyVerId = polRes.body.data.versions[0].id;
      await request(app)
        .post(`/api/v1/hrms/overtime-policies/${defaultOtPolicyId}/versions/${defaultOtPolicyVerId}/publish`)
        .set(auth(saToken));

      const det = await overtimeService.detectForAttendanceDay(orgId, att.day.id);
      expect(det).toBeTruthy();
      await prisma.overtimeRecord.update({
        where: { id: det!.record.id },
        data: { status: 'SETTLED_PAID', approvedOvertimeSeconds: 7200, payrollReady: true },
      });

      const reg = await request(app)
        .post('/api/v1/hrms/me/regularizations')
        .set(auth(emp1Token))
        .send({
          attendanceDayId: att.day.id,
          dutyDate: '2026-12-22',
          correctionType: 'INCORRECT_CHECKOUT',
          requestedCheckInAt: '2026-12-22T03:30:00.000Z',
          requestedCheckOutAt: '2026-12-22T12:30:00.000Z',
          reason: 'Adjusted OT reconciliation test',
          submitImmediately: true,
        });
      const appRes = await request(app).post(`/api/v1/hrms/regularizations/${reg.body.data.id}/approve`).set(auth(hrToken)).send({});
      expect(appRes.status).toBe(200);
      const otAfter = await prisma.overtimeRecord.findUniqueOrThrow({ where: { id: det!.record.id } });
      expect(otAfter.status).toBe('REEVALUATION_REQUIRED');
      expect(otAfter.payrollReady).toBe(false);
    });

    // =========================================================================
    // OVERTIME & COMPENSATORY OFF (S046–S070)
    // =========================================================================

    let tempOtPolId = '';
    let tempOtVerId = '';
    it('S046 Create overtime policy', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/overtime-policies')
        .set(auth(saToken))
        .send({
          branchId: branchBId,
          policyName: `Branch B OT ${uniq('OT')}`,
          version: {
            effectiveFrom: '2026-01-01',
            minimumOvertimeMinutes: 60,
            approvalRequired: true,
            settlementMethod: 'COMPENSATORY_OFF',
            weekdayMultiplier: '1.5',
            compOffExpiryDays: 45,
          },
        });
      expect(res.status).toBe(201);
      tempOtPolId = res.body.data.id;
      tempOtVerId = res.body.data.versions[0].id;
    });

    it('S047 Publish overtime policy', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/overtime-policies/${tempOtPolId}/versions/${tempOtVerId}/publish`)
        .set(auth(saToken));
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PUBLISHED');
    });

    it('S048 Detect regular-day overtime', async () => {
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-21',
        checkInIso: '2026-12-21T03:30:00.000Z',
        checkOutIso: '2026-12-21T13:30:00.000Z',
        userId: emp1UserId,
        requiredSeconds: 28800,
        extraSeconds: 7200,
      });
      const det = await overtimeService.detectForAttendanceDay(orgId, att.day.id);
      expect(det?.record.overtimeCategory).toBe('REGULAR_DAY');
      expect(det?.record.observedExtraSeconds).toBe(7200);
      expect(det?.record.eligibleOvertimeSeconds).toBe(7200);
    });

    it('S049 Detect holiday duty overtime', async () => {
      const cal = await prisma.holidayCalendar.create({
        data: { organizationId: orgId, calendarName: `OT Hol Cal ${uniq('C')}`, year: 2026, createdBy: saUserId },
      });
      await prisma.holiday.create({
        data: {
          organizationId: orgId,
          calendarId: cal.id,
          holidayName: 'OT Test Holiday',
          holidayType: 'PUBLIC_HOLIDAY',
          startDate: new Date('2026-12-20T00:00:00.000Z'),
          endDate: new Date('2026-12-20T00:00:00.000Z'),
          isOrgWide: true,
          isPaid: true,
          overtimeEligible: true,
          status: 'PUBLISHED',
          createdBy: saUserId,
          publishedAt: FIXED_NOW,
        },
      });
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-20',
        checkInIso: '2026-12-20T03:30:00.000Z',
        checkOutIso: '2026-12-20T11:30:00.000Z',
        userId: emp1UserId,
        requiredSeconds: 28800,
        extraSeconds: 0, // Even with 0 ordinary extra, holiday worked time is evaluated!
      });
      const det = await overtimeService.detectForAttendanceDay(orgId, att.day.id);
      expect(det?.record.overtimeCategory).toBe('PUBLIC_HOLIDAY');
      expect(det?.record.eligibleOvertimeSeconds).toBe(28800);
    });

    it('S050 Detect weekly-off overtime', async () => {
      const roster = await prisma.dutyRoster.findFirstOrThrow({ where: { organizationId: orgId, status: 'PUBLISHED' } });
      await prisma.dutyRosterEntry.create({
        data: {
          organizationId: orgId,
          rosterId: roster.id,
          employeeProfileId: emp1Id,
          branchId: branchAId,
          dutyDate: new Date('2026-12-19T00:00:00.000Z'),
          timezone: 'Asia/Kolkata',
          dutyType: 'WEEKLY_OFF',
          isPublishedActive: true,
          assignedBy: saUserId,
        },
      });
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-19',
        checkInIso: '2026-12-19T03:30:00.000Z',
        checkOutIso: '2026-12-19T09:30:00.000Z',
        userId: emp1UserId,
        requiredSeconds: 28800,
        extraSeconds: 0,
      });
      const det = await overtimeService.detectForAttendanceDay(orgId, att.day.id);
      expect(det?.record.overtimeCategory).toBe('WEEKLY_OFF');
      expect(det?.record.eligibleOvertimeSeconds).toBe(21600);
    });

    it('S051 Detect night-duty overtime', async () => {
      const roster = await prisma.dutyRoster.findFirstOrThrow({ where: { organizationId: orgId, status: 'PUBLISHED' } });
      await prisma.dutyRosterEntry.create({
        data: {
          organizationId: orgId,
          rosterId: roster.id,
          employeeProfileId: emp1Id,
          branchId: branchAId,
          shiftId: nightShiftId,
          shiftVersionId: nightShiftVerId,
          dutyDate: new Date('2026-12-18T00:00:00.000Z'),
          timezone: 'Asia/Kolkata',
          dutyType: 'REGULAR',
          isPublishedActive: true,
          assignedBy: saUserId,
        },
      });
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-18',
        checkInIso: '2026-12-18T16:30:00.000Z',
        checkOutIso: '2026-12-19T02:30:00.000Z',
        userId: emp1UserId,
        requiredSeconds: 28800,
        extraSeconds: 7200,
      });
      const det = await overtimeService.detectForAttendanceDay(orgId, att.day.id);
      expect(det?.record.overtimeCategory).toBe('NIGHT_DUTY');
    });

    it('S052 Validate minimum overtime', async () => {
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-17',
        checkInIso: '2026-12-17T03:30:00.000Z',
        checkOutIso: '2026-12-17T11:45:00.000Z', // only 15 min extra (< 30 min policy threshold)
        userId: emp1UserId,
        requiredSeconds: 28800,
        extraSeconds: 900,
      });
      const det = await overtimeService.detectForAttendanceDay(orgId, att.day.id);
      expect(det?.record.observedExtraSeconds).toBe(900);
      expect(det?.record.eligibleOvertimeSeconds).toBe(0);
    });

    it('S053 Validate overtime eligibility', async () => {
      const pol = await prisma.overtimePolicy.create({
        data: {
          organizationId: orgId,
          policyName: `Restricted OT ${uniq('R')}`,
          branchId: branchAId,
          createdBy: saUserId,
          eligibilityRules: { create: [{ employeeProfileId: emp2Id, isEligible: false, priority: 100 }] },
        },
      });
      expect(pol.id).toBeTruthy();
      const updated = await request(app)
        .patch(`/api/v1/hrms/overtime-policies/${defaultOtPolicyId}`)
        .set(auth(saToken))
        .send({ eligibilityRules: [{ employeeProfileId: emp2Id, isEligible: false, priority: 100 }] });
      expect(updated.status).toBe(200);
    });

    it('S054 Reject ineligible employee', async () => {
      const att = await createAttDayWithSession({
        empId: emp2Id,
        branchId: branchAId,
        dutyDate: '2026-12-17',
        checkInIso: '2026-12-17T03:30:00.000Z',
        checkOutIso: '2026-12-17T13:30:00.000Z',
        userId: emp2UserId,
        requiredSeconds: 28800,
        extraSeconds: 7200,
      });
      const res = await request(app)
        .post('/api/v1/hrms/me/overtime/requests')
        .set(auth(emp2Token))
        .send({ attendanceDayId: att.day.id, requestedSeconds: 3600, reason: 'Ineligible check' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('OVERTIME_INELIGIBLE');
      // Restore unrestricted rules
      await request(app)
        .patch(`/api/v1/hrms/overtime-policies/${defaultOtPolicyId}`)
        .set(auth(saToken))
        .send({ eligibilityRules: [] });
    });

    let otReqId1 = '';
    let otRecId1 = '';
    it('S055 Submit overtime request', async () => {
      const rec = await prisma.overtimeRecord.findFirstOrThrow({
        where: { organizationId: orgId, employeeProfileId: emp1Id, dutyDate: new Date('2026-12-21T00:00:00.000Z') },
      });
      otRecId1 = rec.id;
      const res = await request(app)
        .post('/api/v1/hrms/me/overtime/requests')
        .set(auth(emp1Token))
        .send({ overtimeRecordId: rec.id, requestedSeconds: 7200, settlementMethod: 'PAID_OVERTIME', reason: 'Emergency ward coverage' });
      expect(res.status).toBe(201);
      otReqId1 = res.body.data.id;
    });

    it('S056 Approve overtime', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/overtime/requests/${otReqId1}/approve`)
        .set(auth(hrToken))
        .send({ approvedSeconds: 7200, reason: 'Approved full 2 hours' });
      expect(res.status).toBe(200);
      expect(res.body.data.approvedSeconds).toBe(7200);
      expect(res.body.data.overtimeRecord.payrollReady).toBe(true);
    });

    it('S057 Partially approve overtime', async () => {
      const rec = await prisma.overtimeRecord.findFirstOrThrow({
        where: { organizationId: orgId, employeeProfileId: emp1Id, dutyDate: new Date('2026-12-18T00:00:00.000Z') },
      });
      const reqRes = await request(app)
        .post('/api/v1/hrms/me/overtime/requests')
        .set(auth(emp1Token))
        .send({ overtimeRecordId: rec.id, requestedSeconds: 7200, reason: 'Night extra duty' });
      const appRes = await request(app)
        .post(`/api/v1/hrms/overtime/requests/${reqRes.body.data.id}/approve`)
        .set(auth(hrToken))
        .send({ approvedSeconds: 5400, reason: 'Approved 1.5h after handover review' });
      expect(appRes.status).toBe(200);
      expect(appRes.body.data.approvedSeconds).toBe(5400);
      expect(appRes.body.data.rejectedSeconds).toBe(1800);
      expect(appRes.body.data.status).toBe('PARTIALLY_APPROVED');
    });

    it('S058 Reject overtime', async () => {
      const rec = await prisma.overtimeRecord.findFirstOrThrow({
        where: { organizationId: orgId, employeeProfileId: emp1Id, dutyDate: new Date('2026-12-19T00:00:00.000Z') },
      });
      const reqRes = await request(app)
        .post('/api/v1/hrms/me/overtime/requests')
        .set(auth(emp1Token))
        .send({ overtimeRecordId: rec.id, requestedSeconds: 7200, reason: 'Weekly off work' });
      const rej = await request(app)
        .post(`/api/v1/hrms/overtime/requests/${reqRes.body.data.id}/reject`)
        .set(auth(hrToken))
        .send({ reason: 'Not pre-authorized' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.status).toBe('REJECTED');
    });

    it('S059 Prevent excessive approval', async () => {
      const rec = await prisma.overtimeRecord.findFirstOrThrow({
        where: { organizationId: orgId, employeeProfileId: emp1Id, dutyDate: new Date('2026-12-20T00:00:00.000Z') },
      });
      const reqRes = await request(app)
        .post('/api/v1/hrms/me/overtime/requests')
        .set(auth(emp1Token))
        .send({ overtimeRecordId: rec.id, requestedSeconds: 14400, reason: 'Holiday duty 4h' });
      const appRes = await request(app)
        .post(`/api/v1/hrms/overtime/requests/${reqRes.body.data.id}/approve`)
        .set(auth(hrToken))
        .send({ approvedSeconds: 36000, allowExceedEligibleException: false });
      expect(appRes.status).toBe(400);
      expect(appRes.body.code).toBe('OVERTIME_EXCEEDS_ELIGIBLE');
    });

    it('S060 Prevent duplicate overtime creation', async () => {
      const att = await prisma.attendanceDay.findUniqueOrThrow({
        where: { employeeProfileId_dutyDate: { employeeProfileId: emp1Id, dutyDate: new Date('2026-12-21T00:00:00.000Z') } },
      });
      await overtimeService.detectForAttendanceDay(orgId, att.id);
      const count = await prisma.overtimeRecord.count({ where: { attendanceDayId: att.id } });
      expect(count).toBe(1);
    });

    it('S061 Prevent duplicate settlement', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/overtime/requests/${otReqId1}/approve`)
        .set(auth(hrToken))
        .send({ approvedSeconds: 7200 });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DUPLICATE_OVERTIME_SETTLEMENT');
    });

    it('S062 Recalculate after approved attendance correction', async () => {
      const rec = await prisma.overtimeRecord.findFirstOrThrow({
        where: { organizationId: orgId, status: 'REEVALUATION_REQUIRED' },
      });
      expect(rec.payrollReady).toBe(false);
    });

    it('S063 Verify overtime category precedence', async () => {
      const holRec = await prisma.overtimeRecord.findFirstOrThrow({
        where: { organizationId: orgId, employeeProfileId: emp1Id, dutyDate: new Date('2026-12-20T00:00:00.000Z') },
      });
      expect(holRec.overtimeCategory).toBe('PUBLIC_HOLIDAY');
      const count = await prisma.overtimeRecord.count({
        where: { organizationId: orgId, employeeProfileId: emp1Id, dutyDate: new Date('2026-12-20T00:00:00.000Z') },
      });
      expect(count).toBe(1);
    });

    it('S064 Verify overtime approval permissions', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/overtime/requests/${otReqId1}/approve`)
        .set(auth(emp2Token))
        .send({ approvedSeconds: 3600 });
      expect(res.status).toBe(403);
    });

    it('S065 Verify paid overtime readiness', async () => {
      const rec = await prisma.overtimeRecord.findUniqueOrThrow({ where: { id: otRecId1 } });
      expect(rec.status).toBe('SETTLED_PAID');
      expect(rec.payrollReady).toBe(true);
      expect(rec.applicableMultiplier).toBeTruthy();
    });

    let compOffCreditId = '';
    it('S066 Create compensatory credit', async () => {
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2026-12-16',
        checkInIso: '2026-12-16T03:30:00.000Z',
        checkOutIso: '2026-12-16T19:30:00.000Z', // 16h (8h extra = 1.0 comp off day)
        userId: emp1UserId,
        requiredSeconds: 28800,
        extraSeconds: 28800,
      });
      const det = await overtimeService.detectForAttendanceDay(orgId, att.day.id);
      const reqRes = await request(app)
        .post('/api/v1/hrms/me/overtime/requests')
        .set(auth(emp1Token))
        .send({ overtimeRecordId: det!.record.id, requestedSeconds: 28800, settlementMethod: 'COMPENSATORY_OFF', reason: 'Convert to comp off' });
      const appRes = await request(app)
        .post(`/api/v1/hrms/overtime/requests/${reqRes.body.data.id}/approve`)
        .set(auth(hrToken))
        .send({ approvedSeconds: 28800, settlementMethod: 'COMPENSATORY_OFF' });
      expect(appRes.status).toBe(200);
      expect(appRes.body.data.overtimeRecord.compOffCredit).toBeTruthy();
      compOffCreditId = appRes.body.data.overtimeRecord.compOffCredit.id;
      expect(Number(appRes.body.data.overtimeRecord.compOffCredit.creditedUnits)).toBe(1);
    });

    it('S067 Prevent duplicate compensatory credit', async () => {
      const c = await prisma.compOffCredit.findUniqueOrThrow({ where: { id: compOffCreditId } });
      await expect(
        prisma.compOffCredit.create({
          data: {
            organizationId: orgId,
            employeeProfileId: emp1Id,
            branchId: branchAId,
            overtimeRecordId: c.overtimeRecordId,
            creditedUnits: 1,
            remainingUnits: 1,
            availableFrom: new Date('2026-12-16T00:00:00.000Z'),
          },
        }),
      ).rejects.toThrow();
    });

    it('S068 Verify partial compensatory use', async () => {
      await prisma.$transaction((tx) =>
        overtimeService.consumeCompOffCreditsTx(tx, orgId, emp1Id, crypto.randomUUID(), new Prisma.Decimal('0.5'), '2026-12-29'),
      );
      const after = await prisma.compOffCredit.findUniqueOrThrow({ where: { id: compOffCreditId } });
      expect(after.remainingUnits.toString()).toBe('0.5');
      expect(after.status).toBe('PARTIALLY_USED');
    });

    it('S069 Verify compensatory expiry', async () => {
      const exp = await prisma.compOffCredit.create({
        data: {
          organizationId: orgId,
          employeeProfileId: emp1Id,
          branchId: branchAId,
          creditedUnits: 1,
          remainingUnits: 1,
          availableFrom: new Date('2026-01-01T00:00:00.000Z'),
          expiresOn: new Date('2026-12-01T00:00:00.000Z'),
          status: 'ACTIVE',
        },
      });
      await overtimeService.expireCompOffCredits(orgId, '2026-12-29');
      const after = await prisma.compOffCredit.findUniqueOrThrow({ where: { id: exp.id } });
      expect(after.status).toBe('EXPIRED');
    });

    it('S070 Prevent paid overtime and compensatory double use', async () => {
      const c = await prisma.compOffCredit.findUniqueOrThrow({ where: { id: compOffCreditId } });
      const rec = await prisma.overtimeRecord.findUniqueOrThrow({ where: { id: c.overtimeRecordId! } });
      expect(rec.status).toBe('SETTLED_COMP_OFF');
      expect(rec.payrollReady).toBe(false);
    });

    // =========================================================================
    // LEAVE TYPES AND POLICIES (S071–S085)
    // =========================================================================

    it('S071 Create dynamic leave type', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/leave-types')
        .set(auth(saToken))
        .send({ leaveCode: 'CL', leaveName: 'Casual Leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      expect(res.status).toBe(201);
      defaultLeaveTypeId = res.body.data.id;
    });

    it('S072 Reject duplicate leave type', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/leave-types')
        .set(auth(saToken))
        .send({ leaveCode: 'cl', leaveName: 'casual leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DUPLICATE_LEAVE_TYPE');
    });

    it('S073 Create paid leave', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/leave-types')
        .set(auth(saToken))
        .send({ leaveCode: 'EL', leaveName: 'Earned Leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      expect(res.status).toBe(201);
      encashLeaveTypeId = res.body.data.id;
    });

    it('S074 Create unpaid leave', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/leave-types')
        .set(auth(saToken))
        .send({ leaveCode: 'LWP', leaveName: 'Leave Without Pay', paymentType: 'UNPAID', balanceUnit: 'DAYS', requiresBalance: false });
      expect(res.status).toBe(201);
      unpaidLeaveTypeId = res.body.data.id;
    });

    it('S075 Create partially paid leave', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/leave-types')
        .set(auth(saToken))
        .send({ leaveCode: 'PPL', leaveName: 'Partially Paid Leave', paymentType: 'PARTIALLY_PAID', paidPercentage: 50, balanceUnit: 'DAYS', requiresBalance: true });
      expect(res.status).toBe(201);
      partialLeaveTypeId = res.body.data.id;
    });

    it('S076 Create leave policy', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/leave-policies')
        .set(auth(saToken))
        .send({
          leaveTypeId: defaultLeaveTypeId,
          policyName: 'Default CL Policy',
          isOrgDefault: true,
          version: {
            effectiveFrom: '2026-01-01',
            effectiveTo: '2027-12-31',
            annualAllocation: 12,
            monthlyAccrual: 1,
            accrualFrequency: 'ANNUAL',
            halfDayAllowed: true,
            hourlyLeaveAllowed: true,
            minHourlyLeaveMinutes: 60,
            carryForwardAllowed: true,
            maxCarryForward: 5,
            carryForwardExpiryDays: 90,
            backdatedAllowed: true,
            medicalDocRequiredAfterDays: 3,
            approvalWorkflowId: leaveWorkflowId,
          },
        });
      expect(res.status).toBe(201);
      defaultLeavePolicyId = res.body.data.id;
      defaultLeavePolicyVerId = res.body.data.versions[0].id;
    });

    it('S077 Publish leave policy', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/leave-policies/${defaultLeavePolicyId}/versions/${defaultLeavePolicyVerId}/publish`)
        .set(auth(saToken));
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PUBLISHED');
    });

    it('S078 Preserve historical policy versions', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/leave-policies/${defaultLeavePolicyId}/versions`)
        .set(auth(saToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('S079 Verify branch-specific policy', async () => {
      const p = await request(app)
        .post('/api/v1/hrms/leave-policies')
        .set(auth(saToken))
        .send({
          leaveTypeId: defaultLeaveTypeId,
          policyName: 'Branch B CL Override',
          version: { effectiveFrom: '2026-01-01', eligibleBranchIds: [branchBId], annualAllocation: 18 },
        });
      await request(app).post(`/api/v1/hrms/leave-policies/${p.body.data.id}/versions/${p.body.data.versions[0].id}/publish`).set(auth(saToken));
      const eff = await request(app)
        .get(`/api/v1/hrms/leave-policies/effective?leaveTypeId=${defaultLeaveTypeId}&employeeProfileId=${emp1Id}&branchId=${branchBId}&date=2027-01-10`)
        .set(auth(saToken));
      expect(eff.status).toBe(200);
      expect(Number(eff.body.data.version.annualAllocation)).toBe(18);
    });

    it('S080 Verify department-specific eligibility', async () => {
      const p = await request(app)
        .post('/api/v1/hrms/leave-policies')
        .set(auth(saToken))
        .send({
          leaveTypeId: encashLeaveTypeId,
          policyName: 'Cardiology EL Policy',
          version: {
            effectiveFrom: '2026-01-01',
            eligibleDepartmentIds: [deptId],
            annualAllocation: 15,
            encashmentAllowed: true,
            encashmentMinRetainedBalance: 5,
            encashmentMaxUnits: 10,
            backdatedAllowed: true,
          },
        });
      await request(app).post(`/api/v1/hrms/leave-policies/${p.body.data.id}/versions/${p.body.data.versions[0].id}/publish`).set(auth(saToken));
      const eff = await request(app)
        .get(`/api/v1/hrms/leave-policies/effective?leaveTypeId=${encashLeaveTypeId}&employeeProfileId=${emp1Id}&branchId=${branchAId}&date=2027-01-10`)
        .set(auth(saToken));
      expect(eff.status).toBe(200);
      expect(eff.body.data.policy.policyName).toBe('Cardiology EL Policy');
    });

    it('S081 Verify employee probation eligibility', async () => {
      const lt = await request(app)
        .post('/api/v1/hrms/leave-types')
        .set(auth(saToken))
        .send({ leaveCode: 'PROB_N', leaveName: 'Non-Probation Leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      const p = await request(app)
        .post('/api/v1/hrms/leave-policies')
        .set(auth(saToken))
        .send({
          leaveTypeId: lt.body.data.id,
          policyName: 'Confirmed Only',
          version: { effectiveFrom: '2026-01-01', probationEligible: false, annualAllocation: 10 },
        });
      await request(app).post(`/api/v1/hrms/leave-policies/${p.body.data.id}/versions/${p.body.data.versions[0].id}/publish`).set(auth(saToken));
      const prev = await request(app)
        .post('/api/v1/hrms/me/leaves/preview')
        .set(auth(probEmpToken))
        .send({ leaveTypeId: lt.body.data.id, branchId: branchAId, fromDate: '2027-01-05', toDate: '2027-01-05' });
      expect(prev.status).toBe(403);
      expect(prev.body.code).toBe('PROBATION_INELIGIBLE');
    });

    it('S082 Verify joining-date proration', async () => {
      // probEmp joined 2026-11-01 -> 2 remaining months of 2026 (Nov, Dec)
      const lt = await request(app)
        .post('/api/v1/hrms/leave-types')
        .set(auth(saToken))
        .send({ leaveCode: 'PROR', leaveName: 'Prorated Leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      const p = await request(app)
        .post('/api/v1/hrms/leave-policies')
        .set(auth(saToken))
        .send({
          leaveTypeId: lt.body.data.id,
          policyName: 'Prorated Policy',
          version: { effectiveFrom: '2026-01-01', accrualFrequency: 'ANNUAL', annualAllocation: 12, joiningDateProration: true },
        });
      await request(app).post(`/api/v1/hrms/leave-policies/${p.body.data.id}/versions/${p.body.data.versions[0].id}/publish`).set(auth(saToken));
      await leaveLedgerService.processAccruals({ organizationId: orgId, periodKey: 'PROR-2026', asOfDateIso: '2026-12-29' });
      const acc = await prisma.leaveBalanceAccount.findUnique({
        where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: probEmpId, leaveTypeId: lt.body.data.id, leaveYearKey: '2026' } },
      });
      expect(Number(acc?.allocatedUnits)).toBe(2); // 12 * 2 / 12 = 2
    });

    it('S083 Prevent overlapping policy versions', async () => {
      const v2 = await request(app)
        .post(`/api/v1/hrms/leave-policies/${defaultLeavePolicyId}/versions`)
        .set(auth(saToken))
        .send({ effectiveFrom: '2027-06-01', effectiveTo: '2027-12-31', annualAllocation: 14 });
      const pub = await request(app)
        .post(`/api/v1/hrms/leave-policies/${defaultLeavePolicyId}/versions/${v2.body.data.id}/publish`)
        .set(auth(saToken));
      expect(pub.status).toBe(409);
      expect(pub.body.code).toBe('POLICY_VERSION_OVERLAP');
    });

    it('S084 Verify leave-year boundaries', async () => {
      const { computeLeaveYearKey } = await import('../../src/modules/hrms/leaves/leave-ledger.service.js');
      const fy = computeLeaveYearKey('2027-02-15', 'FINANCIAL_YEAR', 4, 1);
      expect(fy.leaveYearKey).toBe('FY2026-27');
      expect(fy.startIso).toBe('2026-04-01');
      expect(fy.endIso).toBe('2027-03-31');
    });

    it('S085 Verify policy authorization', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/leave-policies')
        .set(auth(emp1Token))
        .send({ leaveTypeId: defaultLeaveTypeId, policyName: 'Nope' });
      expect(res.status).toBe(403);
    });

    // =========================================================================
    // LEAVE BALANCE LEDGER (S086–S105)
    // =========================================================================

    it('S086 Allocate annual balance', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/leave-balances/${emp1Id}/adjust`)
        .set(auth(saToken))
        .send({ leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027', adjustmentType: 'OPENING_BALANCE', units: 12, reason: 'Annual 2027 allocation' });
      expect(res.status).toBe(200);
      expect(Number(res.body.data.availableUnits)).toBe(12);
    });

    let monthlyLtId = '';
    it('S087 Process monthly accrual', async () => {
      const lt = await request(app)
        .post('/api/v1/hrms/leave-types')
        .set(auth(saToken))
        .send({ leaveCode: 'ML_ACC', leaveName: 'Monthly Accrued Leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      monthlyLtId = lt.body.data.id;
      const p = await request(app)
        .post('/api/v1/hrms/leave-policies')
        .set(auth(saToken))
        .send({ leaveTypeId: monthlyLtId, policyName: 'Monthly Pol', version: { effectiveFrom: '2026-01-01', accrualFrequency: 'MONTHLY', monthlyAccrual: 1.5 } });
      await request(app).post(`/api/v1/hrms/leave-policies/${p.body.data.id}/versions/${p.body.data.versions[0].id}/publish`).set(auth(saToken));
      await leaveLedgerService.processAccruals({ organizationId: orgId, periodKey: '2026-12', asOfDateIso: '2026-12-29' });
      const acc = await prisma.leaveBalanceAccount.findUnique({
        where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp1Id, leaveTypeId: monthlyLtId, leaveYearKey: '2026' } },
      });
      expect(Number(acc?.allocatedUnits)).toBe(1.5);
    });

    it('S088 Prevent duplicate monthly accrual', async () => {
      await leaveLedgerService.processAccruals({ organizationId: orgId, periodKey: '2026-12', asOfDateIso: '2026-12-29' });
      const acc = await prisma.leaveBalanceAccount.findUnique({
        where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp1Id, leaveTypeId: monthlyLtId, leaveYearKey: '2026' } },
      });
      expect(Number(acc?.allocatedUnits)).toBe(1.5);
    });

    it('S089 Process leave carry forward', async () => {
      await request(app)
        .post(`/api/v1/hrms/leave-balances/${emp2Id}/adjust`)
        .set(auth(saToken))
        .send({ leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2025', adjustmentType: 'OPENING_BALANCE', units: 8, reason: '2025 remaining' });
      await leaveLedgerService.processYearClose({ organizationId: orgId, closingYearKey: '2025', nextYearKey: '2026', actorUserId: saUserId });
      const acc26 = await prisma.leaveBalanceAccount.findUnique({
        where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp2Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2026' } },
      });
      expect(Number(acc26?.carriedForwardUnits)).toBe(5); // capped at maxCarryForward=5
    });

    it('S090 Expire carry-forward balance', async () => {
      const lot = await prisma.leaveCreditLot.create({
        data: {
          organizationId: orgId,
          accountId: (await prisma.leaveBalanceAccount.findUniqueOrThrow({ where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp2Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2026' } } })).id,
          employeeProfileId: emp2Id,
          sourceType: 'CARRY_FORWARD',
          originalUnits: 2,
          remainingUnits: 2,
          effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
          expiresOn: new Date('2026-03-31T00:00:00.000Z'),
          isCarryForward: true,
          status: 'ACTIVE',
        },
      });
      await leaveLedgerService.expireCredits({ organizationId: orgId, asOfDateIso: '2026-12-29' });
      const after = await prisma.leaveCreditLot.findUniqueOrThrow({ where: { id: lot.id } });
      expect(after.status).toBe('EXPIRED');
    });

    it('S091 Verify leave credit expiry', async () => {
      const entry = await prisma.leaveLedgerEntry.findFirst({
        where: { organizationId: orgId, transactionType: 'CARRY_FORWARD_EXPIRY' },
      });
      expect(entry).toBeTruthy();
    });

    it('S092 Verify manual balance adjustment', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/leave-balances/${emp2Id}/adjust`)
        .set(auth(saToken))
        .send({ leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027', adjustmentType: 'MANUAL_CREDIT', units: 10, reason: 'Manual grant 2027' });
      expect(res.status).toBe(200);
      expect(Number(res.body.data.availableUnits)).toBe(10);
    });

    it('S093 Reject unauthorized balance adjustment', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/leave-balances/${emp2Id}/adjust`)
        .set(auth(adminAToken)) // Admin without explicit HR_LEAVE_BALANCE_ADJUSTMENT
        .send({ leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027', adjustmentType: 'MANUAL_CREDIT', units: 5, reason: 'Unauthorized' });
      expect(res.status).toBe(403);
    });

    let resLeaveId = '';
    it('S094 Verify pending leave reservation', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/leaves')
        .set(auth(emp1Token))
        .send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-04', toDate: '2027-01-04', durationType: 'FULL_DAY', reason: 'Reservation test', submitImmediately: true });
      expect(res.status).toBe(201);
      resLeaveId = res.body.data.id;
      const acc = await prisma.leaveBalanceAccount.findUniqueOrThrow({
        where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp1Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027' } },
      });
      expect(Number(acc.reservedUnits)).toBe(1);
      expect(Number(acc.availableUnits)).toBe(11);
    });

    it('S095 Prevent duplicate balance reservation', async () => {
      await expect(
        prisma.$transaction((tx) =>
          leaveLedgerService.reserveUnitsTx(tx, {
            organizationId: orgId,
            employeeProfileId: emp1Id,
            leaveTypeId: defaultLeaveTypeId,
            leaveYearKey: '2027',
            sourceEntityType: 'LeaveRequest',
            sourceEntityId: resLeaveId,
            units: 1,
          }),
        ),
      ).rejects.toMatchObject({ code: 'DUPLICATE_RESERVATION' });
    });

    it('S096 Release balance on rejection', async () => {
      const rej = await request(app)
        .post(`/api/v1/hrms/leaves/${resLeaveId}/reject`)
        .set(auth(mgrToken))
        .send({ reason: 'Cannot spare staff' });
      expect(rej.status).toBe(200);
      const acc = await prisma.leaveBalanceAccount.findUniqueOrThrow({
        where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp1Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027' } },
      });
      expect(Number(acc.reservedUnits)).toBe(0);
      expect(Number(acc.availableUnits)).toBe(12);
    });

    it('S097 Release balance on withdrawal', async () => {
      const cr = await request(app)
        .post('/api/v1/hrms/me/leaves')
        .set(auth(emp1Token))
        .send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-05', toDate: '2027-01-05', durationType: 'FULL_DAY', reason: 'Withdraw test', submitImmediately: true });
      const wd = await request(app).post(`/api/v1/hrms/me/leaves/${cr.body.data.id}/withdraw`).set(auth(emp1Token));
      expect(wd.status).toBe(200);
      const acc = await prisma.leaveBalanceAccount.findUniqueOrThrow({
        where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp1Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027' } },
      });
      expect(Number(acc.availableUnits)).toBe(12);
    });

    it('S098 Convert reservation to approved debit', async () => {
      const cr = await request(app)
        .post('/api/v1/hrms/me/leaves')
        .set(auth(emp1Token))
        .send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-06', toDate: '2027-01-06', durationType: 'FULL_DAY', reason: 'Approve debit test', submitImmediately: true });
      await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/approve`).set(auth(mgrToken)).send({});
      await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/approve`).set(auth(hrToken)).send({});
      const acc = await prisma.leaveBalanceAccount.findUniqueOrThrow({
        where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp1Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027' } },
      });
      expect(Number(acc.usedUnits)).toBe(1);
      expect(Number(acc.reservedUnits)).toBe(0);
      expect(Number(acc.availableUnits)).toBe(11);
    });

    it('S099 Prevent negative balance', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/leaves')
        .set(auth(emp1Token))
        .send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-02-01', toDate: '2027-02-20', durationType: 'FULL_DAY', reason: 'Exceeds balance', submitImmediately: true });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INSUFFICIENT_LEAVE_BALANCE');
    });

    it('S100 Verify configured negative balance limits', async () => {
      const lt = await request(app).post('/api/v1/hrms/leave-types').set(auth(saToken)).send({ leaveCode: 'NEG', leaveName: 'Negative Allowed', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      const p = await request(app).post('/api/v1/hrms/leave-policies').set(auth(saToken)).send({ leaveTypeId: lt.body.data.id, policyName: 'Neg Pol', version: { effectiveFrom: '2026-01-01', negativeBalanceAllowed: true, maxNegativeBalance: 2, backdatedAllowed: true } });
      await request(app).post(`/api/v1/hrms/leave-policies/${p.body.data.id}/versions/${p.body.data.versions[0].id}/publish`).set(auth(saToken));
      const ok = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: lt.body.data.id, branchId: branchAId, fromDate: '2027-03-01', toDate: '2027-03-02', durationType: 'FULL_DAY', reason: 'Within -2 limit', submitImmediately: true });
      expect(ok.status).toBe(201);
      const fail = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: lt.body.data.id, branchId: branchAId, fromDate: '2027-03-03', toDate: '2027-03-03', durationType: 'FULL_DAY', reason: 'Exceeds -2 limit', submitImmediately: true });
      expect(fail.status).toBe(409);
    });

    it('S101 Prevent concurrent overspending', async () => {
      const lt = await request(app).post('/api/v1/hrms/leave-types').set(auth(saToken)).send({ leaveCode: 'RACE', leaveName: 'Race Test Leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      await request(app).post(`/api/v1/hrms/leave-balances/${emp2Id}/adjust`).set(auth(saToken)).send({ leaveTypeId: lt.body.data.id, leaveYearKey: '2027', adjustmentType: 'OPENING_BALANCE', units: 1, reason: 'Only 1 day available' });
      const results = await Promise.all([
        prisma.$transaction((tx) => leaveLedgerService.reserveUnitsTx(tx, { organizationId: orgId, employeeProfileId: emp2Id, leaveTypeId: lt.body.data.id, leaveYearKey: '2027', sourceEntityType: 'LeaveRequest', sourceEntityId: crypto.randomUUID(), units: 1 })).then(() => 'OK').catch(() => 'FAIL'),
        prisma.$transaction((tx) => leaveLedgerService.reserveUnitsTx(tx, { organizationId: orgId, employeeProfileId: emp2Id, leaveTypeId: lt.body.data.id, leaveYearKey: '2027', sourceEntityType: 'LeaveRequest', sourceEntityId: crypto.randomUUID(), units: 1 })).then(() => 'OK').catch(() => 'FAIL'),
      ]);
      expect(results.sort()).toEqual(['FAIL', 'OK']);
    });

    it('S102 Verify ledger history', async () => {
      const entry = await prisma.leaveLedgerEntry.findFirstOrThrow({ where: { organizationId: orgId } });
      // Immutability trigger rejects UPDATE/DELETE on leave_ledger_entries
      await expect(prisma.$executeRaw`UPDATE "leave_ledger_entries" SET "units" = 999 WHERE "id" = ${entry.id}::uuid`).rejects.toThrow();
      const res = await request(app).get('/api/v1/hrms/me/leave-ledger').set(auth(emp1Token));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('S103 Verify leave year closure', async () => {
      const closure = await prisma.leaveYearClosure.findUnique({ where: { organizationId_leaveYearKey: { organizationId: orgId, leaveYearKey: '2025' } } });
      expect(closure).toBeTruthy();
      expect(closure!.processedEmployees).toBeGreaterThanOrEqual(1);
    });

    it('S104 Verify branch transfer balance preservation', async () => {
      // Employee assigned to both Branch A and Branch B shares one LeaveBalanceAccount per leave type + year
      const accounts = await prisma.leaveBalanceAccount.findMany({
        where: { organizationId: orgId, employeeProfileId: emp1Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027' },
      });
      expect(accounts).toHaveLength(1);
    });

    it('S105 Verify accurate fractional balance arithmetic', async () => {
      const lt = await request(app).post('/api/v1/hrms/leave-types').set(auth(saToken)).send({ leaveCode: 'FRAC', leaveName: 'Fractional Leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: true });
      await request(app).post(`/api/v1/hrms/leave-balances/${emp1Id}/adjust`).set(auth(saToken)).send({ leaveTypeId: lt.body.data.id, leaveYearKey: '2027', adjustmentType: 'OPENING_BALANCE', units: '1.5', reason: 'Fractional test' });
      await request(app).post(`/api/v1/hrms/leave-balances/${emp1Id}/adjust`).set(auth(saToken)).send({ leaveTypeId: lt.body.data.id, leaveYearKey: '2027', adjustmentType: 'MANUAL_DEBIT', units: '0.25', reason: 'Deduct quarter day' });
      const acc = await prisma.leaveBalanceAccount.findUniqueOrThrow({ where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp1Id, leaveTypeId: lt.body.data.id, leaveYearKey: '2027' } } });
      expect(Number(acc.availableUnits)).toBe(1.25);
    });

    // =========================================================================
    // LEAVE REQUESTS (S106–S130)
    // =========================================================================

    it('S106 Preview leave without balance mutation', async () => {
      const before = await prisma.leaveBalanceAccount.findUniqueOrThrow({ where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp1Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027' } } });
      const res = await request(app).post('/api/v1/hrms/me/leaves/preview').set(auth(emp1Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-11', toDate: '2027-01-15', durationType: 'FULL_DAY' });
      expect(res.status).toBe(200);
      expect(res.body.data.chargeableLeaveDays).toBe(5);
      const after = await prisma.leaveBalanceAccount.findUniqueOrThrow({ where: { id: before.id } });
      expect(after.availableUnits.toString()).toBe(before.availableUnits.toString());
    });

    let approvedMultiDayLeaveId = '';
    it('S107 Apply full-day leave', async () => {
      const res = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-11', toDate: '2027-01-11', durationType: 'FULL_DAY', reason: 'Personal day', submitImmediately: true });
      expect(res.status).toBe(201);
      expect(Number(res.body.data.totalLeaveUnits)).toBe(1);
    });

    it('S108 Apply first-half leave', async () => {
      const res = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-12', toDate: '2027-01-12', durationType: 'FIRST_HALF', reason: 'Morning errand', submitImmediately: true });
      expect(res.status).toBe(201);
      expect(Number(res.body.data.totalLeaveUnits)).toBe(0.5);
    });

    it('S109 Apply second-half leave', async () => {
      // Non-overlapping SECOND_HALF on same day as FIRST_HALF must be allowed!
      const res = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-12', toDate: '2027-01-12', durationType: 'SECOND_HALF', reason: 'Afternoon errand', submitImmediately: true });
      expect(res.status).toBe(201);
      expect(Number(res.body.data.totalLeaveUnits)).toBe(0.5);
    });

    it('S110 Apply hourly leave', async () => {
      const res = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-13', toDate: '2027-01-13', durationType: 'HOURLY', hourlyStartTime: '10:00', hourlyEndTime: '12:00', reason: 'Medical checkup', submitImmediately: false });
      expect(res.status).toBe(201);
      expect(Number(res.body.data.totalLeaveUnits)).toBe(0.25); // 120 / 480
    });

    it('S111 Apply multi-day leave', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/leaves')
        .set(auth(emp2Token))
        .field('leaveTypeId', defaultLeaveTypeId)
        .field('branchId', branchAId)
        .field('fromDate', '2027-01-18')
        .field('toDate', '2027-01-20')
        .field('durationType', 'FULL_DAY')
        .field('reason', 'Family trip')
        .field('submitImmediately', 'true')
        .attach('file', MIN_PDF, { filename: 'supporting.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(201);
      expect(Number(res.body.data.totalLeaveUnits)).toBe(3);
      approvedMultiDayLeaveId = res.body.data.id;
    });

    it('S112 Exclude weekly off according to policy', async () => {
      // 2027-01-08 (Fri) to 2027-01-11 (Mon) spans Sat/Sun weekly off
      const res = await request(app).post('/api/v1/hrms/me/leaves/preview').set(auth(emp2Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-08', toDate: '2027-01-11', durationType: 'FULL_DAY' });
      expect(res.status).toBe(200);
      expect(res.body.data.weeklyOffDays).toBe(2);
      expect(res.body.data.chargeableLeaveDays).toBe(2);
    });

    it('S113 Exclude holiday according to policy', async () => {
      const cal = await request(app).post('/api/v1/hrms/holiday-calendars').set(auth(saToken)).send({ calendarName: '2027 Main Calendar', year: 2027, maxOptionalHolidays: 1, optionalDeadline: '2027-12-31' });
      holidayCalendarId = cal.body.data.id;
      const hol = await request(app).post('/api/v1/hrms/holidays').set(auth(saToken)).send({ calendarId: holidayCalendarId, holidayName: 'New Year Test', holidayType: 'PUBLIC_HOLIDAY', startDate: '2027-01-26', endDate: '2027-01-26', isOrgWide: true, isPaid: true });
      orgHolidayId = hol.body.data.id;
      await request(app).post(`/api/v1/hrms/holidays/${orgHolidayId}/publish`).set(auth(saToken));
      const prev = await request(app).post('/api/v1/hrms/me/leaves/preview').set(auth(emp2Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-25', toDate: '2027-01-27', durationType: 'FULL_DAY' });
      expect(prev.status).toBe(200);
      expect(prev.body.data.holidayDays).toBe(1);
      expect(prev.body.data.chargeableLeaveDays).toBe(2);
    });

    it('S114 Validate configured sandwich policy', async () => {
      const lt = await request(app).post('/api/v1/hrms/leave-types').set(auth(saToken)).send({ leaveCode: 'SW', leaveName: 'Sandwich Leave', paymentType: 'PAID', balanceUnit: 'DAYS', requiresBalance: false });
      const p = await request(app).post('/api/v1/hrms/leave-policies').set(auth(saToken)).send({ leaveTypeId: lt.body.data.id, policyName: 'Sandwich Pol', version: { effectiveFrom: '2026-01-01', sandwichPolicyEnabled: true } });
      await request(app).post(`/api/v1/hrms/leave-policies/${p.body.data.id}/versions/${p.body.data.versions[0].id}/publish`).set(auth(saToken));
      const prev = await request(app).post('/api/v1/hrms/me/leaves/preview').set(auth(emp2Token)).send({ leaveTypeId: lt.body.data.id, branchId: branchAId, fromDate: '2027-01-08', toDate: '2027-01-11', durationType: 'FULL_DAY' });
      expect(prev.status).toBe(200);
      expect(prev.body.data.chargeableLeaveDays).toBe(4); // Fri + Sat + Sun + Mon
    });

    it('S115 Reject overlapping leave', async () => {
      const res = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-01-11', toDate: '2027-01-11', durationType: 'FULL_DAY', reason: 'Overlap test', submitImmediately: true });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('OVERLAPPING_LEAVE_REQUEST');
    });

    it('S116 Reject conflicting multi-branch leave', async () => {
      const res = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchBId, fromDate: '2027-01-11', toDate: '2027-01-11', durationType: 'FULL_DAY', reason: 'Cross branch overlap', submitImmediately: true });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('OVERLAPPING_LEAVE_REQUEST');
    });

    it('S117 Reject insufficient balance', async () => {
      const res = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp2Token)).send({ leaveTypeId: partialLeaveTypeId, branchId: branchAId, fromDate: '2027-04-01', toDate: '2027-04-01', durationType: 'FULL_DAY', reason: 'Zero balance', submitImmediately: true });
      expect([409]).toContain(res.status);
    });

    it('S118 Validate mandatory leave documents', async () => {
      const res = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp1Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-04-05', toDate: '2027-04-08', durationType: 'FULL_DAY', reason: '4 days needs medical doc', submitImmediately: true });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('LEAVE_DOCUMENT_REQUIRED');
    });

    it('S119 Reject invalid attachment', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/me/leaves')
        .set(auth(emp1Token))
        .field('leaveTypeId', defaultLeaveTypeId)
        .field('branchId', branchAId)
        .field('fromDate', '2027-04-05')
        .field('toDate', '2027-04-08')
        .field('durationType', 'FULL_DAY')
        .field('reason', 'Bad file')
        .attach('file', FAKE_HTML, { filename: 'evil.html', contentType: 'text/html' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_FILE_TYPE');
    });

    it('S120 Protect medical documents', async () => {
      const cr = await request(app)
        .post('/api/v1/hrms/me/leaves')
        .set(auth(emp1Token))
        .field('leaveTypeId', defaultLeaveTypeId)
        .field('branchId', branchAId)
        .field('fromDate', '2027-04-05')
        .field('toDate', '2027-04-08')
        .field('durationType', 'FULL_DAY')
        .field('reason', 'Medical doc privacy check')
        .field('submitImmediately', 'false')
        .attach('file', MIN_PDF, { filename: 'med.pdf', contentType: 'application/pdf' });
      expect(cr.status).toBe(201);
      const attId = cr.body.data.attachments[0].id;
      // Reporting manager MUST NOT automatically download medical attachment
      const denyMgr = await request(app).get(`/api/v1/hrms/leaves/${cr.body.data.id}/attachments/${attId}`).set(auth(mgrToken));
      expect(denyMgr.status).toBe(403);
      // HR Limited without HR_LEAVE_SENSITIVE_DOCUMENTS MUST NOT download medical attachment
      const denyHrLim = await request(app).get(`/api/v1/hrms/leaves/${cr.body.data.id}/attachments/${attId}`).set(auth(hrLimitedToken));
      expect(denyHrLim.status).toBe(403);
      // HR with HR_LEAVE_SENSITIVE_DOCUMENTS CAN download
      const allowHr = await request(app).get(`/api/v1/hrms/leaves/${cr.body.data.id}/attachments/${attId}`).set(auth(hrToken));
      expect(allowHr.status).toBe(200);
    });

    it('S121 Approve leave', async () => {
      await request(app).post(`/api/v1/hrms/leaves/${approvedMultiDayLeaveId}/approve`).set(auth(mgrToken)).send({});
      const fin = await request(app).post(`/api/v1/hrms/leaves/${approvedMultiDayLeaveId}/approve`).set(auth(hrToken)).send({});
      expect(fin.status).toBe(200);
      expect(fin.body.data.leaveRequest.status).toBe('APPROVED');
    });

    it('S122 Reject leave', async () => {
      const cr = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp2Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-05-03', toDate: '2027-05-03', durationType: 'FULL_DAY', reason: 'Reject test', submitImmediately: true });
      const rej = await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/reject`).set(auth(mgrToken)).send({ reason: 'Shift critical' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.leaveRequest.status).toBe('REJECTED');
    });

    it('S123 Cancel approved leave', async () => {
      const cr = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp2Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-05-04', toDate: '2027-05-04', durationType: 'FULL_DAY', reason: 'Cancel test', submitImmediately: true });
      await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/approve`).set(auth(mgrToken)).send({});
      await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/approve`).set(auth(hrToken)).send({});
      const c = await request(app).post(`/api/v1/hrms/me/leaves/${cr.body.data.id}/cancel`).set(auth(emp2Token)).send({ reason: 'Plans changed' });
      expect(c.status).toBe(200);
      expect(c.body.data.leaveRequest.status).toBe('CANCELLED');
    });

    it('S124 Partially cancel approved leave', async () => {
      const pc = await request(app).post(`/api/v1/hrms/me/leaves/${approvedMultiDayLeaveId}/partial-cancel`).set(auth(emp2Token)).send({ dates: ['2027-01-20'], reason: 'Returned early' });
      expect(pc.status).toBe(200);
      expect(pc.body.data.leaveRequest.status).toBe('PARTIALLY_CANCELLED');
      expect(Number(pc.body.data.restoredUnits)).toBe(1);
    });

    it('S125 Restore balance after cancellation', async () => {
      const acc = await prisma.leaveBalanceAccount.findUniqueOrThrow({ where: { employeeProfileId_leaveTypeId_leaveYearKey: { employeeProfileId: emp2Id, leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027' } } });
      expect(Number(acc.availableUnits)).toBe(8); // 10 - 3 + 1 restored = 8
    });

    it('S126 Verify leave encashment eligibility', async () => {
      await request(app).post(`/api/v1/hrms/leave-balances/${emp1Id}/adjust`).set(auth(saToken)).send({ leaveTypeId: encashLeaveTypeId, leaveYearKey: '2027', adjustmentType: 'OPENING_BALANCE', units: 15, reason: 'EL allocation' });
      const res = await request(app).get(`/api/v1/hrms/me/leave-encashment/eligibility?leaveTypeId=${encashLeaveTypeId}`).set(auth(emp1Token));
      expect(res.status).toBe(200);
      expect(res.body.data[0].maxEligibleUnits).toBe(10); // 15 - 5 retained = 10
    });

    it('S127 Prevent duplicate encashment reservation', async () => {
      const r1 = await request(app).post('/api/v1/hrms/me/leave-encashment').set(auth(emp1Token)).send({ leaveTypeId: encashLeaveTypeId, leaveYearKey: '2027', requestedUnits: 4, reason: 'Annual encashment' });
      expect(r1.status).toBe(201);
      const r2 = await request(app).post('/api/v1/hrms/me/leave-encashment').set(auth(emp1Token)).send({ leaveTypeId: encashLeaveTypeId, leaveYearKey: '2027', requestedUnits: 2, reason: 'Duplicate' });
      expect(r2.status).toBe(409);
      expect(r2.body.code).toBe('DUPLICATE_ENCASHMENT_REQUEST');
    });

    it('S128 Verify employee self-service', async () => {
      const res = await request(app).get('/api/v1/hrms/me/time-off-summary').set(auth(emp1Token));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data.balances)).toBe(true);
    });

    it('S129 Verify leave-related roster unavailability', async () => {
      const avail = await employeeAvailabilityService.isEmployeeAvailable(emp2Id, {
        startAt: new Date('2027-01-18T03:30:00.000Z'),
        endAt: new Date('2027-01-18T11:30:00.000Z'),
        branchId: branchAId,
      });
      expect(avail.available).toBe(false);
      expect(avail.reason).toBe('APPROVED_FULL_DAY_LEAVE');
    });

    it('S130 Verify approved leave prevents false absence', async () => {
      const eff = await effectiveAttendanceService.resolveEmployeeDay(orgId, emp2Id, '2027-01-18');
      expect(eff?.effectiveClassification).toBe('PAID_LEAVE');
    });

    // =========================================================================
    // HOLIDAY MANAGEMENT (S131–S145)
    // =========================================================================

    it('S131 Create organization holiday', async () => {
      const res = await request(app).post('/api/v1/hrms/holidays').set(auth(saToken)).send({ calendarId: holidayCalendarId, holidayName: 'Org Founding Day', holidayType: 'PUBLIC_HOLIDAY', startDate: '2027-08-15', endDate: '2027-08-15', isOrgWide: true, isPaid: true });
      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('DRAFT');
    });

    it('S132 Create branch holiday', async () => {
      const res = await request(app).post('/api/v1/hrms/holidays').set(auth(saToken)).send({ calendarId: holidayCalendarId, holidayName: 'Branch A Local Festival', holidayType: 'FESTIVAL', startDate: '2027-09-10', endDate: '2027-09-10', isOrgWide: false, branchIds: [branchAId], isPaid: true, dutyAllowed: true, overtimeEligible: true });
      expect(res.status).toBe(201);
      branchHolidayId = res.body.data.id;
    });

    it('S133 Create half-day holiday', async () => {
      const res = await request(app).post('/api/v1/hrms/holidays').set(auth(saToken)).send({ calendarId: holidayCalendarId, holidayName: 'Half Day Closure', holidayType: 'HALF_DAY', startDate: '2027-10-02', endDate: '2027-10-02', startTime: '13:00', endTime: '18:00', isOrgWide: true, isPaid: true });
      expect(res.status).toBe(201);
      expect(res.body.data.holidayType).toBe('HALF_DAY');
    });

    it('S134 Reject unauthorized holiday', async () => {
      const res = await request(app).post('/api/v1/hrms/holidays').set(auth(emp1Token)).send({ calendarId: holidayCalendarId, holidayName: 'Fake Holiday', holidayType: 'FESTIVAL', startDate: '2027-11-01', endDate: '2027-11-01' });
      expect(res.status).toBe(403);
    });

    it('S135 Publish holiday', async () => {
      const res = await request(app).post(`/api/v1/hrms/holidays/${branchHolidayId}/publish`).set(auth(saToken));
      expect(res.status).toBe(200);
      expect(res.body.data.holiday.status).toBe('PUBLISHED');
    });

    it('S136 Cancel holiday', async () => {
      const tmp = await request(app).post('/api/v1/hrms/holidays').set(auth(saToken)).send({ calendarId: holidayCalendarId, holidayName: 'Temp Closure', holidayType: 'EMERGENCY_CLOSURE', startDate: '2027-11-15', endDate: '2027-11-15', isOrgWide: true });
      const c = await request(app).post(`/api/v1/hrms/holidays/${tmp.body.data.id}/cancel`).set(auth(saToken)).send({ reason: 'Rescheduled operations' });
      expect(c.status).toBe(200);
      expect(c.body.data.status).toBe('CANCELLED');
    });

    it('S137 Select optional holiday', async () => {
      const o1 = await request(app).post('/api/v1/hrms/holidays').set(auth(saToken)).send({ calendarId: holidayCalendarId, holidayName: 'Optional One', holidayType: 'OPTIONAL', startDate: '2027-12-01', endDate: '2027-12-01', isOrgWide: true, isOptional: true });
      const o2 = await request(app).post('/api/v1/hrms/holidays').set(auth(saToken)).send({ calendarId: holidayCalendarId, holidayName: 'Optional Two', holidayType: 'OPTIONAL', startDate: '2027-12-02', endDate: '2027-12-02', isOrgWide: true, isOptional: true });
      optHoliday1Id = o1.body.data.id; optHoliday2Id = o2.body.data.id;
      await request(app).post(`/api/v1/hrms/holidays/${optHoliday1Id}/publish`).set(auth(saToken));
      await request(app).post(`/api/v1/hrms/holidays/${optHoliday2Id}/publish`).set(auth(saToken));
      const sel = await request(app).post(`/api/v1/hrms/me/holidays/optional/${optHoliday1Id}/select`).set(auth(emp1Token));
      expect(sel.status).toBe(201);
    });

    it('S138 Enforce optional holiday quota', async () => {
      // Calendar quota is 1, emp1 already selected optHoliday1Id
      const sel = await request(app).post(`/api/v1/hrms/me/holidays/optional/${optHoliday2Id}/select`).set(auth(emp1Token));
      expect(sel.status).toBe(409);
      expect(sel.body.code).toBe('OPTIONAL_HOLIDAY_QUOTA_EXCEEDED');
    });

    it('S139 Prevent duplicate optional selection', async () => {
      const sel = await request(app).post(`/api/v1/hrms/me/holidays/optional/${optHoliday1Id}/select`).set(auth(emp1Token));
      expect(sel.status).toBe(409);
      expect(sel.body.code).toBe('DUPLICATE_OPTIONAL_SELECTION');
    });

    it('S140 Verify holiday duty', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/holidays/${branchHolidayId}/duty-assignments`)
        .set(auth(hrToken))
        .send({ employeeProfileId: emp1Id, branchId: branchAId, dutyDate: '2027-09-10', dutyRole: 'Emergency Nurse', overtimeEligible: true, compensatoryOffEligible: true });
      expect(res.status).toBe(201);
    });

    it('S141 Verify holiday overtime integration', async () => {
      const att = await createAttDayWithSession({
        empId: emp1Id,
        branchId: branchAId,
        dutyDate: '2027-09-10',
        checkInIso: '2027-09-10T03:30:00.000Z',
        checkOutIso: '2027-09-10T11:30:00.000Z',
        userId: emp1UserId,
        requiredSeconds: 28800,
        extraSeconds: 0,
      });
      const det = await overtimeService.detectForAttendanceDay(orgId, att.day.id);
      expect(det?.record.overtimeCategory).toBe('PUBLIC_HOLIDAY');
      expect(det?.record.eligibleOvertimeSeconds).toBe(28800);
    });

    it('S142 Verify holiday bulk import preview', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/holidays/import/preview')
        .set(auth(saToken))
        .send({
          calendarId: holidayCalendarId,
          fileName: 'holidays.csv',
          rows: [
            { 'Holiday Name': 'Bulk Hol 1', 'Start Date': '2027-12-25', 'End Date': '2027-12-25', 'Holiday Type': 'PUBLIC_HOLIDAY', 'Branch Code': branchACode },
            { 'Holiday Name': 'Bad Row', 'Start Date': 'not-a-date', 'Holiday Type': 'PUBLIC_HOLIDAY' },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.data.validRows).toBe(1);
      expect(res.body.data.errorRows).toBe(1);
      const confirm = await request(app).post('/api/v1/hrms/holidays/import/confirm').set(auth(saToken)).send({ batchId: res.body.data.id });
      expect(confirm.status).toBe(200);
      const imported = await prisma.holiday.findFirst({ where: { organizationId: orgId, holidayName: 'Bulk Hol 1' } });
      expect(imported?.status).toBe('DRAFT'); // Never auto-published
    });

    it('S143 Verify holiday import authorization', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/holidays/import/preview')
        .set(auth(emp1Token))
        .send({ calendarId: holidayCalendarId, rows: [] });
      expect(res.status).toBe(403);
    });

    it('S144 Verify holiday calendar', async () => {
      const res = await request(app).get('/api/v1/hrms/holidays/calendar?year=2027').set(auth(hrToken));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    });

    it('S145 Verify roster conflict reporting', async () => {
      const roster = await prisma.dutyRoster.findFirstOrThrow({ where: { organizationId: orgId, status: 'PUBLISHED' } });
      await prisma.dutyRosterEntry.create({
        data: {
          organizationId: orgId,
          rosterId: roster.id,
          employeeProfileId: emp2Id,
          branchId: branchAId,
          dutyDate: new Date('2027-08-20T00:00:00.000Z'),
          timezone: 'Asia/Kolkata',
          dutyType: 'REGULAR',
          isPublishedActive: true,
          assignedBy: saUserId,
        },
      });
      const h = await request(app).post('/api/v1/hrms/holidays').set(auth(saToken)).send({ calendarId: holidayCalendarId, holidayName: 'Conflict Hol', holidayType: 'PUBLIC_HOLIDAY', startDate: '2027-08-20', endDate: '2027-08-20', isOrgWide: true });
      const aff = await request(app).get(`/api/v1/hrms/holidays/${h.body.data.id}/affected-rosters`).set(auth(saToken));
      expect(aff.status).toBe(200);
      expect(aff.body.data.affectedCount).toBeGreaterThanOrEqual(1);
      const pub = await request(app).post(`/api/v1/hrms/holidays/${h.body.data.id}/publish`).set(auth(saToken));
      expect(pub.status).toBe(200);
      expect(pub.body.data.affectedRosterCount).toBeGreaterThanOrEqual(1);
    });

    // =========================================================================
    // INTEGRATION AND SECURITY (S146–S160)
    // =========================================================================

    it('S146 Verify paid half-day leave plus attendance', async () => {
      const cr = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp2Token)).send({ leaveTypeId: defaultLeaveTypeId, branchId: branchAId, fromDate: '2027-05-10', toDate: '2027-05-10', durationType: 'SECOND_HALF', reason: 'Half day combo', submitImmediately: true });
      await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/approve`).set(auth(mgrToken)).send({});
      await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/approve`).set(auth(hrToken)).send({});
      await createAttDayWithSession({
        empId: emp2Id,
        branchId: branchAId,
        dutyDate: '2027-05-10',
        checkInIso: '2027-05-10T03:30:00.000Z',
        checkOutIso: '2027-05-10T07:30:00.000Z', // 4 hours worked
        userId: emp2UserId,
      });
      const eff = await effectiveAttendanceService.resolveEmployeeDay(orgId, emp2Id, '2027-05-10');
      expect(eff?.effectiveClassification).toBe('PRESENT');
      expect(Number(eff?.paidLeaveUnits)).toBe(0.5);
      expect(eff?.workedNetSeconds).toBe(14400);
    });

    it('S147 Verify unpaid leave attendance classification', async () => {
      const p = await request(app).post('/api/v1/hrms/leave-policies').set(auth(saToken)).send({ leaveTypeId: unpaidLeaveTypeId, policyName: 'LWP Pol', isOrgDefault: true, version: { effectiveFrom: '2026-01-01', backdatedAllowed: true } });
      await request(app).post(`/api/v1/hrms/leave-policies/${p.body.data.id}/versions/${p.body.data.versions[0].id}/publish`).set(auth(saToken));
      const cr = await request(app).post('/api/v1/hrms/me/leaves').set(auth(emp2Token)).send({ leaveTypeId: unpaidLeaveTypeId, branchId: branchAId, fromDate: '2027-05-11', toDate: '2027-05-11', durationType: 'FULL_DAY', reason: 'Unpaid test', submitImmediately: true });
      await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/approve`).set(auth(mgrToken)).send({});
      await request(app).post(`/api/v1/hrms/leaves/${cr.body.data.id}/approve`).set(auth(hrToken)).send({});
      const eff = await effectiveAttendanceService.resolveEmployeeDay(orgId, emp2Id, '2027-05-11');
      expect(eff?.effectiveClassification).toBe('UNPAID_LEAVE');
    });

    it('S148 Verify employee holiday work classification', async () => {
      const eff = await effectiveAttendanceService.resolveEmployeeDay(orgId, emp1Id, '2027-09-10');
      expect(eff?.effectiveClassification).toBe('HOLIDAY_WORKED');
      expect(eff?.isHoliday).toBe(true);
    });

    it('S149 Verify unresolved payroll readiness blockers', async () => {
      const res = await request(app).get(`/api/v1/hrms/attendance/payroll-summary?year=2026&month=12&employeeProfileId=${emp1Id}`).set(auth(hrToken));
      expect(res.status).toBe(200);
      expect(res.body.data.summaries[0].isReadyForPayroll).toBe(false);
      expect(res.body.data.summaries[0].blockingReasons.length).toBeGreaterThan(0);
    });

    it('S150 Verify payroll summary without salary calculation', async () => {
      const res = await request(app).get(`/api/v1/hrms/attendance/payroll-summary?year=2027&month=1&employeeProfileId=${emp2Id}`).set(auth(hrToken));
      expect(res.status).toBe(200);
      const s = res.body.data.summaries[0];
      expect(s).toHaveProperty('paidLeaveUnits');
      expect(s).toHaveProperty('approvedOvertimeSeconds');
      expect(s).not.toHaveProperty('netSalary');
      expect(s).not.toHaveProperty('grossSalary');
    });

    it('S151 Verify Phase 9 attendance API compatibility', async () => {
      const res = await request(app).get('/api/v1/hrms/attendance').set(auth(saToken));
      expect(res.status).toBe(200);
    });

    it('S152 Verify Super Admin permission', async () => {
      const res = await request(app).get('/api/v1/hrms/leave-types').set(auth(saToken));
      expect(res.status).toBe(200);
    });

    it('S153 Verify Admin branch isolation', async () => {
      // Admin A has no access to Branch B regularization requests
      const res = await request(app).get(`/api/v1/hrms/regularizations?branchId=${branchBId}`).set(auth(adminAToken));
      expect(res.status).toBe(403);
    });

    it('S154 Verify HR employee restricted permissions', async () => {
      // HR Limited has HR_LEAVE_MANAGEMENT READ only — cannot export or adjust balance
      const exp = await request(app).get('/api/v1/hrms/leaves/export?format=csv').set(auth(hrLimitedToken));
      expect(exp.status).toBe(403);
      const adj = await request(app).post(`/api/v1/hrms/leave-balances/${emp1Id}/adjust`).set(auth(hrLimitedToken)).send({ leaveTypeId: defaultLeaveTypeId, leaveYearKey: '2027', adjustmentType: 'MANUAL_CREDIT', units: 1, reason: 'Nope' });
      expect(adj.status).toBe(403);
    });

    it('S155 Verify reporting manager approval scope', async () => {
      const inbox = await request(app).get('/api/v1/hrms/approvals/inbox').set(auth(mgrToken));
      expect(inbox.status).toBe(200);
      const cal = await request(app).get('/api/v1/hrms/leaves/team-calendar').set(auth(mgrToken));
      expect(cal.status).toBe(200);
    });

    it('S156 Verify cross-organization isolation', async () => {
      const res = await request(app).get(`/api/v1/hrms/leave-types/${defaultLeaveTypeId}`).set(auth(org2SaToken));
      expect(res.status).toBe(404);
      const reg = await request(app).get(`/api/v1/hrms/regularizations/${uploadedRegId}`).set(auth(org2SaToken));
      expect(reg.status).toBe(404);
    });

    it('S157 Verify audit event creation', async () => {
      const actions = await prisma.auditLog.findMany({
        where: { organizationId: orgId, action: { in: ['APPROVAL_WORKFLOW_CREATED', 'LEAVE_TYPE_CREATED', 'ATTENDANCE_ADJUSTMENT_APPLIED', 'HOLIDAY_PUBLISHED', 'OVERTIME_APPROVED'] } },
      });
      expect(actions.length).toBeGreaterThanOrEqual(5);
    });

    it('S158 Verify scheduled job idempotency', async () => {
      const r1 = await leaveLedgerService.processAccruals({ organizationId: orgId, periodKey: 'IDEMP-2026-12', asOfDateIso: '2026-12-29' });
      const r2 = await leaveLedgerService.processAccruals({ organizationId: orgId, periodKey: 'IDEMP-2026-12', asOfDateIso: '2026-12-29' });
      expect(r1.skippedDueToLock).toBe(false);
      expect(r2.skippedDueToLock).toBe(false);
      if (!r2.skippedDueToLock) {
        expect(r2.result.credited).toBe(0);
      }
    });

    it('S159 Verify concurrent background execution', async () => {
      const lockName = `test_concurrent_lock_${uniq('L')}`;
      const [a, b] = await Promise.all([
        runWithJobLock(lockName, 'worker-1', 60_000, async () => {
          await new Promise((r) => setTimeout(r, 150));
          return 'w1';
        }),
        runWithJobLock(lockName, 'worker-2', 60_000, () => Promise.resolve('w2')),
      ]);
      const skippedCount = [a.skippedDueToLock, b.skippedDueToLock].filter(Boolean).length;
      expect(skippedCount).toBe(1);
    });

    it('S160 Verify development data preservation', async () => {
      if (!DEV_DB_URL || DEV_DB_URL === TEST_DB_URL) {
        expect(true).toBe(true);
        return;
      }
      const { Client } = await import('pg');
      const client = new Client({ connectionString: DEV_DB_URL });
      await client.connect();
      try {
        const leaveTypes = await client.query('SELECT COUNT(*)::int AS cnt FROM leave_types');
        const holidays = await client.query('SELECT COUNT(*)::int AS cnt FROM holidays');
        const otPolicies = await client.query('SELECT COUNT(*)::int AS cnt FROM overtime_policies');
        const punches = await client.query('SELECT COUNT(*)::int AS cnt FROM attendance_punches');
        expect(leaveTypes.rows[0].cnt).toBe(0);
        expect(holidays.rows[0].cnt).toBe(0);
        expect(otPolicies.rows[0].cnt).toBe(0);
        expect(punches.rows[0].cnt).toBe(0);
      } finally {
        await client.end();
      }
    });
  },
);
