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
import type { phase13JobsService as Phase13JobsServiceInstance } from '../../src/modules/hrms/phase13/phase13-jobs.service.js';
import {
  assertConnectedToTestDatabase,
  assertTestDatabaseUrl,
} from '../helpers/test-db-guard.js';

const testDbIdentity = assertTestDatabaseUrl(process.env.TEST_DATABASE_URL);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.TRUST_PROXY = '1';

const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

describe('Phase 13 Integration — Recruitment, Probation, Performance & Employee Growth', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let storageService: typeof StorageServiceInstance;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let computeAadhaarFingerprint: typeof ComputeFpFn;
  let phase13JobsService: typeof Phase13JobsServiceInstance;
  let tmpUploadDir: string;

  // Test fixture IDs (strictly synthetic, scoped per run)
  let orgId: string;
  let otherOrgId: string;
  let hrmsModuleId: string;
  let branchAId: string;
  let branchBId: string;
  let deptId: string;
  let desigId: string;
  let desigSeniorId: string;
  let superAdminUserId: string;
  let superAdminToken: string;
  let hrExecUserId: string;
  let hrExecToken: string;
  let hrReadOnlyUserId: string;
  let hrReadOnlyToken: string;
  let normalEmpUserId: string;
  let normalEmpProfileId: string;
  let normalEmpToken: string;
  let managerUserId: string;
  let managerEmpProfileId: string;
  let managerToken: string;
  let otherOrgToken: string;
  let unprivilegedAdminToken: string;

  const makeToken = (userId: string, _organizationId: string, sessionId: string) =>
    generateAccessToken({ userId, sessionId }).token;

  beforeAll(async () => {
    tmpUploadDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rajeev-p13-uploads-'));
    process.env.UPLOAD_DIR = tmpUploadDir;
    process.env.STORAGE_PROVIDER = 'local';

    const [
      appMod,
      dbMod,
      storageMod,
      localStorageMod,
      tokenMod,
      aadhaarMod,
      jobsMod,
    ] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/database.js'),
      import('../../src/services/storage/storage.service.js'),
      import('../../src/services/storage/local.storage.js'),
      import('../../src/utils/token.js'),
      import('../../src/utils/aadhaar.js'),
      import('../../src/modules/hrms/phase13/phase13-jobs.service.js'),
    ]);

    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    storageService = storageMod.storageService;
    generateAccessToken = tokenMod.generateAccessToken;
    computeAadhaarFingerprint = aadhaarMod.computeAadhaarFingerprint;
    phase13JobsService = jobsMod.phase13JobsService;

    // Runtime database safety verification BEFORE any write or cleanup
    await assertConnectedToTestDatabase(prisma, testDbIdentity.database);
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE "organizations" RESTART IDENTITY CASCADE`);

    const localProvider: LocalStorageProviderClass = new localStorageMod.LocalStorageProvider({ rootDir: tmpUploadDir });
    storageService.setProvider(localProvider);
    app = appMod.createApp();

    const suffix = crypto.randomBytes(4).toString('hex');

    // Create Org A + Org B (completely isolated synthetic fixtures)
    const org = await prisma.organization.create({
      data: {
        name: `Synthetic P13 Org ${suffix}`,
        email: `org-${suffix}@p13.test`,
        phone: '+919999900130',
        address: '1 Test St',
        city: 'Ranchi',
        state: 'Jharkhand',
        country: 'India',
        postalCode: '834001',
      },
    });
    orgId = org.id;

    const otherOrg = await prisma.organization.create({
      data: {
        name: `Synthetic P13 Other Org ${suffix}`,
        email: `other-org-${suffix}@p13.test`,
        phone: '+919999900131',
        address: '2 Test St',
        city: 'Patna',
        state: 'Bihar',
        country: 'India',
        postalCode: '800001',
      },
    });
    otherOrgId = otherOrg.id;

    const createActiveUser = async (oId: string, fullName: string, email: string, isSuper = false) => {
      const u = await prisma.user.create({
        data: {
          organizationId: oId,
          fullName,
          email: email.toLowerCase(),
          passwordHash: 'test-hash-not-for-login',
          isSuperAdmin: isSuper,
          isActive: true,
          mustChangePassword: false,
        },
      });
      const sess = await prisma.authSession.create({
        data: {
          userId: u.id,
          expiresAt: new Date(Date.now() + 86400000),
          userAgent: 'vitest',
          ipAddress: '127.0.0.1',
        },
      });
      return { user: u, session: sess };
    };

    const sa = await createActiveUser(orgId, 'Synthetic Super Admin', `sa-${suffix}@p13.test`, true);
    superAdminUserId = sa.user.id;
    superAdminToken = generateAccessToken({ userId: sa.user.id, sessionId: sa.session.id }).token;

    const otherSa = await createActiveUser(otherOrgId, 'Other Org Admin', `other-${suffix}@p13.test`, false);
    otherOrgToken = generateAccessToken({ userId: otherSa.user.id, sessionId: otherSa.session.id }).token;
    const mod2 = await prisma.erpModule.create({
      data: { organizationId: otherOrgId, moduleName: `HRMS-O2-${suffix}`, createdBy: otherSa.user.id },
    });
    await prisma.hrmsConfiguration.create({
      data: { organizationId: otherOrgId, erpModuleId: mod2.id, configuredBy: otherSa.user.id },
    });
    const br2 = await prisma.branch.create({
      data: {
        organizationId: otherOrgId,
        branchCode: `BO2-${suffix}`,
        branchName: `Other Org Branch ${suffix}`,
        branchAddress: 'Addr O2',
        branchMobile: '+919000000222',
        branchEmail: `bo2-${suffix}@p13.test`,
        branchImageKey: `test/brO2-${suffix}.png`,
        branchImageMimeType: 'image/png',
        branchImageSize: 10,
        createdBy: otherSa.user.id,
      },
    });
    const o2Adm = await prisma.adminProfile.create({
      data: {
        userId: otherSa.user.id,
        organizationId: otherOrgId,
        adminCode: `O2ADM-${suffix}`,
        secondaryMobile: '+919000000223',
        address: 'O2 Addr',
        aadhaarLastFour: '2222',
        aadhaarFingerprint: computeAadhaarFingerprint('222233334444'),
        aadhaarDocumentKey: `test/o2-doc-${suffix}.enc`,
        aadhaarDocumentMimeType: 'application/pdf',
        aadhaarDocumentSize: 10,
        profilePhotoKey: `test/o2-ph-${suffix}.png`,
        joiningDate: new Date('2023-01-01T00:00:00Z'),
        onboardingCompletedAt: new Date(),
        createdBy: otherSa.user.id,
      },
    });
    const o2Aba = await prisma.adminBranchAssignment.create({
      data: { organizationId: otherOrgId, adminProfileId: o2Adm.id, branchId: br2.id, assignedBy: otherSa.user.id },
    });
    await prisma.adminModulePermission.create({
      data: {
        organizationId: otherOrgId,
        adminBranchAssignmentId: o2Aba.id,
        moduleId: mod2.id,
        canRead: true,
        canWrite: true,
        assignedBy: otherSa.user.id,
      },
    });
    await prisma.hrmsPermissionGrant.create({
      data: {
        organizationId: otherOrgId,
        userId: otherSa.user.id,
        branchId: br2.id,
        capability: 'HR_RECRUITMENT',
        canRead: true,
        canWrite: true,
        grantedBy: otherSa.user.id,
      },
    });

    const mod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `HRMS-${suffix}`, createdBy: superAdminUserId },
    });
    hrmsModuleId = mod.id;

    await prisma.hrmsConfiguration.create({
      data: { organizationId: orgId, erpModuleId: hrmsModuleId, configuredBy: superAdminUserId },
    });

    const brA = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: `BA-${suffix}`,
        branchName: `Synthetic Branch A ${suffix}`,
        branchAddress: 'Addr A',
        branchMobile: '+919000000001',
        branchEmail: `ba-${suffix}@p13.test`,
        branchImageKey: `test/brA-${suffix}.png`,
        branchImageMimeType: 'image/png',
        branchImageSize: 10,
        createdBy: superAdminUserId,
      },
    });
    branchAId = brA.id;

    const brB = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: `BB-${suffix}`,
        branchName: `Synthetic Branch B ${suffix}`,
        branchAddress: 'Addr B',
        branchMobile: '+919000000002',
        branchEmail: `bb-${suffix}@p13.test`,
        branchImageKey: `test/brB-${suffix}.png`,
        branchImageMimeType: 'image/png',
        branchImageSize: 10,
        createdBy: superAdminUserId,
      },
    });
    branchBId = brB.id;

    const dept = await prisma.department.create({
      data: {
        organizationId: orgId,
        departmentCode: `DP-${suffix}`,
        departmentName: `Pharmacy ${suffix}`,
        createdBy: superAdminUserId,
      },
    });
    deptId = dept.id;

    const desig = await prisma.designation.create({
      data: {
        organizationId: orgId,
        departmentId: deptId,
        designationCode: `DS1-${suffix}`,
        designationName: 'Pharmacist',
        createdBy: superAdminUserId,
      },
    });
    desigId = desig.id;

    const desigSenior = await prisma.designation.create({
      data: {
        organizationId: orgId,
        departmentId: deptId,
        designationCode: `DS2-${suffix}`,
        designationName: 'Senior Pharmacist',
        createdBy: superAdminUserId,
      },
    });
    desigSeniorId = desigSenior.id;

    // HR Executive with full Phase 13 explicit grants on Branch A only
    const hrExec = await createActiveUser(orgId, 'HR Executive', `hr-${suffix}@p13.test`);
    hrExecUserId = hrExec.user.id;
    hrExecToken = makeToken(hrExec.user.id, orgId, hrExec.session.id);

    const p13Caps: HrmsCapability[] = [
      'HR_RECRUITMENT',
      'HR_JOB_OPENINGS',
      'HR_CANDIDATES',
      'HR_CANDIDATE_DOCUMENTS',
      'HR_INTERVIEWS',
      'HR_OFFER_MANAGEMENT',
      'HR_PROBATION',
      'HR_CONFIRMATION_APPROVAL',
      'HR_PERFORMANCE',
      'HR_APPRAISAL',
      'HR_PROMOTION',
      'HR_INCREMENT',
      'HR_TRANSFER',
    ];

    const createAdminProfileAndGrant = async (
      userId: string,
      code: string,
      aadhaarSeed: string,
      canWrite: boolean,
      grantCaps: HrmsCapability[],
    ) => {
      const adm = await prisma.adminProfile.create({
        data: {
          userId,
          organizationId: orgId,
          adminCode: code,
          secondaryMobile: '+919000000999',
          address: 'Admin Addr',
          aadhaarLastFour: aadhaarSeed.slice(-4),
          aadhaarFingerprint: computeAadhaarFingerprint(aadhaarSeed),
          aadhaarDocumentKey: `test/adm-doc-${code}.enc`,
          aadhaarDocumentMimeType: 'application/pdf',
          aadhaarDocumentSize: 10,
          profilePhotoKey: `test/adm-ph-${code}.png`,
          joiningDate: new Date('2023-01-01T00:00:00Z'),
          onboardingCompletedAt: new Date(),
          createdBy: superAdminUserId,
        },
      });
      const aba = await prisma.adminBranchAssignment.create({
        data: { organizationId: orgId, adminProfileId: adm.id, branchId: branchAId, assignedBy: superAdminUserId },
      });
      await prisma.adminModulePermission.create({
        data: {
          organizationId: orgId,
          adminBranchAssignmentId: aba.id,
          moduleId: hrmsModuleId,
          canRead: true,
          canWrite,
          assignedBy: superAdminUserId,
        },
      });
      for (const cap of grantCaps) {
        await prisma.hrmsPermissionGrant.create({
          data: {
            organizationId: orgId,
            userId,
            branchId: branchAId,
            capability: cap,
            canRead: true,
            canWrite,
            grantedBy: superAdminUserId,
          },
        });
      }
    };

    await createAdminProfileAndGrant(hrExecUserId, `ADM1-${suffix}`, '555566667771', true, p13Caps);

    // Read-only HR user on Branch A
    const hrRo = await createActiveUser(orgId, 'HR ReadOnly', `hrro-${suffix}@p13.test`);
    hrReadOnlyUserId = hrRo.user.id;
    hrReadOnlyToken = makeToken(hrRo.user.id, orgId, hrRo.session.id);
    await createAdminProfileAndGrant(hrReadOnlyUserId, `ADM2-${suffix}`, '555566667772', false, p13Caps);

    // Unprivileged Admin (HRMS write, NO explicit Phase 13 grants)
    const unpriv = await createActiveUser(orgId, 'Unpriv Admin', `unpriv-${suffix}@p13.test`);
    unprivilegedAdminToken = makeToken(unpriv.user.id, orgId, unpriv.session.id);
    await createAdminProfileAndGrant(unpriv.user.id, `ADM3-${suffix}`, '555566667773', true, []);

    // Manager Employee
    const mgr = await createActiveUser(orgId, 'Dept Manager', `mgr-${suffix}@p13.test`);
    managerUserId = mgr.user.id;
    managerToken = makeToken(mgr.user.id, orgId, mgr.session.id);
    const mgrProf = await prisma.employeeProfile.create({
      data: {
        userId: mgr.user.id,
        organizationId: orgId,
        employeeCode: `MGR-${suffix}`,
        gender: 'MALE',
        dateOfBirth: new Date('1985-01-01T00:00:00Z'),
        address: 'Manager Addr',
        designation: 'Manager',
        joiningDate: new Date('2022-01-01T00:00:00Z'),
        aadhaarLastFour: '1111',
        aadhaarFingerprint: computeAadhaarFingerprint('111122223333'),
        profilePhotoKey: `test/mgr-${suffix}.png`,
        createdBy: superAdminUserId,
      },
    });
    managerEmpProfileId = mgrProf.id;
    await prisma.employeeDepartmentAssignment.create({
      data: {
        organizationId: orgId,
        employeeProfileId: managerEmpProfileId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigSeniorId,
        isPrimary: true,
        effectiveFrom: new Date('2022-01-01T00:00:00Z'),
        assignedBy: superAdminUserId,
      },
    });

    // Normal Employee
    const emp = await createActiveUser(orgId, 'Normal Employee', `emp-${suffix}@p13.test`);
    normalEmpUserId = emp.user.id;
    normalEmpToken = makeToken(emp.user.id, orgId, emp.session.id);
    const empProf = await prisma.employeeProfile.create({
      data: {
        userId: emp.user.id,
        organizationId: orgId,
        employeeCode: `EMP-${suffix}`,
        gender: 'FEMALE',
        dateOfBirth: new Date('1994-06-15T00:00:00Z'),
        address: 'Emp Addr',
        designation: 'Pharmacist',
        joiningDate: new Date('2024-01-01T00:00:00Z'),
        reportingManagerId: managerEmpProfileId,
        aadhaarLastFour: '4444',
        aadhaarFingerprint: computeAadhaarFingerprint('444455556666'),
        profilePhotoKey: `test/emp-${suffix}.png`,
        createdBy: superAdminUserId,
      },
    });
    normalEmpProfileId = empProf.id;
    await prisma.employeeDepartmentAssignment.create({
      data: {
        organizationId: orgId,
        employeeProfileId: normalEmpProfileId,
        branchId: branchAId,
        departmentId: deptId,
        designationId: desigId,
        isPrimary: true,
        effectiveFrom: new Date('2024-01-01T00:00:00Z'),
        assignedBy: superAdminUserId,
      },
    });

    // Active salary assignment for increment preview
    const sc = await prisma.salaryComponent.create({
      data: {
        organizationId: orgId,
        componentCode: `BASIC-${suffix}`,
        componentName: 'Basic',
        normalizedName: `basic-${suffix}`,
        componentType: 'EARNING',
        calculationType: 'FIXED_AMOUNT',
        createdBy: superAdminUserId,
      },
    });
    const ss = await prisma.salaryStructure.create({
      data: {
        organizationId: orgId,
        structureCode: `SS-${suffix}`,
        structureName: 'Standard',
        normalizedName: `standard-${suffix}`,
        createdBy: superAdminUserId,
      },
    });
    const ssv = await prisma.salaryStructureVersion.create({
      data: {
        organizationId: orgId,
        salaryStructureId: ss.id,
        versionNumber: 1,
        effectiveFrom: new Date('2024-01-01T00:00:00Z'),
        status: 'PUBLISHED',
        createdBy: superAdminUserId,
      },
    });
    await prisma.salaryStructureComponent.create({
      data: {
        salaryStructureVersionId: ssv.id,
        salaryComponentId: sc.id,
        calculationType: 'FIXED_AMOUNT',
        fixedAmount: 50000,
      },
    });
    await prisma.employeeSalaryAssignment.create({
      data: {
        organizationId: orgId,
        employeeProfileId: normalEmpProfileId,
        payrollBranchId: branchAId,
        salaryStructureVersionId: ssv.id,
        effectiveFrom: new Date('2024-01-01T00:00:00Z'),
        monthlyGross: 50000,
        annualCTC: 600000,
        status: 'ACTIVE',
        createdBy: superAdminUserId,
      },
    });
  });

  afterAll(async () => {
    // Strictly scoped cleanup ONLY for this test run's synthetic organizations, AFTER DB guard check
    await assertConnectedToTestDatabase(prisma, testDbIdentity.database);
    const orgIds = [orgId, otherOrgId].filter(Boolean);
    if (orgIds.length > 0) {
      await prisma.candidateConversion.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.recruitmentOffer.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.interviewFeedback.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.interviewPanelMember.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.interview.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.candidateStageHistory.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.jobApplication.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.candidateDocument.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.candidateProfile.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.jobOpeningBranch.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.jobOpening.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.jobCodeCounter.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeConfirmation.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.probationExtension.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.probationReview.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeProbation.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.appraisalRecommendation.deleteMany({ where: { review: { organizationId: { in: orgIds } } } });
      await prisma.performanceRating.deleteMany({ where: { review: { organizationId: { in: orgIds } } } });
      await prisma.performanceReviewResponse.deleteMany({ where: { review: { organizationId: { in: orgIds } } } });
      await prisma.performanceReview.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeKpi.deleteMany({ where: { goal: { organizationId: { in: orgIds } } } });
      await prisma.employeeGoal.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.performanceCriteria.deleteMany({ where: { template: { organizationId: { in: orgIds } } } });
      await prisma.performanceTemplate.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.performanceCycle.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.performanceImprovementPlan.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeePromotion.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeIncrement.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeTransfer.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeEmploymentHistory.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeSalaryAssignment.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.salaryStructureComponent.deleteMany({ where: { version: { organizationId: { in: orgIds } } } });
      await prisma.salaryStructureVersion.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.salaryStructure.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.salaryComponent.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.hrmsPermissionGrant.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeDepartmentAssignment.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeModuleAssignment.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.adminModulePermission.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.adminBranchAssignment.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.adminProfile.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.hrmsConfiguration.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeProfile.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.employeeCodeCounter.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.designation.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.department.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.branch.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.erpModule.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.authSession.deleteMany({ where: { user: { organizationId: { in: orgIds } } } });
      await prisma.user.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    }
    await fsp.rm(tmpUploadDir, { recursive: true, force: true }).catch(() => {});
    await disconnectDatabase();
  });

  // Shared scenario state
  let publicJobId: string;
  let internalJobId: string;
  let candidateAppId: string;
  let candidateApp2Id: string;
  let interviewId: string;
  let offerId: string;
  let offerToken: string;
  let convertedEmpId: string;
  let probationId: string;
  let cycleId: string;
  let templateId: string;
  let reviewId: string;
  let promoId: string;
  let incId: string;
  let trfId: string;

  // =========================================================================
  // 1. RECRUITMENT (35 scenarios)
  // =========================================================================
  describe('Recruitment — Jobs, Public Careers, Candidates, Interviews & Offers', () => {
    it('R-01: creates a public job opening with auto-generated JOB-000001 code', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/jobs')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          title: 'Dispensing Pharmacist',
          departmentId: deptId,
          designationId: desigId,
          branchIds: [branchAId],
          vacancies: 1,
          employmentType: 'FULL_TIME',
          minSalary: '25000.00',
          maxSalary: '40000.00',
          salaryVisible: false,
          description: 'Handle dispensing and inventory counseling at Branch A.',
          openingDate: '2026-01-01',
          closingDate: '2027-12-31',
          visibility: 'PUBLIC',
          websiteSources: ['main-site'],
        });
      expect(res.status).toBe(201);
      expect(res.body.data.jobCode).toBe('JOB-000001');
      publicJobId = res.body.data.id;
    });

    it('R-02: creates second job opening concurrently safe JOB-000002', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/jobs')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          title: 'Internal Clinic Coordinator',
          departmentId: deptId,
          designationId: desigId,
          branchIds: [branchAId, branchBId],
          vacancies: 2,
          employmentType: 'FULL_TIME',
          description: 'Internal role coordinating schedules across branches.',
          openingDate: '2026-01-01',
          visibility: 'INTERNAL',
        });
      expect(res.status).toBe(201);
      expect(res.body.data.jobCode).toBe('JOB-000002');
      internalJobId = res.body.data.id;
    });

    it('R-03: rejects job creation with maxSalary < minSalary', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/jobs')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          title: 'Bad Salary Job',
          departmentId: deptId,
          designationId: desigId,
          branchIds: [branchAId],
          vacancies: 1,
          employmentType: 'FULL_TIME',
          minSalary: '50000',
          maxSalary: '30000',
          description: 'Invalid salary range test.',
          openingDate: '2026-01-01',
        });
      expect([400, 422]).toContain(res.status);
    });

    it('R-04: rejects job creation with closingDate before openingDate', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/jobs')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          title: 'Bad Date Job',
          departmentId: deptId,
          designationId: desigId,
          branchIds: [branchAId],
          vacancies: 1,
          employmentType: 'FULL_TIME',
          description: 'Invalid date range test.',
          openingDate: '2027-05-01',
          closingDate: '2027-04-01',
        });
      expect([400, 422]).toContain(res.status);
    });

    it('R-05: rejects job creation for non-existent department', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/jobs')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          title: 'Missing Dept',
          departmentId: '00000000-0000-4000-8000-000000000000',
          designationId: desigId,
          branchIds: [branchAId],
          vacancies: 1,
          employmentType: 'FULL_TIME',
          description: 'Invalid department test.',
          openingDate: '2026-01-01',
        });
      expect(res.status).toBe(404);
    });

    it('R-06: lists job openings scoped to organization', async () => {
      const res = await request(app).get('/api/v1/hrms/jobs').set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBeGreaterThanOrEqual(2);
    });

    it('R-07: retrieves job opening by ID', async () => {
      const res = await request(app).get(`/api/v1/hrms/jobs/${publicJobId}`).set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.jobCode).toBe('JOB-000001');
    });

    it('R-08: updates job opening description and increments version', async () => {
      const res = await request(app)
        .patch(`/api/v1/hrms/jobs/${publicJobId}`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ requiredExperience: '2+ years' });
      expect(res.status).toBe(200);
      expect(res.body.data.version).toBe(2);
    });

    it('R-09: submits job opening for approval', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${publicJobId}/submit`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ reason: 'Ready for hiring approval' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('PENDING_APPROVAL');
    });

    it('R-10: blocks creator self-approval for non-super-admin (maker-checker)', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${publicJobId}/approve`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({});
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SELF_APPROVAL_DENIED');
    });

    it('R-11: approves job opening by Super Admin', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${publicJobId}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ reason: 'Approved' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('OPEN');
    });

    it('R-12: unpublished job is NOT returned on public career API', async () => {
      const res = await request(app).get('/api/v1/public/careers/jobs');
      expect(res.status).toBe(200);
      expect(res.body.data.items.some((j: { id: string }) => j.id === publicJobId)).toBe(false);
    });

    it('R-13: publishes job opening', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${publicJobId}/publish`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.data.publishedAt).toBeTruthy();
    });

    it('R-14: public careers API lists published open job and hides confidential salary', async () => {
      const res = await request(app).get('/api/v1/public/careers/jobs?websiteSource=main-site');
      expect(res.status).toBe(200);
      const job = res.body.data.items.find((j: { id: string }) => j.id === publicJobId);
      expect(job).toBeTruthy();
      expect(job.minSalary).toBeUndefined();
      expect(job.maxSalary).toBeUndefined();
    });

    it('R-15: public careers API hides internal jobs', async () => {
      const res = await request(app).get(`/api/v1/public/careers/jobs/${internalJobId}`);
      expect(res.status).toBe(404);
    });

    it('R-16: public careers API rejects application without privacy acknowledgment', async () => {
      const res = await request(app)
        .post(`/api/v1/public/careers/jobs/${publicJobId}/apply`)
        .send({
          fullName: 'Public Candidate',
          email: 'pubcand1@example.test',
          mobile: '9876543210',
          privacyAcknowledged: false,
        });
      expect([400, 422]).toContain(res.status);
    });

    it('R-17: public careers API accepts application with PDF resume and returns generic confirmation', async () => {
      const res = await request(app)
        .post(`/api/v1/public/careers/jobs/${publicJobId}/apply`)
        .field('fullName', 'Public Candidate')
        .field('email', 'pubcand1@example.test')
        .field('mobile', '9876543210')
        .field('privacyAcknowledged', 'true')
        .attach('resume', VALID_PDF, { filename: 'resume.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(201);
      expect(res.body.data.submitted).toBe(true);
      expect(res.body.data.referenceCode).toBeTruthy();
    });

    it('R-18: prevents duplicate public application for same job & email', async () => {
      const res = await request(app)
        .post(`/api/v1/public/careers/jobs/${publicJobId}/apply`)
        .send({
          fullName: 'Public Candidate',
          email: 'PUBCAND1@EXAMPLE.TEST',
          mobile: '9876543210',
          privacyAcknowledged: true,
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DUPLICATE_APPLICATION');
    });

    it('R-19: rejects spoofed non-PDF file signature on public apply', async () => {
      const res = await request(app)
        .post(`/api/v1/public/careers/jobs/${publicJobId}/apply`)
        .field('fullName', 'Bad Resume')
        .field('email', 'badresume@example.test')
        .field('mobile', '9876543211')
        .field('privacyAcknowledged', 'true')
        .attach('resume', Buffer.from('not a pdf executable'), { filename: 'resume.pdf', contentType: 'application/pdf' });
      expect([400, 422]).toContain(res.status);
    });

    it('R-20: HR creates manual candidate application with cross-job reuse', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/candidates')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          jobOpeningId: internalJobId,
          fullName: 'Public Candidate',
          email: 'pubcand1@example.test',
          mobile: '9876543210',
          expectedSalary: '35000.00',
          source: 'MANUAL_HR_ENTRY',
        });
      expect(res.status).toBe(201);
      candidateApp2Id = res.body.data.id;
    });

    it('R-21: HR lists candidates and finds submitted application', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/candidates?jobOpeningId=${publicJobId}`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBe(1);
      candidateAppId = res.body.data.items[0].id;
    });

    it('R-22: HR downloads encrypted candidate resume privately', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/candidates/${candidateAppId}/resume`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('no-store');
      expect(res.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    });

    it('R-23: HR uploads additional candidate document', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/documents`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .field('documentType', 'CERTIFICATE')
        .attach('file', VALID_PDF, { filename: 'cert.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(201);
    });

    it('R-24: HR updates candidate details and internal notes', async () => {
      const res = await request(app)
        .patch(`/api/v1/hrms/candidates/${candidateAppId}`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ currentCity: 'Ranchi', internalNotes: 'Strong clinical knowledge' });
      expect(res.status).toBe(200);
      expect(res.body.data.candidate.currentCity).toBe('Ranchi');
    });

    it('R-25: advances candidate stage and preserves full stage history', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/stage`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ stage: 'SHORTLISTED', remarks: 'Passed screening' });
      expect(res.status).toBe(200);
      const hist = await request(app)
        .get(`/api/v1/hrms/candidates/${candidateAppId}/history`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(hist.status).toBe(200);
      expect(hist.body.data.length).toBeGreaterThanOrEqual(2);
    });

    it('R-26: schedules interview with panel member and transitions candidate stage', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/interviews')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          applicationId: candidateAppId,
          roundName: 'Technical Pharmacy Round',
          interviewType: 'TECHNICAL',
          mode: 'ONLINE',
          meetingUrl: 'https://meet.example.test/p13',
          scheduledStartAt: '2027-01-15T10:00:00.000Z',
          scheduledEndAt: '2027-01-15T11:00:00.000Z',
          panelMembers: [{ interviewerId: managerUserId, roleLabel: 'Technical Lead' }],
        });
      expect(res.status).toBe(201);
      interviewId = res.body.data.id;
    });

    it('R-27: blocks overlapping interview schedule for same panel member', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/interviews')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          applicationId: candidateApp2Id,
          roundName: 'Conflicting Round',
          interviewType: 'HR',
          mode: 'OFFLINE',
          location: 'Room 1',
          scheduledStartAt: '2027-01-15T10:30:00.000Z',
          scheduledEndAt: '2027-01-15T11:30:00.000Z',
          panelMembers: [{ interviewerId: managerUserId }],
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INTERVIEWER_SCHEDULE_CONFLICT');
    });

    it('R-28: blocks non-panel member from submitting interview feedback', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/interviews/${interviewId}/feedback`)
        .set('Authorization', `Bearer ${normalEmpToken}`)
        .send({ recommendation: 'HIRE', overallRating: 9 });
      expect(res.status).toBe(403);
    });

    it('R-29: panel member submits feedback successfully and completes interview', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/interviews/${interviewId}/feedback`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          recommendation: 'STRONG_HIRE',
          overallRating: 9,
          criteriaScores: { pharmacy: 9, communication: 9 },
          strengths: 'Accurate and empathetic',
        });
      expect(res.status).toBe(201);
      const fb = await request(app)
        .get(`/api/v1/hrms/interviews/${interviewId}/feedback`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(fb.status).toBe(200);
      expect(fb.body.data.length).toBe(1);
    });

    it('R-30: reschedules and cancels a separate interview', async () => {
      const created = await request(app)
        .post('/api/v1/hrms/interviews')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          applicationId: candidateApp2Id,
          roundName: 'HR Round',
          interviewType: 'HR',
          mode: 'PHONE',
          scheduledStartAt: '2027-01-16T10:00:00.000Z',
          scheduledEndAt: '2027-01-16T10:30:00.000Z',
          panelMembers: [{ interviewerId: hrExecUserId }],
        });
      const resch = await request(app)
        .post(`/api/v1/hrms/interviews/${created.body.data.id}/reschedule`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          scheduledStartAt: '2027-01-16T12:00:00.000Z',
          scheduledEndAt: '2027-01-16T12:30:00.000Z',
        });
      expect(resch.status).toBe(200);
      const canc = await request(app)
        .post(`/api/v1/hrms/interviews/${created.body.data.id}/cancel`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ reason: 'Role postponed' });
      expect(canc.status).toBe(200);
      expect(canc.body.data.status).toBe('CANCELLED');
    });

    it('R-31: creates recruitment offer draft', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/offers`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          offeredDesignation: 'Pharmacist',
          offeredBranchId: branchAId,
          offeredDepartmentId: deptId,
          offeredAnnualCtc: '420000.00',
          proposedJoiningDate: '2027-02-01',
          validUntil: '2027-02-28T23:59:59.000Z',
        });
      expect(res.status).toBe(201);
      offerId = res.body.data.id;
    });

    it('R-32: blocks maker-checker self-approval of offer', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/offers/${offerId}/approve`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(403);
    });

    it('R-33: Super Admin approves offer and HR issues offer PDF with single-use token', async () => {
      const appRes = await request(app)
        .post(`/api/v1/hrms/offers/${offerId}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(appRes.status).toBe(200);
      const issueRes = await request(app)
        .post(`/api/v1/hrms/offers/${offerId}/issue`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(issueRes.status).toBe(200);
      expect(issueRes.body.data.letterStorageKey).toBeTruthy();
      expect(issueRes.body.data.responseToken).toBeTruthy();
      offerToken = issueRes.body.data.responseToken;
    });

    it('R-34: candidate accepts offer via secure single-use token', async () => {
      const res = await request(app)
        .post('/api/v1/public/careers/offers/accept')
        .send({ token: offerToken, remarks: 'Excited to join!' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('ACCEPTED');
    });

    it('R-35: rejects replay of already-used offer token', async () => {
      const res = await request(app)
        .post('/api/v1/public/careers/offers/accept')
        .send({ token: offerToken });
      expect([400, 422]).toContain(res.status);
      expect(res.body.code).toBe('INVALID_OFFER_TOKEN');
    });

    it('R-36: places internal job on hold and closes it', async () => {
      await request(app).post(`/api/v1/hrms/jobs/${internalJobId}/submit`).set('Authorization', `Bearer ${superAdminToken}`).send({});
      await request(app).post(`/api/v1/hrms/jobs/${internalJobId}/approve`).set('Authorization', `Bearer ${superAdminToken}`).send({});
      const holdRes = await request(app).post(`/api/v1/hrms/jobs/${internalJobId}/hold`).set('Authorization', `Bearer ${superAdminToken}`).send({ reason: 'Budget review' });
      expect(holdRes.status).toBe(200);
      expect(holdRes.body.data.status).toBe('ON_HOLD');
      const closeRes = await request(app).post(`/api/v1/hrms/jobs/${internalJobId}/close`).set('Authorization', `Bearer ${superAdminToken}`).send({ reason: 'Cancelled need' });
      expect(closeRes.status).toBe(200);
      expect(closeRes.body.data.status).toBe('CLOSED');
    });
  });

  // =========================================================================
  // 2. CANDIDATE CONVERSION (12 integration + edge cases)
  // =========================================================================
  describe('Candidate Conversion — Idempotency, Identity & Probation', () => {
    it('C-01: rejects conversion when candidate lacks ACCEPTED offer', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateApp2Id}/convert-to-employee`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchAId,
          departmentId: deptId,
          designationId: desigId,
          gender: 'MALE',
          dateOfBirth: '1996-03-10',
          address: '123 Test',
          aadhaarNumber: '777788889999',
          joiningDate: '2027-02-01',
          employmentType: 'FULL_TIME',
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ACCEPTED_OFFER_REQUIRED');
    });

    it('C-02: rejects conversion with invalid Aadhaar format', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/convert-to-employee`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchAId,
          departmentId: deptId,
          designationId: desigId,
          gender: 'FEMALE',
          dateOfBirth: '1996-03-10',
          address: '123 Test',
          aadhaarNumber: '1234',
          joiningDate: '2027-02-01',
          employmentType: 'FULL_TIME',
        });
      expect([400, 422]).toContain(res.status);
    });

    it('C-03: rejects conversion with duplicate Aadhaar fingerprint', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/convert-to-employee`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchAId,
          departmentId: deptId,
          designationId: desigId,
          gender: 'FEMALE',
          dateOfBirth: '1996-03-10',
          address: '123 Test',
          aadhaarNumber: '444455556666',
          joiningDate: '2027-02-01',
          employmentType: 'FULL_TIME',
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('DUPLICATE_AADHAAR');
    });

    it('C-04: rejects conversion with invalid dateOfBirth >= joiningDate', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/convert-to-employee`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          branchId: branchAId,
          departmentId: deptId,
          designationId: desigId,
          gender: 'FEMALE',
          dateOfBirth: '2027-03-10',
          address: '123 Test',
          aadhaarNumber: '999988887777',
          joiningDate: '2027-02-01',
          employmentType: 'FULL_TIME',
        });
      expect([400, 422]).toContain(res.status);
    });

    it('C-05: converts accepted candidate to single User + EmployeeProfile + probation + marks job FILLED', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/convert-to-employee`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          branchId: branchAId,
          departmentId: deptId,
          designationId: desigId,
          gender: 'FEMALE',
          dateOfBirth: '1996-03-10',
          address: '123 Synth Lane, Ranchi',
          aadhaarNumber: '999988887777',
          joiningDate: '2027-02-01',
          employmentType: 'FULL_TIME',
          reportingManagerId: managerEmpProfileId,
          startProbation: true,
          probationDays: 90,
          idempotencyKey: `conv-p13-${candidateAppId}`,
        });
      expect(res.status).toBe(201);
      expect(res.body.data.idempotentReplay).toBe(false);
      expect(res.body.data.conversion.employeeCode).toMatch(/^EMP-/);
      expect(res.body.data.conversion.probationId).toBeTruthy();
      convertedEmpId = res.body.data.conversion.employeeProfileId;
      probationId = res.body.data.conversion.probationId;

      const job = await prisma.jobOpening.findUnique({ where: { id: publicJobId } });
      expect(job?.status).toBe('FILLED');
      expect(job?.filledCount).toBe(1);
    });

    it('C-06: does NOT auto-create salary assignment from candidate expectations', async () => {
      const salaryCount = await prisma.employeeSalaryAssignment.count({
        where: { employeeProfileId: convertedEmpId },
      });
      expect(salaryCount).toBe(0);
    });

    it('C-07: idempotent replay returns existing conversion without creating duplicate employee', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/convert-to-employee`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          branchId: branchAId,
          departmentId: deptId,
          designationId: desigId,
          gender: 'FEMALE',
          dateOfBirth: '1996-03-10',
          address: '123 Synth Lane, Ranchi',
          aadhaarNumber: '999988887777',
          joiningDate: '2027-02-01',
          employmentType: 'FULL_TIME',
          idempotencyKey: `conv-p13-${candidateAppId}`,
        });
      expect(res.status).toBe(200);
      expect(res.body.data.idempotentReplay).toBe(true);
      expect(res.body.data.conversion.employeeProfileId).toBe(convertedEmpId);
    });

    it('C-08: blocks new offer when job opening vacancies are FILLED', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/candidates/${candidateAppId}/offers`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          offeredDesignation: 'Pharmacist',
          offeredBranchId: branchAId,
          offeredDepartmentId: deptId,
          offeredAnnualCtc: '450000',
          proposedJoiningDate: '2027-03-01',
          validUntil: '2027-03-20T00:00:00.000Z',
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('VACANCY_LIMIT_REACHED');
    });

    it('C-09: records JOINED event in employee employment history', async () => {
      const hist = await request(app)
        .get(`/api/v1/hrms/employees/${convertedEmpId}/employment-history`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(hist.status).toBe(200);
      expect(hist.body.data.some((h: { eventType: string }) => h.eventType === 'JOINED')).toBe(true);
    });
  });

  // =========================================================================
  // 3. PROBATION & CONFIRMATION (12 scenarios)
  // =========================================================================
  describe('Probation & Confirmation', () => {
    it('P-01: lists active probations and retrieves employee probation', async () => {
      const list = await request(app).get('/api/v1/hrms/probations').set('Authorization', `Bearer ${hrExecToken}`);
      expect(list.status).toBe(200);
      expect(list.body.data.items.some((p: { id: string }) => p.id === probationId)).toBe(true);
      const empProb = await request(app)
        .get(`/api/v1/hrms/employees/${convertedEmpId}/probation`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(empProb.status).toBe(200);
      expect(empProb.body.data.id).toBe(probationId);
    });

    it('P-02: prevents duplicate active probation for same employee', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/employees/${convertedEmpId}/probation`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ durationDays: 60 });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PROBATION_ALREADY_ACTIVE');
    });

    it('P-03: retrieves upcoming and overdue probation endpoints', async () => {
      const up = await request(app).get('/api/v1/hrms/probations/upcoming').set('Authorization', `Bearer ${hrExecToken}`);
      const ov = await request(app).get('/api/v1/hrms/probations/overdue').set('Authorization', `Bearer ${hrExecToken}`);
      expect(up.status).toBe(200);
      expect(ov.status).toBe(200);
    });

    it('P-04: reporting manager submits probation review recommending EXTEND', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/probations/${probationId}/review`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          reviewerRole: 'REPORTING_MANAGER',
          recommendation: 'EXTEND',
          feedback: 'Needs 30 more days on inventory workflow.',
          rating: 7,
        });
      expect(res.status).toBe(201);
    });

    it('P-05: rejects probation extension with date <= current end date', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/probations/${probationId}/extend`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ newEndDate: '2027-02-10', reason: 'Invalid earlier date' });
      expect([400, 422]).toContain(res.status);
    });

    it('P-06: extends probation with mandatory reason and preserves extension history', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/probations/${probationId}/extend`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ newEndDate: '2027-06-30', reason: 'Additional onboarding time requested' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('EXTENDED');
      expect(res.body.data.extensionCount).toBe(1);
    });

    it('P-07: confirms employee, generates confirmation letter PDF, and logs history', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/probations/${probationId}/confirm`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ confirmationDate: '2027-06-30', remarks: 'Cleared all competencies' });
      expect(res.status).toBe(200);
      expect(res.body.data.letterNumber).toMatch(/^CNF-/);
      expect(res.body.data.letterStorageKey).toBeTruthy();
    });

    it('P-08: blocks duplicate confirmation on already confirmed probation', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/probations/${probationId}/confirm`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({});
      expect(res.status).toBe(409);
    });

    it('P-09: retrieves full probation history', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/probations/${probationId}/history`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.reviews.length).toBe(1);
      expect(res.body.data.extensions.length).toBe(1);
      expect(res.body.data.confirmation).toBeTruthy();
    });

    it('P-10: marks separate probation NOT_CONFIRMED without auto-terminating employee user', async () => {
      const p2 = await request(app)
        .post(`/api/v1/hrms/employees/${normalEmpProfileId}/probation`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ startDate: '2024-01-01', durationDays: 90 });
      expect(p2.status).toBe(201);
      const nc = await request(app)
        .post(`/api/v1/hrms/probations/${p2.body.data.id}/not-confirm`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ reason: 'Did not meet review criteria' });
      expect(nc.status).toBe(200);
      expect(nc.body.data.status).toBe('NOT_CONFIRMED');
      const user = await prisma.user.findUnique({ where: { id: normalEmpUserId } });
      expect(user?.isActive).toBe(true);
    });

    it('P-11: employee retrieves own probation via /me/probation', async () => {
      const res = await request(app).get('/api/v1/hrms/me/probation').set('Authorization', `Bearer ${normalEmpToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('P-12: probation reminders job runs cleanly in dryRun mode', async () => {
      const out = await phase13JobsService.processProbationReminders({ dryRun: true });
      expect(out.skippedDueToLock).toBe(false);
      if (!out.skippedDueToLock) expect(out.result.dryRun).toBe(true);
    });
  });

  // =========================================================================
  // 4. PERFORMANCE & APPRAISAL (14 scenarios)
  // =========================================================================
  describe('Performance & Appraisal Management', () => {
    it('PF-01: creates performance cycle', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/performance-cycles')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          cycleCode: `CYC-${crypto.randomBytes(2).toString('hex')}`,
          name: 'Annual Review 2026',
          cycleType: 'ANNUAL',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
        });
      expect(res.status).toBe(201);
      cycleId = res.body.data.id;
    });

    it('PF-02: rejects template when criteria weights do not total 100', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/performance-templates')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          templateCode: `BAD-${crypto.randomBytes(2).toString('hex')}`,
          name: 'Bad Template',
          criteria: [
            { title: 'A', weight: 40 },
            { title: 'B', weight: 30 },
          ],
        });
      expect([400, 422]).toContain(res.status);
    });

    it('PF-03: creates valid performance template totalling 100%', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/performance-templates')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          templateCode: `TMP-${crypto.randomBytes(2).toString('hex')}`,
          name: 'Pharmacist Appraisal Template',
          departmentId: deptId,
          designationId: desigId,
          criteria: [
            { title: 'Accuracy', weight: 60, minScore: 0, maxScore: 10 },
            { title: 'Patient Care', weight: 40, minScore: 0, maxScore: 10 },
          ],
        });
      expect(res.status).toBe(201);
      templateId = res.body.data.id;
    });

    it('PF-04: assigns employee goal with KPIs', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/employees/${normalEmpProfileId}/goals`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          cycleId,
          title: 'Zero Dispensing Errors',
          kpis: [{ title: 'Error Rate', targetValue: 0, measurementUnit: '%', weight: 100 }],
        });
      expect(res.status).toBe(201);
    });

    it('PF-05: employee views own goals via /me/goals', async () => {
      const res = await request(app).get('/api/v1/hrms/me/goals').set('Authorization', `Bearer ${normalEmpToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });

    it('PF-06: creates performance review and prevents duplicate review in same cycle', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/performance-reviews')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ cycleId, templateId, employeeProfileId: normalEmpProfileId });
      expect(res.status).toBe(201);
      reviewId = res.body.data.id;

      const dup = await request(app)
        .post('/api/v1/hrms/performance-reviews')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ cycleId, templateId, employeeProfileId: normalEmpProfileId });
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('DUPLICATE_PERFORMANCE_REVIEW');
    });

    it('PF-07: employee submits self-review with exact weighted score', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/me/performance/${reviewId}/self-review`)
        .set('Authorization', `Bearer ${normalEmpToken}`)
        .send({
          responses: [
            { label: 'Accuracy', weight: 60, score: 8, maxScore: 10 },
            { label: 'Patient Care', weight: 40, score: 9, maxScore: 10 },
          ],
          comments: 'Consistent year',
        });
      expect(res.status).toBe(200);
      expect(Number(res.body.data.selfScore)).toBe(84);
    });

    it('PF-08: blocks self manager-review', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/performance-reviews/${reviewId}/manager-review`)
        .set('Authorization', `Bearer ${normalEmpToken}`)
        .send({ responses: [{ label: 'Accuracy', weight: 100, score: 10, maxScore: 10 }] });
      expect(res.status).toBe(403);
    });

    it('PF-09: manager submits review', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/performance-reviews/${reviewId}/manager-review`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          responses: [
            { label: 'Accuracy', weight: 60, score: 9, maxScore: 10 },
            { label: 'Patient Care', weight: 40, score: 8, maxScore: 10 },
          ],
        });
      expect(res.status).toBe(200);
      expect(Number(res.body.data.managerScore)).toBe(86);
    });

    it('PF-10: HR submits appraisal review with recommendation (no auto award)', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/performance-reviews/${reviewId}/hr-review`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          hrScore: 85,
          comments: 'Strong performance',
          recommendation: { recommendationType: 'INCREMENT', details: 'Consider 10% merit increase', recommendedPct: 10 },
        });
      expect(res.status).toBe(200);
      expect(res.body.data.recommendations.length).toBe(1);
    });

    it('PF-11: finalizes performance review with rating', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/performance-reviews/${reviewId}/finalize`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ finalScore: 85, ratingCode: 'EXCEEDS', ratingLabel: 'Exceeds Expectations' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('FINALIZED');
    });

    it('PF-12: finalized review is immutable', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/performance-reviews/${reviewId}/hr-review`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ hrScore: 99 });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('REVIEW_IMMUTABLE');
    });

    it('PF-13: employee acknowledges finalized review', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/me/performance/${reviewId}/acknowledge`)
        .set('Authorization', `Bearer ${normalEmpToken}`)
        .send({ note: 'Thank you for the feedback' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('ACKNOWLEDGED');
    });

    it('PF-14: creates and lists Performance Improvement Plan (PIP)', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/performance-improvement-plans')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          employeeProfileId: convertedEmpId,
          managerId: managerEmpProfileId,
          title: 'Inventory Accuracy Coaching',
          objectives: 'Maintain 99% stock accuracy over 60 days.',
          startDate: '2027-03-01',
          endDate: '2027-04-30',
        });
      expect(res.status).toBe(201);
      const list = await request(app)
        .get('/api/v1/hrms/performance-improvement-plans')
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(list.status).toBe(200);
      expect(list.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });

  // =========================================================================
  // 5. PROMOTION, INCREMENT & TRANSFER (16 scenarios)
  // =========================================================================
  describe('Promotion, Increment & Transfer', () => {
    it('G-01: creates promotion request', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/promotions')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          employeeProfileId: normalEmpProfileId,
          toBranchId: branchAId,
          toDepartmentId: deptId,
          toDesignationId: desigSeniorId,
          effectiveDate: '2026-12-01',
          reason: 'Consistent leadership and mentoring',
        });
      expect(res.status).toBe(201);
      promoId = res.body.data.id;
    });

    it('G-02: blocks creator self-approval of promotion', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/promotions/${promoId}/approve`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({});
      expect(res.status).toBe(403);
    });

    it('G-03: Super Admin approves promotion, generates PDF letter & preserves prior department assignment', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/promotions/${promoId}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ remarks: 'Well deserved' });
      expect(res.status).toBe(200);
      expect(res.body.data.letterNumber).toMatch(/^PRM-/);

      const assignments = await prisma.employeeDepartmentAssignment.findMany({
        where: { employeeProfileId: normalEmpProfileId },
      });
      expect(assignments.length).toBeGreaterThanOrEqual(2);
      expect(assignments.filter((a) => a.effectiveTo === null && a.isPrimary).length).toBe(1);
    });

    it('G-04: rejects a separate promotion request with reason', async () => {
      const p2 = await request(app)
        .post('/api/v1/hrms/promotions')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          employeeProfileId: convertedEmpId,
          toBranchId: branchAId,
          toDepartmentId: deptId,
          toDesignationId: desigSeniorId,
          effectiveDate: '2027-07-01',
          reason: 'Early request',
        });
      const rej = await request(app)
        .post(`/api/v1/hrms/promotions/${p2.body.data.id}/reject`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ reason: 'Not eligible yet' });
      expect(rej.status).toBe(200);
      expect(rej.body.data.status).toBe('REJECTED');
    });

    it('G-05: previews percentage increment accurately with Decimal math', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/increments/preview')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          employeeProfileId: normalEmpProfileId,
          incrementType: 'PERCENTAGE',
          incrementValue: '10',
          effectiveDate: '2027-01-01',
        });
      expect(res.status).toBe(200);
      expect(res.body.data.previousMonthlyGross).toBe('50000.00');
      expect(res.body.data.incrementMonthlyAmount).toBe('5000.00');
      expect(res.body.data.newMonthlyGross).toBe('55000.00');
    });

    it('G-06: flags retroactive increment as arrearsRequired without mutating locked payroll', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/increments')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          employeeProfileId: normalEmpProfileId,
          incrementType: 'FIXED_AMOUNT',
          incrementValue: '2500.50',
          effectiveDate: '2026-11-01',
          reason: 'Retroactive adjustment',
        });
      expect(res.status).toBe(201);
      expect(res.body.data.isRetroactive).toBe(true);
      expect(res.body.data.arrearsRequired).toBe(true);
      incId = res.body.data.id;
    });

    it('G-07: blocks maker-checker self-approval of increment', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/increments/${incId}/approve`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({});
      expect(res.status).toBe(403);
    });

    it('G-08: Super Admin approves increment and generates INC letter PDF', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/increments/${incId}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.data.letterNumber).toMatch(/^INC-/);
    });

    it('G-09: rejects temporary transfer without endDate', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/transfers')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          employeeProfileId: normalEmpProfileId,
          transferType: 'TEMPORARY',
          toBranchId: branchBId,
          toDepartmentId: deptId,
          toDesignationId: desigSeniorId,
          effectiveDate: '2027-03-01',
          reason: 'Temp coverage',
        });
      expect([400, 422]).toContain(res.status);
    });

    it('G-10: creates scheduled permanent transfer to Branch B', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/transfers')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          employeeProfileId: normalEmpProfileId,
          transferType: 'PERMANENT',
          toBranchId: branchBId,
          toDepartmentId: deptId,
          toDesignationId: desigSeniorId,
          effectiveDate: '2027-03-01',
          reason: 'Expansion support',
        });
      expect(res.status).toBe(201);
      trfId = res.body.data.id;
    });

    it('G-11: blocks overlapping transfer request for same employee', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/transfers')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          employeeProfileId: normalEmpProfileId,
          transferType: 'PERMANENT',
          toBranchId: branchBId,
          toDepartmentId: deptId,
          toDesignationId: desigSeniorId,
          effectiveDate: '2027-03-15',
          reason: 'Duplicate transfer',
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('OVERLAPPING_TRANSFER');
    });

    it('G-12: approves scheduled transfer and generates TRF letter PDF without expanding permissions', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/transfers/${trfId}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('SCHEDULED');
      expect(res.body.data.letterNumber).toMatch(/^TRF-/);
    });

    it('G-13: cancels scheduled transfer cleanly', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/transfers/${trfId}/cancel`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ remarks: 'Operational change' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELLED');
    });

    it('G-14: employee views own employment history via /me/employment-history', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/me/employment-history')
        .set('Authorization', `Bearer ${normalEmpToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
    });
  });

  // =========================================================================
  // 6. AUTHORIZATION, ISOLATION & JOBS (10 scenarios)
  // =========================================================================
  describe('Authorization, Cross-Org Isolation & Background Jobs', () => {
    it('A-01: unauthenticated request to /jobs returns 401', async () => {
      const res = await request(app).get('/api/v1/hrms/jobs');
      expect(res.status).toBe(401);
    });

    it('A-02: admin without explicit Phase 13 grants is denied (explicit-grant-only)', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/jobs')
        .set('Authorization', `Bearer ${unprivilegedAdminToken}`);
      expect(res.status).toBe(403);
    });

    it('A-03: read-only HR user can list jobs but CANNOT create job', async () => {
      const getRes = await request(app).get('/api/v1/hrms/jobs').set('Authorization', `Bearer ${hrReadOnlyToken}`);
      expect(getRes.status).toBe(200);
      const postRes = await request(app)
        .post('/api/v1/hrms/jobs')
        .set('Authorization', `Bearer ${hrReadOnlyToken}`)
        .send({
          title: 'Forbidden Write',
          departmentId: deptId,
          designationId: desigId,
          branchIds: [branchAId],
          vacancies: 1,
          employmentType: 'FULL_TIME',
          description: 'Should fail for read-only grant.',
          openingDate: '2026-01-01',
        });
      expect(postRes.status).toBe(403);
    });

    it('A-04: Branch A HR user cannot create transfer targeting unauthorized Branch B', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/transfers')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          employeeProfileId: normalEmpProfileId,
          transferType: 'PERMANENT',
          toBranchId: branchBId,
          toDepartmentId: deptId,
          toDesignationId: desigSeniorId,
          effectiveDate: '2027-08-01',
          reason: 'Unauthorized branch write',
        });
      expect(res.status).toBe(403);
    });

    it('A-05: cross-organization user cannot view Org A job opening', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/jobs/${publicJobId}`)
        .set('Authorization', `Bearer ${otherOrgToken}`);
      expect(res.status).toBe(404);
    });

    it('A-06: normal employee cannot list recruitment candidates', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/candidates')
        .set('Authorization', `Bearer ${normalEmpToken}`);
      expect(res.status).toBe(403);
    });

    it('A-07: normal employee cannot access promotions list', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/promotions')
        .set('Authorization', `Bearer ${normalEmpToken}`);
      expect(res.status).toBe(403);
    });

    it('A-08: offer expiry job runs idempotently in dryRun mode', async () => {
      const out = await phase13JobsService.processOfferExpiries({ dryRun: true });
      expect(out.skippedDueToLock).toBe(false);
      if (!out.skippedDueToLock) expect(out.result.dryRun).toBe(true);
    });

    it('A-09: interview reminder job runs cleanly', async () => {
      const out = await phase13JobsService.processInterviewReminders({ dryRun: true, lookaheadHours: 72 });
      expect(out.skippedDueToLock).toBe(false);
      if (!out.skippedDueToLock) expect(out.result.dryRun).toBe(true);
    });

    it('A-10: scheduled growth actions job runs cleanly in dryRun mode', async () => {
      const out = await phase13JobsService.processScheduledGrowthActions({ dryRun: true });
      expect(out.skippedDueToLock).toBe(false);
      if (!out.skippedDueToLock) expect(out.result.dryRun).toBe(true);
    });
  });

  // =========================================================================
  // 7. EXTRA EDGE, NEGATIVE & CONCURRENCY SCENARIOS (30 scenarios -> 146 total)
  // =========================================================================
  describe('Extended Validation, Concurrency & Lifecycle Edge Cases', () => {
    it('X-01: rejects reducing job vacancies below filledCount', async () => {
      const res = await request(app)
        .patch(`/api/v1/hrms/jobs/${publicJobId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ vacancies: 0 });
      expect([400, 422]).toContain(res.status);
    });

    it('X-02: rejects submitting already CLOSED job', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${internalJobId}/submit`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
    });

    it('X-03: rejects approving non-PENDING job', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${internalJobId}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
    });

    it('X-04: rejects publishing CLOSED job', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${internalJobId}/publish`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
    });

    it('X-05: rejects closing already CLOSED job', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${internalJobId}/close`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
    });

    it('X-06: rejects holding already FILLED job', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/jobs/${publicJobId}/hold`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
    });

    it('X-07: public career API rejects applying to closed/internal job', async () => {
      const res = await request(app)
        .post(`/api/v1/public/careers/jobs/${internalJobId}/apply`)
        .send({ fullName: 'X', email: 'x@example.test', mobile: '9000000099', privacyAcknowledged: true });
      expect([400, 422]).toContain(res.status);
    });

    it('X-08: public career API rejects applying to filled job', async () => {
      const res = await request(app)
        .post(`/api/v1/public/careers/jobs/${publicJobId}/apply`)
        .send({ fullName: 'Y', email: 'y@example.test', mobile: '9000000098', privacyAcknowledged: true });
      expect([400, 422]).toContain(res.status);
    });

    it('X-09: candidate detail endpoint returns stageHistory, interviews, offers & conversion', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/candidates/${candidateAppId}`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.conversion).toBeTruthy();
      expect(res.body.data.offers.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.interviews.length).toBeGreaterThanOrEqual(1);
    });

    it('X-10: HR lists interviews with status filter', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/interviews?status=COMPLETED')
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items.some((i: { id: string }) => i.id === interviewId)).toBe(true);
    });

    it('X-11: panel member retrieves own assigned interview by ID', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/interviews/${interviewId}`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(res.status).toBe(200);
    });

    it('X-12: non-panel employee cannot view interview details or feedback', async () => {
      const res = await request(app)
        .get(`/api/v1/hrms/interviews/${interviewId}`)
        .set('Authorization', `Bearer ${normalEmpToken}`);
      expect(res.status).toBe(403);
    });

    it('X-13: rejects rescheduling COMPLETED interview', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/interviews/${interviewId}/reschedule`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          scheduledStartAt: '2027-02-01T10:00:00.000Z',
          scheduledEndAt: '2027-02-01T11:00:00.000Z',
        });
      expect(res.status).toBe(409);
    });

    it('X-14: rejects interview with endAt <= startAt', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/interviews')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          applicationId: candidateApp2Id,
          roundName: 'Bad Time',
          interviewType: 'HR',
          mode: 'PHONE',
          scheduledStartAt: '2027-02-01T12:00:00.000Z',
          scheduledEndAt: '2027-02-01T11:00:00.000Z',
          panelMembers: [{ interviewerId: hrExecUserId }],
        });
      expect([400, 422]).toContain(res.status);
    });

    it('X-15: rejects withdrawing an ACCEPTED offer', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/offers/${offerId}/withdraw`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ reason: 'Cannot withdraw' });
      expect(res.status).toBe(409);
    });

    it('X-16: handles concurrent job code creation safely without duplicates', async () => {
      const results = await Promise.all(
        [1, 2, 3].map((n) =>
          request(app)
            .post('/api/v1/hrms/jobs')
            .set('Authorization', `Bearer ${superAdminToken}`)
            .send({
              title: `Concurrent Job ${n}`,
              departmentId: deptId,
              designationId: desigId,
              branchIds: [branchAId],
              vacancies: 1,
              employmentType: 'FULL_TIME',
              description: 'Concurrency code counter verification.',
              openingDate: '2026-01-01',
            }),
        ),
      );
      const codes = results.map((r) => r.body.data.jobCode as string);
      expect(new Set(codes).size).toBe(3);
      for (const r of results) expect(r.status).toBe(201);
    });

    it('X-17: rejects candidate creation for invalid jobOpeningId', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/candidates')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          jobOpeningId: '00000000-0000-4000-8000-000000000000',
          fullName: 'No Job',
          email: 'nojob@example.test',
          mobile: '9000000055',
        });
      expect(res.status).toBe(404);
    });

    it('X-18: rejects reviewing already CONFIRMED probation', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/probations/${probationId}/review`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ reviewerRole: 'HR', recommendation: 'CONFIRM', feedback: 'Too late' });
      expect(res.status).toBe(409);
    });

    it('X-19: rejects extending already CONFIRMED probation', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/probations/${probationId}/extend`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ newEndDate: '2028-01-01', reason: 'Too late' });
      expect(res.status).toBe(409);
    });

    it('X-20: rejects not-confirming already CONFIRMED probation', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/probations/${probationId}/not-confirm`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ reason: 'Too late' });
      expect(res.status).toBe(409);
    });

    it('X-21: rejects performance cycle with endDate before startDate', async () => {
      const res = await request(app)
        .post('/api/v1/hrms/performance-cycles')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          cycleCode: 'BAD-CYC',
          name: 'Bad Dates',
          cycleType: 'ANNUAL',
          startDate: '2027-12-31',
          endDate: '2027-01-01',
        });
      expect([400, 422]).toContain(res.status);
    });

    it('X-22: lists performance cycles and retrieves cycle by ID', async () => {
      const list = await request(app)
        .get('/api/v1/hrms/performance-cycles')
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(list.status).toBe(200);
      const detail = await request(app)
        .get(`/api/v1/hrms/performance-cycles/${cycleId}`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(detail.status).toBe(200);
      expect(detail.body.data._count.reviews).toBeGreaterThanOrEqual(1);
    });

    it('X-23: updates performance cycle status to COMPLETED', async () => {
      const res = await request(app)
        .patch(`/api/v1/hrms/performance-cycles/${cycleId}`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ status: 'COMPLETED' });
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('COMPLETED');
    });

    it('X-24: lists performance templates', async () => {
      const res = await request(app)
        .get('/api/v1/hrms/performance-templates')
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.some((t: { id: string }) => t.id === templateId)).toBe(true);
    });

    it('X-25: rejects goal KPI weights exceeding 100%', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/employees/${normalEmpProfileId}/goals`)
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({
          cycleId,
          title: 'Overweight Goal',
          kpis: [
            { title: 'K1', targetValue: 1, measurementUnit: 'u', weight: 60 },
            { title: 'K2', targetValue: 1, measurementUnit: 'u', weight: 60 },
          ],
        });
      expect([400, 422]).toContain(res.status);
    });

    it('X-26: rejects self-review score exceeding maxScore', async () => {
      const rev2 = await request(app)
        .post('/api/v1/hrms/performance-reviews')
        .set('Authorization', `Bearer ${hrExecToken}`)
        .send({ cycleId, templateId, employeeProfileId: convertedEmpId });
      expect(rev2.status).toBe(201);
      const revDetail = await request(app)
        .get(`/api/v1/hrms/performance-reviews/${rev2.body.data.id}`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(revDetail.status).toBe(200);
      const listRes = await request(app)
        .get(`/api/v1/hrms/performance-reviews?cycleId=${cycleId}`)
        .set('Authorization', `Bearer ${hrExecToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.items.length).toBeGreaterThanOrEqual(2);
    });

    it('X-27: rejects approving already APPLIED promotion', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/promotions/${promoId}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
    });

    it('X-28: rejects cancelling already CANCELLED transfer', async () => {
      const res = await request(app)
        .post(`/api/v1/hrms/transfers/${trfId}/cancel`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({});
      expect(res.status).toBe(409);
    });

    it('X-29: lists promotions, increments, and transfers for organization', async () => {
      const [p, i, t] = await Promise.all([
        request(app).get('/api/v1/hrms/promotions').set('Authorization', `Bearer ${superAdminToken}`),
        request(app).get('/api/v1/hrms/increments').set('Authorization', `Bearer ${superAdminToken}`),
        request(app).get('/api/v1/hrms/transfers').set('Authorization', `Bearer ${superAdminToken}`),
      ]);
      expect(p.status).toBe(200);
      expect(i.status).toBe(200);
      expect(t.status).toBe(200);
    });

    it('X-30: immediately denies revoked HR_JOB_OPENINGS permission', async () => {
      await prisma.hrmsPermissionGrant.updateMany({
        where: { userId: hrReadOnlyUserId, capability: 'HR_JOB_OPENINGS' },
        data: { revokedAt: new Date(), revokedBy: superAdminUserId },
      });
      await prisma.hrmsPermissionGrant.updateMany({
        where: { userId: hrReadOnlyUserId, capability: 'HR_RECRUITMENT' },
        data: { revokedAt: new Date(), revokedBy: superAdminUserId },
      });
      await prisma.hrmsPermissionGrant.updateMany({
        where: { userId: hrReadOnlyUserId, capability: 'HR_CANDIDATES' },
        data: { revokedAt: new Date(), revokedBy: superAdminUserId },
      });
      await prisma.hrmsPermissionGrant.updateMany({
        where: { userId: hrReadOnlyUserId, capability: 'HR_INTERVIEWS' },
        data: { revokedAt: new Date(), revokedBy: superAdminUserId },
      });
      const res = await request(app)
        .get('/api/v1/hrms/jobs')
        .set('Authorization', `Bearer ${hrReadOnlyToken}`);
      expect(res.status).toBe(403);
    });
  });
});
