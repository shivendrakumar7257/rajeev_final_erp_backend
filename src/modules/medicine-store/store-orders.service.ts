import crypto from 'node:crypto';
import { Prisma, type ShipmentStatus, type StoreEnquiryStatus, type StoreOrderStatus, type StorePaymentMethod } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { commerceBillingService } from '../website-hub/commerce-billing.service.js';
import { websiteAccessService } from '../website-hub/website-access.service.js';
import {
  buildPagination,
  csvEscapeFormulaSafe,
  formatMoney,
  hashOpaqueToken,
  money,
  nextCommerceNumber,
  toDecimal,
} from '../website-hub/website-hub.constants.js';
import { websiteNotificationsService } from '../website-hub/website-notifications.service.js';
import type { StoreActor } from './store-cart.service.js';

export interface AddressSnapshot {
  fullName: string;
  mobile: string;
  addressLine1: string;
  addressLine2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  country?: string;
}

export class StoreOrdersService {
  /**
   * Transaction-safe checkout with PostgreSQL row locking (FOR UPDATE) preventing overselling!
   * Handles:
   * - Guest & authenticated checkout
   * - Expired batch blocking
   * - Prescription-required fail-closed gating
   * - Server-authoritative prices, discounts, coupon, tax, shipping
   * - Inventory reservation with expiry
   * - CommerceInvoice creation (no hospital Patient required)
   * - COD or Razorpay order creation
   */
  public async checkout(
    actor: StoreActor,
    websiteName: string,
    input: {
      shippingAddress: AddressSnapshot;
      billingAddress?: AddressSnapshot;
      guestName?: string;
      guestEmail?: string;
      guestPhone?: string;
      paymentMethod: StorePaymentMethod;
      idempotencyKey: string;
    },
  ) {
    // Idempotency check
    const existing = await prisma.storeOrder.findUnique({
      where: { websiteId_idempotencyKey: { websiteId: actor.websiteId, idempotencyKey: input.idempotencyKey } },
      include: { items: true },
    });
    if (existing) {
      const inv = await prisma.commerceInvoice.findUnique({
        where: { referenceType_referenceId: { referenceType: 'STORE_ORDER', referenceId: existing.id } },
      });
      return { order: existing, invoice: inv, idempotentReplay: true };
    }

    if (input.paymentMethod === 'COD' && !env.STORE_COD_ENABLED) {
      throw ApiError.badRequest('Cash on Delivery is currently disabled', 'COD_DISABLED');
    }

    const cart = await prisma.storeCart.findFirst({
      where: actor.customerId
        ? { websiteId: actor.websiteId, customerId: actor.customerId, status: 'ACTIVE' }
        : { websiteId: actor.websiteId, guestSessionId: actor.guestSessionId, status: 'ACTIVE' },
      include: { items: { where: { savedForLater: false } } },
    });
    if (!cart || cart.items.length === 0) {
      throw ApiError.badRequest('Your cart is empty', 'EMPTY_CART');
    }

    let guestRawTrackingToken: string | null = null;
    let guestTrackingTokenHash: string | null = null;
    if (!actor.customerId) {
      guestRawTrackingToken = `trk_${crypto.randomBytes(16).toString('hex')}`;
      guestTrackingTokenHash = hashOpaqueToken(guestRawTrackingToken);
    }

    const customer = actor.customerId
      ? await prisma.storeCustomer.findUnique({ where: { id: actor.customerId } })
      : null;

    const txResult = await prisma.$transaction(async (tx) => {
      let subtotal = toDecimal(0);
      let productDiscount = toDecimal(0);
      let taxTotal = toDecimal(0);
      let requiresPrescription = false;

      const orderItemsData: Array<Omit<Prisma.StoreOrderItemCreateManyOrderInput, 'orderId'>> = [];
      const reservationsData: Array<{ productId: string; variantId: string | null; quantity: number }> = [];

      // Lock products/variants in deterministic order to avoid deadlocks
      const sortedItems = [...cart.items].sort((a, b) => a.productId.localeCompare(b.productId));

      for (const ci of sortedItems) {
        await tx.$queryRaw`SELECT "id" FROM "store_products" WHERE "id" = ${ci.productId}::uuid FOR UPDATE`;
        const product = await tx.storeProduct.findFirst({ where: { id: ci.productId, websiteId: actor.websiteId } });
        if (!product || product.status !== 'ACTIVE') {
          throw ApiError.conflict(`Product is no longer available`, 'PRODUCT_UNAVAILABLE');
        }
        if (['RESTRICTED', 'ONLINE_SALE_DISABLED'].includes(product.saleEligibility)) {
          throw ApiError.forbidden(`Product "${product.name}" is disabled for online sale`, 'PRODUCT_SALE_RESTRICTED');
        }

        // Check expiry if expiry-tracked
        if (product.expiryTrackingRequired) {
          const todayStart = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
          const validBatch = await tx.storeInventoryBatch.findFirst({
            where: {
              productId: product.id,
              variantId: ci.variantId ?? null,
              status: 'ACTIVE',
              expiryDate: { gte: todayStart },
              quantity: { gt: 0 },
            },
          });
          if (!validBatch) {
            throw ApiError.conflict(`Product "${product.name}" has no unexpired stock available`, 'PRODUCT_EXPIRED');
          }
        }

        let origUnit = product.originalPrice;
        let sellUnit = product.sellingPrice;
        let sku = product.sku;
        let variantName: string | null = null;
        let variantAttrs: Record<string, unknown> | null = null;

        if (ci.variantId) {
          await tx.$queryRaw`SELECT "id" FROM "store_product_variants" WHERE "id" = ${ci.variantId}::uuid FOR UPDATE`;
          const variant = await tx.storeProductVariant.findFirst({ where: { id: ci.variantId, productId: product.id, status: 'ACTIVE' } });
          if (!variant) throw ApiError.conflict('Product variant unavailable', 'VARIANT_UNAVAILABLE');
          const available = variant.stockQuantity - variant.reservedQuantity;
          if (available < ci.quantity) {
            throw ApiError.conflict(`Insufficient stock for "${product.name} - ${variant.variantName}"`, 'INSUFFICIENT_STOCK');
          }
          await tx.storeProductVariant.update({
            where: { id: variant.id },
            data: { reservedQuantity: { increment: ci.quantity }, version: { increment: 1 } },
          });
          origUnit = variant.originalPrice;
          sellUnit = variant.sellingPrice;
          sku = variant.sku;
          variantName = variant.variantName;
          variantAttrs = variant.attributeValues as Record<string, unknown>;
        } else {
          const available = product.stockQuantity - product.reservedQuantity;
          if (available < ci.quantity) {
            throw ApiError.conflict(`Insufficient stock for "${product.name}"`, 'INSUFFICIENT_STOCK');
          }
          await tx.storeProduct.update({
            where: { id: product.id },
            data: { reservedQuantity: { increment: ci.quantity }, version: { increment: 1 } },
          });
        }

        const isRx = Boolean(product.prescriptionRequired || product.saleEligibility === 'PRESCRIPTION_REQUIRED');
        if (isRx) {
          requiresPrescription = true;
          if (!env.STORE_ONLINE_PRESCRIPTION_SALE_ENABLED) {
            throw ApiError.forbidden(
              `Online sale of prescription product "${product.name}" is currently disabled pending regulatory approval`,
              'RX_ONLINE_SALE_DISABLED',
            );
          }
        }

        const lineOrig = origUnit.mul(ci.quantity).toDecimalPlaces(2);
        const lineSell = sellUnit.mul(ci.quantity).toDecimalPlaces(2);
        const lineDisc = Prisma.Decimal.max(toDecimal(0), lineOrig.sub(lineSell));
        const taxAmt = lineSell.mul(product.taxRatePercent).div(100).toDecimalPlaces(2);

        subtotal = subtotal.add(lineOrig);
        productDiscount = productDiscount.add(lineDisc);
        taxTotal = taxTotal.add(taxAmt);

        orderItemsData.push({
          productId: product.id,
          variantId: ci.variantId ?? null,
          productNameSnapshot: product.name,
          skuSnapshot: sku,
          variantNameSnapshot: variantName,
          variantAttrsSnapshot: (variantAttrs ?? undefined) as Prisma.InputJsonValue | undefined,
          imageSnapshot: product.primaryImageUrl,
          prescriptionRequired: isRx,
          quantity: ci.quantity,
          originalPrice: origUnit,
          unitPrice: sellUnit,
          discountAmount: lineDisc,
          taxRatePercent: product.taxRatePercent,
          taxAmount: taxAmt,
          lineTotal: lineSell.add(taxAmt).toDecimalPlaces(2),
        });

        reservationsData.push({ productId: product.id, variantId: ci.variantId ?? null, quantity: ci.quantity });
      }

      // Coupon redemption
      const netAfterProdDisc = Prisma.Decimal.max(toDecimal(0), subtotal.sub(productDiscount));
      let couponDiscount = toDecimal(0);
      let couponCode: string | null = null;
      let appliedCouponId: string | null = null;

      if (cart.couponId) {
        const coupon = await tx.storeCoupon.findFirst({ where: { id: cart.couponId, isActive: true } });
        const now = new Date();
        if (coupon && coupon.startDate <= now && coupon.expiryDate >= now && netAfterProdDisc.gte(coupon.minOrderValue)) {
          if (coupon.totalUsageLimit === null || coupon.usedCount < coupon.totalUsageLimit) {
            couponCode = coupon.code;
            appliedCouponId = coupon.id;
            couponDiscount =
              coupon.discountType === 'PERCENTAGE'
                ? netAfterProdDisc.mul(coupon.discountValue).div(100).toDecimalPlaces(2)
                : money(coupon.discountValue);
            if (coupon.maxDiscount && couponDiscount.gt(coupon.maxDiscount)) couponDiscount = money(coupon.maxDiscount);
            if (couponDiscount.gt(netAfterProdDisc)) couponDiscount = netAfterProdDisc;
            await tx.storeCoupon.update({ where: { id: coupon.id }, data: { usedCount: { increment: 1 } } });
          }
        }
      }

      const afterDiscounts = Prisma.Decimal.max(toDecimal(0), netAfterProdDisc.sub(couponDiscount));
      const shippingCharge = afterDiscounts.gte(toDecimal(env.STORE_FREE_SHIPPING_THRESHOLD))
        ? toDecimal(0)
        : money(env.STORE_DEFAULT_SHIPPING_CHARGE);
      const grandTotal = afterDiscounts.add(taxTotal).add(shippingCharge).toDecimalPlaces(2);

      const orderNumber = await nextCommerceNumber(tx, actor.organizationId, actor.websiteId, 'ORDER', 'ORD');
      const isCod = input.paymentMethod === 'COD';

      const initialOrderStatus: StoreOrderStatus = isCod
        ? requiresPrescription
          ? 'PENDING_REVIEW'
          : 'CONFIRMED'
        : 'PENDING_PAYMENT';

      const order = await tx.storeOrder.create({
        data: {
          organizationId: actor.organizationId,
          websiteId: actor.websiteId,
          orderNumber,
          customerId: actor.customerId ?? null,
          guestSessionId: actor.customerId ? null : (actor.guestSessionId ?? null),
          guestName: input.guestName ?? input.shippingAddress.fullName,
          guestEmail: input.guestEmail ?? customer?.email ?? null,
          guestPhone: input.guestPhone ?? customer?.mobile ?? input.shippingAddress.mobile,
          guestTrackingTokenHash,
          billingAddressSnapshot: (input.billingAddress ?? input.shippingAddress) as unknown as Prisma.InputJsonValue,
          shippingAddressSnapshot: input.shippingAddress as unknown as Prisma.InputJsonValue,
          subtotal,
          productDiscount,
          couponCode,
          couponDiscount,
          shippingCharge,
          taxTotal,
          grandTotal,
          currency: 'INR',
          paymentMethod: input.paymentMethod,
          paymentStatus: isCod ? 'COD_PENDING' : 'PENDING',
          orderStatus: initialOrderStatus,
          fulfilmentStatus: requiresPrescription ? 'REVIEW_HOLD' : 'UNFULFILLED',
          prescriptionReviewStatus: requiresPrescription ? 'PENDING_UPLOAD' : 'NOT_REQUIRED',
          stockDeducted: isCod && !requiresPrescription,
          idempotencyKey: input.idempotencyKey,
          items: { create: orderItemsData },
        },
        include: { items: true },
      });

      if (appliedCouponId) {
        await tx.storeCouponRedemption.create({
          data: {
            couponId: appliedCouponId,
            orderId: order.id,
            customerId: actor.customerId ?? null,
            guestEmail: input.guestEmail ?? null,
            discountAmount: couponDiscount,
          },
        });
      }

      // Create reservations (or consume immediately for non-Rx COD)
      const expiresAt = new Date(Date.now() + env.STORE_RESERVATION_EXPIRY_MINUTES * 60_000);
      for (const r of reservationsData) {
        if (isCod && !requiresPrescription) {
          if (r.variantId) {
            const v = await tx.storeProductVariant.update({
              where: { id: r.variantId },
              data: {
                stockQuantity: { decrement: r.quantity },
                reservedQuantity: { decrement: r.quantity },
                soldQuantity: { increment: r.quantity },
              },
            });
            await tx.storeInventoryMovement.create({
              data: {
                websiteId: actor.websiteId,
                productId: r.productId,
                variantId: r.variantId,
                movementType: 'SALE',
                quantityDelta: -r.quantity,
                balanceAfter: v.stockQuantity,
                referenceType: 'STORE_ORDER',
                referenceId: order.id,
                reason: `COD order ${orderNumber}`,
              },
            });
          } else {
            const p = await tx.storeProduct.update({
              where: { id: r.productId },
              data: {
                stockQuantity: { decrement: r.quantity },
                reservedQuantity: { decrement: r.quantity },
                soldQuantity: { increment: r.quantity },
              },
            });
            await tx.storeInventoryMovement.create({
              data: {
                websiteId: actor.websiteId,
                productId: r.productId,
                movementType: 'SALE',
                quantityDelta: -r.quantity,
                balanceAfter: p.stockQuantity,
                referenceType: 'STORE_ORDER',
                referenceId: order.id,
                reason: `COD order ${orderNumber}`,
              },
            });
          }
        } else {
          await tx.storeInventoryReservation.create({
            data: {
              websiteId: actor.websiteId,
              orderId: order.id,
              productId: r.productId,
              variantId: r.variantId,
              quantity: r.quantity,
              status: 'ACTIVE',
              expiresAt,
            },
          });
        }
      }

      await tx.storeOrderActivity.create({
        data: {
          orderId: order.id,
          eventType: 'ORDER_CREATED',
          toStatus: initialOrderStatus,
          message: `Order ${orderNumber} placed via ${input.paymentMethod}`,
          actorType: actor.customerId ? 'CUSTOMER' : 'GUEST',
          actorId: actor.customerId ?? actor.guestSessionId ?? null,
        },
      });

      const invoice = await commerceBillingService.createInvoiceTx(tx, {
        organizationId: actor.organizationId,
        websiteId: actor.websiteId,
        paymentPurpose: 'MEDICINE_ORDER',
        referenceType: 'STORE_ORDER',
        referenceId: order.id,
        payerType: actor.customerId ? 'STORE_CUSTOMER' : 'STORE_GUEST',
        payerId: actor.customerId ?? null,
        payerName: input.guestName ?? input.shippingAddress.fullName,
        payerEmail: input.guestEmail ?? customer?.email ?? null,
        payerPhone: input.guestPhone ?? customer?.mobile ?? input.shippingAddress.mobile,
        billingAddressSnapshot: (input.billingAddress ?? input.shippingAddress) as unknown as Record<string, unknown>,
        subtotal,
        discountTotal: productDiscount.add(couponDiscount),
        shippingTotal: shippingCharge,
        taxTotal,
        grandTotal,
        prefix: 'SINV',
        items: orderItemsData.map((oi) => ({
          description: oi.variantNameSnapshot ? `${oi.productNameSnapshot} (${oi.variantNameSnapshot})` : oi.productNameSnapshot,
          quantity: oi.quantity,
          unitPrice: toDecimal(oi.unitPrice as Prisma.Decimal | string | number),
          discountAmount: toDecimal((oi.discountAmount ?? 0) as Prisma.Decimal | string | number),
          taxRatePercent: toDecimal((oi.taxRatePercent ?? 0) as Prisma.Decimal | string | number),
          taxAmount: toDecimal((oi.taxAmount ?? 0) as Prisma.Decimal | string | number),
          lineTotal: toDecimal(oi.lineTotal as Prisma.Decimal | string | number),
        })),
      });

      await tx.storeCart.update({ where: { id: cart.id }, data: { status: 'CHECKED_OUT' } });
      return { order, invoice };
    });

    // If Razorpay, create gateway order OUTSIDE the DB lock transaction
    let gatewayOrder = null;
    if (input.paymentMethod === 'RAZORPAY') {
      gatewayOrder = await commerceBillingService.createGatewayOrder({
        organizationId: actor.organizationId,
        websiteId: actor.websiteId,
        paymentPurpose: 'MEDICINE_ORDER',
        invoiceId: txResult.invoice.id,
        referenceType: 'STORE_ORDER',
        referenceId: txResult.order.id,
      });
    }

    // Non-blocking notification
    await websiteNotificationsService.queueSafe({
      organizationId: actor.organizationId,
      websiteName,
      eventType: 'STORE_ORDER_PLACED',
      entityType: 'StoreOrder',
      entityId: txResult.order.id,
      recipientEmail: txResult.order.guestEmail,
      recipientPhone: txResult.order.guestPhone,
      recipientId: actor.customerId,
      subject: `Order Placed: ${txResult.order.orderNumber}`,
      bodyText: `Thank you! Your order ${txResult.order.orderNumber} for INR ${formatMoney(txResult.order.grandTotal)} has been placed.`,
      idempotencyBase: `STORE_ORDER_PLACED:${txResult.order.id}`,
    });

    return {
      order: txResult.order,
      invoice: txResult.invoice,
      gatewayOrder,
      guestTrackingToken: guestRawTrackingToken,
      idempotentReplay: false,
    };
  }

