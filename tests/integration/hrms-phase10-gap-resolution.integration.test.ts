import crypto from 'node:crypto';
import type { Transporter } from 'nodemailer';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { setTrustedClockForTesting as SetClockFn } from '../../src/modules/hrms/attendance/clock.js';
import type { emailService as EmailServiceInstance } from '../../src/services/email/email.service.js';
import type { computeAadhaarFingerprint as ComputeFpFn } from '../../src/utils/aadhaar.js';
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
  process.env.TRUST_PROXY = '1';
  process.env.LOGIN_RATE_LIMIT_MAX = '1000';
  process.env.GLOBAL_RATE_LIMIT_MAX = '20000';
}

let seq = 1;
function uniq(prefix: string): string {
  seq += 1;
  return `${prefix}-${seq}-${crypto.randomBytes(2).toString('hex')}`;
}

describe.skipIf(!HAS_SAFE_TEST_DB)(
  'Phase 10 Gap Resolution — Holiday Calendar Lifecycle & Optional Holiday Quota',
  () => {
    let app: ReturnType<typeof CreateAppFn>;
    let prisma: typeof PrismaClientInstance;
    let disconnectDatabase: typeof DisconnectDatabaseFn;
    let emailService: typeof EmailServiceInstance;
    let generateAccessToken: typeof GenerateAccessTokenFn;
    let computeAadhaarFingerprint: typeof ComputeFpFn;
    let setClock: typeof SetClockFn;

    const FIXED_NOW = new Date('2026-12-29T06:30:00.000Z'); // 2026-12-29 12:00 IST
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    let orgId = '';
    let org2Id = '';
    let saUserId = '';
    let saToken = '';
    let org2HrToken = '';
    let branchAId = '';
    let branchBId = '';
    let hrmsModuleId = '';
    let deptId = '';
    let desigId = '';

    let hrReadOnlyToken = '';
    let hrBranchAToken = '';
    let empAToken = '';
    let empAId = '';
    let empBToken = '';
    let empBId = '';
    let empConcurrentToken = '';
    let empQuotaDetailToken = '';
    let empQuotaDetailId = '';
    let empUnlimitedToken = '';
    let empDeadlineToken = '';
    let org2EmpToken = '';

    // Track test-specific calendar & holiday IDs
    let testYear = 2041;
    let emptyCalId = '';
    let mainCalId = '';
    let dupCalId = '';
    let branchBCalId = '';
    let optH1Id = '';
    let optH2Id = '';
    let optH3Id = '';
    let branchBOptHolidayId = '';
    let pastOptHolidayId = '';

    async function makeSessionToken(userId: string): Promise<string> {
      const sess = await prisma.authSession.create({
        data: { userId, expiresAt: new Date(Date.now() + 86400_000) },
      });
      return generateAccessToken({ userId, sessionId: sess.id }).token;
    }

    async function makeEmployee(opts: {
      organizationId: string;
      branchId: string;
      departmentId: string;
      designationId: string;
      fullName: string;
      createdBy: string;
    }) {
      const code = uniq('P10G');
      const user = await prisma.user.create({
        data: {
          organizationId: opts.organizationId,
          fullName: opts.fullName,
          email: `${code.toLowerCase()}@test.local`,
          mobile: `+919${String(Math.floor(100000000 + Math.random() * 899999999))}`,
          passwordHash: 'test-hash-not-used',
          isActive: true,
          mustChangePassword: false,
        },
      });
      const fp = computeAadhaarFingerprint(
        `${String(Math.floor(100000 + Math.random() * 899999))}${String(Math.floor(100000 + Math.random() * 899999))}`,
      );
      const emp = await prisma.employeeProfile.create({
        data: {
          userId: user.id,
          organizationId: opts.organizationId,
          employeeCode: code,
          gender: 'FEMALE',
          dateOfBirth: new Date('1992-05-10T00:00:00.000Z'),
          address: 'Test Hospital Staff Quarters',
          designation: 'Staff Nurse',
          joiningDate: new Date('2025-01-01T00:00:00.000Z'),
          employmentType: 'FULL_TIME',
          aadhaarLastFour: '4321',
          aadhaarFingerprint: fp,
          profilePhotoKey: `test/photo/${crypto.randomUUID()}.webp`,
          createdBy: opts.createdBy,
        },
      });
      await prisma.employeeDepartmentAssignment.create({
        data: {
          organizationId: opts.organizationId,
          employeeProfileId: emp.id,
          branchId: opts.branchId,
          departmentId: opts.departmentId,
          designationId: opts.designationId,
          isPrimary: true,
          effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
          assignedBy: opts.createdBy,
        },
      });
      const token = await makeSessionToken(user.id);
      return { user, emp, token };
    }

    async function makeBranch(organizationId: string, name: string, createdBy: string) {
      const code = uniq('BR').toUpperCase().slice(0, 12);
      return prisma.branch.create({
        data: {
          organizationId,
          branchCode: code,
          branchName: `${name} ${code}`,
          branchAddress: 'Hospital Campus',
          branchMobile: '+919800001234',
          branchEmail: `${code.toLowerCase()}@test.local`,
          branchImageKey: `test/br/${crypto.randomUUID()}.webp`,
          branchImageMimeType: 'image/webp',
          branchImageSize: 100,
          createdBy,
        },
      });
    }

    beforeAll(async () => {
      const appMod = await import('../../src/app.js');
      const dbMod = await import('../../src/config/database.js');
      const emailMod = await import('../../src/services/email/email.service.js');
      const tokenMod = await import('../../src/utils/token.js');
      const aadhaarMod = await import('../../src/utils/aadhaar.js');
      const clockMod = await import('../../src/modules/hrms/attendance/clock.js');

      app = appMod.createApp();
      prisma = dbMod.prisma;
      disconnectDatabase = dbMod.disconnectDatabase;
      emailService = emailMod.emailService;
      generateAccessToken = tokenMod.generateAccessToken;
      computeAadhaarFingerprint = aadhaarMod.computeAadhaarFingerprint;
      setClock = clockMod.setTrustedClockForTesting;

      emailService.setTransport({
        sendMail: () => Promise.resolve({ accepted: [], messageId: `mock-${crypto.randomUUID()}` }),
      } as unknown as Transporter);
      setClock({ now: () => FIXED_NOW });

      // Pick an isolated high year so this suite never collides with other test suites in the same test DB
      testYear = 2040 + Math.floor(Math.random() * 50);

      let sa = await prisma.user.findFirst({ where: { isSuperAdmin: true } });
      if (sa) {
        orgId = sa.organizationId;
      } else {
        const org1 = await prisma.organization.create({
          data: {
            name: `P10G Hospital ${uniq('O1')}`,
            email: `p10g-${uniq('o1')}@test.local`,
            phone: '+919999991001',
            address: 'Main Rd',
            city: 'Ranchi',
            state: 'Jharkhand',
            country: 'India',
            postalCode: '834001',
            timezone: 'Asia/Kolkata',
          },
        });
        orgId = org1.id;
        sa = await prisma.user.create({
          data: {
            organizationId: orgId,
            fullName: 'P10G Super Admin',
            email: `p10g-sa-${uniq('u')}@test.local`,
            passwordHash: 'test-hash',
            isSuperAdmin: true,
            isActive: true,
            mustChangePassword: false,
          },
        });
      }
      saUserId = sa.id;
      saToken = await makeSessionToken(sa.id);

      const branchA = await makeBranch(orgId, 'P10G Branch A', saUserId);
      const branchB = await makeBranch(orgId, 'P10G Branch B', saUserId);
      branchAId = branchA.id;
      branchBId = branchB.id;

      const existingCfg = await prisma.hrmsConfiguration.findUnique({ where: { organizationId: orgId } });
      if (existingCfg) {
        hrmsModuleId = existingCfg.erpModuleId;
      } else {
        const mod = await prisma.erpModule.create({
          data: { organizationId: orgId, moduleName: `HRMS ${uniq('M1')}`, createdBy: saUserId },
        });
        hrmsModuleId = mod.id;
        await prisma.hrmsConfiguration.create({
          data: { organizationId: orgId, erpModuleId: mod.id, configuredBy: saUserId },
        });
      }

      const dept = await prisma.department.create({
        data: {
          organizationId: orgId,
          departmentCode: uniq('DP').toUpperCase().slice(0, 12),
          departmentName: `Gap Test Dept ${uniq('D')}`,
          createdBy: saUserId,
        },
      });
      deptId = dept.id;
      const desig = await prisma.designation.create({
        data: {
          organizationId: orgId,
          departmentId: deptId,
          designationCode: uniq('DS').toUpperCase().slice(0, 12),
          designationName: `Gap Test Nurse ${uniq('G')}`,
          createdBy: saUserId,
        },
      });
      desigId = desig.id;

      // Org 2 setup for cross-org isolation
      const org2 = await prisma.organization.create({
        data: {
          name: `P10G Other Hospital ${uniq('O2')}`,
          email: `p10g-${uniq('o2')}@test.local`,
          phone: '+919999991002',
          address: 'Other Rd',
          city: 'Delhi',
          state: 'Delhi',
          country: 'India',
          postalCode: '110001',
          timezone: 'Asia/Kolkata',
        },
      });
      org2Id = org2.id;
      const org2Hr = await prisma.user.create({
        data: {
          organizationId: org2Id,
          fullName: 'Org2 Holiday HR',
          email: `p10g-o2hr-${uniq('u')}@test.local`,
          passwordHash: 'test-hash',
          isSuperAdmin: false,
          isActive: true,
          mustChangePassword: false,
        },
      });
      const org2Branch = await makeBranch(org2Id, 'Org2 Branch', org2Hr.id);
      const org2Mod = await prisma.erpModule.create({
        data: { organizationId: org2Id, moduleName: `HRMS ${uniq('M2')}`, createdBy: org2Hr.id },
      });
      await prisma.hrmsConfiguration.create({
        data: { organizationId: org2Id, erpModuleId: org2Mod.id, configuredBy: org2Hr.id },
      });
      const org2Dept = await prisma.department.create({
        data: {
          organizationId: org2Id,
          departmentCode: uniq('O2D').toUpperCase().slice(0, 12),
          departmentName: `Org2 Dept ${uniq('D')}`,
          createdBy: org2Hr.id,
        },
      });
      const org2Desig = await prisma.designation.create({
        data: {
          organizationId: org2Id,
          departmentId: org2Dept.id,
          designationCode: uniq('O2S').toUpperCase().slice(0, 12),
          designationName: `Org2 Staff ${uniq('S')}`,
          createdBy: org2Hr.id,
        },
      });
      const org2Emp = await makeEmployee({
        organizationId: org2Id,
        branchId: org2Branch.id,
        departmentId: org2Dept.id,
        designationId: org2Desig.id,
        fullName: 'Org2 Employee',
        createdBy: org2Hr.id,
      });
      org2EmpToken = org2Emp.token;
      await prisma.employeeModuleAssignment.create({
        data: {
          organizationId: org2Id,
          employeeProfileId: org2Emp.emp.id,
          branchId: org2Branch.id,
          moduleId: org2Mod.id,
          assignmentRole: 'HEAD',
          canRead: true,
          canWrite: true,
          assignedBy: org2Hr.id,
        },
      });
      await prisma.hrmsPermissionGrant.create({
        data: {
          organizationId: org2Id,
          userId: org2Hr.id,
          branchId: org2Branch.id,
          capability: 'HR_HOLIDAY_MANAGEMENT',
          canRead: true,
          canWrite: true,
          grantedBy: org2Hr.id,
        },
      });
      await prisma.hrmsPermissionGrant.create({
        data: {
          organizationId: org2Id,
          userId: org2Emp.user.id,
          branchId: org2Branch.id,
          capability: 'HR_HOLIDAY_MANAGEMENT',
          canRead: true,
          canWrite: true,
          grantedBy: org2Hr.id,
        },
      });
      org2HrToken = org2Emp.token;

      // Org1 HR read-only user
      const hrRO = await makeEmployee({
        organizationId: orgId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        fullName: 'HR Read Only',
        createdBy: saUserId,
      });
      await prisma.employeeModuleAssignment.create({
        data: {
          organizationId: orgId,
          employeeProfileId: hrRO.emp.id,
          branchId: branchAId,
          moduleId: hrmsModuleId,
          assignmentRole: 'EMPLOYEE',
          canRead: true,
          canWrite: false,
          assignedBy: saUserId,
        },
      });
      await prisma.hrmsPermissionGrant.create({
        data: {
          organizationId: orgId,
          userId: hrRO.user.id,
          branchId: branchAId,
          capability: 'HR_HOLIDAY_MANAGEMENT',
          canRead: true,
          canWrite: false,
          grantedBy: saUserId,
        },
      });
      hrReadOnlyToken = hrRO.token;

      // Org1 HR branch-A-only writer
      const hrA = await makeEmployee({
        organizationId: orgId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        fullName: 'HR Branch A Writer',
        createdBy: saUserId,
      });
      await prisma.employeeModuleAssignment.create({
        data: {
          organizationId: orgId,
          employeeProfileId: hrA.emp.id,
          branchId: branchAId,
          moduleId: hrmsModuleId,
          assignmentRole: 'HEAD',
          canRead: true,
          canWrite: true,
          assignedBy: saUserId,
        },
      });
      await prisma.hrmsPermissionGrant.create({
        data: {
          organizationId: orgId,
          userId: hrA.user.id,
          branchId: branchAId,
          capability: 'HR_HOLIDAY_MANAGEMENT',
          canRead: true,
          canWrite: true,
          grantedBy: saUserId,
        },
      });
      hrBranchAToken = hrA.token;

      // Standard employees
      const empA = await makeEmployee({
        organizationId: orgId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        fullName: 'Employee Branch A',
        createdBy: saUserId,
      });
      empAToken = empA.token;
      empAId = empA.emp.id;

      const empB = await makeEmployee({
        organizationId: orgId,
        branchId: branchBId,
        departmentId: deptId,
        designationId: desigId,
        fullName: 'Employee Branch B',
        createdBy: saUserId,
      });
      empBToken = empB.token;
      empBId = empB.emp.id;

      const empConc = await makeEmployee({
        organizationId: orgId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        fullName: 'Concurrent Selector',
        createdBy: saUserId,
      });
      empConcurrentToken = empConc.token;

      const empQ = await makeEmployee({
        organizationId: orgId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        fullName: 'Quota Detail Employee',
        createdBy: saUserId,
      });
      empQuotaDetailToken = empQ.token;
      empQuotaDetailId = empQ.emp.id;

      const empU = await makeEmployee({
        organizationId: orgId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        fullName: 'Unlimited Quota Employee',
        createdBy: saUserId,
      });
      empUnlimitedToken = empU.token;

      const empD = await makeEmployee({
        organizationId: orgId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        fullName: 'Deadline Employee',
        createdBy: saUserId,
      });
      empDeadlineToken = empD.token;
    });

    afterAll(async () => {
      setClock(null);
      await disconnectDatabase();
    });

    it('rejects duplicate holiday calendar name and year within the same organization', async () => {
      const name = `Gap Main Calendar ${testYear}`;
      const first = await request(app)
        .post('/api/v1/hrms/holiday-calendars')
        .set(auth(saToken))
        .send({
          calendarName: name,
          year: testYear,
          description: 'Initial calendar',
          maxOptionalHolidays: 2,
          optionalDeadline: `${testYear}-12-31`,
        });
      expect(first.status).toBe(201);
      mainCalId = first.body.data.id as string;

      const dup = await request(app)
        .post('/api/v1/hrms/holiday-calendars')
        .set(auth(saToken))
        .send({
          calendarName: name.toUpperCase(),
          year: testYear,
          maxOptionalHolidays: 1,
        });
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('DUPLICATE_HOLIDAY_CALENDAR');
    });

    it('updates an existing holiday calendar and records audit log metadata', async () => {
      const res = await request(app)
        .patch(`/api/v1/hrms/holiday-calendars/${mainCalId}`)
        .set(auth(saToken))
        .send({
          calendarName: `Gap Main Calendar Revised ${testYear}`,
          description: 'Updated description for hospital staff',
          maxOptionalHolidays: 3,
          optionalDeadline: `${testYear}-11-30`,
          reason: 'Annual quota revision',
        });
      expect(res.status).toBe(200);
      expect(res.body.data.calendarName).toBe(`Gap Main Calendar Revised ${testYear}`);
      expect(res.body.data.description).toBe('Updated description for hospital staff');
      expect(res.body.data.maxOptionalHolidays).toBe(3);

      const audit = await prisma.auditLog.findFirst({
        where: {
          organizationId: orgId,
          entityType: 'HolidayCalendar',
          entityId: mainCalId,
          action: 'HOLIDAY_UPDATED',
        },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit).not.toBeNull();
      const meta = audit?.metadata as Record<string, unknown>;
      expect(meta.calendarAction).toBe('CALENDAR_UPDATED');
      expect(meta.reason).toBe('Annual quota revision');
    });

    it('rejects empty PATCH body and duplicate rename on holiday calendar update', async () => {
      const empty = await request(app)
        .patch(`/api/v1/hrms/holiday-calendars/${mainCalId}`)
        .set(auth(saToken))
        .send({});
      expect(empty.status).toBe(422);

      const second = await request(app)
        .post('/api/v1/hrms/holiday-calendars')
        .set(auth(saToken))
        .send({
          calendarName: `Gap Secondary Calendar ${testYear}`,
          year: testYear,
          maxOptionalHolidays: 1,
        });
      expect(second.status).toBe(201);
      dupCalId = second.body.data.id as string;

      const renameDup = await request(app)
        .patch(`/api/v1/hrms/holiday-calendars/${dupCalId}`)
        .set(auth(saToken))
        .send({ calendarName: `Gap Main Calendar Revised ${testYear}` });
      expect(renameDup.status).toBe(409);
      expect(renameDup.body.code).toBe('DUPLICATE_HOLIDAY_CALENDAR');
    });

    it('archives, filters, and restores a holiday calendar with audit logging', async () => {
      const archive = await request(app)
        .post(`/api/v1/hrms/holiday-calendars/${dupCalId}/archive`)
        .set(auth(saToken))
        .send({ reason: 'Superseded by main calendar' });
      expect(archive.status).toBe(200);
      expect(archive.body.data.isActive).toBe(false);

      const activeOnly = await request(app)
        .get(`/api/v1/hrms/holiday-calendars?year=${testYear}&isActive=true`)
        .set(auth(saToken));
      expect(activeOnly.status).toBe(200);
      expect((activeOnly.body.data as Array<{ id: string }>).some((c) => c.id === dupCalId)).toBe(false);

      const inactiveOnly = await request(app)
        .get(`/api/v1/hrms/holiday-calendars?year=${testYear}&isActive=false`)
        .set(auth(saToken));
      expect(inactiveOnly.status).toBe(200);
      expect((inactiveOnly.body.data as Array<{ id: string }>).some((c) => c.id === dupCalId)).toBe(true);

      const restore = await request(app)
        .post(`/api/v1/hrms/holiday-calendars/${dupCalId}/restore`)
        .set(auth(saToken));
      expect(restore.status).toBe(200);
      expect(restore.body.data.isActive).toBe(true);

      const archivedAudit = await prisma.auditLog.findFirst({
        where: {
          organizationId: orgId,
          entityType: 'HolidayCalendar',
          entityId: dupCalId,
          action: 'HOLIDAY_CANCELLED',
        },
      });
      const restoredAudit = await prisma.auditLog.findFirst({
        where: {
          organizationId: orgId,
          entityType: 'HolidayCalendar',
          entityId: dupCalId,
          action: 'HOLIDAY_RESTORED',
        },
      });
      expect(archivedAudit).not.toBeNull();
      expect(restoredAudit).not.toBeNull();
    });

    it('deletes an unreferenced holiday calendar cleanly and records an audit log', async () => {
      const created = await request(app)
        .post('/api/v1/hrms/holiday-calendars')
        .set(auth(saToken))
        .send({
          calendarName: `Gap Disposable Calendar ${testYear}`,
          year: testYear + 1,
          maxOptionalHolidays: 0,
        });
      expect(created.status).toBe(201);
      emptyCalId = created.body.data.id as string;

      const del = await request(app)
        .delete(`/api/v1/hrms/holiday-calendars/${emptyCalId}`)
        .set(auth(saToken));
      expect(del.status).toBe(200);
      expect(del.body.data.deleted).toBe(true);

      const gone = await prisma.holidayCalendar.findUnique({ where: { id: emptyCalId } });
      expect(gone).toBeNull();

      const audit = await prisma.auditLog.findFirst({
        where: {
          organizationId: orgId,
          entityType: 'HolidayCalendar',
          entityId: emptyCalId,
          action: 'HOLIDAY_DELETED',
        },
      });
      expect(audit).not.toBeNull();
    });

    it('blocks unauthorized users and branch-mismatched HR admins from modifying calendars', async () => {
      const empPatch = await request(app)
        .patch(`/api/v1/hrms/holiday-calendars/${dupCalId}`)
        .set(auth(empAToken))
        .send({ description: 'Should fail' });
      expect(empPatch.status).toBe(403);

      const roDelete = await request(app)
        .delete(`/api/v1/hrms/holiday-calendars/${dupCalId}`)
        .set(auth(hrReadOnlyToken));
      expect(roDelete.status).toBe(403);

      // Create a calendar containing a branch-B-only holiday; HR with branch-A-only access must get 403
      const calB = await request(app)
        .post('/api/v1/hrms/holiday-calendars')
        .set(auth(saToken))
        .send({
          calendarName: `Gap Branch B Calendar ${testYear}`,
          year: testYear,
          maxOptionalHolidays: 1,
        });
      expect(calB.status).toBe(201);
      branchBCalId = calB.body.data.id as string;

      const holB = await request(app)
        .post('/api/v1/hrms/holidays')
        .set(auth(saToken))
        .send({
          calendarId: branchBCalId,
          holidayName: `Branch B Optional ${testYear}`,
          holidayType: 'OPTIONAL',
          startDate: `${testYear}-08-18`,
          endDate: `${testYear}-08-18`,
          isOrgWide: false,
          branchIds: [branchBId],
          isOptional: true,
        });
      expect(holB.status).toBe(201);
      branchBOptHolidayId = holB.body.data.id as string;
      await request(app).post(`/api/v1/hrms/holidays/${branchBOptHolidayId}/publish`).set(auth(saToken));

      const hrAPatch = await request(app)
        .patch(`/api/v1/hrms/holiday-calendars/${branchBCalId}`)
        .set(auth(hrBranchAToken))
        .send({ description: 'Cross-branch tampering' });
      expect(hrAPatch.status).toBe(403);
      expect(hrAPatch.body.code).toBe('CALENDAR_BRANCH_SCOPE_DENIED');

      const hrADel = await request(app)
        .delete(`/api/v1/hrms/holiday-calendars/${branchBCalId}`)
        .set(auth(hrBranchAToken));
      expect(hrADel.status).toBe(403);
      expect(hrADel.body.code).toBe('CALENDAR_BRANCH_SCOPE_DENIED');
    });

    it('prevents cross-organization access to holiday calendars and quota endpoints', async () => {
      const getCross = await request(app)
        .get(`/api/v1/hrms/holiday-calendars/${mainCalId}`)
        .set(auth(org2HrToken));
      expect(getCross.status).toBe(404);

      const patchCross = await request(app)
        .patch(`/api/v1/hrms/holiday-calendars/${mainCalId}`)
        .set(auth(org2HrToken))
        .send({ description: 'Cross-org edit' });
      expect(patchCross.status).toBe(404);

      const archiveCross = await request(app)
        .post(`/api/v1/hrms/holiday-calendars/${mainCalId}/archive`)
        .set(auth(org2HrToken));
      expect(archiveCross.status).toBe(404);

      const delCross = await request(app)
        .delete(`/api/v1/hrms/holiday-calendars/${mainCalId}`)
        .set(auth(org2HrToken));
      expect(delCross.status).toBe(404);

      const quotaCross = await request(app)
        .get(`/api/v1/hrms/me/holidays/optional/quota?calendarId=${mainCalId}`)
        .set(auth(org2EmpToken));
      expect(quotaCross.status).toBe(404);
      expect(quotaCross.body.code).toBe('HOLIDAY_CALENDAR_NOT_FOUND');
    });

    it('blocks deletion when dependent holidays, selections, duty assignments, or imports exist without cascading', async () => {
      // Seed 3 optional holidays inside mainCalId
      const mkOpt = async (name: string, date: string) => {
        const c = await request(app)
          .post('/api/v1/hrms/holidays')
          .set(auth(saToken))
          .send({
            calendarId: mainCalId,
            holidayName: name,
            holidayType: 'OPTIONAL',
            startDate: date,
            endDate: date,
            isOrgWide: true,
            isOptional: true,
            dutyAllowed: true,
          });
        expect(c.status).toBe(201);
        const pub = await request(app)
          .post(`/api/v1/hrms/holidays/${c.body.data.id}/publish`)
          .set(auth(saToken));
        expect(pub.status).toBe(200);
        return c.body.data.id as string;
      };

      optH1Id = await mkOpt(`Gap Opt 1 ${testYear}`, `${testYear}-03-10`);
      optH2Id = await mkOpt(`Gap Opt 2 ${testYear}`, `${testYear}-04-14`);
      optH3Id = await mkOpt(`Gap Opt 3 ${testYear}`, `${testYear}-05-21`);

      // Add a selection, a duty assignment, and an import batch referencing mainCalId
      const sel = await request(app)
        .post(`/api/v1/hrms/me/holidays/optional/${optH1Id}/select`)
        .set(auth(empAToken));
      expect(sel.status).toBe(201);

      const duty = await request(app)
        .post(`/api/v1/hrms/holidays/${optH1Id}/duty-assignments`)
        .set(auth(saToken))
        .send({
          employeeProfileId: empAId,
          branchId: branchAId,
          dutyDate: `${testYear}-03-10`,
          dutyRole: 'On-Call Nurse',
          overtimeEligible: true,
          compensatoryOffEligible: true,
        });
      expect(duty.status).toBe(201);

      await prisma.holidayImportBatch.create({
        data: {
          organizationId: orgId,
          calendarId: mainCalId,
          uploadedBy: saUserId,
          fileName: 'dep-test.csv',
          totalRows: 1,
          validRows: 1,
          errorRows: 0,
          previewData: [],
          errors: [],
          status: 'PREVIEWED',
        },
      });

      // Attempt year change that conflicts with existing holidays
      const badYear = await request(app)
        .patch(`/api/v1/hrms/holiday-calendars/${mainCalId}`)
        .set(auth(saToken))
        .send({ year: testYear + 5 });
      expect(badYear.status).toBe(409);
      expect(badYear.body.code).toBe('HOLIDAY_CALENDAR_YEAR_CONFLICT');

      // Attempt delete — must fail 409 and report all dependencies
      const del = await request(app)
        .delete(`/api/v1/hrms/holiday-calendars/${mainCalId}`)
        .set(auth(saToken));
      expect(del.status).toBe(409);
      expect(del.body.code).toBe('HOLIDAY_CALENDAR_HAS_DEPENDENCIES');
      const fields = (del.body.errors as Array<{ field: string }>).map((e) => e.field);
      expect(fields).toContain('holidays');
      expect(fields).toContain('optionalHolidaySelections');
      expect(fields).toContain('holidayDutyAssignments');
      expect(fields).toContain('holidayImportBatches');

      // Verify historical records are completely preserved
      expect(await prisma.holidayCalendar.findUnique({ where: { id: mainCalId } })).not.toBeNull();
      expect(await prisma.holiday.count({ where: { calendarId: mainCalId } })).toBe(3);
      expect(await prisma.optionalHolidaySelection.count({ where: { calendarId: mainCalId } })).toBe(1);
    });

    it('rejects lowering maxOptionalHolidays below active employee selections', async () => {
      // empQuotaDetail selects 2 optional holidays in mainCalId (quota is currently 3)
      const s1 = await request(app)
        .post(`/api/v1/hrms/me/holidays/optional/${optH1Id}/select`)
        .set(auth(empQuotaDetailToken));
      expect(s1.status).toBe(201);
      const s2 = await request(app)
        .post(`/api/v1/hrms/me/holidays/optional/${optH2Id}/select`)
        .set(auth(empQuotaDetailToken));
      expect(s2.status).toBe(201);

      const lower = await request(app)
        .patch(`/api/v1/hrms/holiday-calendars/${mainCalId}`)
        .set(auth(saToken))
        .send({ maxOptionalHolidays: 1 });
      expect(lower.status).toBe(409);
      expect(lower.body.code).toBe('OPTIONAL_HOLIDAY_QUOTA_CONFLICT');
    });

    it('calculates accurate optional holiday quota including used vs upcoming vs remaining counts', async () => {
      // Insert one past optional holiday (endDate before FIXED_NOW 2026-12-29) into mainCalId directly to verify usedCount distinction
      const pastHol = await prisma.holiday.create({
        data: {
          organizationId: orgId,
          calendarId: mainCalId,
          holidayName: `Gap Past Optional ${testYear}`,
          holidayType: 'OPTIONAL',
          startDate: new Date('2026-01-15T00:00:00.000Z'),
          endDate: new Date('2026-01-15T00:00:00.000Z'),
          isOrgWide: true,
          isOptional: true,
          status: 'PUBLISHED',
          createdBy: saUserId,
          publishedAt: new Date('2025-12-01T00:00:00.000Z'),
        },
      });
      pastOptHolidayId = pastHol.id;

      await prisma.optionalHolidaySelection.create({
        data: {
          organizationId: orgId,
          holidayId: pastOptHolidayId,
          calendarId: mainCalId,
          employeeProfileId: empQuotaDetailId,
          status: 'SELECTED',
        },
      });

      const quotaRes = await request(app)
        .get(`/api/v1/hrms/me/holidays/optional/quota?calendarId=${mainCalId}`)
        .set(auth(empQuotaDetailToken));
      expect(quotaRes.status).toBe(200);
      expect(quotaRes.body.data.calendarId).toBe(mainCalId);
      expect(quotaRes.body.data.year).toBe(testYear);
      expect(quotaRes.body.data.totalAllowed).toBe(3);
      expect(quotaRes.body.data.isUnlimited).toBe(false);
      expect(quotaRes.body.data.selectedCount).toBe(3);
      expect(quotaRes.body.data.usedCount).toBe(1);
      expect(quotaRes.body.data.upcomingSelectedCount).toBe(2);
      expect(quotaRes.body.data.pendingCount).toBe(0);
      expect(quotaRes.body.data.remainingAllowance).toBe(0);
      expect(quotaRes.body.data.canSelectMore).toBe(false);

      // Trying to select a 4th must fail with quota exhaustion
      const exhausted = await request(app)
        .post(`/api/v1/hrms/me/holidays/optional/${optH3Id}/select`)
        .set(auth(empQuotaDetailToken));
      expect(exhausted.status).toBe(409);
      expect(exhausted.body.code).toBe('OPTIONAL_HOLIDAY_QUOTA_EXCEEDED');
    });

    it('preserves backward-compatible array format on GET /me/holidays/optional while exposing quota and metadata', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/me/holidays/optional?calendarId=${mainCalId}`)
        .set(auth(empAToken));
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(3);

      const h1 = (res.body.data as Array<Record<string, unknown>>).find((h) => h.id === optH1Id);
      const h2 = (res.body.data as Array<Record<string, unknown>>).find((h) => h.id === optH2Id);
      expect(h1).toBeDefined();
      expect(h1?.isSelected).toBe(true);
      expect(h1?.selectionStatus).toBe('SELECTED');
      expect((h1?.quota as Record<string, unknown>)?.totalAllowed).toBe(3);
      expect((h1?.quota as Record<string, unknown>)?.selectedCount).toBe(1);
      expect((h1?.quota as Record<string, unknown>)?.remainingAllowance).toBe(2);
      expect((h1?.quota as Record<string, unknown>)?.canSelectMore).toBe(true);
      expect(h2?.isSelected).toBe(false);
      expect(h2?.selectionStatus).toBeNull();

      // Top-level meta exposes quota summary cleanly even when consumers only read meta
      expect(res.body.meta?.quota?.calendarId).toBe(mainCalId);
      expect(res.body.meta?.quota?.remainingAllowance).toBe(2);
      expect(Array.isArray(res.body.meta?.quotas)).toBe(true);

      // Existing self-service holiday routes stay unchanged
      const selfAll = await request(app).get('/api/v1/hrms/me/holidays').set(auth(empAToken));
      expect(selfAll.status).toBe(200);
      expect(Array.isArray(selfAll.body.data)).toBe(true);
    });

    it('enforces branch eligibility, archived calendar guard, deadline guard, and unlimited quota reporting', async () => {
      // Branch A employee cannot select Branch B optional holiday
      const wrongBranch = await request(app)
        .post(`/api/v1/hrms/me/holidays/optional/${branchBOptHolidayId}/select`)
        .set(auth(empAToken));
      expect(wrongBranch.status).toBe(403);
      expect(wrongBranch.body.code).toBe('HOLIDAY_BRANCH_NOT_ELIGIBLE');

      // Branch B employee can select Branch B optional holiday
      const rightBranch = await request(app)
        .post(`/api/v1/hrms/me/holidays/optional/${branchBOptHolidayId}/select`)
        .set(auth(empBToken));
      expect(rightBranch.status).toBe(201);
      expect(empBId.length).toBeGreaterThan(0);

      // Unlimited calendar (maxOptionalHolidays = 0)
      const unlimCal = await request(app)
        .post('/api/v1/hrms/holiday-calendars')
        .set(auth(saToken))
        .send({
          calendarName: `Gap Unlimited Calendar ${testYear}`,
          year: testYear,
          maxOptionalHolidays: 0,
        });
      expect(unlimCal.status).toBe(201);
      const unlimQuota = await request(app)
        .get(`/api/v1/hrms/me/holidays/optional/quota?calendarId=${unlimCal.body.data.id}`)
        .set(auth(empUnlimitedToken));
      expect(unlimQuota.status).toBe(200);
      expect(unlimQuota.body.data.isUnlimited).toBe(true);
      expect(unlimQuota.body.data.totalAllowed).toBeNull();
      expect(unlimQuota.body.data.remainingAllowance).toBeNull();
      expect(unlimQuota.body.data.canSelectMore).toBe(true);

      // Archived calendar rejects new selection and reports canSelectMore = false
      const archCal = await request(app)
        .post('/api/v1/hrms/holiday-calendars')
        .set(auth(saToken))
        .send({
          calendarName: `Gap Archived Sel Calendar ${testYear}`,
          year: testYear,
          maxOptionalHolidays: 2,
          optionalDeadline: '2026-06-01', // past FIXED_NOW
        });
      expect(archCal.status).toBe(201);
      const archHol = await request(app)
        .post('/api/v1/hrms/holidays')
        .set(auth(saToken))
        .send({
          calendarId: archCal.body.data.id,
          holidayName: `Gap Deadline Opt ${testYear}`,
          holidayType: 'OPTIONAL',
          startDate: `${testYear}-10-02`,
          endDate: `${testYear}-10-02`,
          isOrgWide: true,
          isOptional: true,
        });
      await request(app).post(`/api/v1/hrms/holidays/${archHol.body.data.id}/publish`).set(auth(saToken));

      const deadlineQuota = await request(app)
        .get(`/api/v1/hrms/me/holidays/optional/quota?calendarId=${archCal.body.data.id}`)
        .set(auth(empDeadlineToken));
      expect(deadlineQuota.status).toBe(200);
      expect(deadlineQuota.body.data.isDeadlinePassed).toBe(true);
      expect(deadlineQuota.body.data.canSelectMore).toBe(false);

      await request(app)
        .post(`/api/v1/hrms/holiday-calendars/${archCal.body.data.id}/archive`)
        .set(auth(saToken));

      const archSel = await request(app)
        .post(`/api/v1/hrms/me/holidays/optional/${archHol.body.data.id}/select`)
        .set(auth(empDeadlineToken));
      expect(archSel.status).toBe(409);
      expect(archSel.body.code).toBe('HOLIDAY_CALENDAR_ARCHIVED');
    });

    it('prevents concurrent optional holiday selections from bypassing quota', async () => {
      const concCal = await request(app)
        .post('/api/v1/hrms/holiday-calendars')
        .set(auth(saToken))
        .send({
          calendarName: `Gap Concurrent Calendar ${testYear}`,
          year: testYear,
          maxOptionalHolidays: 1,
          optionalDeadline: `${testYear}-12-31`,
        });
      expect(concCal.status).toBe(201);
      const concCalId = concCal.body.data.id as string;

      const holIds: string[] = [];
      for (let i = 1; i <= 5; i += 1) {
        const h = await request(app)
          .post('/api/v1/hrms/holidays')
          .set(auth(saToken))
          .send({
            calendarId: concCalId,
            holidayName: `Gap Conc Opt ${i} ${testYear}`,
            holidayType: 'OPTIONAL',
            startDate: `${testYear}-07-0${i}`,
            endDate: `${testYear}-07-0${i}`,
            isOrgWide: true,
            isOptional: true,
          });
        expect(h.status).toBe(201);
        await request(app).post(`/api/v1/hrms/holidays/${h.body.data.id}/publish`).set(auth(saToken));
        holIds.push(h.body.data.id as string);
      }

      const results = await Promise.all(
        holIds.map((hid) =>
          request(app)
            .post(`/api/v1/hrms/me/holidays/optional/${hid}/select`)
            .set(auth(empConcurrentToken)),
        ),
      );

      const succeeded = results.filter((r) => r.status === 201);
      const rejected = results.filter(
        (r) => r.status === 409 && r.body.code === 'OPTIONAL_HOLIDAY_QUOTA_EXCEEDED',
      );
      expect(succeeded).toHaveLength(1);
      expect(rejected).toHaveLength(4);

      const finalQuota = await request(app)
        .get(`/api/v1/hrms/me/holidays/optional/quota?calendarId=${concCalId}`)
        .set(auth(empConcurrentToken));
      expect(finalQuota.status).toBe(200);
      expect(finalQuota.body.data.selectedCount).toBe(1);
      expect(finalQuota.body.data.remainingAllowance).toBe(0);
      expect(finalQuota.body.data.canSelectMore).toBe(false);
    });
  },
);
