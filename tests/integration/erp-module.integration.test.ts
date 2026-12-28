import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { createApp as CreateAppFn } from '../../src/app.js';
import type {
  disconnectDatabase as DisconnectDatabaseFn,
  prisma as PrismaClientInstance,
} from '../../src/config/database.js';
import type { hashPassword as HashPasswordFn } from '../../src/utils/password.js';
import type { generateAccessToken as GenerateAccessTokenFn } from '../../src/utils/token.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const HAS_SAFE_TEST_DB = (() => {
  if (!TEST_DB_URL) return false;
  try {
    const parsed = new URL(TEST_DB_URL);
    const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
    return dbName.includes('test');
  } catch {
    return false;
  }
})();

// Point Prisma strictly at the isolated test database
if (HAS_SAFE_TEST_DB && TEST_DB_URL) {
  process.env.DATABASE_URL = TEST_DB_URL;
}

const TEST_PASSWORD = 'Module-Test-Strong-Passphrase-2026!';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe.skipIf(!HAS_SAFE_TEST_DB)('Phase 3 ERP Module Management Integration Tests', () => {
  let app: ReturnType<typeof CreateAppFn>;
  let prisma: typeof PrismaClientInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;

  let orgAId: string;
  let orgBId: string;
  let superAdminAId: string;
  let orgBUserId: string;
  let superAdminAToken: string;
  let nonAdminAToken: string;

  async function seedOrgAndUser(params: {
    orgName: string;
    email: string;
    mobile: string;
    isSuperAdmin: boolean;
    existingOrgId?: string;
  }): Promise<{ orgId: string; userId: string; accessToken: string }> {
    const orgId =
      params.existingOrgId ??
      (
        await prisma.organization.create({
          data: {
            name: params.orgName,
            email: `org.${crypto.randomUUID()}@example.com`,
            phone: '+919800000099',
            address: '123 Healthcare Avenue, Ranchi',
            city: 'Ranchi',
            state: 'Jharkhand',
            country: 'India',
            postalCode: '834001',
            timezone: 'Asia/Kolkata',
          },
        })
      ).id;

    const passwordHash = await hashPassword(TEST_PASSWORD);
    const user = await prisma.user.create({
      data: {
        organizationId: orgId,
        fullName: params.isSuperAdmin ? 'Test Super Admin' : 'Test Staff User',
        email: params.email,
        mobile: params.mobile,
        passwordHash,
        isSuperAdmin: params.isSuperAdmin,
        isActive: true,
      },
    });

    const session = await prisma.authSession.create({
      data: {
        userId: user.id,
        ipAddress: '127.0.0.1',
        userAgent: 'Vitest ERP Module Integration',
        deviceName: 'Test Runner',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const { token } = generateAccessToken({
      userId: user.id,
      sessionId: session.id,
    });

    return { orgId, userId: user.id, accessToken: token };
  }

  async function cleanupModulesAndAuditLogs(): Promise<void> {
    const orgIds = [orgAId, orgBId].filter(Boolean);
    if (orgIds.length === 0) return;

    await prisma.auditLog.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
    await prisma.erpModule.deleteMany({
      where: { organizationId: { in: orgIds } },
    });
  }

  beforeAll(async () => {
    const [{ createApp }, dbModule, passwordModule, tokenModule] = await Promise.all([
      import('../../src/app.js'),
      import('../../src/config/database.js'),
      import('../../src/utils/password.js'),
      import('../../src/utils/token.js'),
    ]);

    prisma = dbModule.prisma;
    disconnectDatabase = dbModule.disconnectDatabase;
    hashPassword = passwordModule.hashPassword;
    generateAccessToken = tokenModule.generateAccessToken;
    app = createApp();

    const suffix = crypto.randomUUID().slice(0, 8);
    const digitsA = String(Math.floor(10000000 + Math.random() * 89999999));
    const digitsB = String(Math.floor(10000000 + Math.random() * 89999999));
    const digitsC = String(Math.floor(10000000 + Math.random() * 89999999));

    const superA = await seedOrgAndUser({
      orgName: `Module Test Org A ${suffix}`,
      email: `module.super.a.${suffix}@example.com`,
      mobile: `+9191${digitsA}`,
      isSuperAdmin: true,
    });
    orgAId = superA.orgId;
    superAdminAId = superA.userId;
    superAdminAToken = superA.accessToken;

    const staffA = await seedOrgAndUser({
      orgName: `Module Test Org A ${suffix}`,
      email: `module.staff.a.${suffix}@example.com`,
      mobile: `+9192${digitsB}`,
      isSuperAdmin: false,
      existingOrgId: orgAId,
    });
    nonAdminAToken = staffA.accessToken;

    // DB enforces a single global Super Admin via users_single_super_admin_idx,
    // so Org B uses a regular user to seed org-scoped records for isolation testing.
    const userB = await seedOrgAndUser({
      orgName: `Module Test Org B ${suffix}`,
      email: `module.user.b.${suffix}@example.com`,
      mobile: `+9193${digitsC}`,
      isSuperAdmin: false,
    });
    orgBId = userB.orgId;
    orgBUserId = userB.userId;
  });

  beforeEach(async () => {
    await cleanupModulesAndAuditLogs();
  });

  afterAll(async () => {
    // Allow any fire-and-forget UNAUTHORIZED_ACCESS_ATTEMPT audit writes to settle
    await new Promise((resolve) => setTimeout(resolve, 100));

    const orgIds = [orgAId, orgBId].filter(Boolean);
    if (orgIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.erpModule.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.authSession.deleteMany({
        where: { user: { organizationId: { in: orgIds } } },
      });
      await prisma.user.deleteMany({ where: { organizationId: { in: orgIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    }

    await disconnectDatabase();
  });

  // Scenario 1
  it('1. creates a module successfully and returns 201 with exact contract', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Doctor Management' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('Module created successfully');
    expect(typeof res.body.requestId).toBe('string');
    expect(res.body.data.id).toMatch(UUID_REGEX);
    expect(res.body.data.moduleName).toBe('Doctor Management');
    expect(Number.isNaN(Date.parse(res.body.data.createdAt))).toBe(false);
    expect(Object.keys(res.body.data).sort()).toEqual(['createdAt', 'id', 'moduleName']);

    const saved = await prisma.erpModule.findUnique({ where: { id: res.body.data.id } });
    expect(saved).not.toBeNull();
    expect(saved?.organizationId).toBe(orgAId);
    expect(saved?.createdBy).toBe(superAdminAId);
    expect(saved?.moduleName).toBe('Doctor Management');
  });

  // Scenario 2
  it('2. rejects missing moduleName with 422', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({});

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe('Validation failed');
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'moduleName', message: 'Module name is required' }),
      ]),
    );
  });

  // Scenario 3
  it('3. rejects empty moduleName with 422', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: '' });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors[0].field).toBe('moduleName');
  });

  // Scenario 4
  it('4. rejects whitespace-only moduleName with 422', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: '     ' });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors[0].field).toBe('moduleName');
  });

  // Scenario 5
  it('5. rejects moduleName shorter than minimum length with 422', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'A' });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors[0].message).toBe('Module name must be at least 2 characters long');
  });

  // Scenario 6
  it('6. rejects moduleName exceeding maximum length with 422', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'X'.repeat(101) });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors[0].message).toBe('Module name must not exceed 100 characters');
  });

  // Scenario 7
  it('7. rejects non-string moduleName with 422', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 12345 });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors[0].message).toBe('Module name must be a string');
  });

  // Scenario 8
  it('8. rejects duplicate module name with 409 MODULE_ALREADY_EXISTS', async () => {
    const first = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Accounting' });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Accounting' });

    expect(dup.status).toBe(409);
    expect(dup.body.success).toBe(false);
    expect(dup.body.message).toBe('A module with this name already exists');
    expect(dup.body.code).toBe('MODULE_ALREADY_EXISTS');
    expect(typeof dup.body.requestId).toBe('string');
  });

  // Scenario 9
  it('9. rejects case-insensitive duplicate module name with 409', async () => {
    const first = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'HRMS' });
    expect(first.status).toBe(201);

    for (const variant of ['hrms', 'Hrms', 'hRmS']) {
      const dup = await request(app)
        .post('/api/v1/modules')
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .send({ moduleName: variant });
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('MODULE_ALREADY_EXISTS');
    }
  });

  // Scenario 10
  it('10. rejects duplicate module name with extra surrounding or internal whitespace', async () => {
    const first = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Doctor Management' });
    expect(first.status).toBe(201);

    const dup1 = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: '  doctor management  ' });
    expect(dup1.status).toBe(409);
    expect(dup1.body.code).toBe('MODULE_ALREADY_EXISTS');

    const dup2 = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Doctor    Management' });
    expect(dup2.status).toBe(409);
    expect(dup2.body.code).toBe('MODULE_ALREADY_EXISTS');
  });

  // Scenario 11
  it('11. normalizes consecutive internal spaces and trims surrounding spaces', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: '   Patient    Management  (OPD & IPD)   ' });

    expect(res.status).toBe(201);
    expect(res.body.data.moduleName).toBe('Patient Management (OPD & IPD)');

    const stored = await prisma.erpModule.findUnique({ where: { id: res.body.data.id } });
    expect(stored?.moduleName).toBe('Patient Management (OPD & IPD)');
  });

  // Scenario 12
  it('12. rejects unauthorized requests with 401', async () => {
    const postMissing = await request(app)
      .post('/api/v1/modules')
      .send({ moduleName: 'CRM' });
    expect(postMissing.status).toBe(401);

    const postInvalid = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .send({ moduleName: 'CRM' });
    expect(postInvalid.status).toBe(401);

    const getMissing = await request(app).get('/api/v1/modules');
    expect(getMissing.status).toBe(401);
  });

  // Scenario 13
  it('13. rejects non-Super Admin access with 403', async () => {
    const postRes = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${nonAdminAToken}`)
      .send({ moduleName: 'CRM' });
    expect(postRes.status).toBe(403);
    expect(postRes.body.code).toBe('FORBIDDEN');

    const getRes = await request(app)
      .get('/api/v1/modules')
      .set('Authorization', `Bearer ${nonAdminAToken}`);
    expect(getRes.status).toBe(403);
    expect(getRes.body.code).toBe('FORBIDDEN');
  });

  // Scenario 14
  it('14. rejects unexpected request body fields with 422', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({
        moduleName: 'Warehouse Management',
        moduleCode: 'WH-01',
        description: 'Should not be accepted',
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  // Scenario 15
  it('15. prevents client-supplied organizationId', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({
        moduleName: 'Logistics Management',
        organizationId: orgBId,
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');

    const count = await prisma.erpModule.count({ where: { organizationId: orgBId } });
    expect(count).toBe(0);
  });

  // Scenario 16
  it('16. prevents client-supplied createdBy', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({
        moduleName: 'Website Hub',
        createdBy: orgBUserId,
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');

    const count = await prisma.erpModule.count({ where: { createdBy: orgBUserId } });
    expect(count).toBe(0);
  });

  // Scenario 17
  it('17. fetches all modules successfully', async () => {
    await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Doctor Management' });
    await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Accounting' });

    const res = await request(app)
      .get('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('Modules fetched successfully');
    expect(res.body.data.totalModules).toBe(2);
    expect(res.body.data.modules).toHaveLength(2);
    for (const item of res.body.data.modules) {
      expect(Object.keys(item).sort()).toEqual(['createdAt', 'id', 'moduleName']);
    }
  });

  // Scenario 18
  it('18. returns empty array when no modules exist', async () => {
    const res = await request(app)
      .get('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('Modules fetched successfully');
    expect(res.body.data).toEqual({
      totalModules: 0,
      modules: [],
    });
  });

  // Scenario 19
  it('19. returns accurate total module count for all and searched results', async () => {
    for (const name of ['Doctor Management', 'Laboratory Management', 'Accounting']) {
      const created = await request(app)
        .post('/api/v1/modules')
        .set('Authorization', `Bearer ${superAdminAToken}`)
        .send({ moduleName: name });
      expect(created.status).toBe(201);
    }

    const allRes = await request(app)
      .get('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data.totalModules).toBe(3);
    expect(allRes.body.data.modules).toHaveLength(3);

    const searchRes = await request(app)
      .get('/api/v1/modules?search=management')
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.totalModules).toBe(2);
    expect(searchRes.body.data.modules).toHaveLength(2);
  });

  // Scenario 20
  it('20. searches modules by module name', async () => {
    await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Doctor Management' });
    await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'HRMS' });

    const res = await request(app)
      .get('/api/v1/modules?search=Doctor')
      .set('Authorization', `Bearer ${superAdminAToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.totalModules).toBe(1);
    expect(res.body.data.modules[0].moduleName).toBe('Doctor Management');
  });

  // Scenario 21
  it('21. performs case-insensitive search', async () => {
    await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Doctor Management' });
    await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Receptionist Management' });

    const res = await request(app)
      .get('/api/v1/modules?search=dOcToR')
      .set('Authorization', `Bearer ${superAdminAToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.totalModules).toBe(1);
    expect(res.body.data.modules[0].moduleName).toBe('Doctor Management');
  });

  // Scenario 22
  it('22. sorts by createdAt descending with stable id ascending tie-breaker', async () => {
    const t1 = new Date('2026-12-01T10:00:00.000Z');
    const t2 = new Date('2026-12-02T10:00:00.000Z');
    const idLow = '00000000-0000-4000-8000-000000000001';
    const idHigh = '00000000-0000-4000-8000-000000000002';

    await prisma.erpModule.createMany({
      data: [
        {
          id: '00000000-0000-4000-8000-000000000003',
          organizationId: orgAId,
          moduleName: 'Oldest Module',
          createdBy: superAdminAId,
          createdAt: t1,
          updatedAt: t1,
        },
        {
          id: idHigh,
          organizationId: orgAId,
          moduleName: 'Newer Tie B',
          createdBy: superAdminAId,
          createdAt: t2,
          updatedAt: t2,
        },
        {
          id: idLow,
          organizationId: orgAId,
          moduleName: 'Newer Tie A',
          createdBy: superAdminAId,
          createdAt: t2,
          updatedAt: t2,
        },
      ],
    });

    const res = await request(app)
      .get('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.modules.map((m: { id: string }) => m.id)).toEqual([
      idLow,
      idHigh,
      '00000000-0000-4000-8000-000000000003',
    ]);
  });

  // Scenario 23
  it('23. enforces organization-level data isolation', async () => {
    // Seed Org B modules directly in DB (single global Super Admin constraint applies)
    const orgBShared = await prisma.erpModule.create({
      data: {
        organizationId: orgBId,
        moduleName: 'HRMS',
        createdBy: orgBUserId,
      },
    });
    const orgBExclusive = await prisma.erpModule.create({
      data: {
        organizationId: orgBId,
        moduleName: 'Org B Exclusive Module',
        createdBy: orgBUserId,
      },
    });

    // Same module name MUST be allowed in a different organization
    const createA = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'HRMS' });
    expect(createA.status).toBe(201);
    expect(createA.body.data.id).not.toBe(orgBShared.id);

    const createAOnly = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'Org A Exclusive Module' });
    expect(createAOnly.status).toBe(201);

    const listA = await request(app)
      .get('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(listA.status).toBe(200);
    expect(listA.body.data.totalModules).toBe(2);
    const idsA = listA.body.data.modules.map((m: { id: string }) => m.id);
    const namesA = listA.body.data.modules.map((m: { moduleName: string }) => m.moduleName);
    expect(idsA).not.toContain(orgBShared.id);
    expect(idsA).not.toContain(orgBExclusive.id);
    expect(namesA).toContain('HRMS');
    expect(namesA).toContain('Org A Exclusive Module');
    expect(namesA).not.toContain('Org B Exclusive Module');

    const searchA = await request(app)
      .get('/api/v1/modules?search=exclusive')
      .set('Authorization', `Bearer ${superAdminAToken}`);
    expect(searchA.status).toBe(200);
    expect(searchA.body.data.totalModules).toBe(1);
    expect(searchA.body.data.modules[0].moduleName).toBe('Org A Exclusive Module');
  });

  // Scenario 24
  it('24. protects against concurrent duplicate creation and returns 409 instead of 500', async () => {
    const payloads = ['Concurrent Lab', 'concurrent lab', '  Concurrent   Lab  ', 'CONCURRENT LAB'];

    const responses = await Promise.all(
      payloads.map((moduleName) =>
        request(app)
          .post('/api/v1/modules')
          .set('Authorization', `Bearer ${superAdminAToken}`)
          .send({ moduleName }),
      ),
    );

    const statuses = responses.map((r) => r.status);
    const createdCount = statuses.filter((s) => s === 201).length;
    const conflictCount = statuses.filter((s) => s === 409).length;

    expect(createdCount).toBe(1);
    expect(conflictCount).toBe(payloads.length - 1);
    for (const res of responses.filter((r) => r.status === 409)) {
      expect(res.body.code).toBe('MODULE_ALREADY_EXISTS');
    }

    const dbCount = await prisma.erpModule.count({ where: { organizationId: orgAId } });
    expect(dbCount).toBe(1);
  });

  // Scenario 25
  it('25. records MODULE_CREATED audit log with expected metadata', async () => {
    const res = await request(app)
      .post('/api/v1/modules')
      .set('Authorization', `Bearer ${superAdminAToken}`)
      .send({ moduleName: 'CRM' });

    expect(res.status).toBe(201);

    const moduleId = res.body.data.id as string;
    const requestId = res.body.requestId as string;

    const logs = await prisma.auditLog.findMany({
      where: {
        organizationId: orgAId,
        action: 'MODULE_CREATED',
        entityId: moduleId,
      },
    });

    expect(logs).toHaveLength(1);
    const log = logs[0]!;
    expect(log.organizationId).toBe(orgAId);
    expect(log.actorId).toBe(superAdminAId);
    expect(log.action).toBe('MODULE_CREATED');
    expect(log.entityType).toBe('ErpModule');
    expect(log.entityId).toBe(moduleId);
    expect(log.requestId).toBe(requestId);
    expect(log.createdAt).toBeInstanceOf(Date);
    expect(log.metadata).toEqual({
      moduleId,
      moduleName: 'CRM',
    });
  });
});
