import crypto from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { disconnectDatabase as DisconnectDatabaseFn, prisma as PrismaInstance } from '../../src/config/database.js';
import type { doctorIntegrations as DoctorIntegrationsInstance } from '../../src/modules/doctor-management/integrations/doctor-integrations.registry.js';
import type { generatePortalAccessToken as GeneratePortalAccessTokenFn } from '../../src/modules/patient-portal/portal-security/portal-token.js';
import type { hashPassword as HashPasswordFn } from '../../src/utils/password.js';
import type { generateAccessToken as GenerateAccessTokenFn } from '../../src/utils/token.js';
import { assertConnectedToTestDatabase } from '../helpers/test-db-guard.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const HAS_SAFE_TEST_DB = (() => {
  if (!TEST_DB_URL) return false;
  try {
    return new URL(TEST_DB_URL).pathname.replace(/^\//, '').toLowerCase().includes('test');
  } catch {
    return false;
  }
})();

if (HAS_SAFE_TEST_DB && TEST_DB_URL) {
  process.env.DATABASE_URL = TEST_DB_URL;
  process.env.LOGIN_RATE_LIMIT_MAX = '500';
  process.env.GLOBAL_RATE_LIMIT_MAX = '5000';
}

const describeDb = HAS_SAFE_TEST_DB ? describe : describe.skip;

