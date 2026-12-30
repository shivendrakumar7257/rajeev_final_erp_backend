import type { LabMasterStatus, LabServiceType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { labAccessService } from '../lab-access/lab-access.service.js';
import {
  buildPagination,
  formatMoney,
  getTodayIsoDateInTimezone,
  isPrismaUniqueError,
  money,
  parseIsoDateOnly,
} from '../lab.constants.js';

export class LabCatalogueService {
  // Categories
  public async createCategory(
    auth: AdminAuthorizationContext,
    input: { categoryCode: string; categoryName: string; description?: string; displayOrder?: number },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_CATEGORY_MANAGE', 'WRITE');
    try {
      const cat = await prisma.labCategory.create({
        data: {
          organizationId: auth.organizationId,
          categoryCode: input.categoryCode.trim().toUpperCase(),
          categoryName: input.categoryName.trim(),
          description: input.description?.trim() ?? null,
          displayOrder: input.displayOrder ?? 0,
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'LAB_CATEGORY_CREATED',
        entityType: 'LabCategory',
        entityId: cat.id,
        requestId: meta.requestId,
      });
      return cat;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Category code already exists', 'LAB_CATEGORY_EXISTS');
      }
      throw err;
    }
  }

  public async listCategories(organizationId: string, status?: LabMasterStatus) {
    return prisma.labCategory.findMany({
      where: { organizationId, ...(status ? { status } : {}) },
      orderBy: [{ displayOrder: 'asc' }, { categoryName: 'asc' }],
    });
  }

  public async updateCategory(
    auth: AdminAuthorizationContext,
    id: string,
    input: { categoryName?: string; description?: string; displayOrder?: number; status?: LabMasterStatus },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_CATEGORY_MANAGE', 'WRITE');
    const existing = await prisma.labCategory.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw ApiError.notFound('Lab category not found', 'LAB_CATEGORY_NOT_FOUND');
    const updated = await prisma.labCategory.update({
      where: { id },
      data: {
        ...(input.categoryName ? { categoryName: input.categoryName.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
        ...(input.status ? { status: input.status, ...(input.status === 'ARCHIVED' ? { archivedAt: new Date() } : {}) } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: input.status === 'ARCHIVED' ? 'LAB_CATEGORY_ARCHIVED' : 'LAB_CATEGORY_UPDATED',
      entityType: 'LabCategory',
      entityId: id,
      requestId: meta.requestId,
    });
    return updated;
  }

  // Test Master
  public async createTest(
    auth: AdminAuthorizationContext,
    input: {
      categoryId: string;
      testCode: string;
      testName: string;
      displayName?: string;
      description?: string;
      serviceType?: LabServiceType;
      expectedReportingHours?: number;
      patientFacingInfo?: string;
      bookingEnabled?: boolean;
      websiteVisible?: boolean;
      branchIds?: string[];
      defaultPrice?: string | number;
    },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_TEST_MASTER_MANAGE', 'WRITE');
    const cat = await prisma.labCategory.findFirst({
      where: { id: input.categoryId, organizationId: auth.organizationId },
    });
    if (!cat) throw ApiError.notFound('Lab category not found', 'LAB_CATEGORY_NOT_FOUND');

    try {
      return await prisma.$transaction(async (tx) => {
        const test = await tx.labTest.create({
          data: {
            organizationId: auth.organizationId,
            categoryId: input.categoryId,
            testCode: input.testCode.trim().toUpperCase(),
            testName: input.testName.trim(),
            displayName: (input.displayName ?? input.testName).trim(),
            description: input.description?.trim() ?? null,
            serviceType: input.serviceType ?? 'INTERNAL',
            expectedReportingHours: input.expectedReportingHours ?? 24,
            patientFacingInfo: input.patientFacingInfo?.trim() ?? null,
            bookingEnabled: input.bookingEnabled ?? true,
            websiteVisible: input.websiteVisible ?? false,
            createdBy: auth.userId,
          },
        });

        if (input.branchIds && input.branchIds.length > 0) {
          await tx.labTestBranchAvailability.createMany({
            data: Array.from(new Set(input.branchIds)).map((branchId) => ({
              organizationId: auth.organizationId,
              testId: test.id,
              branchId,
              isAvailable: true,
              updatedBy: auth.userId,
            })),
            skipDuplicates: true,
          });
        }

        if (input.defaultPrice !== undefined) {
          await tx.labTestPrice.create({
            data: {
              organizationId: auth.organizationId,
              testId: test.id,
              branchId: null,
              price: money(input.defaultPrice),
              currency: 'INR',
              effectiveFrom: parseIsoDateOnly(getTodayIsoDateInTimezone()),
              isActive: true,
              createdBy: auth.userId,
            },
          });
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LAB_TEST_CREATED',
            entityType: 'LabTest',
            entityId: test.id,
            requestId: meta.requestId,
            metadata: { testCode: test.testCode },
          },
          tx,
        );

        return test;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Test code already exists', 'LAB_TEST_EXISTS');
      }
      throw err;
    }
  }

  public async listTests(
    organizationId: string,
    q: {
      categoryId?: string;
      branchId?: string;
      status?: LabMasterStatus;
      search?: string;
      websiteVisible?: boolean;
      page: number;
      limit: number;
    },
  ) {
    const where = {
      organizationId,
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.websiteVisible !== undefined ? { websiteVisible: q.websiteVisible } : {}),
      ...(q.branchId
        ? { branchAvailability: { some: { branchId: q.branchId, isAvailable: true } } }
        : {}),
      ...(q.search
        ? {
            OR: [
              { testCode: { contains: q.search.trim(), mode: 'insensitive' as const } },
              { testName: { contains: q.search.trim(), mode: 'insensitive' as const } },
              { displayName: { contains: q.search.trim(), mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      prisma.labTest.count({ where }),
      prisma.labTest.findMany({
        where,
        include: {
          category: { select: { id: true, categoryCode: true, categoryName: true } },
          branchAvailability: { select: { branchId: true, isAvailable: true, overrideReportingHours: true } },
          prices: { where: { isActive: true }, orderBy: { effectiveFrom: 'desc' }, take: 5 },
        },
        orderBy: { testName: 'asc' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
    ]);
    return { items, pagination: buildPagination(q.page, q.limit, total) };
  }

  public async updateTest(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      testName?: string;
      displayName?: string;
      description?: string;
      serviceType?: LabServiceType;
      expectedReportingHours?: number;
      patientFacingInfo?: string;
      bookingEnabled?: boolean;
      websiteVisible?: boolean;
      status?: LabMasterStatus;
    },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_TEST_MASTER_MANAGE', 'WRITE');
    const existing = await prisma.labTest.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw ApiError.notFound('Lab test not found', 'LAB_TEST_NOT_FOUND');

    const updated = await prisma.labTest.update({
      where: { id },
      data: {
        ...(input.testName ? { testName: input.testName.trim() } : {}),
        ...(input.displayName ? { displayName: input.displayName.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.serviceType ? { serviceType: input.serviceType } : {}),
        ...(input.expectedReportingHours !== undefined ? { expectedReportingHours: input.expectedReportingHours } : {}),
        ...(input.patientFacingInfo !== undefined ? { patientFacingInfo: input.patientFacingInfo.trim() } : {}),
        ...(input.bookingEnabled !== undefined ? { bookingEnabled: input.bookingEnabled } : {}),
        ...(input.websiteVisible !== undefined ? { websiteVisible: input.websiteVisible } : {}),
        ...(input.status
          ? {
              status: input.status,
              archivedAt: input.status === 'ARCHIVED' ? new Date() : input.status === 'ACTIVE' ? null : existing.archivedAt,
            }
          : {}),
        version: { increment: 1 },
        updatedBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action:
        input.status === 'ARCHIVED'
          ? 'LAB_TEST_ARCHIVED'
          : input.status === 'ACTIVE' && existing.status === 'ARCHIVED'
            ? 'LAB_TEST_RESTORED'
            : 'LAB_TEST_UPDATED',
      entityType: 'LabTest',
      entityId: id,
      requestId: meta.requestId,
    });

    return updated;
  }

  public async bulkImportTests(
    auth: AdminAuthorizationContext,
    rows: Array<{
      categoryCode: string;
      testCode: string;
      testName: string;
      displayName?: string;
      serviceType?: LabServiceType;
      expectedReportingHours?: number;
      defaultPrice?: string | number;
    }>,
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_TEST_MASTER_MANAGE', 'WRITE');
    const categories = await prisma.labCategory.findMany({ where: { organizationId: auth.organizationId } });
    const catMap = new Map(categories.map((c) => [c.categoryCode.toUpperCase(), c.id]));

    const results = { created: 0, skipped: 0, errors: [] as Array<{ testCode: string; reason: string }> };
    for (const row of rows) {
      const catId = catMap.get(row.categoryCode.trim().toUpperCase());
      if (!catId) {
        results.errors.push({ testCode: row.testCode, reason: `Unknown categoryCode: ${row.categoryCode}` });
        continue;
      }
      const existing = await prisma.labTest.findUnique({
        where: { organizationId_testCode: { organizationId: auth.organizationId, testCode: row.testCode.trim().toUpperCase() } },
      });
      if (existing) {
        results.skipped++;
        continue;
      }
      await this.createTest(
        auth,
        {
          categoryId: catId,
          testCode: row.testCode,
          testName: row.testName,
          displayName: row.displayName,
          serviceType: row.serviceType,
          expectedReportingHours: row.expectedReportingHours,
          defaultPrice: row.defaultPrice,
        },
        meta,
      );
      results.created++;
    }

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_TEST_IMPORTED',
      entityType: 'LabTest',
      entityId: auth.organizationId,
      requestId: meta.requestId,
      metadata: { created: results.created, skipped: results.skipped, errorCount: results.errors.length },
    });

    return results;
  }

  // Pricing
  public async setTestPrice(
    auth: AdminAuthorizationContext,
    input: {
      testId: string;
      branchId?: string | null;
      price: string | number;
      effectiveFrom: string;
      effectiveTo?: string | null;
      remarks?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_PRICING_MANAGE', 'WRITE', input.branchId ?? undefined);
    const test = await prisma.labTest.findFirst({ where: { id: input.testId, organizationId: auth.organizationId } });
    if (!test) throw ApiError.notFound('Lab test not found', 'LAB_TEST_NOT_FOUND');

    const created = await prisma.labTestPrice.create({
      data: {
        organizationId: auth.organizationId,
        testId: input.testId,
        branchId: input.branchId ?? null,
        price: money(input.price),
        currency: 'INR',
        effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
        effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
        isActive: true,
        remarks: input.remarks?.trim() ?? null,
        createdBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LAB_PRICE_CREATED',
      entityType: 'LabTestPrice',
      entityId: created.id,
      requestId: meta.requestId,
      metadata: { testId: input.testId, branchId: input.branchId ?? null, price: formatMoney(created.price) },
    });

    return created;
  }

  /**
   * Authoritative backend price resolution: branch-specific active price wins over org default.
   */
  public async resolveTestPrice(organizationId: string, testId: string, branchId: string, asOfIso?: string) {
    const asOf = parseIsoDateOnly(asOfIso ?? getTodayIsoDateInTimezone());
    const branchPrice = await prisma.labTestPrice.findFirst({
      where: {
        organizationId,
        testId,
        branchId,
        isActive: true,
        effectiveFrom: { lte: asOf },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
      },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });
    if (branchPrice) return { price: money(branchPrice.price), currency: branchPrice.currency, source: 'BRANCH', priceId: branchPrice.id };

    const orgPrice = await prisma.labTestPrice.findFirst({
      where: {
        organizationId,
        testId,
        branchId: null,
        isActive: true,
        effectiveFrom: { lte: asOf },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
      },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });
    if (orgPrice) return { price: money(orgPrice.price), currency: orgPrice.currency, source: 'ORGANIZATION', priceId: orgPrice.id };

    throw ApiError.badRequest('No active price configured for the selected laboratory test', 'LAB_PRICE_NOT_CONFIGURED');
  }

  public async previewPrices(
    organizationId: string,
    input: { branchId: string; testIds?: string[]; packageIds?: string[]; asOfDate?: string },
  ) {
    const includedTestIds = new Set<string>();
    const packagesOut: Array<{ packageId: string; packageCode: string; packageName: string; price: string; includedTestIds: string[] }> = [];
    let total = money(0);

    for (const pkgId of input.packageIds ?? []) {
      const pkg = await prisma.labPackage.findFirst({
        where: { id: pkgId, organizationId, status: 'ACTIVE' },
        include: { items: true },
      });
      if (!pkg) throw ApiError.notFound(`Package ${pkgId} not found`, 'LAB_PACKAGE_NOT_FOUND');
      const ids = pkg.items.map((i) => i.testId);
      ids.forEach((id) => includedTestIds.add(id));
      packagesOut.push({
        packageId: pkg.id,
        packageCode: pkg.packageCode,
        packageName: pkg.packageName,
        price: formatMoney(pkg.packagePrice),
        includedTestIds: ids,
      });
      total = total.add(money(pkg.packagePrice));
    }

    const testsOut: Array<{ testId: string; testCode: string; testName: string; price: string; coveredByPackage: boolean }> = [];
    for (const testId of new Set(input.testIds ?? [])) {
      const test = await prisma.labTest.findFirst({ where: { id: testId, organizationId, status: 'ACTIVE' } });
      if (!test) throw ApiError.notFound(`Test ${testId} not found`, 'LAB_TEST_NOT_FOUND');
      const covered = includedTestIds.has(testId);
      if (covered) {
        testsOut.push({ testId: test.id, testCode: test.testCode, testName: test.testName, price: '0.00', coveredByPackage: true });
      } else {
        const resolved = await this.resolveTestPrice(organizationId, testId, input.branchId, input.asOfDate);
        total = total.add(resolved.price);
        testsOut.push({
          testId: test.id,
          testCode: test.testCode,
          testName: test.testName,
          price: formatMoney(resolved.price),
          coveredByPackage: false,
        });
      }
    }

    return { currency: 'INR', packages: packagesOut, tests: testsOut, total: formatMoney(total) };
  }

  // Packages
  public async createPackage(
    auth: AdminAuthorizationContext,
    input: {
      packageCode: string;
      packageName: string;
      description?: string;
      testIds: string[];
      regularPrice: string | number;
      packagePrice: string | number;
      effectiveFrom?: string;
      effectiveTo?: string;
      branchIds?: string[];
      bookingEnabled?: boolean;
      websiteVisible?: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_PACKAGE_MANAGE', 'WRITE');
    const uniqueTestIds = Array.from(new Set(input.testIds));
    const tests = await prisma.labTest.findMany({
      where: { id: { in: uniqueTestIds }, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (tests.length !== uniqueTestIds.length) {
      throw ApiError.badRequest('One or more included tests do not exist', 'LAB_TEST_NOT_FOUND');
    }

    try {
      const pkg = await prisma.$transaction(async (tx) => {
        const created = await tx.labPackage.create({
          data: {
            organizationId: auth.organizationId,
            packageCode: input.packageCode.trim().toUpperCase(),
            packageName: input.packageName.trim(),
            description: input.description?.trim() ?? null,
            regularPrice: money(input.regularPrice),
            packagePrice: money(input.packagePrice),
            effectiveFrom: parseIsoDateOnly(input.effectiveFrom ?? getTodayIsoDateInTimezone()),
            effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
            bookingEnabled: input.bookingEnabled ?? true,
            websiteVisible: input.websiteVisible ?? false,
            createdBy: auth.userId,
            items: { createMany: { data: uniqueTestIds.map((testId) => ({ testId })) } },
            ...(input.branchIds?.length
              ? {
                  branchAvailability: {
                    createMany: {
                      data: Array.from(new Set(input.branchIds)).map((branchId) => ({
                        organizationId: auth.organizationId,
                        branchId,
                        isAvailable: true,
                      })),
                    },
                  },
                }
              : {}),
          },
          include: { items: { include: { test: true } }, branchAvailability: true },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LAB_PACKAGE_CREATED',
            entityType: 'LabPackage',
            entityId: created.id,
            requestId: meta.requestId,
          },
          tx,
        );
        return created;
      });
      return pkg;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Package code already exists', 'LAB_PACKAGE_EXISTS');
      }
      throw err;
    }
  }

  public async listPackages(organizationId: string, branchId?: string) {
    return prisma.labPackage.findMany({
      where: {
        organizationId,
        status: { not: 'ARCHIVED' },
        ...(branchId ? { branchAvailability: { some: { branchId, isAvailable: true } } } : {}),
      },
      include: { items: { include: { test: { select: { id: true, testCode: true, testName: true } } } }, branchAvailability: true },
      orderBy: { packageName: 'asc' },
    });
  }
}

export const labCatalogueService = new LabCatalogueService();
