import ExcelJS from 'exceljs';
import { type AssetCondition, type CompanyAssetStatus, type Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { sanitizeSpreadsheetCell } from '../attendance/attendance-export.service.js';
import {
  addDaysToIsoDate,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { d } from '../payroll/payroll-decimal.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { generateNextAssetCode, requirePhase14Scope } from '../phase14/phase14.helpers.js';

export class AssetService {
  public async createCategory(
    auth: AdminAuthorizationContext,
    input: { categoryCode: string; categoryName: string; description?: string; isTrackable?: boolean },
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_ASSET_MANAGEMENT'], 'WRITE');
    try {
      const cat = await prisma.assetCategory.create({
        data: {
          organizationId: auth.organizationId,
          categoryCode: input.categoryCode.toUpperCase(),
          categoryName: input.categoryName,
          description: input.description ?? null,
          isTrackable: input.isTrackable ?? true,
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'ASSET_CATEGORY_CREATED',
        entityType: 'AssetCategory',
        entityId: cat.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { categoryCode: cat.categoryCode },
      });
      return cat;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Asset category code already exists', 'DUPLICATE_CATEGORY_CODE');
      }
      throw err;
    }
  }

  public async listCategories(auth: AdminAuthorizationContext) {
    await requirePhase14Scope(auth, ['HR_ASSET_MANAGEMENT', 'HR_ASSET_ASSIGNMENT', 'HR_ASSET_RECOVERY'], 'READ');
    return prisma.assetCategory.findMany({
      where: { organizationId: auth.organizationId, isActive: true },
      orderBy: { categoryName: 'asc' },
    });
  }

  public async createAsset(
    auth: AdminAuthorizationContext,
    input: {
      name: string;
      categoryId: string;
      branchId: string;
      brand?: string;
      model?: string;
      serialNumber?: string;
      purchaseDate?: string;
      purchaseValue?: string;
      warrantyExpiry?: string;
      condition?: AssetCondition;
      currentLocation?: string;
      remarks?: string;
      warehouseRefCode?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase14Scope(auth, ['HR_ASSET_MANAGEMENT'], 'WRITE', input.branchId);
    const cat = await prisma.assetCategory.findFirst({
      where: { id: input.categoryId, organizationId: auth.organizationId },
    });
    if (!cat) throw ApiError.notFound('Asset category not found', 'ASSET_CATEGORY_NOT_FOUND');

    const asset = await prisma.$transaction(async (tx) => {
      const assetCode = await generateNextAssetCode(auth.organizationId, tx);
      const created = await tx.companyAsset.create({
        data: {
          organizationId: auth.organizationId,
          assetCode,
          name: input.name,
          categoryId: input.categoryId,
          branchId: input.branchId,
          brand: input.brand ?? null,
          model: input.model ?? null,
          serialNumber: input.serialNumber ?? null,
          purchaseDate: input.purchaseDate ? parseIsoDateOnly(input.purchaseDate) : null,
          purchaseValue: input.purchaseValue ? d(input.purchaseValue) : null,
          warrantyExpiry: input.warrantyExpiry ? parseIsoDateOnly(input.warrantyExpiry) : null,
          condition: input.condition ?? 'GOOD',
          status: 'AVAILABLE',
          currentLocation: input.currentLocation ?? null,
          remarks: input.remarks ?? null,
          warehouseRefCode: input.warehouseRefCode ?? null,
          createdBy: auth.userId,
        },
        include: { category: true },
      });
      await tx.assetConditionHistory.create({
        data: {
          assetId: created.id,
          fromCondition: null,
          toCondition: created.condition,
          eventType: 'CREATED',
          notes: 'Asset registered',
          recordedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ASSET_CREATED',
          entityType: 'CompanyAsset',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { assetCode, branchId: input.branchId },
        },
        tx,
      );
      return created;
    });
    return asset;
  }

  public async listAssets(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; status?: CompanyAssetStatus; categoryId?: string; search?: string; page: number; limit: number },
  ) {
    const scope = await requirePhase14Scope(
      auth,
      ['HR_ASSET_MANAGEMENT', 'HR_ASSET_ASSIGNMENT', 'HR_ASSET_RECOVERY'],
      'READ',
      query.branchId,
    );
    const where: Prisma.CompanyAssetWhereInput = {
      organizationId: auth.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { assetCode: { contains: query.search, mode: 'insensitive' } },
              { serialNumber: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(!scope.isOrgWide
        ? { branchId: { in: scope.allowedBranchIds } }
        : query.branchId
          ? { branchId: query.branchId }
          : {}),
    };
    const [items, total] = await Promise.all([
      prisma.companyAsset.findMany({
        where,
        include: { category: true },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.companyAsset.count({ where }),
    ]);
    return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } };
  }

  public async getAssetById(auth: AdminAuthorizationContext, id: string) {
    const asset = await prisma.companyAsset.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        category: true,
        assignments: { include: { acknowledgment: true, assetReturn: true }, orderBy: { createdAt: 'desc' } },
        maintenances: { orderBy: { createdAt: 'desc' } },
        damageReports: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!asset) throw ApiError.notFound('Asset not found', 'ASSET_NOT_FOUND');
    await requirePhase14Scope(
      auth,
      ['HR_ASSET_MANAGEMENT', 'HR_ASSET_ASSIGNMENT', 'HR_ASSET_RECOVERY'],
      'READ',
      asset.branchId,
    );
    return asset;
  }

  public async updateAsset(
    auth: AdminAuthorizationContext,
    id: string,
    input: Partial<{
      name: string;
      brand: string;
      model: string;
      serialNumber: string;
      currentLocation: string;
      warrantyExpiry: string;
      condition: AssetCondition;
      remarks: string;
    }>,
    meta: RequestAuditMeta,
  ) {
    const existing = await this.getAssetById(auth, id);
    await requirePhase14Scope(auth, ['HR_ASSET_MANAGEMENT'], 'WRITE', existing.branchId);
    const updated = await prisma.companyAsset.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.brand !== undefined ? { brand: input.brand } : {}),
        ...(input.model !== undefined ? { model: input.model } : {}),
        ...(input.serialNumber !== undefined ? { serialNumber: input.serialNumber } : {}),
        ...(input.currentLocation !== undefined ? { currentLocation: input.currentLocation } : {}),
        ...(input.warrantyExpiry !== undefined ? { warrantyExpiry: parseIsoDateOnly(input.warrantyExpiry) } : {}),
        ...(input.condition !== undefined ? { condition: input.condition } : {}),
        ...(input.remarks !== undefined ? { remarks: input.remarks } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ASSET_UPDATED',
      entityType: 'CompanyAsset',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { assetCode: existing.assetCode },
    });
    return updated;
  }

  /**
   * Concurrency-safe atomic asset assignment: prevents assigning a single tracked asset
   * to multiple employees simultaneously using a conditional updateMany claim inside a transaction.
   */
  public async assignAsset(
    auth: AdminAuthorizationContext,
    assetId: string,
    input: { employeeProfileId: string; assignedDate?: string; remarks?: string },
    meta: RequestAuditMeta,
  ) {
    const asset = await prisma.companyAsset.findFirst({
      where: { id: assetId, organizationId: auth.organizationId },
    });
    if (!asset) throw ApiError.notFound('Asset not found', 'ASSET_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_ASSET_ASSIGNMENT', 'HR_ASSET_MANAGEMENT'], 'WRITE', asset.branchId);

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const result = await prisma.$transaction(async (tx) => {
      const claim = await tx.companyAsset.updateMany({
        where: { id: assetId, organizationId: auth.organizationId, status: 'AVAILABLE' },
        data: { status: 'ASSIGNED', currentAssigneeId: emp.id, updatedBy: auth.userId },
      });
      if (claim.count === 0) {
        throw ApiError.conflict(
          `Asset is not available for assignment (current status: ${asset.status})`,
          'ASSET_NOT_AVAILABLE',
        );
      }
      const assignment = await tx.assetAssignment.create({
        data: {
          organizationId: auth.organizationId,
          assetId,
          employeeProfileId: emp.id,
          branchId: asset.branchId,
          assignedDate: parseIsoDateOnly(input.assignedDate ?? getTodayIsoDateUtc()),
          conditionAtAssign: asset.condition,
          remarks: input.remarks ?? null,
          assignedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ASSET_ASSIGNED',
          entityType: 'CompanyAsset',
          entityId: assetId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: emp.id, assignmentId: assignment.id },
        },
        tx,
      );
      return assignment;
    });
    return result;
  }

  public async returnAsset(
    auth: AdminAuthorizationContext,
    assetId: string,
    input: { returnDate?: string; conditionAtReturn: AssetCondition; remarks?: string },
    meta: RequestAuditMeta,
  ) {
    const asset = await prisma.companyAsset.findFirst({
      where: { id: assetId, organizationId: auth.organizationId },
    });
    if (!asset) throw ApiError.notFound('Asset not found', 'ASSET_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_ASSET_RECOVERY', 'HR_ASSET_ASSIGNMENT'], 'WRITE', asset.branchId);

    const activeAssign = await prisma.assetAssignment.findFirst({
      where: { assetId, returnedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!activeAssign) {
      throw ApiError.conflict('No active assignment found for this asset', 'ASSET_NOT_ASSIGNED');
    }

    const nextStatus: CompanyAssetStatus =
      input.conditionAtReturn === 'DAMAGED' ? 'DAMAGED' : 'AVAILABLE';

    const ret = await prisma.$transaction(async (tx) => {
      const created = await tx.assetReturn.create({
        data: {
          organizationId: auth.organizationId,
          assetId,
          assignmentId: activeAssign.id,
          returnDate: parseIsoDateOnly(input.returnDate ?? getTodayIsoDateUtc()),
          conditionAtReturn: input.conditionAtReturn,
          remarks: input.remarks ?? null,
          receivedBy: auth.userId,
        },
      });
      await tx.assetAssignment.update({
        where: { id: activeAssign.id },
        data: { returnedAt: new Date() },
      });
      await tx.companyAsset.update({
        where: { id: assetId },
        data: {
          status: nextStatus,
          condition: input.conditionAtReturn,
          currentAssigneeId: null,
          updatedBy: auth.userId,
        },
      });
      await tx.assetConditionHistory.create({
        data: {
          assetId,
          fromCondition: asset.condition,
          toCondition: input.conditionAtReturn,
          eventType: 'RETURNED',
          notes: input.remarks ?? null,
          recordedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ASSET_RETURNED',
          entityType: 'CompanyAsset',
          entityId: assetId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { conditionAtReturn: input.conditionAtReturn, nextStatus },
        },
        tx,
      );
      return created;
    });
    return ret;
  }

  public async replaceAsset(
    auth: AdminAuthorizationContext,
    oldAssetId: string,
    input: { newAssetId: string; conditionAtReturn: AssetCondition; remarks?: string },
    meta: RequestAuditMeta,
  ) {
    const oldAsset = await prisma.companyAsset.findFirst({
      where: { id: oldAssetId, organizationId: auth.organizationId },
    });
    if (!oldAsset) throw ApiError.notFound('Original asset not found', 'ASSET_NOT_FOUND');
    if (!oldAsset.currentAssigneeId) {
      throw ApiError.conflict('Original asset is not currently assigned', 'ASSET_NOT_ASSIGNED');
    }
    const assigneeId = oldAsset.currentAssigneeId;
    await this.returnAsset(
      auth,
      oldAssetId,
      { conditionAtReturn: input.conditionAtReturn, remarks: input.remarks ?? 'Replaced' },
      meta,
    );
    const newAssignment = await this.assignAsset(
      auth,
      input.newAssetId,
      { employeeProfileId: assigneeId, remarks: `Replacement for ${oldAsset.assetCode}` },
      meta,
    );
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ASSET_REPLACED',
      entityType: 'CompanyAsset',
      entityId: oldAssetId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { newAssetId: input.newAssetId, employeeProfileId: assigneeId },
    });
    return newAssignment;
  }

  public async recordMaintenance(
    auth: AdminAuthorizationContext,
    assetId: string,
    input: { maintenanceType: string; description: string; vendorName?: string; costAmount?: string; startDate?: string },
    meta: RequestAuditMeta,
  ) {
    const asset = await prisma.companyAsset.findFirst({
      where: { id: assetId, organizationId: auth.organizationId },
    });
    if (!asset) throw ApiError.notFound('Asset not found', 'ASSET_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_ASSET_MANAGEMENT'], 'WRITE', asset.branchId);

    const maint = await prisma.$transaction(async (tx) => {
      const m = await tx.assetMaintenance.create({
        data: {
          organizationId: auth.organizationId,
          assetId,
          maintenanceType: input.maintenanceType,
          description: input.description,
          vendorName: input.vendorName ?? null,
          costAmount: input.costAmount ? d(input.costAmount) : null,
          startDate: parseIsoDateOnly(input.startDate ?? getTodayIsoDateUtc()),
          status: 'IN_PROGRESS',
          recordedBy: auth.userId,
        },
      });
      if (asset.status === 'AVAILABLE' || asset.status === 'DAMAGED') {
        await tx.companyAsset.update({
          where: { id: assetId },
          data: { status: 'UNDER_MAINTENANCE', updatedBy: auth.userId },
        });
      }
      return m;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ASSET_MAINTENANCE_RECORDED',
      entityType: 'CompanyAsset',
      entityId: assetId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { maintenanceId: maint.id },
    });
    return maint;
  }

  public async reportDamageOrLoss(
    auth: AdminAuthorizationContext,
    assetId: string,
    reportType: 'DAMAGE' | 'LOSS',
    input: { description: string; estimatedCost?: string; recoveryProposed?: boolean },
    meta: RequestAuditMeta,
  ) {
    const asset = await prisma.companyAsset.findFirst({
      where: { id: assetId, organizationId: auth.organizationId },
    });
    if (!asset) throw ApiError.notFound('Asset not found', 'ASSET_NOT_FOUND');
    await requirePhase14Scope(auth, ['HR_ASSET_MANAGEMENT', 'HR_ASSET_RECOVERY'], 'WRITE', asset.branchId);

    // Strictly NEVER auto-deducts damage/loss value from salary!
    const report = await prisma.$transaction(async (tx) => {
      const r = await tx.assetDamageReport.create({
        data: {
          organizationId: auth.organizationId,
          assetId,
          reportType,
          description: input.description,
          estimatedCost: input.estimatedCost ? d(input.estimatedCost) : null,
          recoveryProposed: Boolean(input.recoveryProposed),
          recoveryApproved: false,
          reportedBy: auth.userId,
        },
      });
      await tx.companyAsset.update({
        where: { id: assetId },
        data: {
          status: reportType === 'LOSS' ? 'LOST' : 'DAMAGED',
          ...(reportType === 'DAMAGE' ? { condition: 'DAMAGED' } : {}),
          updatedBy: auth.userId,
        },
      });
      return r;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: reportType === 'LOSS' ? 'ASSET_LOSS_REPORTED' : 'ASSET_DAMAGE_REPORTED',
      entityType: 'CompanyAsset',
      entityId: assetId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reportId: report.id, recoveryProposed: Boolean(input.recoveryProposed) },
    });
    return report;
  }

  public async getAssetHistory(auth: AdminAuthorizationContext, id: string) {
    const asset = await this.getAssetById(auth, id);
    const conditionHistory = await prisma.assetConditionHistory.findMany({
      where: { assetId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      assetCode: asset.assetCode,
      assignments: asset.assignments,
      conditionHistory,
      maintenances: asset.maintenances,
      damageReports: asset.damageReports,
    };
  }

  public async getExpiringWarranties(auth: AdminAuthorizationContext, withinDays = 30) {
    const scope = await requirePhase14Scope(auth, ['HR_ASSET_MANAGEMENT'], 'READ');
    const todayIso = getTodayIsoDateUtc();
    const limit = parseIsoDateOnly(addDaysToIsoDate(todayIso, withinDays));
    return prisma.companyAsset.findMany({
      where: {
        organizationId: auth.organizationId,
        warrantyExpiry: { gte: parseIsoDateOnly(todayIso), lte: limit },
        ...(!scope.isOrgWide ? { branchId: { in: scope.allowedBranchIds } } : {}),
      },
      orderBy: { warrantyExpiry: 'asc' },
    });
  }

  public async exportAssetsXlsx(auth: AdminAuthorizationContext): Promise<Buffer> {
    const scope = await requirePhase14Scope(auth, ['HR_ASSET_MANAGEMENT'], 'READ');
    const rows = await prisma.companyAsset.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(!scope.isOrgWide ? { branchId: { in: scope.allowedBranchIds } } : {}),
      },
      include: { category: true },
      orderBy: { assetCode: 'asc' },
      take: 5000,
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Assets');
    ws.addRow(['Asset Code', 'Name', 'Category', 'Brand', 'Serial Number', 'Status', 'Condition', 'Purchase Value']);
    for (const r of rows) {
      ws.addRow([
        sanitizeSpreadsheetCell(r.assetCode),
        sanitizeSpreadsheetCell(r.name),
        sanitizeSpreadsheetCell(r.category.categoryName),
        sanitizeSpreadsheetCell(r.brand ?? ''),
        sanitizeSpreadsheetCell(r.serialNumber ?? ''),
        sanitizeSpreadsheetCell(r.status),
        sanitizeSpreadsheetCell(r.condition),
        r.purchaseValue ? r.purchaseValue.toFixed(2) : '',
      ]);
    }
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  // Self-service (/me/assets)
  public async getMyAssets(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.assetAssignment.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: {
        asset: { include: { category: true } },
        acknowledgment: true,
        assetReturn: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async acknowledgeMyAsset(
    auth: AdminAuthorizationContext,
    assignmentOrAssetId: string,
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const assign = await prisma.assetAssignment.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        returnedAt: null,
        OR: [{ id: assignmentOrAssetId }, { assetId: assignmentOrAssetId }],
      },
    });
    if (!assign) throw ApiError.notFound('Active asset assignment not found', 'ASSIGNMENT_NOT_FOUND');

    const ack = await prisma.assetAcknowledgment.upsert({
      where: { assignmentId: assign.id },
      update: { remarks: remarks ?? null, acknowledgedAt: new Date() },
      create: { assignmentId: assign.id, employeeProfileId: emp.id, remarks: remarks ?? null },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ASSET_ACKNOWLEDGED',
      entityType: 'AssetAssignment',
      entityId: assign.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { assetId: assign.assetId },
    });
    return ack;
  }

  public async reportMyAssetIssue(
    auth: AdminAuthorizationContext,
    assignmentOrAssetId: string,
    description: string,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const assign = await prisma.assetAssignment.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        returnedAt: null,
        OR: [{ id: assignmentOrAssetId }, { assetId: assignmentOrAssetId }],
      },
    });
    if (!assign) throw ApiError.notFound('Active asset assignment not found', 'ASSIGNMENT_NOT_FOUND');

    return prisma.assetDamageReport.create({
      data: {
        organizationId: auth.organizationId,
        assetId: assign.assetId,
        reportType: 'ISSUE',
        description,
        recoveryProposed: false,
        recoveryApproved: false,
        reportedBy: auth.userId,
        reportedByEmployee: emp.id,
      },
    });
  }
}

export const assetService = new AssetService();