describeDb('Phase 22, 23 & 25 — Laboratory Management, Patient Portal & Cross-Module E2E Integration Tests', () => {
  let app: Express;
  let prisma: typeof PrismaInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let doctorIntegrations: typeof DoctorIntegrationsInstance;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let generatePortalAccessToken: typeof GeneratePortalAccessTokenFn;

  const suffix = crypto.randomBytes(4).toString('hex');
  let orgId = '';
  let branchId = '';
  let superAdminUserId = '';
  let superAdminToken = '';
  let labTechUserId = '';
  let labTechToken = '';
  let labTechEmpId = '';
  let labTechStaffId = '';
  let pathologistUserId = '';
  let pathologistToken = '';
  let pathologistEmpId = '';
  let labModuleId = '';
  let billingModuleId = '';
  let patientId = '';
  let patient2Id = ''; // Shares same mobile to verify NO auto-linking!
  let categoryId = '';
  let testCbcId = '';
  let testThyroidId = '';
  let pkgId = '';
  let labOrderId = '';
  let reportV1Id = '';
  let reportV2Id = '';
  let portalAccountId = '';
  let portalToken = '';

  const validPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');

  async function issueStaffToken(userId: string): Promise<string> {
    const sess = await prisma.authSession.create({
      data: { userId, expiresAt: new Date(Date.now() + 3600_000) },
    });
    return generateAccessToken({ userId, sessionId: sess.id }).token;
  }

  beforeAll(async () => {
    const dbMod = await import('../../src/config/database.js');
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    await assertConnectedToTestDatabase(prisma);

    const appMod = await import('../../src/app.js');
    app = appMod.createApp();
    doctorIntegrations = (await import('../../src/modules/doctor-management/integrations/doctor-integrations.registry.js')).doctorIntegrations;
    hashPassword = (await import('../../src/utils/password.js')).hashPassword;
    generateAccessToken = (await import('../../src/utils/token.js')).generateAccessToken;
    generatePortalAccessToken = (await import('../../src/modules/patient-portal/portal-security/portal-token.js')).generatePortalAccessToken;

    const pwHash = await hashPassword('StrongTestPass!2026#999');

    const existingSa = await prisma.user.findFirst({ where: { isSuperAdmin: true, isActive: true } });
    const org = existingSa
      ? await prisma.organization.findUniqueOrThrow({ where: { id: existingSa.organizationId } })
      : await prisma.organization.create({
          data: {
            name: `Dr. Rajeev Test Org ${suffix}`,
            email: `org-${suffix}@test.local`,
            phone: '+919999900001',
            address: 'Delhi Central',
            city: 'New Delhi',
            state: 'Delhi',
            country: 'India',
            postalCode: '110001',
          },
        });
    orgId = org.id;

    const superAdmin =
      existingSa ??
      (await prisma.user.create({
        data: {
          organizationId: orgId,
          fullName: 'Super Admin Test',
          email: `sa-${suffix}@test.local`,
          passwordHash: pwHash,
          isSuperAdmin: true,
          isActive: true,
          mustChangePassword: false,
        },
      }));
    superAdminUserId = superAdmin.id;
    superAdminToken = await issueStaffToken(superAdminUserId);

    const branch = await prisma.branch.create({
      data: {
        organizationId: orgId,
        branchCode: `BR-${suffix.slice(0, 4).toUpperCase()}`,
        branchName: `Delhi Central ${suffix}`,
        branchAddress: 'Connaught Place, Delhi',
        branchMobile: '+919999900002',
        branchEmail: `branch-${suffix}@test.local`,
        branchImageKey: `branches/test-${suffix}.png`,
        branchImageMimeType: 'image/png',
        branchImageSize: 1024,
        createdBy: superAdminUserId,
      },
    });
    branchId = branch.id;

    const labMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `Laboratory ${suffix}`, createdBy: superAdminUserId },
    });
    labModuleId = labMod.id;

    const billMod = await prisma.erpModule.create({
      data: { organizationId: orgId, moduleName: `Billing ${suffix}`, createdBy: superAdminUserId },
    });
    billingModuleId = billMod.id;

    const existingBillCfg = await prisma.billingConfiguration.findUnique({ where: { organizationId: orgId } });
    if (!existingBillCfg) {
      await prisma.billingConfiguration.create({
        data: {
          organizationId: orgId,
          erpModuleId: billingModuleId,
          configuredBy: superAdminUserId,
        },
      });
    }

    // Employee-linked Lab Technician
    const techUser = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Vikash Kumar',
        email: `tech-${suffix}@test.local`,
        passwordHash: pwHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    labTechUserId = techUser.id;
    labTechToken = await issueStaffToken(labTechUserId);
    const techEmp = await prisma.employeeProfile.create({
      data: {
        organizationId: orgId,
        userId: labTechUserId,
        employeeCode: `EMP-T-${suffix}`,
        dateOfBirth: new Date('1994-05-10T00:00:00Z'),
        gender: 'MALE',
        address: 'Delhi',
        designation: 'Lab Technician',
        profilePhotoKey: `employees/tech-${suffix}.png`,
        permanentAddress: 'Delhi',
        currentAddress: 'Delhi',
        aadhaarLastFour: '1111',
        aadhaarFingerprint: `fp_tech_${suffix}`,
        joiningDate: new Date('2025-01-01T00:00:00Z'),
        onboardingCompletedAt: new Date(),
        createdBy: superAdminUserId,
      },
    });
    labTechEmpId = techEmp.id;

    // Employee-linked Pathologist (authorized to sign reports!)
    const pathUser = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Dr. Meera Pathologist',
        email: `path-${suffix}@test.local`,
        passwordHash: pwHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    pathologistUserId = pathUser.id;
    pathologistToken = await issueStaffToken(pathologistUserId);
    const pathEmp = await prisma.employeeProfile.create({
      data: {
        organizationId: orgId,
        userId: pathologistUserId,
        employeeCode: `EMP-P-${suffix}`,
        dateOfBirth: new Date('1988-02-15T00:00:00Z'),
        gender: 'FEMALE',
        address: 'Delhi',
        designation: 'Pathologist',
        profilePhotoKey: `employees/path-${suffix}.png`,
        permanentAddress: 'Delhi',
        currentAddress: 'Delhi',
        aadhaarLastFour: '2222',
        aadhaarFingerprint: `fp_path_${suffix}`,
        joiningDate: new Date('2024-01-01T00:00:00Z'),
        onboardingCompletedAt: new Date(),
        createdBy: superAdminUserId,
      },
    });
    pathologistEmpId = pathEmp.id;

    // Two patients SHARING the same mobile number (+919876543210) — father & child scenario!
    const p1 = await prisma.patient.create({
      data: {
        organizationId: orgId,
        uhid: `UHID-P1-${suffix}`,
        patientNumber: 1,
        registrationDate: new Date('2026-12-30T00:00:00Z'),
        firstName: 'Father',
        lastName: 'Sharma',
        displayName: 'Father Sharma',
        normalizedName: 'father sharma',
        gender: 'MALE',
        normalizedMobileNumber: `+9198765${suffix.slice(0, 5).replace(/\D/g, '1').padEnd(5, '1')}`,
        registrationBranchId: branchId,
        registrationSource: 'RECEPTION',
        createdBy: superAdminUserId,
      },
    });
    patientId = p1.id;

    const p2 = await prisma.patient.create({
      data: {
        organizationId: orgId,
        uhid: `UHID-P2-${suffix}`,
        patientNumber: 2,
        registrationDate: new Date('2026-12-30T00:00:00Z'),
        firstName: 'Child',
        lastName: 'Sharma',
        displayName: 'Child Sharma',
        normalizedName: 'child sharma',
        gender: 'MALE',
        normalizedMobileNumber: p1.normalizedMobileNumber, // Same shared phone!
        registrationBranchId: branchId,
        registrationSource: 'RECEPTION',
        createdBy: superAdminUserId,
      },
    });
    patient2Id = p2.id;
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('Phase 22 — wires real LabIntegrationPort into DoctorManagement while keeping Pharmacy fail-closed', () => {
    const status = doctorIntegrations.getStatus();
    expect(status.labManagement.available).toBe(true);
    expect(status.pharmacyManagement.available).toBe(false);
  });

  it('Phase 22 — configures lab, assigns employee-linked staff, catalogue, pricing, and package deduplication', async () => {
    const cfgRes = await request(app)
      .put('/api/v1/lab/configuration')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ erpModuleId: labModuleId, orderPrefix: 'LAB', reportPrefix: 'LREP' });
    expect(cfgRes.status).toBe(200);

    const techRes = await request(app)
      .post('/api/v1/lab/staff')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ employeeProfileId: labTechEmpId, operationalRole: 'LAB_TECHNICIAN', branchIds: [branchId] });
    expect(techRes.status).toBe(201);
    expect(techRes.body.data.labStaffCode).toMatch(/^LAB-EMP-\d{4}$/);
    labTechStaffId = techRes.body.data.id;

    const pathRes = await request(app)
      .post('/api/v1/lab/staff')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        employeeProfileId: pathologistEmpId,
        operationalRole: 'PATHOLOGIST',
        branchIds: [branchId],
        qualification: 'MD Pathology',
        registrationReference: 'MCI-TEST-99',
        canSignReports: true,
      });
    expect(pathRes.status).toBe(201);

    const catRes = await request(app)
      .post('/api/v1/lab/categories')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ categoryCode: `HAEM-${suffix.slice(0, 4)}`, categoryName: 'Haematology' });
    expect(catRes.status).toBe(201);
    categoryId = catRes.body.data.id;

    const cbcRes = await request(app)
      .post('/api/v1/lab/tests')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ categoryId, testCode: `CBC-${suffix.slice(0, 4)}`, testName: 'CBC', defaultPrice: 400, branchIds: [branchId] });
    expect(cbcRes.status).toBe(201);
    testCbcId = cbcRes.body.data.id;

    const thyRes = await request(app)
      .post('/api/v1/lab/tests')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ categoryId, testCode: `THY-${suffix.slice(0, 4)}`, testName: 'Thyroid Profile', defaultPrice: 800, branchIds: [branchId] });
    expect(thyRes.status).toBe(201);
    testThyroidId = thyRes.body.data.id;

    const pkgRes = await request(app)
      .post('/api/v1/lab/packages')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        packageCode: `PKG-${suffix.slice(0, 4)}`,
        packageName: 'Basic Health Check-up',
        testIds: [testCbcId, testThyroidId],
        regularPrice: 1200,
        packagePrice: 1000,
        branchIds: [branchId],
      });
    expect(pkgRes.status).toBe(201);
    pkgId = pkgRes.body.data.id;

    // Preview prevents duplicate charging of CBC when included inside package!
    const previewRes = await request(app)
      .post('/api/v1/lab/prices/preview')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ branchId, packageIds: [pkgId], testIds: [testCbcId] });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.total).toBe('1000.00');
    expect(previewRes.body.data.tests[0].coveredByPackage).toBe(true);
  });

  it('Phase 22 — executes Lab Order -> Billing Invoice -> Report Upload -> Review -> Separation of Duties -> Release -> Correction', async () => {
    const orderRes = await request(app)
      .post('/api/v1/lab/orders')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        branchId,
        patientId,
        packageIds: [pkgId],
        testIds: [testCbcId], // Deduplicated!
        autoGenerateInvoice: true,
        idempotencyKey: `idem-lab-${suffix}`,
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.grandTotal).toBe('1000.00');
    expect(orderRes.body.data.invoiceId).toBeTruthy();
    labOrderId = orderRes.body.data.id;

    // Label PDF
    const labelRes = await request(app)
      .get(`/api/v1/lab/orders/${labOrderId}/label-pdf`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(labelRes.status).toBe(200);
    expect(labelRes.headers['content-type']).toContain('application/pdf');

    // Lab Technician uploads report PDF
    const uploadRes = await request(app)
      .post(`/api/v1/lab/orders/${labOrderId}/reports`)
      .set('Authorization', `Bearer ${labTechToken}`)
      .field('autoSubmit', 'true')
      .field('reportingOrganization', 'Clinic Lab')
      .attach('file', validPdfBuffer, 'report-v1.pdf');
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.data.status).toBe('SUBMITTED');
    reportV1Id = uploadRes.body.data.id;

    // Technician CANNOT approve (signing separation of duties!)
    const techApproveRes = await request(app)
      .post(`/api/v1/lab/reports/${reportV1Id}/approve`)
      .set('Authorization', `Bearer ${labTechToken}`);
    expect(techApproveRes.status).toBe(403);

    // Super Admin without signing grant CANNOT approve either!
    const saApproveRes = await request(app)
      .post(`/api/v1/lab/reports/${reportV1Id}/approve`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(saApproveRes.status).toBe(403);

    // Pathologist reviews -> approves -> releases
    const revRes = await request(app)
      .post(`/api/v1/lab/reports/${reportV1Id}/review`)
      .set('Authorization', `Bearer ${pathologistToken}`)
      .send({ reviewNote: 'Verified external PDF' });
    expect(revRes.status).toBe(200);

    const appRes = await request(app)
      .post(`/api/v1/lab/reports/${reportV1Id}/approve`)
      .set('Authorization', `Bearer ${pathologistToken}`);
    expect(appRes.status).toBe(200);

    const relRes = await request(app)
      .post(`/api/v1/lab/reports/${reportV1Id}/release`)
      .set('Authorization', `Bearer ${pathologistToken}`);
    expect(relRes.status).toBe(200);
    expect(relRes.body.data.status).toBe('RELEASED');

    // Non-destructive correction: v1 becomes SUPERSEDED, v2 created as SUBMITTED
    const corrRes = await request(app)
      .post(`/api/v1/lab/reports/${reportV1Id}/correct`)
      .set('Authorization', `Bearer ${pathologistToken}`)
      .field('correctionReason', 'Updated administrative header')
      .attach('file', validPdfBuffer, 'report-v2.pdf');
    expect(corrRes.status).toBe(201);
    expect(corrRes.body.data.versionNumber).toBe(2);
    reportV2Id = corrRes.body.data.id;

    // Approve & release v2
    await request(app).post(`/api/v1/lab/reports/${reportV2Id}/review`).set('Authorization', `Bearer ${pathologistToken}`).send({});
    await request(app).post(`/api/v1/lab/reports/${reportV2Id}/approve`).set('Authorization', `Bearer ${pathologistToken}`);
    const rel2 = await request(app).post(`/api/v1/lab/reports/${reportV2Id}/release`).set('Authorization', `Bearer ${pathologistToken}`);
    expect(rel2.status).toBe(200);

    // Suspending lab tech immediately revokes access
    await request(app)
      .patch(`/api/v1/lab/staff/${labTechStaffId}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'SUSPENDED', remarks: 'Test suspension' });
    const afterSuspend = await request(app)
      .get(`/api/v1/lab/orders/${labOrderId}`)
      .set('Authorization', `Bearer ${labTechToken}`);
    expect(afterSuspend.status).toBe(403);
  });

  it('Phase 23 — enforces Patient Portal auth separation, shared-phone isolation, released lab reports, and unified workspaces', async () => {
    // Staff token MUST be rejected by Patient Portal endpoints
    const staffOnPortal = await request(app)
      .get('/api/v1/patient-portal/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(staffOnPortal.status).toBe(401);

    // Create portal account explicitly linked ONLY to patient1 (NOT patient2 even with same phone!)
    const acc = await prisma.patientPortalAccount.create({
      data: {
        organizationId: orgId,
        primaryPatientId: patientId,
        normalizedMobile: `+9198765${suffix.slice(0, 5).replace(/\D/g, '1').padEnd(5, '1')}`,
        mobileVerifiedAt: new Date(),
        status: 'ACTIVE',
      },
    });
    portalAccountId = acc.id;
    await prisma.patientPortalPatientLink.create({
      data: {
        organizationId: orgId,
        accountId: portalAccountId,
        patientId,
        linkType: 'SELF',
        scopes: ['VIEW_LAB_REPORT', 'VIEW_INVOICE', 'VIEW_APPOINTMENT'],
        status: 'VERIFIED',
        verifiedAt: new Date(),
      },
    });
    const sess = await prisma.patientPortalSession.create({
      data: { accountId: portalAccountId, activePatientId: patientId, expiresAt: new Date(Date.now() + 3600_000) },
    });
    portalToken = generatePortalAccessToken({ accountId: portalAccountId, sessionId: sess.id, organizationId: orgId }).token;

    // Patient Portal token MUST be rejected by Staff ERP endpoints!
    const portalOnStaff = await request(app)
      .get('/api/v1/lab/orders')
      .set('Authorization', `Bearer ${portalToken}`);
    expect(portalOnStaff.status).toBe(401);

    // Switch to unlinked patient2 sharing same mobile MUST be denied!
    const switchDenied = await request(app)
      .post('/api/v1/patient-portal/family/switch')
      .set('Authorization', `Bearer ${portalToken}`)
      .send({ patientId: patient2Id });
    expect(switchDenied.status).toBe(403);

    // Dashboard returns real data including released v2 lab report (NOT superseded v1)
    const dashRes = await request(app)
      .get('/api/v1/patient-portal/dashboard')
      .set('Authorization', `Bearer ${portalToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.availableLabReports).toHaveLength(1);
    expect(dashRes.body.data.availableLabReports[0].id).toBe(reportV2Id);

    // Superseded v1 report MUST NOT be downloadable from Patient Portal
    const v1Dl = await request(app)
      .get(`/api/v1/patient-portal/lab-reports/${reportV1Id}/pdf`)
      .set('Authorization', `Bearer ${portalToken}`);
    expect(v1Dl.status).toBe(404);

    // Released current v2 report IS downloadable with private no-store header
    const v2Dl = await request(app)
      .get(`/api/v1/patient-portal/lab-reports/${reportV2Id}/pdf`)
      .set('Authorization', `Bearer ${portalToken}`);
    expect(v2Dl.status).toBe(200);
    expect(v2Dl.headers['cache-control']).toBe('private, no-store');

    // Patient ID card PDF works
    const idCardRes = await request(app)
      .get('/api/v1/patient-portal/id-card/pdf')
      .set('Authorization', `Bearer ${portalToken}`);
    expect(idCardRes.status).toBe(200);
    expect(idCardRes.headers['content-type']).toContain('application/pdf');

    // Unified Staff Workspaces endpoint resolves Pathologist + Employee Self-Service!
    const wsRes = await request(app)
      .get('/api/v1/auth/workspaces')
      .set('Authorization', `Bearer ${pathologistToken}`);
    expect(wsRes.status).toBe(200);
    expect(wsRes.body.data.availableWorkspaces).toContain('LABORATORY');
    expect(wsRes.body.data.availableWorkspaces).toContain('EMPLOYEE_SELF_SERVICE');
    expect(wsRes.body.data.employeeSelfServiceEligible).toBe(true);
  });
});
