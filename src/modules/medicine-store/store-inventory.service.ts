import type { InventoryMovementType } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { websiteAccessService } from '../website-hub/website-access.service.js';

export class StoreInventoryService {
  public async adjustStock(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: {
      productId: string;
      variantId?: string | null;
      movementType: InventoryMovementType;
      quantityDelta: number;
      batchNumber?: string;
      expiryDate?: string;
      reason: string;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_INVENTORY_MANAGE', 'INVENTORY');
    if (!input.reason || input.reason.trim().length < 3) {
      throw ApiError.validation([{ field: 'reason', message: 'Adjustment reason is mandatory' }]);
    }

    const delta = Math.trunc(input.quantityDelta);
    if (delta === 0) {
      throw ApiError.validation([{ field: 'quantityDelta', message: 'Quantity delta must be non-zero' }]);
    }

    return prisma.$transaction(async (tx) => {
      if (input.variantId) {
        await tx.$queryRaw`SELECT "id" FROM "store_product_variants" WHERE "id" = ${input.variantId}::uuid AND "website_id" = ${websiteId}::uuid FOR UPDATE`;
        const variant = await tx.storeProductVariant.findFirst({ where: { id: input.variantId, websiteId } });
        if (!variant) throw ApiError.notFound('Variant not found', 'VARIANT_NOT_FOUND');

        const nextStock = variant.stockQuantity + delta;
        if (nextStock < variant.reservedQuantity || nextStock < 0) {
          throw ApiError.conflict('Stock adjustment would result in negative or oversold inventory', 'NEGATIVE_STOCK_NOT_ALLOWED');
        }
        await tx.storeProductVariant.update({
          where: { id: variant.id },
          data: {
            stockQuantity: nextStock,
            ...(input.movementType === 'DAMAGE' && delta < 0 ? { damagedQuantity: { increment: Math.abs(delta) } } : {}),
            version: { increment: 1 },
          },
        });

        const movement = await tx.storeInventoryMovement.create({
          data: {
            websiteId,
            productId: variant.productId,
            variantId: variant.id,
            batchNumber: input.batchNumber ?? null,
            movementType: input.movementType,
            quantityDelta: delta,
            balanceAfter: nextStock,
            reason: input.reason.trim(),
            performedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'STORE_INVENTORY_ADJUSTED',
            entityType: 'StoreProductVariant',
            entityId: variant.id,
            requestId: meta.requestId,
            metadata: { delta, balanceAfter: nextStock, movementType: input.movementType },
          },
          tx,
        );
        return movement;
      }

      await tx.$queryRaw`SELECT "id" FROM "store_products" WHERE "id" = ${input.productId}::uuid AND "website_id" = ${websiteId}::uuid FOR UPDATE`;
      const product = await tx.storeProduct.findFirst({ where: { id: input.productId, websiteId } });
      if (!product) throw ApiError.notFound('Product not found', 'PRODUCT_NOT_FOUND');

      const nextStock = product.stockQuantity + delta;
      if (nextStock < product.reservedQuantity || nextStock < 0) {
        throw ApiError.conflict('Stock adjustment would result in negative or oversold inventory', 'NEGATIVE_STOCK_NOT_ALLOWED');
      }

      await tx.storeProduct.update({
        where: { id: product.id },
        data: {
          stockQuantity: nextStock,
          ...(input.movementType === 'DAMAGE' && delta < 0 ? { damagedQuantity: { increment: Math.abs(delta) } } : {}),
          version: { increment: 1 },
        },
      });

      if (input.batchNumber && delta > 0) {
        const expDate = input.expiryDate ? new Date(`${input.expiryDate}T00:00:00.000Z`) : null;
        const existingBatch = await tx.storeInventoryBatch.findFirst({
          where: { productId: product.id, variantId: null, batchNumber: input.batchNumber.trim() },
        });
        if (existingBatch) {
          await tx.storeInventoryBatch.update({
            where: { id: existingBatch.id },
            data: { quantity: { increment: delta }, ...(expDate ? { expiryDate: expDate } : {}) },
          });
        } else {
          await tx.storeInventoryBatch.create({
            data: {
              websiteId,
              productId: product.id,
              batchNumber: input.batchNumber.trim(),
              expiryDate: expDate,
              quantity: delta,
              status: expDate && expDate < new Date() ? 'EXPIRED' : 'ACTIVE',
            },
          });
        }
      }

      const movement = await tx.storeInventoryMovement.create({
        data: {
          websiteId,
          productId: product.id,
          batchNumber: input.batchNumber ?? null,
          movementType: input.movementType,
          quantityDelta: delta,
          balanceAfter: nextStock,
          reason: input.reason.trim(),
          performedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'STORE_INVENTORY_ADJUSTED',
          entityType: 'StoreProduct',
          entityId: product.id,
          requestId: meta.requestId,
          metadata: { delta, balanceAfter: nextStock, movementType: input.movementType, batchNumber: input.batchNumber ?? null },
        },
        tx,
      );
      return movement;
    });
  }

  public async addBatch(
    auth: AdminAuthorizationContext,
    websiteId: string,
    input: { productId: string; variantId?: string | null; batchNumber: string; expiryDate: string; quantity: number },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_INVENTORY_MANAGE', 'INVENTORY');
    const expDate = new Date(`${input.expiryDate}T00:00:00.000Z`);
    if (Number.isNaN(expDate.getTime())) {
      throw ApiError.validation([{ field: 'expiryDate', message: 'Invalid expiryDate (expected YYYY-MM-DD)' }]);
    }
    const isExpired = expDate < new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');

    const batch = await prisma.storeInventoryBatch.create({
      data: {
        websiteId,
        productId: input.productId,
        variantId: input.variantId ?? null,
        batchNumber: input.batchNumber.trim(),
        expiryDate: expDate,
        quantity: Math.max(0, Math.floor(input.quantity)),
        status: isExpired ? 'EXPIRED' : 'ACTIVE',
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'STORE_INVENTORY_ADJUSTED',
      entityType: 'StoreInventoryBatch',
      entityId: batch.id,
      requestId: meta.requestId,
      metadata: { batchNumber: batch.batchNumber, status: batch.status, quantity: batch.quantity },
    });
    return batch;
  }

  public async getLowStock(auth: AdminAuthorizationContext, websiteId: string) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_INVENTORY_MANAGE', 'INVENTORY');
    const products = await prisma.storeProduct.findMany({
      where: { websiteId, status: { in: ['ACTIVE', 'INACTIVE'] } },
      select: { id: true, sku: true, name: true, stockQuantity: true, reservedQuantity: true, lowStockThreshold: true },
    });
    return products.filter((p) => p.stockQuantity - p.reservedQuantity <= p.lowStockThreshold);
  }

  public async getExpiringBatches(auth: AdminAuthorizationContext, websiteId: string, withinDays = 30) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_INVENTORY_MANAGE', 'INVENTORY');
    const cutoff = new Date(Date.now() + withinDays * 86400_000);
    return prisma.storeInventoryBatch.findMany({
      where: { websiteId, expiryDate: { lte: cutoff }, quantity: { gt: 0 } },
      include: { product: { select: { id: true, name: true, sku: true } } },
      orderBy: { expiryDate: 'asc' },
    });
  }

  public async reviewExpiredBatches() {
    const todayStart = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
    const res = await prisma.storeInventoryBatch.updateMany({
      where: { status: 'ACTIVE', expiryDate: { lt: todayStart } },
      data: { status: 'EXPIRED' },
    });
    return { markedExpired: res.count };
  }

  public async getMovements(auth: AdminAuthorizationContext, websiteId: string, productId?: string) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_INVENTORY_MANAGE', 'INVENTORY');
    return prisma.storeInventoryMovement.findMany({
      where: { websiteId, ...(productId ? { productId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }
}

export const storeInventoryService = new StoreInventoryService();
