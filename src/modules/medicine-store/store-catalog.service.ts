import type { ContentRecordStatus, Prisma, ProductStatus, SaleEligibility } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { websiteAccessService } from '../website-hub/website-access.service.js';
import {
  buildPagination,
  computeAttributeKey,
  formatMoney,
  isPrismaUniqueError,
  money,
  nextCommerceNumber,
  slugify,
  toDecimal,
} from '../website-hub/website-hub.constants.js';

export class StoreCatalogService {
  // ---------- Categories ----------
  public async createCategory(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: {
      name: string;
      slug?: string;
      parentId?: string | null;
      description?: string;
      imageUrl?: string;
      displayOrder?: number;
      isFeatured?: boolean;
      seoTitle?: string;
      metaDescription?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_CATEGORY_MANAGE', 'CATEGORY');
    if (input.parentId) {
      const parent = await prisma.storeCategory.findFirst({ where: { id: input.parentId, websiteId } });
      if (!parent) throw ApiError.notFound('Parent category not found', 'PARENT_CATEGORY_NOT_FOUND');
    }
    const slug = slugify(input.slug ?? input.name);
    try {
      return await prisma.$transaction(async (tx) => {
        const categoryCode = await nextCommerceNumber(tx, auth.organizationId, websiteId, 'SCAT', 'CAT');
        const cat = await tx.storeCategory.create({
          data: {
            organizationId: auth.organizationId,
            websiteId,
            categoryCode,
            name: input.name.trim(),
            slug,
            parentId: input.parentId ?? null,
            description: input.description ?? null,
            imageUrl: input.imageUrl ?? null,
            displayOrder: input.displayOrder ?? 0,
            isFeatured: input.isFeatured ?? false,
            seoTitle: input.seoTitle ?? input.name.trim(),
            metaDescription: input.metaDescription ?? null,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'STORE_CATEGORY_MANAGED',
            entityType: 'StoreCategory',
            entityId: cat.id,
            requestId: meta.requestId,
            metadata: { action: 'CREATE', slug },
          },
          tx,
        );
        return cat;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) throw ApiError.conflict('Category slug already exists', 'CATEGORY_DUPLICATE');
      throw err;
    }
  }

  public async updateCategoryParentCheck(websiteId: string, categoryId: string, newParentId: string | null): Promise<void> {
    if (!newParentId) return;
    if (newParentId === categoryId) {
      throw ApiError.validation([{ field: 'parentId', message: 'Category cannot be its own parent' }]);
    }
    // Walk up ancestors to prevent cycles
    let cursor: string | null = newParentId;
    let depth = 0;
    while (cursor && depth < 25) {
      if (cursor === categoryId) {
        throw ApiError.validation([{ field: 'parentId', message: 'Category hierarchy cycle detected' }]);
      }
      const p: { parentId: string | null } | null = await prisma.storeCategory.findFirst({
        where: { id: cursor, websiteId },
        select: { parentId: true },
      });
      cursor = p?.parentId ?? null;
      depth++;
    }
  }

  public async updateCategory(
    auth: AdminAuthorizationContext,
    websiteId: string,
    categoryId: string,
    input: { name?: string; parentId?: string | null; status?: ContentRecordStatus; description?: string; displayOrder?: number },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_CATEGORY_MANAGE', 'CATEGORY');
    const existing = await prisma.storeCategory.findFirst({ where: { id: categoryId, websiteId } });
    if (!existing) throw ApiError.notFound('Category not found', 'CATEGORY_NOT_FOUND');

    if (input.parentId !== undefined) {
      await this.updateCategoryParentCheck(websiteId, categoryId, input.parentId);
    }

    const updated = await prisma.storeCategory.update({
      where: { id: categoryId },
      data: {
        ...(input.name ? { name: input.name.trim() } : {}),
        ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
        version: { increment: 1 },
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'STORE_CATEGORY_MANAGED',
      entityType: 'StoreCategory',
      entityId: categoryId,
      requestId: meta.requestId,
      metadata: { action: 'UPDATE' },
    });
    return updated;
  }

  public async listPublicCategories(websiteId: string) {
    return prisma.storeCategory.findMany({
      where: { websiteId, status: 'ACTIVE' },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: { children: { where: { status: 'ACTIVE' }, orderBy: { displayOrder: 'asc' } } },
    });
  }

  // ---------- Products ----------
  public async createProduct(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: {
      name: string;
      slug?: string;
      sku: string;
      brand?: string;
      manufacturer?: string;
      categoryId?: string | null;
      subcategoryId?: string | null;
      shortDescription?: string;
      detailedDescription?: string;
      primaryImageUrl?: string;
      additionalImages?: string[];
      usageInformation?: string;
      ingredientsInformation?: string;
      productForm?: string;
      packSize?: string;
      unit?: string;
      originalPrice: string | number;
      sellingPrice: string | number;
      taxRatePercent?: string | number;
      hsnCode?: string;
      stockQuantity?: number;
      lowStockThreshold?: number;
      batchTrackingRequired?: boolean;
      expiryTrackingRequired?: boolean;
      prescriptionRequired?: boolean;
      saleEligibility?: SaleEligibility;
      shippingWeightGrams?: number;
      isFeatured?: boolean;
      isNewArrival?: boolean;
      isBestSeller?: boolean;
      status?: ProductStatus;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_PRODUCT_MANAGE', 'PRODUCT');
    const originalPrice = money(input.originalPrice);
    const sellingPrice = money(input.sellingPrice);
    if (originalPrice.lt(0) || sellingPrice.lt(0) || sellingPrice.gt(originalPrice)) {
      throw ApiError.validation([
        { field: 'sellingPrice', message: 'Selling price must be >= 0 and <= original price' },
      ]);
    }

    const discountPercent = originalPrice.gt(0)
      ? originalPrice.sub(sellingPrice).div(originalPrice).mul(100).toDecimalPlaces(2)
      : toDecimal(0);

    const sku = input.sku.trim().toUpperCase();
    const slug = slugify(input.slug ?? `${input.name}-${sku}`);
    const openingStock = Math.max(0, Math.floor(input.stockQuantity ?? 0));
    const saleEligibility: SaleEligibility =
      input.saleEligibility ?? (input.prescriptionRequired ? 'PRESCRIPTION_REQUIRED' : 'GENERAL_SALE');

    try {
      return await prisma.$transaction(async (tx) => {
        const productCode = await nextCommerceNumber(tx, auth.organizationId, websiteId, 'PRODUCT', 'PRD');
        const product = await tx.storeProduct.create({
          data: {
            organizationId: auth.organizationId,
            websiteId,
            productCode,
            name: input.name.trim(),
            slug,
            sku,
            brand: input.brand ?? null,
            manufacturer: input.manufacturer ?? null,
            categoryId: input.categoryId ?? null,
            subcategoryId: input.subcategoryId ?? null,
            shortDescription: input.shortDescription ?? null,
            detailedDescription: input.detailedDescription ?? null,
            primaryImageUrl: input.primaryImageUrl ?? null,
            additionalImages: (input.additionalImages ?? []) as Prisma.InputJsonValue,
            usageInformation: input.usageInformation ?? null,
            ingredientsInformation: input.ingredientsInformation ?? null,
            productForm: input.productForm ?? null,
            packSize: input.packSize ?? null,
            unit: input.unit ?? null,
            originalPrice,
            sellingPrice,
            discountPercent,
            taxRatePercent: toDecimal(input.taxRatePercent ?? 0),
            hsnCode: input.hsnCode ?? null,
            stockQuantity: openingStock,
            lowStockThreshold: input.lowStockThreshold ?? 10,
            batchTrackingRequired: input.batchTrackingRequired ?? false,
            expiryTrackingRequired: input.expiryTrackingRequired ?? false,
            prescriptionRequired: Boolean(input.prescriptionRequired || saleEligibility === 'PRESCRIPTION_REQUIRED'),
            saleEligibility,
            shippingWeightGrams: input.shippingWeightGrams ?? null,
            isFeatured: input.isFeatured ?? false,
            isNewArrival: input.isNewArrival ?? false,
            isBestSeller: input.isBestSeller ?? false,
            status: input.status ?? 'DRAFT',
            createdBy: auth.userId,
            updatedBy: auth.userId,
          },
        });

        if (openingStock > 0) {
          await tx.storeInventoryMovement.create({
            data: {
              websiteId,
              productId: product.id,
              movementType: 'OPENING',
              quantityDelta: openingStock,
              balanceAfter: openingStock,
              reason: 'Initial opening stock on product creation',
              performedBy: auth.userId,
            },
          });
        }

        await tx.storeProductHistory.create({
          data: {
            productId: product.id,
            changeType: 'CREATED',
            afterSnapshot: { name: product.name, sku, originalPrice: formatMoney(originalPrice), sellingPrice: formatMoney(sellingPrice) },
            changedBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'STORE_PRODUCT_CREATED',
            entityType: 'StoreProduct',
            entityId: product.id,
            requestId: meta.requestId,
            metadata: { websiteId, sku, productCode },
          },
          tx,
        );
        return product;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) throw ApiError.conflict('Product SKU or slug already exists', 'PRODUCT_DUPLICATE');
      throw err;
    }
  }

  public async updateProduct(
    auth: AdminAuthorizationContext,
    websiteId: string,
    productId: string,
    input: Record<string, unknown>,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_PRODUCT_MANAGE', 'PRODUCT');
    const existing = await prisma.storeProduct.findFirst({ where: { id: productId, websiteId } });
    if (!existing) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');

    const orig = input.originalPrice !== undefined ? money(input.originalPrice as string | number) : existing.originalPrice;
    const sell = input.sellingPrice !== undefined ? money(input.sellingPrice as string | number) : existing.sellingPrice;
    if (orig.lt(0) || sell.lt(0) || sell.gt(orig)) {
      throw ApiError.validation([{ field: 'sellingPrice', message: 'Invalid price range' }]);
    }
    const discountPercent = orig.gt(0) ? orig.sub(sell).div(orig).mul(100).toDecimalPlaces(2) : toDecimal(0);

    const priceChanged = !orig.eq(existing.originalPrice) || !sell.eq(existing.sellingPrice);

    return prisma.$transaction(async (tx) => {
      const updated = await tx.storeProduct.update({
        where: { id: productId },
        data: {
          ...(typeof input.name === 'string' ? { name: input.name.trim() } : {}),
          ...(typeof input.shortDescription === 'string' ? { shortDescription: input.shortDescription } : {}),
          ...(typeof input.detailedDescription === 'string' ? { detailedDescription: input.detailedDescription } : {}),
          ...(typeof input.usageInformation === 'string' ? { usageInformation: input.usageInformation } : {}),
          ...(typeof input.primaryImageUrl === 'string' ? { primaryImageUrl: input.primaryImageUrl } : {}),
          ...(typeof input.status === 'string' ? { status: input.status as ProductStatus } : {}),
          ...(typeof input.isFeatured === 'boolean' ? { isFeatured: input.isFeatured } : {}),
          ...(typeof input.prescriptionRequired === 'boolean' ? { prescriptionRequired: input.prescriptionRequired } : {}),
          ...(typeof input.saleEligibility === 'string' ? { saleEligibility: input.saleEligibility as SaleEligibility } : {}),
          originalPrice: orig,
          sellingPrice: sell,
          discountPercent,
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });
      await tx.storeProductHistory.create({
        data: {
          productId,
          changeType: priceChanged ? 'PRICE_CHANGED' : 'UPDATED',
          beforeSnapshot: { originalPrice: formatMoney(existing.originalPrice), sellingPrice: formatMoney(existing.sellingPrice), status: existing.status },
          afterSnapshot: { originalPrice: formatMoney(orig), sellingPrice: formatMoney(sell), status: updated.status },
          changedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: priceChanged ? 'STORE_PRODUCT_PRICE_CHANGED' : 'STORE_PRODUCT_UPDATED',
          entityType: 'StoreProduct',
          entityId: productId,
          requestId: meta.requestId,
          metadata: { websiteId, priceChanged },
        },
        tx,
      );
      return updated;
    });
  }

  public async createVariant(
    auth: AdminAuthorizationContext,
    websiteId: string,
    productId: string,
    input: {
      sku: string;
      variantName: string;
      attributeValues: Record<string, string | number>;
      originalPrice: string | number;
      sellingPrice: string | number;
      stockQuantity?: number;
      shippingWeightGrams?: number;
      imageUrl?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_PRODUCT_MANAGE', 'PRODUCT');
    const product = await prisma.storeProduct.findFirst({ where: { id: productId, websiteId } });
    if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');

    const orig = money(input.originalPrice);
    const sell = money(input.sellingPrice);
    if (orig.lt(0) || sell.lt(0) || sell.gt(orig)) {
      throw ApiError.validation([{ field: 'sellingPrice', message: 'Invalid variant pricing' }]);
    }

    const attributeKey = computeAttributeKey(input.attributeValues);
    try {
      const variant = await prisma.storeProductVariant.create({
        data: {
          websiteId,
          productId,
          sku: input.sku.trim().toUpperCase(),
          variantName: input.variantName.trim(),
          attributeKey,
          attributeValues: input.attributeValues as Prisma.InputJsonValue,
          originalPrice: orig,
          sellingPrice: sell,
          stockQuantity: Math.max(0, Math.floor(input.stockQuantity ?? 0)),
          shippingWeightGrams: input.shippingWeightGrams ?? null,
          imageUrl: input.imageUrl ?? null,
          status: 'ACTIVE',
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'STORE_VARIANT_MANAGED',
        entityType: 'StoreProductVariant',
        entityId: variant.id,
        requestId: meta.requestId,
        metadata: { productId, sku: variant.sku },
      });
      return variant;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Duplicate variant SKU or attribute combination', 'VARIANT_DUPLICATE');
      }
      throw err;
    }
  }

  public async listProducts(
    websiteId: string,
    query: {
      page?: number;
      limit?: number;
      search?: string;
      categoryId?: string;
      categorySlug?: string;
      status?: ProductStatus;
      featured?: boolean;
      onlyActivePublic?: boolean;
    },
  ) {
    const pg = buildPagination(query.page, query.limit);
    const where: Prisma.StoreProductWhereInput = {
      websiteId,
      ...(query.onlyActivePublic ? { status: 'ACTIVE' } : query.status ? { status: query.status } : {}),
      ...(query.featured ? { isFeatured: true } : {}),
      ...(query.categoryId ? { OR: [{ categoryId: query.categoryId }, { subcategoryId: query.categoryId }] } : {}),
      ...(query.categorySlug ? { category: { slug: query.categorySlug } } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { sku: { contains: query.search, mode: 'insensitive' } },
              { brand: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      prisma.storeProduct.count({ where }),
      prisma.storeProduct.findMany({
        where,
        skip: pg.skip,
        take: pg.take,
        orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
        include: {
          category: { select: { id: true, name: true, slug: true } },
          variants: { where: query.onlyActivePublic ? { status: 'ACTIVE' } : undefined },
        },
      }),
    ]);
    return {
      total,
      page: pg.page,
      limit: pg.limit,
      items: items.map((p) => ({
        ...p,
        availableStock: Math.max(0, p.stockQuantity - p.reservedQuantity),
        originalPrice: formatMoney(p.originalPrice),
        sellingPrice: formatMoney(p.sellingPrice),
        discountPercent: formatMoney(p.discountPercent),
      })),
    };
  }

  public async getPublicProductBySlug(websiteId: string, slug: string) {
    const p = await prisma.storeProduct.findFirst({
      where: { websiteId, slug, status: 'ACTIVE' },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        subcategory: { select: { id: true, name: true, slug: true } },
        variants: { where: { status: 'ACTIVE' } },
      },
    });
    if (!p) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');
    return {
      ...p,
      availableStock: Math.max(0, p.stockQuantity - p.reservedQuantity),
      originalPrice: formatMoney(p.originalPrice),
      sellingPrice: formatMoney(p.sellingPrice),
    };
  }
}

export const storeCatalogService = new StoreCatalogService();
