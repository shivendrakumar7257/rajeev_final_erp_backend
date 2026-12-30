import type { Prisma, ProductStatus } from '@prisma/client';
import ExcelJS from 'exceljs';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { websiteAccessService } from '../website-hub/website-access.service.js';
import { money, nextCommerceNumber, slugify, toDecimal } from '../website-hub/website-hub.constants.js';

export interface BulkImportParsedRow {
  rowNumber: number;
  productName: string;
  productPrice: string;
  productSellingPrice: string;
  productDescription: string;
  productImages: string;
  productUsage: string;
  sku?: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  manufacturer?: string;
  packSize?: string;
  unit?: string;
  stock?: string;
  lowStockThreshold?: string;
  prescriptionRequired?: string;
  productStatus?: string;
}

const HEADER_MAP: Record<string, keyof BulkImportParsedRow> = {
  'product name': 'productName',
  'product price': 'productPrice',
  'product selling price': 'productSellingPrice',
  'product description': 'productDescription',
  'product images': 'productImages',
  'product usage': 'productUsage',
  sku: 'sku',
  category: 'category',
  subcategory: 'subcategory',
  brand: 'brand',
  manufacturer: 'manufacturer',
  'pack size': 'packSize',
  unit: 'unit',
  stock: 'stock',
  'low stock threshold': 'lowStockThreshold',
  'prescription required': 'prescriptionRequired',
  'product status': 'productStatus',
};

