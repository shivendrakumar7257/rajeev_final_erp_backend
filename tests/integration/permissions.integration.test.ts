import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { authorizationService as AuthzServiceInstance } from '../../src/modules/access/authorization.service.js';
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
  process.env.LOGIN_RATE_LIMIT_MAX = '200';
  process.env.GLOBAL_RATE_LIMIT_MAX = '1000';
}

describe.skipIf(!HAS_SAFE_TEST_DB)('Phase 5 Admin Branch & Module Permissions Integration Tests', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let authorizationService: typeof AuthzServiceInstance;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;

  let orgId: string;
  let otherOrgId: string;
  let superAdminUserId: string;
  let superAdminToken: string;
  let adminUserId: string;
  let adminProfileId: string;
  let adminToken: string;
  let pendingAdminUserId: string;
  let pendingAdminToken: string;
  let branch1Id: string;
  let branch2Id: string;
  let inactiveBranchId: string;
  let deletedBranchId: string;
  let otherOrgBranchId: string;
  let module1Id: string;
  let module2Id: string;
  let module3Id: string;
  let otherOrgModuleId: string;

  async function issueTokenForUser(userId: string): Promise<string> {
    const session = await prisma.authSession.create({
      data: {
        userId,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    return generateAccessToken({ userId, sessionId: session.id }).token;
  }

  async function cleanupTestDatabase(): Promise<void> {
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
    await prisma.refreshToken.deleteMany({});
    await prisma.authSession.deleteMany({});
    await prisma.loginHistory.deleteMany({});
    await prisma.auditLog.deleteMany({});
    await prisma.systemBootstrap.deleteMany({});
    await prisma.user.deleteMany({});
    await prisma.organization.deleteMany({});
  }

  beforeAll(async () => {
    const appMod = await import('../../src/app.js');
    const dbMod = await import('../../src/config/database.js');
    const authzMod = await import('../../src/modules/access/authorization.service.js');
    const pwMod = await import('../../src/utils/password.js');
    const tokMod = await import('../../src/utils/token.js');

    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    authorizationService = authzMod.authorizationService;
    hashPassword = pwMod.hashPassword;
    generateAccessToken = tokMod.generateAccessToken;
    app = appMod.createApp();

    await cleanupTestDatabase();

    const pwHash = await hashPassword('Phase5-Strong-Test-Passphrase-2026!');

    const org = await prisma.organization.create({
      data: {
        name: 'Phase5 Test Org',
        email: 'org@phase5.test',
        phone: '+919000000100',
        address: '10 Test Street',
        city: 'Ranchi',
        state: 'Jharkhand',
        country: 'India',
        postalCode: '834001',
      },
    });
    orgId = org.id;

    const otherOrg = await prisma.organization.create({
      data: {
        name: 'Other Phase5 Org',
        email: 'other@phase5.test',
        phone: '+919000000101',
        address: '20 Other Street',
        city: 'Patna',
        state: 'Bihar',
        country: 'India',
        postalCode: '800001',
      },
    });
    otherOrgId = otherOrg.id;

    const superAdmin = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Phase5 Super Admin',
        email: 'sa@phase5.test',
        mobile: '+919000000102',
        passwordHash: pwHash,
        isSuperAdmin: true,
        isActive: true,
        mustChangePassword: false,
      },
    });
    superAdminUserId = superAdmin.id;
    superAdminToken = await issueTokenForUser(superAdminUserId);

    const otherUser = await prisma.user.create({
      data: {
        organizationId: otherOrgId,
        fullName: 'Other Org Creator',
        email: 'creator@other.test',
        mobile: '+919000000103',
        passwordHash: pwHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });

    const adminUser = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Onboarded Admin',
        email: 'admin1@phase5.test',
        mobile: '+919000000104',
        passwordHash: pwHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: false,
      },
    });
    adminUserId = adminUser.id;
    adminToken = await issueTokenForUser(adminUserId);

    const adminProfile = await prisma.adminProfile.create({
      data: {
        userId: adminUserId,
        organizationId: orgId,
        adminCode: 'ADM-0001',
        secondaryMobile: '+919000000105',
        address: '12 Admin Lane, Ranchi',
        aadhaarLastFour: '1234',
        aadhaarFingerprint: crypto.randomBytes(32).toString('hex'),
        aadhaarDocumentKey: `admins/test/${crypto.randomUUID()}.pdf`,
        aadhaarDocumentMimeType: 'application/pdf',
        aadhaarDocumentSize: 1024,
        profilePhotoKey: `admins/test/${crypto.randomUUID()}.webp`,
        joiningDate: new Date('2026-01-10T00:00:00.000Z'),
        onboardingCompletedAt: new Date(),
        createdBy: superAdminUserId,
      },
    });
    adminProfileId = adminProfile.id;

    const pendingUser = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: 'Pending Admin',
        email: 'pending@phase5.test',
        mobile: '+919000000106',
        passwordHash: pwHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: true,
      },
    });
    pendingAdminUserId = pendingUser.id;
    pendingAdminToken = await issueTokenForUser(pendingAdminUserId);

    const createBranch = async (
      targetOrg: string,
      creatorId: string,
      code: string,
      name: string,
      opts: { isActive?: boolean; deletedAt?: Date | null } = {},
    ) =>
      prisma.branch.create({
        data: {
          organizationId: targetOrg,
          branchCode: code,
          branchName: name,
          branchAddress: 'Branch Address 123',
          branchMobile: `+9191${Math.floor(10000000 + Math.random() * 89999999)}`,
          branchEmail: `${code.toLowerCase()}@phase5.test`,
          branchImageKey: `branches/${crypto.randomUUID()}.webp`,
          branchImageMimeType: 'image/webp',
          branchImageSize: 512,
          isActive: opts.isActive ?? true,
          deletedAt: opts.deletedAt ?? null,
          createdBy: creatorId,
        },
      });

    branch1Id = (await createBranch(orgId, superAdminUserId, 'BR-001', 'Alpha Center')).id;
    branch2Id = (await createBranch(orgId, superAdminUserId, 'BR-002', 'Beta Center')).id;
    inactiveBranchId = (
      await createBranch(orgId, superAdminUserId, 'BR-003', 'Inactive Center', { isActive: false })
    ).id;
    deletedBranchId = (
      await createBranch(orgId, superAdminUserId, 'BR-004', 'Deleted Center', {
        deletedAt: new Date(),
      })
    ).id;
    otherOrgBranchId = (await createBranch(otherOrgId, otherUser.id, 'BR-901', 'Other Center')).id;

    const createMod = async (targetOrg: string, creatorId: string, name: string) =>
      prisma.erpModule.create({
        data: { organizationId: targetOrg, moduleName: name, createdBy: creatorId },
      });

    module1Id = (await createMod(orgId, superAdminUserId, 'Dynamic Mod One')).id;
    module2Id = (await createMod(orgId, superAdminUserId, 'Dynamic Mod Two')).id;
    module3Id = (await createMod(orgId, superAdminUserId, 'Dynamic Mod Three')).id;
    otherOrgModuleId = (await createMod(otherOrgId, otherUser.id, 'Other Mod')).id;
  });

  afterAll(async () => {
    await cleanupTestDatabase();
    await disconnectDatabase();
  });

  it('denies access by default when an Admin has no assignments', async () => {
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module1Id)).toBe(false);
    expect(await authorizationService.canWriteModule(adminUserId, branch1Id, module1Id)).toBe(false);

    const res = await request(app)
      .get('/api/v1/auth/my-access')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.accountType).toBe('ADMIN');
    expect(res.body.data.accessibleBranches).toEqual([]);
  });

  it('denies my-access for users who have not completed onboarding', async () => {
    const res = await request(app)
      .get('/api/v1/auth/my-access')
      .set('Authorization', `Bearer ${pendingAdminToken}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ONBOARDING_REQUIRED');
  });

  it('assigns single branch and module with read-only access', async () => {
    const res = await request(app)
      .put(`/api/v1/admins/${adminProfileId}/access`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        branches: [
          {
            branchId: branch1Id,
            modules: [{ moduleId: module1Id, canRead: true, canWrite: false }],
          },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.data.accessVersion).toBe(2);
    expect(res.body.data.branches).toHaveLength(1);

    // Takes effect immediately without re-login
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module1Id)).toBe(true);
    expect(await authorizationService.canWriteModule(adminUserId, branch1Id, module1Id)).toBe(false);
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module2Id)).toBe(false);
    expect(await authorizationService.canReadModule(adminUserId, branch2Id, module1Id)).toBe(false);
  });

  it('assigns multiple branches & modules with different read/write permissions', async () => {
    const res = await request(app)
      .put(`/api/v1/admins/${adminProfileId}/access`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        expectedVersion: 2,
        branches: [
          {
            branchId: branch1Id,
            modules: [
              { moduleId: module1Id, canRead: true, canWrite: true },
              { moduleId: module2Id, canRead: true, canWrite: false },
            ],
          },
          {
            branchId: branch2Id,
            modules: [
              { moduleId: module1Id, canRead: true, canWrite: false },
              { moduleId: module3Id, canRead: true, canWrite: true },
            ],
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.data.accessVersion).toBe(3);

    expect(await authorizationService.canWriteModule(adminUserId, branch1Id, module1Id)).toBe(true);
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module2Id)).toBe(true);
    expect(await authorizationService.canWriteModule(adminUserId, branch1Id, module2Id)).toBe(false);
    expect(await authorizationService.canReadModule(adminUserId, branch2Id, module1Id)).toBe(true);
    expect(await authorizationService.canWriteModule(adminUserId, branch2Id, module1Id)).toBe(false);
    expect(await authorizationService.canWriteModule(adminUserId, branch2Id, module3Id)).toBe(true);

    const myAccessRes = await request(app)
      .get('/api/v1/auth/my-access')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(myAccessRes.status).toBe(200);
    expect(myAccessRes.body.data.accessibleBranches).toHaveLength(2);
    expect(await authorizationService.getAccessibleBranchIds(adminUserId, 'write')).toHaveLength(2);
    expect(await authorizationService.getAccessibleModuleIds(adminUserId, branch1Id, 'write')).toEqual([
      module1Id,
    ]);
  });

  it('rejects write without read, duplicates, inactive/deleted/cross-org branches & modules atomically', async () => {
    const cases: Array<Record<string, unknown>> = [
      {
        branches: [
          { branchId: branch1Id, modules: [{ moduleId: module1Id, canRead: false, canWrite: true }] },
        ],
      },
      {
        branches: [
          {
            branchId: branch1Id,
            modules: [
              { moduleId: module1Id, canRead: true, canWrite: false },
              { moduleId: module1Id, canRead: true, canWrite: true },
            ],
          },
        ],
      },
      {
        branches: [
          { branchId: branch1Id, modules: [{ moduleId: module1Id, canRead: true, canWrite: false }] },
          { branchId: branch1Id, modules: [{ moduleId: module2Id, canRead: true, canWrite: false }] },
        ],
      },
      {
        branches: [
          { branchId: inactiveBranchId, modules: [{ moduleId: module1Id, canRead: true, canWrite: false }] },
        ],
      },
      {
        branches: [
          { branchId: deletedBranchId, modules: [{ moduleId: module1Id, canRead: true, canWrite: false }] },
        ],
      },
      {
        branches: [
          { branchId: otherOrgBranchId, modules: [{ moduleId: module1Id, canRead: true, canWrite: false }] },
        ],
      },
      {
        branches: [
          { branchId: branch1Id, modules: [{ moduleId: otherOrgModuleId, canRead: true, canWrite: false }] },
        ],
      },
      {
        branches: [
          { branchId: crypto.randomUUID(), modules: [{ moduleId: module1Id, canRead: true, canWrite: false }] },
        ],
      },
    ];

    for (const payload of cases) {
      const res = await request(app)
        .put(`/api/v1/admins/${adminProfileId}/access`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send(payload);
      expect(res.status).toBe(422);
    }

    // Verify rollback / no partial mutation occurred
    const getRes = await request(app)
      .get(`/api/v1/admins/${adminProfileId}/access`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.accessVersion).toBe(3);
    expect(getRes.body.data.branches).toHaveLength(2);
  });

  it('prevents Admin self-permission escalation and unauthorized access management', async () => {
    const putRes = await request(app)
      .put(`/api/v1/admins/${adminProfileId}/access`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        branches: [
          { branchId: branch1Id, modules: [{ moduleId: module3Id, canRead: true, canWrite: true }] },
        ],
      });
    expect(putRes.status).toBe(403);

    const getRes = await request(app)
      .get(`/api/v1/admins/${adminProfileId}/access`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getRes.status).toBe(403);

    const delBranchRes = await request(app)
      .delete(`/api/v1/admins/${adminProfileId}/access/branches/${branch1Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delBranchRes.status).toBe(403);
  });

  it('protects against concurrent lost updates via optimistic versioning', async () => {
    const staleRes = await request(app)
      .put(`/api/v1/admins/${adminProfileId}/access`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        expectedVersion: 1,
        branches: [],
      });
    expect(staleRes.status).toBe(409);
    expect(staleRes.body.code).toBe('ACCESS_VERSION_CONFLICT');

    // Concurrent requests with same expectedVersion: exactly one wins, one gets 409
    const [r1, r2] = await Promise.all([
      request(app)
        .put(`/api/v1/admins/${adminProfileId}/access`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          expectedVersion: 3,
          branches: [
            { branchId: branch1Id, modules: [{ moduleId: module1Id, canRead: true, canWrite: true }] },
          ],
        }),
      request(app)
        .put(`/api/v1/admins/${adminProfileId}/access`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          expectedVersion: 3,
          branches: [
            { branchId: branch2Id, modules: [{ moduleId: module2Id, canRead: true, canWrite: false }] },
          ],
        }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it('immediately revokes access when a branch is deactivated or soft-deleted, and restores safely', async () => {
    // Set known permissions on branch1
    await request(app)
      .put(`/api/v1/admins/${adminProfileId}/access`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        branches: [
          {
            branchId: branch1Id,
            modules: [
              { moduleId: module1Id, canRead: true, canWrite: true },
              { moduleId: module2Id, canRead: true, canWrite: false },
            ],
          },
          {
            branchId: branch2Id,
            modules: [{ moduleId: module1Id, canRead: true, canWrite: false }],
          },
        ],
      });

    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module1Id)).toBe(true);

    // Deactivate branch1
    await prisma.branch.update({ where: { id: branch1Id }, data: { isActive: false } });
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module1Id)).toBe(false);
    expect(await authorizationService.canWriteModule(adminUserId, branch1Id, module1Id)).toBe(false);

    const myAccessDeactivated = await request(app)
      .get('/api/v1/auth/my-access')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      myAccessDeactivated.body.data.accessibleBranches.some((b: { branchId: string }) => b.branchId === branch1Id),
    ).toBe(false);

    // Reactivate, then soft delete
    await prisma.branch.update({ where: { id: branch1Id }, data: { isActive: true, deletedAt: new Date() } });
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module1Id)).toBe(false);

    // Restore branch1
    await prisma.branch.update({ where: { id: branch1Id }, data: { isActive: true, deletedAt: null } });
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module1Id)).toBe(true);
  });

  it('revokes individual module access, branch access, and all access via empty array', async () => {
    // Revoke single module from branch1
    const delModRes = await request(app)
      .delete(`/api/v1/admins/${adminProfileId}/access/branches/${branch1Id}/modules/${module2Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(delModRes.status).toBe(200);
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module2Id)).toBe(false);
    expect(await authorizationService.canWriteModule(adminUserId, branch1Id, module1Id)).toBe(true);

    // Revoke entire branch2
    const delBranchRes = await request(app)
      .delete(`/api/v1/admins/${adminProfileId}/access/branches/${branch2Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(delBranchRes.status).toBe(200);
    expect(await authorizationService.canReadModule(adminUserId, branch2Id, module1Id)).toBe(false);

    // Empty array revokes everything
    const clearRes = await request(app)
      .put(`/api/v1/admins/${adminProfileId}/access`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ branches: [] });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.branches).toEqual([]);
    expect(await authorizationService.canReadModule(adminUserId, branch1Id, module1Id)).toBe(false);
  });

  it('enforces database CHECK constraint and cross-organization trigger', async () => {
    const assignment = await prisma.adminBranchAssignment.create({
      data: {
        organizationId: orgId,
        adminProfileId,
        branchId: branch1Id,
        assignedBy: superAdminUserId,
      },
    });

    // canWrite=true, canRead=false must fail at DB layer
    await expect(
      prisma.adminModulePermission.create({
        data: {
          organizationId: orgId,
          adminBranchAssignmentId: assignment.id,
          moduleId: module1Id,
          canRead: false,
          canWrite: true,
          assignedBy: superAdminUserId,
        },
      }),
    ).rejects.toThrow();

    // Cross-org module permission must fail at DB trigger layer
    await expect(
      prisma.adminModulePermission.create({
        data: {
          organizationId: orgId,
          adminBranchAssignmentId: assignment.id,
          moduleId: otherOrgModuleId,
          canRead: true,
          canWrite: false,
          assignedBy: superAdminUserId,
        },
      }),
    ).rejects.toThrow();

    // Audit trail contains Phase 5 actions
    const auditActions = await prisma.auditLog.findMany({
      where: {
        action: {
          in: [
            'ADMIN_ACCESS_ASSIGNED',
            'ADMIN_ACCESS_UPDATED',
            'ADMIN_BRANCH_ACCESS_REVOKED',
            'ADMIN_MODULE_ACCESS_REVOKED',
          ],
        },
      },
      select: { action: true },
    });
    const uniqueActions = new Set(auditActions.map((a) => a.action));
    expect(uniqueActions.has('ADMIN_ACCESS_ASSIGNED')).toBe(true);
    expect(uniqueActions.has('ADMIN_ACCESS_UPDATED')).toBe(true);
    expect(uniqueActions.has('ADMIN_BRANCH_ACCESS_REVOKED')).toBe(true);
    expect(uniqueActions.has('ADMIN_MODULE_ACCESS_REVOKED')).toBe(true);
  });

  it('returns Super Admin full effective access across active org branches and modules', async () => {
    const res = await request(app)
      .get('/api/v1/auth/my-access')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.isSuperAdmin).toBe(true);
    expect(res.body.data.accountType).toBe('SUPER_ADMIN');
    expect(res.body.data.accessibleBranches).toHaveLength(2); // branch1 + branch2 only (active & not deleted)
    expect(res.body.data.accessibleBranches[0].modules).toHaveLength(3);
  });
});