  /**
   * Verifies Razorpay payment and deducts reserved stock EXACTLY ONCE (idempotent on duplicate callbacks!).
   */
  public async verifyOrderPayment(params: {
    organizationId: string;
    websiteId: string;
    websiteName: string;
    providerOrderId: string;
    providerPaymentId: string;
    signature: string;
    skipSignatureForWebhook?: boolean;
  }) {
    const settled = await commerceBillingService.verifyAndRecordPayment({
      ...params,
      paymentPurpose: 'MEDICINE_ORDER',
    });

    const orderId = settled.gatewayOrder.referenceId;
    const finalized = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "store_orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
      const order = await tx.storeOrder.findUniqueOrThrow({ where: { id: orderId } });

      // Prevent duplicate stock deduction on repeated callbacks/webhooks
      if (!order.stockDeducted) {
        const reservations = await tx.storeInventoryReservation.findMany({
          where: { orderId: order.id, status: 'ACTIVE' },
        });
        for (const r of reservations) {
          if (r.variantId) {
            const v = await tx.storeProductVariant.update({
              where: { id: r.variantId },
              data: {
                stockQuantity: { decrement: r.quantity },
                reservedQuantity: { decrement: r.quantity },
                soldQuantity: { increment: r.quantity },
                version: { increment: 1 },
              },
            });
            await tx.storeInventoryMovement.create({
              data: {
                websiteId: order.websiteId,
                productId: r.productId,
                variantId: r.variantId,
                movementType: 'SALE',
                quantityDelta: -r.quantity,
                balanceAfter: v.stockQuantity,
                referenceType: 'STORE_ORDER',
                referenceId: order.id,
                reason: `Verified payment for order ${order.orderNumber}`,
              },
            });
          } else {
            const p = await tx.storeProduct.update({
              where: { id: r.productId },
              data: {
                stockQuantity: { decrement: r.quantity },
                reservedQuantity: { decrement: r.quantity },
                soldQuantity: { increment: r.quantity },
                version: { increment: 1 },
              },
            });
            await tx.storeInventoryMovement.create({
              data: {
                websiteId: order.websiteId,
                productId: r.productId,
                movementType: 'SALE',
                quantityDelta: -r.quantity,
                balanceAfter: p.stockQuantity,
                referenceType: 'STORE_ORDER',
                referenceId: order.id,
                reason: `Verified payment for order ${order.orderNumber}`,
              },
            });
          }
          await tx.storeInventoryReservation.update({
            where: { id: r.id },
            data: { status: 'CONSUMED', releasedAt: new Date() },
          });
        }
      }

      const nextStatus: StoreOrderStatus =
        order.prescriptionReviewStatus !== 'NOT_REQUIRED' && order.prescriptionReviewStatus !== 'APPROVED'
          ? 'PENDING_REVIEW'
          : 'CONFIRMED';

      const updated = await tx.storeOrder.update({
        where: { id: order.id },
        data: {
          paymentStatus: 'PAID',
          orderStatus: order.orderStatus === 'PENDING_PAYMENT' ? nextStatus : order.orderStatus,
          stockDeducted: true,
          version: { increment: 1 },
        },
      });

      if (!settled.idempotentReplay) {
        await tx.storeOrderActivity.create({
          data: {
            orderId: order.id,
            eventType: 'PAYMENT_VERIFIED',
            fromStatus: order.orderStatus,
            toStatus: updated.orderStatus,
            message: `Payment verified (${params.providerPaymentId})`,
            actorType: 'SYSTEM',
          },
        });
      }
      return updated;
    });

    await websiteNotificationsService.queueSafe({
      organizationId: params.organizationId,
      websiteName: params.websiteName,
      eventType: 'STORE_PAYMENT_RECEIVED',
      entityType: 'StoreOrder',
      entityId: finalized.id,
      recipientEmail: finalized.guestEmail,
      recipientPhone: finalized.guestPhone,
      recipientId: finalized.customerId ?? undefined,
      subject: `Payment Confirmed: ${finalized.orderNumber}`,
      bodyText: `We received your payment for order ${finalized.orderNumber}. Current status: ${finalized.orderStatus}.`,
      idempotencyBase: `STORE_PAID:${finalized.id}`,
    });

    return { order: finalized, payment: settled.payment, invoice: settled.invoice, idempotentReplay: settled.idempotentReplay };
  }

  public async trackGuestOrder(websiteId: string, orderNumber: string, trackingToken: string) {
    if (!trackingToken || trackingToken.length < 10) {
      throw ApiError.unauthorized('Valid tracking verification token is required', 'TRACKING_TOKEN_REQUIRED');
    }
    const tokenHash = hashOpaqueToken(trackingToken);
    const order = await prisma.storeOrder.findFirst({
      where: { websiteId, orderNumber: orderNumber.trim().toUpperCase(), guestTrackingTokenHash: tokenHash },
      include: { items: true, shipments: { include: { events: true } }, activities: { orderBy: { createdAt: 'desc' } } },
    });
    if (!order) throw ApiError.notFound('Order not found or tracking token invalid', 'ORDER_NOT_FOUND');
    const { guestTrackingTokenHash: _h, ...safe } = order;
    return safe;
  }

  public async listCustomerOrders(websiteId: string, customerId: string) {
    return prisma.storeOrder.findMany({
      where: { websiteId, customerId },
      include: { items: true, shipments: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getCustomerOrderInvoicePdf(websiteId: string, customerId: string, orderId: string) {
    const order = await prisma.storeOrder.findFirst({ where: { id: orderId, websiteId, customerId } });
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    const inv = await prisma.commerceInvoice.findUnique({
      where: { referenceType_referenceId: { referenceType: 'STORE_ORDER', referenceId: order.id } },
    });
    if (!inv) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    return commerceBillingService.generateInvoicePdfBuffer(inv.id, websiteId);
  }

  // ---------- Admin Order Management ----------
  public async listAdminOrders(
    auth: AdminAuthorizationContext,
    websiteId: string,
    query: { page?: number; limit?: number; status?: StoreOrderStatus; search?: string },
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_ORDER_READ', 'ORDER');
    const pg = buildPagination(query.page, query.limit);
    const where: Prisma.StoreOrderWhereInput = {
      organizationId: auth.organizationId,
      websiteId,
      ...(query.status ? { orderStatus: query.status } : {}),
      ...(query.search ? { orderNumber: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.storeOrder.count({ where }),
      prisma.storeOrder.findMany({ where, skip: pg.skip, take: pg.take, include: { items: true, shipments: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    return { total, page: pg.page, limit: pg.limit, items };
  }

  public async updateOrderStatus(
    auth: AdminAuthorizationContext,
    websiteId: string,
    orderId: string,
    nextStatus: StoreOrderStatus,
    note: string | undefined,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_ORDER_MANAGE', 'ORDER');
    const order = await prisma.storeOrder.findFirst({ where: { id: orderId, websiteId } });
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

    // Enforce prescription gate before fulfilment!
    if (
      ['PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(nextStatus) &&
      order.prescriptionReviewStatus !== 'NOT_REQUIRED' &&
      order.prescriptionReviewStatus !== 'APPROVED'
    ) {
      throw ApiError.conflict(
        'Cannot fulfil order until required prescription is approved by authorized reviewer',
        'PRESCRIPTION_APPROVAL_REQUIRED',
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const o = await tx.storeOrder.update({
        where: { id: order.id },
        data: { orderStatus: nextStatus, version: { increment: 1 } },
      });
      await tx.storeOrderActivity.create({
        data: {
          orderId: order.id,
          eventType: 'STATUS_CHANGED',
          fromStatus: order.orderStatus,
          toStatus: nextStatus,
          message: note ?? `Order moved to ${nextStatus}`,
          actorType: 'STAFF',
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'STORE_ORDER_STATUS_CHANGED',
          entityType: 'StoreOrder',
          entityId: order.id,
          requestId: meta.requestId,
          metadata: { from: order.orderStatus, to: nextStatus },
        },
        tx,
      );
      return o;
    });
    return updated;
  }

  public async reviewPrescription(
    auth: AdminAuthorizationContext,
    websiteId: string,
    orderId: string,
    decision: 'APPROVED' | 'REJECTED',
    reviewNotes: string | undefined,
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_ORDER_MANAGE', 'ORDER');
    const order = await prisma.storeOrder.findFirst({ where: { id: orderId, websiteId } });
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');

    const updated = await prisma.$transaction(async (tx) => {
      await tx.storeOrderPrescription.updateMany({
        where: { orderId },
        data: { reviewStatus: decision, reviewedBy: auth.userId, reviewedAt: new Date(), reviewNotes: reviewNotes ?? null },
      });
      const o = await tx.storeOrder.update({
        where: { id: orderId },
        data: {
          prescriptionReviewStatus: decision,
          orderStatus: decision === 'APPROVED' && order.orderStatus === 'PENDING_REVIEW' ? 'CONFIRMED' : order.orderStatus,
          fulfilmentStatus: decision === 'APPROVED' ? 'UNFULFILLED' : 'REVIEW_HOLD',
          version: { increment: 1 },
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'STORE_PRESCRIPTION_REVIEWED',
          entityType: 'StoreOrder',
          entityId: orderId,
          requestId: meta.requestId,
          metadata: { decision },
        },
        tx,
      );
      return o;
    });
    return updated;
  }

  public async createShipment(
    auth: AdminAuthorizationContext,
    websiteId: string,
    orderId: string,
    input: {
      provider?: string;
      courierName: string;
      awbNumber: string;
      trackingUrl?: string;
      shippingCharge?: number | string;
      expectedDeliveryAt?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_SHIPMENT_MANAGE', 'SHIPMENT');
    const order = await prisma.storeOrder.findFirst({ where: { id: orderId, websiteId } });
    if (!order) throw ApiError.notFound('Order not found', 'ORDER_NOT_FOUND');
    if (order.prescriptionReviewStatus !== 'NOT_REQUIRED' && order.prescriptionReviewStatus !== 'APPROVED') {
      throw ApiError.conflict('Prescription must be approved before creating shipment', 'PRESCRIPTION_APPROVAL_REQUIRED');
    }

    return prisma.$transaction(async (tx) => {
      const shipment = await tx.storeShipment.create({
        data: {
          websiteId,
          orderId,
          provider: input.provider ?? 'MANUAL',
          courierName: input.courierName.trim(),
          awbNumber: input.awbNumber.trim(),
          trackingUrl: input.trackingUrl ?? null,
          shippingCharge: money(input.shippingCharge ?? 0),
          dispatchedAt: new Date(),
          expectedDeliveryAt: input.expectedDeliveryAt ? new Date(input.expectedDeliveryAt) : null,
          status: 'CREATED',
          createdBy: auth.userId,
        },
      });
      await tx.storeOrder.update({
        where: { id: orderId },
        data: { orderStatus: 'SHIPPED', fulfilmentStatus: 'SHIPPED', version: { increment: 1 } },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'STORE_SHIPMENT_CREATED',
          entityType: 'StoreShipment',
          entityId: shipment.id,
          requestId: meta.requestId,
          metadata: { orderId, awbNumber: shipment.awbNumber },
        },
        tx,
      );
      return shipment;
    });
  }

  public async updateShipmentStatus(
    auth: AdminAuthorizationContext,
    websiteId: string,
    shipmentId: string,
    status: ShipmentStatus,
    location: string | undefined,
    description: string,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_SHIPMENT_MANAGE', 'SHIPMENT');
    const shipment = await prisma.storeShipment.findFirst({ where: { id: shipmentId, websiteId } });
    if (!shipment) throw ApiError.notFound('Shipment not found', 'SHIPMENT_NOT_FOUND');
    return prisma.$transaction(async (tx) => {
      await tx.storeShipmentEvent.create({
        data: { shipmentId, status, location: location ?? null, description },
      });
      const updated = await tx.storeShipment.update({
        where: { id: shipmentId },
        data: {
          status,
          ...(status === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
          version: { increment: 1 },
        },
      });
      if (status === 'DELIVERED') {
        await tx.storeOrder.update({
          where: { id: shipment.orderId },
          data: { orderStatus: 'DELIVERED', fulfilmentStatus: 'DELIVERED' },
        });
      }
      return updated;
    });
  }

  public async refundOrder(
    auth: AdminAuthorizationContext,
    websiteId: string,
    orderId: string,
    input: { requestedAmount: number | string; reason: string; idempotencyKey: string },
    meta: RequestAuditMeta,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_REFUND_APPROVE', 'REFUND');
    const payment = await prisma.commercePayment.findFirst({
      where: { websiteId, referenceType: 'STORE_ORDER', referenceId: orderId, status: { in: ['VERIFIED', 'REFUNDED'] } },
    });
    if (!payment) throw ApiError.notFound('Verified payment not found for this order', 'PAYMENT_NOT_FOUND');
    const res = await commerceBillingService.processRefund({
      organizationId: auth.organizationId,
      websiteId,
      paymentId: payment.id,
      requestedAmount: input.requestedAmount,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      actorId: auth.userId,
      autoApproveAndProcess: true,
    });
    if (!res.idempotentReplay) {
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'STORE_REFUND_PROCESSED',
        entityType: 'CommerceRefund',
        entityId: res.refund.id,
        requestId: meta.requestId,
        metadata: { orderId, amount: formatMoney(res.refund.requestedAmount) },
      });
    }
    return res;
  }

  // ---------- Enquiries ----------
  public async submitEnquiry(
    organizationId: string,
    websiteId: string,
    input: { name: string; email: string; mobile?: string; subject: string; message: string; orderNumberRef?: string },
  ) {
    return prisma.storeEnquiry.create({
      data: { organizationId, websiteId, ...input, status: 'NEW' },
    });
  }

  public async listEnquiries(auth: AdminAuthorizationContext, websiteId: string, status?: StoreEnquiryStatus) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_ENQUIRY_MANAGE', 'CONTACT');
    return prisma.storeEnquiry.findMany({
      where: { websiteId, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  public async updateEnquiryStatus(
    auth: AdminAuthorizationContext,
    websiteId: string,
    enquiryId: string,
    status: StoreEnquiryStatus,
    internalRemarks?: string,
  ) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_ENQUIRY_MANAGE', 'CONTACT');
    return prisma.storeEnquiry.update({
      where: { id: enquiryId },
      data: { status, ...(internalRemarks !== undefined ? { internalRemarks } : {}), handledBy: auth.userId },
    });
  }

  // ---------- Reports & CSV Export ----------
  public async getReports(auth: AdminAuthorizationContext, websiteId: string) {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_REPORT_READ', 'ORDER');
    const [totalOrders, codOrders, onlineOrders, cancelledOrders, revenueAgg, refundsAgg, customerCount, lowStockCount] =
      await Promise.all([
        prisma.storeOrder.count({ where: { websiteId } }),
        prisma.storeOrder.count({ where: { websiteId, paymentMethod: 'COD' } }),
        prisma.storeOrder.count({ where: { websiteId, paymentMethod: 'RAZORPAY' } }),
        prisma.storeOrder.count({ where: { websiteId, orderStatus: 'CANCELLED' } }),
        prisma.commercePayment.aggregate({
          where: { websiteId, paymentPurpose: 'MEDICINE_ORDER', status: 'VERIFIED' },
          _sum: { amount: true },
        }),
        prisma.commerceRefund.aggregate({
          where: { websiteId, paymentPurpose: 'MEDICINE_ORDER', status: 'PROCESSED' },
          _sum: { requestedAmount: true },
        }),
        prisma.storeCustomer.count({ where: { websiteId } }),
        prisma.storeProduct.count({ where: { websiteId, status: 'ACTIVE', stockQuantity: { lte: 10 } } }),
      ]);
    return {
      totalOrders,
      codOrders,
      onlineOrders,
      cancelledOrders,
      totalSales: formatMoney(revenueAgg._sum.amount),
      totalRefunds: formatMoney(refundsAgg._sum.requestedAmount),
      customerCount,
      lowStockCount,
    };
  }

  public async exportOrdersCsv(auth: AdminAuthorizationContext, websiteId: string): Promise<string> {
    await websiteAccessService.assertWebsiteCapability(auth, websiteId, 'STORE_REPORT_READ', 'ORDER');
    const orders = await prisma.storeOrder.findMany({ where: { websiteId }, orderBy: { createdAt: 'desc' }, take: 5000 });
    const header = ['Order Number', 'Status', 'Payment Status', 'Method', 'Grand Total', 'Created At'].join(',');
    const lines = orders.map((o) =>
      [o.orderNumber, o.orderStatus, o.paymentStatus, o.paymentMethod, formatMoney(o.grandTotal), o.createdAt.toISOString()]
        .map(csvEscapeFormulaSafe)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }

  // ---------- Background Job: Release Expired Reservations ----------
  public async releaseExpiredReservations() {
    const expired = await prisma.storeInventoryReservation.findMany({
      where: { status: 'ACTIVE', expiresAt: { lt: new Date() } },
      take: 100,
    });
    let released = 0;
    for (const r of expired) {
      await prisma.$transaction(async (tx) => {
        if (r.variantId) {
          await tx.storeProductVariant.update({
            where: { id: r.variantId },
            data: { reservedQuantity: { decrement: r.quantity } },
          });
        } else {
          await tx.storeProduct.update({
            where: { id: r.productId },
            data: { reservedQuantity: { decrement: r.quantity } },
          });
        }
        await tx.storeInventoryReservation.update({
          where: { id: r.id },
          data: { status: 'EXPIRED', releasedAt: new Date() },
        });
      });
      released++;
    }
    return { releasedReservations: released };
  }
}

export const storeOrdersService = new StoreOrdersService();