export class StoreBulkImportService {
  public async parseExcelBuffer(buffer: Buffer): Promise<BulkImportParsedRow[]> {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    const sheet = wb.worksheets[0];
    if (!sheet) throw ApiError.validation([{ field: 'file', message: 'Excel file has no worksheets' }]);

    const headers: Record<number, keyof BulkImportParsedRow> = {};
    sheet.getRow(1).eachCell((cell, colNumber) => {
      const key = String(cell.value ?? '').trim().toLowerCase();
      const mapped = HEADER_MAP[key];
      if (mapped) headers[colNumber] = mapped;
    });

    const rows: BulkImportParsedRow[] = [];
    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const parsed: Partial<BulkImportParsedRow> = { rowNumber: r };
      let hasData = false;
      for (const [colStr, field] of Object.entries(headers)) {
        const val = row.getCell(Number(colStr)).text?.trim() ?? '';
        if (val) hasData = true;
        (parsed as Record<string, unknown>)[field] = val;
      }
      if (!hasData) continue;
      rows.push({
        rowNumber: r,
        productName: parsed.productName ?? '',
        productPrice: parsed.productPrice ?? '',
        productSellingPrice: parsed.productSellingPrice ?? '',
        productDescription: parsed.productDescription ?? '',
        productImages: parsed.productImages ?? '',
        productUsage: parsed.productUsage ?? '',
        sku: parsed.sku,
        category: parsed.category,
        subcategory: parsed.subcategory,
        brand: parsed.brand,
        manufacturer: parsed.manufacturer,
        packSize: parsed.packSize,
        unit: parsed.unit,
        stock: parsed.stock,
        lowStockThreshold: parsed.lowStockThreshold,
        prescriptionRequired: parsed.prescriptionRequired,
        productStatus: parsed.productStatus,
      });
    }
    return rows;
  }

  public async createPreviewJob(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: { fileName: string; idempotencyKey: string; rows: BulkImportParsedRow[] },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_PRODUCT_MANAGE', 'PRODUCT');

    const existing = await prisma.storeBulkImportJob.findUnique({
      where: { websiteId_idempotencyKey: { websiteId, idempotencyKey: input.idempotencyKey } },
      include: { rows: { take: 50, orderBy: { rowNumber: 'asc' } } },
    });
    if (existing) return { job: existing, idempotentReplay: true };

    if (input.rows.length > env.STORE_BULK_IMPORT_MAX_ROWS) {
      throw ApiError.validation([
        { field: 'rows', message: `Import exceeds max allowed rows (${env.STORE_BULK_IMPORT_MAX_ROWS})` },
      ]);
    }

    const existingProducts = await prisma.storeProduct.findMany({
      where: { websiteId },
      select: { sku: true, name: true },
    });
    const existingSkus = new Set(existingProducts.map((p) => p.sku.toUpperCase()));
    const existingNames = new Set(existingProducts.map((p) => p.name.toLowerCase()));
    const seenSkus = new Set<string>();

    let validRows = 0;
    let errorRows = 0;
    let warningRows = 0;
    const preparedRows: Array<{
      rowNumber: number;
      rawData: Prisma.InputJsonValue;
      status: string;
      errors: string[];
      warnings: string[];
    }> = [];

    for (const row of input.rows) {
      const errors: string[] = [];
      const warnings: string[] = [];

      if (!row.productName || row.productName.trim().length < 2) {
        errors.push('Product Name is required');
      }

      const origNum = Number(row.productPrice);
      const sellNum = Number(row.productSellingPrice);
      if (!row.productPrice || Number.isNaN(origNum) || origNum < 0) {
        errors.push(`Invalid Product Price: "${row.productPrice}"`);
      }
      if (!row.productSellingPrice || Number.isNaN(sellNum) || sellNum < 0) {
        errors.push(`Invalid Product Selling Price: "${row.productSellingPrice}"`);
      }
      if (!Number.isNaN(origNum) && !Number.isNaN(sellNum) && sellNum > origNum) {
        errors.push('Selling Price cannot exceed Original Price');
      }

      const sku = (row.sku?.trim() || `AUTO-${slugify(row.productName).slice(0, 12).toUpperCase()}-${row.rowNumber}`).toUpperCase();
      if (existingSkus.has(sku)) {
        errors.push(`Duplicate SKU already exists in catalog: ${sku}`);
      } else if (seenSkus.has(sku)) {
        errors.push(`Duplicate SKU within import file: ${sku}`);
      }
      seenSkus.add(sku);

      if (row.productName && existingNames.has(row.productName.trim().toLowerCase())) {
        warnings.push(`Product name already exists in catalog: "${row.productName}"`);
      }

      // Check missing or unsafe remote image refs
      if (!row.productImages || !row.productImages.trim()) {
        warnings.push('Missing product image reference');
      } else if (/^https?:\/\//i.test(row.productImages.trim()) && !row.productImages.includes('drrajeev')) {
        warnings.push('External arbitrary remote image URLs are not fetched automatically');
      }

      const status = errors.length > 0 ? 'ERROR' : warnings.length > 0 ? 'WARNING' : 'VALID';
      if (status === 'ERROR') errorRows++;
      else if (status === 'WARNING') {
        warningRows++;
        validRows++;
      } else {
        validRows++;
      }

      preparedRows.push({
        rowNumber: row.rowNumber,
        rawData: { ...row, resolvedSku: sku } as unknown as Prisma.InputJsonValue,
        status,
        errors,
        warnings,
      });
    }

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.storeBulkImportJob.create({
        data: {
          organizationId: auth.organizationId,
          websiteId,
          idempotencyKey: input.idempotencyKey,
          fileName: input.fileName.slice(0, 200),
          totalRows: input.rows.length,
          validRows,
          errorRows,
          warningRows,
          status: 'PREVIEW_READY',
          createdBy: auth.userId,
        },
      });

      await tx.storeBulkImportRow.createMany({
        data: preparedRows.map((r) => ({
          jobId: created.id,
          rowNumber: r.rowNumber,
          rawData: r.rawData,
          status: r.status,
          errors: r.errors,
          warnings: r.warnings,
        })),
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'STORE_PRODUCT_BULK_IMPORTED',
          entityType: 'StoreBulkImportJob',
          entityId: created.id,
          requestId: meta.requestId,
          metadata: { phase: 'PREVIEW', totalRows: input.rows.length, validRows, errorRows, warningRows },
        },
        tx,
      );
      return created;
    });

    return { job, idempotentReplay: false };
  }

  public async confirmImport(
    auth: AdminAuthorizationContext,
    websiteId: string,
    jobId: string,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_PRODUCT_MANAGE', 'PRODUCT');
    const job = await prisma.storeBulkImportJob.findFirst({ where: { id: jobId, websiteId } });
    if (!job) throw ApiError.notFound('Import job not found', 'IMPORT_JOB_NOT_FOUND');
    if (job.status === 'COMPLETED' || job.status === 'COMPLETED_WITH_ERRORS') {
      return { job, idempotentReplay: true };
    }

    const rows = await prisma.storeBulkImportRow.findMany({
      where: { jobId, status: { in: ['VALID', 'WARNING'] } },
      orderBy: { rowNumber: 'asc' },
    });

    const categories = await prisma.storeCategory.findMany({ where: { websiteId } });
    const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));

    let importedCount = 0;
    let runtimeErrors = 0;

    for (const r of rows) {
      const data = r.rawData as unknown as BulkImportParsedRow & { resolvedSku: string };
      try {
        let categoryId: string | null = null;
        if (data.category) {
          const key = data.category.trim().toLowerCase();
          categoryId = catByName.get(key) ?? null;
          if (!categoryId) {
            const cat = await prisma.storeCategory.create({
              data: {
                organizationId: auth.organizationId,
                websiteId,
                categoryCode: await nextCommerceNumber(prisma, auth.organizationId, websiteId, 'SCAT', 'CAT'),
                name: data.category.trim(),
                slug: slugify(`${data.category}-${Date.now().toString(36)}-${r.rowNumber}`),
              },
            });
            categoryId = cat.id;
            catByName.set(key, cat.id);
          }
        }

        const orig = money(data.productPrice);
        const sell = money(data.productSellingPrice);
        const discountPct = orig.gt(0) ? orig.sub(sell).div(orig).mul(100).toDecimalPlaces(2) : toDecimal(0);
        const stock = Math.max(0, Number.parseInt(data.stock ?? '0', 10) || 0);
        const rx = /^(yes|true|1)$/i.test(data.prescriptionRequired ?? '');
        const statusRaw = (data.productStatus ?? 'DRAFT').toUpperCase();
        const status: ProductStatus = ['ACTIVE', 'INACTIVE', 'DRAFT'].includes(statusRaw)
          ? (statusRaw as ProductStatus)
          : 'DRAFT';

        const product = await prisma.storeProduct.create({
          data: {
            organizationId: auth.organizationId,
            websiteId,
            productCode: await nextCommerceNumber(prisma, auth.organizationId, websiteId, 'PRODUCT', 'PRD'),
            name: data.productName.trim(),
            slug: slugify(`${data.productName}-${data.resolvedSku}`),
            sku: data.resolvedSku,
            brand: data.brand?.trim() || null,
            manufacturer: data.manufacturer?.trim() || null,
            categoryId,
            shortDescription: data.productDescription?.slice(0, 300) || null,
            detailedDescription: data.productDescription || null,
            usageInformation: data.productUsage || null,
            packSize: data.packSize || null,
            unit: data.unit || null,
            originalPrice: orig,
            sellingPrice: sell,
            discountPercent: discountPct,
            stockQuantity: stock,
            lowStockThreshold: Number.parseInt(data.lowStockThreshold ?? '10', 10) || 10,
            prescriptionRequired: rx,
            saleEligibility: rx ? 'PRESCRIPTION_REQUIRED' : 'GENERAL_SALE',
            status,
            createdBy: auth.userId,
            updatedBy: auth.userId,
          },
        });

        await prisma.storeBulkImportRow.update({
          where: { id: r.id },
          data: { status: 'IMPORTED', productId: product.id },
        });
        importedCount++;
      } catch (err) {
        runtimeErrors++;
        await prisma.storeBulkImportRow.update({
          where: { id: r.id },
          data: { status: 'ERROR', errors: [err instanceof Error ? err.message : 'Insert failed'] },
        });
      }
    }

    const totalErrs = job.errorRows + runtimeErrors;
    const updatedJob = await prisma.storeBulkImportJob.update({
      where: { id: jobId },
      data: {
        importedRows: importedCount,
        errorRows: totalErrs,
        status: totalErrs > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED',
        confirmedAt: new Date(),
        completedAt: new Date(),
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'STORE_PRODUCT_BULK_IMPORTED',
      entityType: 'StoreBulkImportJob',
      entityId: jobId,
      requestId: meta.requestId,
      metadata: { phase: 'CONFIRM', importedCount, totalErrs },
    });

    return { job: updatedJob, idempotentReplay: false };
  }

  public async buildTemplateWorkbook(includeSamples: boolean): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Products');
    const cols = [
      'Product Name', 'Product Price', 'Product Selling Price', 'Product Description', 'Product Images', 'Product Usage',
      'SKU', 'Category', 'Subcategory', 'Brand', 'Manufacturer', 'Pack Size', 'Unit', 'Stock', 'Low Stock Threshold',
      'Prescription Required', 'Product Status',
    ];
    ws.addRow(cols);

    if (includeSamples) {
      for (let i = 1; i <= 5; i++) {
        ws.addRow([
          `Sample Wellness Formula ${i}`,
          299 + i * 50,
          249 + i * 40,
          `Synthetic demonstration product description #${i}.`,
          `sample-product-${i}.webp`,
          'Use only as directed by authorized product label.',
          `SYNTH-SKU-00${i}`,
          'Wellness',
          'General Care',
          'DemoBrand',
          'DemoManufacturer',
          `${30 * i}`,
          'ml',
          50,
          10,
          'No',
          'DRAFT',
        ]);
      }
    }
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  public async buildErrorReportWorkbook(jobId: string, websiteId: string): Promise<Buffer> {
    const rows = await prisma.storeBulkImportRow.findMany({
      where: { jobId, job: { websiteId }, status: { in: ['ERROR', 'WARNING'] } },
      orderBy: { rowNumber: 'asc' },
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Import Errors');
    ws.addRow(['Row Number', 'Status', 'Errors', 'Warnings', 'Raw Data']);
    for (const r of rows) {
      ws.addRow([
        r.rowNumber,
        r.status,
        Array.isArray(r.errors) ? (r.errors as string[]).join('; ') : '',
        Array.isArray(r.warnings) ? (r.warnings as string[]).join('; ') : '',
        JSON.stringify(r.rawData),
      ]);
    }
    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }
}

export const storeBulkImportService = new StoreBulkImportService();
