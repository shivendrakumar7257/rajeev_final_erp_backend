import { Prisma, type CouponDiscountType } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';
import { formatMoney, money, toDecimal } from '../website-hub/website-hub.constants.js';

export interface StoreActor {
  websiteId: string;
  organizationId: string;
  customerId?: string;
  guestSessionId?: string;
}

export class StoreCartService {
  private async getOrCreateActiveCart(actor: StoreActor) {
    const where = actor.customerId
      ? { websiteId: actor.websiteId, customerId: actor.customerId, status: 'ACTIVE' as const }
      : { websiteId: actor.websiteId, guestSessionId: actor.guestSessionId, status: 'ACTIVE' as const };

    let cart = await prisma.storeCart.findFirst({ where });
    if (!cart) {
      cart = await prisma.storeCart.create({
        data: {
          websiteId: actor.websiteId,
          customerId: actor.customerId ?? null,
          guestSessionId: actor.customerId ? null : (actor.guestSessionId ?? null),
          status: 'ACTIVE',
          expiresAt: new Date(Date.now() + env.STORE_CART_EXPIRY_HOURS * 3600_000),
        },
      });
    }
    return cart;
  }

  public async getCartSummary(actor: StoreActor) {
    const cart = await this.getOrCreateActiveCart(actor);
    const items = await prisma.storeCartItem.findMany({
      where: { cartId: cart.id, savedForLater: false },
      include: { product: true, variant: true },
      orderBy: { createdAt: 'asc' },
    });

    let subtotal = toDecimal(0);
    let productDiscount = toDecimal(0);
    let taxTotal = toDecimal(0);
    let requiresPrescription = false;

    const lineItems = items.map((item) => {
      const origUnit = item.variant ? item.variant.originalPrice : item.product.originalPrice;
      const sellUnit = item.variant ? item.variant.sellingPrice : item.product.sellingPrice;
      const lineOrig = origUnit.mul(item.quantity).toDecimalPlaces(2);
      const lineSell = sellUnit.mul(item.quantity).toDecimalPlaces(2);
      const lineDisc = Prisma.Decimal.max(toDecimal(0), lineOrig.sub(lineSell));
      const taxAmt = lineSell.mul(item.product.taxRatePercent).div(100).toDecimalPlaces(2);

      subtotal = subtotal.add(lineOrig);
      productDiscount = productDiscount.add(lineDisc);
      taxTotal = taxTotal.add(taxAmt);
      if (item.product.prescriptionRequired || item.product.saleEligibility === 'PRESCRIPTION_REQUIRED') {
        requiresPrescription = true;
      }

      const available = item.variant
        ? Math.max(0, item.variant.stockQuantity - item.variant.reservedQuantity)
        : Math.max(0, item.product.stockQuantity - item.product.reservedQuantity);

      return {
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        name: item.product.name,
        variantName: item.variant?.variantName ?? null,
        sku: item.variant?.sku ?? item.product.sku,
        quantity: item.quantity,
        availableStock: available,
        inStock: available >= item.quantity,
        prescriptionRequired: item.product.prescriptionRequired,
        originalPrice: formatMoney(origUnit),
        unitPrice: formatMoney(sellUnit),
        lineTotal: formatMoney(lineSell),
        taxAmount: formatMoney(taxAmt),
      };
    });

    const netAfterProductDisc = Prisma.Decimal.max(toDecimal(0), subtotal.sub(productDiscount));
    let couponDiscount = toDecimal(0);
    let couponCode: string | null = null;
    if (cart.couponId) {
      const coupon = await prisma.storeCoupon.findFirst({ where: { id: cart.couponId, websiteId: actor.websiteId, isActive: true } });
      if (coupon && coupon.startDate <= new Date() && coupon.expiryDate >= new Date() && netAfterProductDisc.gte(coupon.minOrderValue)) {
        couponCode = coupon.code;
        couponDiscount =
          coupon.discountType === 'PERCENTAGE'
            ? netAfterProductDisc.mul(coupon.discountValue).div(100).toDecimalPlaces(2)
            : money(coupon.discountValue);
        if (coupon.maxDiscount && couponDiscount.gt(coupon.maxDiscount)) {
          couponDiscount = money(coupon.maxDiscount);
        }
        if (couponDiscount.gt(netAfterProductDisc)) couponDiscount = netAfterProductDisc;
      }
    }

    const afterDiscounts = Prisma.Decimal.max(toDecimal(0), netAfterProductDisc.sub(couponDiscount));
    const shippingCharge =
      items.length === 0 || afterDiscounts.gte(toDecimal(env.STORE_FREE_SHIPPING_THRESHOLD))
        ? toDecimal(0)
        : money(env.STORE_DEFAULT_SHIPPING_CHARGE);
    const grandTotal = afterDiscounts.add(taxTotal).add(shippingCharge).toDecimalPlaces(2);

    return {
      cartId: cart.id,
      itemCount: items.reduce((acc, i) => acc + i.quantity, 0),
      requiresPrescription,
      couponCode,
      items: lineItems,
      summary: {
        subtotal: formatMoney(subtotal),
        productDiscount: formatMoney(productDiscount),
        couponDiscount: formatMoney(couponDiscount),
        shippingCharge: formatMoney(shippingCharge),
        taxTotal: formatMoney(taxTotal),
        totalPayable: formatMoney(grandTotal),
      },
    };
  }

  public async addItem(actor: StoreActor, input: { productId: string; variantId?: string | null; quantity: number }) {
    const qty = Math.floor(input.quantity);
    if (qty <= 0) throw ApiError.validation([{ field: 'quantity', message: 'Quantity must be at least 1' }]);

    const product = await prisma.storeProduct.findFirst({
      where: { id: input.productId, websiteId: actor.websiteId, status: 'ACTIVE' },
    });
    if (!product) throw ApiError.notFound('Active product not found', 'PRODUCT_NOT_FOUND');
    if (['RESTRICTED', 'ONLINE_SALE_DISABLED'].includes(product.saleEligibility)) {
      throw ApiError.forbidden('This product is currently unavailable for online purchase', 'PRODUCT_SALE_RESTRICTED');
    }

    let available = product.stockQuantity - product.reservedQuantity;
    if (input.variantId) {
      const variant = await prisma.storeProductVariant.findFirst({
        where: { id: input.variantId, productId: product.id, status: 'ACTIVE' },
      });
      if (!variant) throw ApiError.notFound('Active product variant not found', 'VARIANT_NOT_FOUND');
      available = variant.stockQuantity - variant.reservedQuantity;
    }

    const cart = await this.getOrCreateActiveCart(actor);
    const existing = await prisma.storeCartItem.findFirst({
      where: { cartId: cart.id, productId: product.id, variantId: input.variantId ?? null },
    });
    const nextQty = (existing?.quantity ?? 0) + qty;
    if (nextQty > available) {
      throw ApiError.conflict(`Only ${Math.max(0, available)} unit(s) available in stock`, 'INSUFFICIENT_STOCK');
    }

    if (existing) {
      await prisma.storeCartItem.update({
        where: { id: existing.id },
        data: { quantity: nextQty, savedForLater: false },
      });
    } else {
      await prisma.storeCartItem.create({
        data: { cartId: cart.id, productId: product.id, variantId: input.variantId ?? null, quantity: nextQty },
      });
    }

    return this.getCartSummary(actor);
  }

  public async updateItemQuantity(actor: StoreActor, itemId: string, quantity: number) {
    const cart = await this.getOrCreateActiveCart(actor);
    const item = await prisma.storeCartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
      include: { product: true, variant: true },
    });
    if (!item) throw ApiError.notFound('Cart item not found', 'CART_ITEM_NOT_FOUND');

    const qty = Math.floor(quantity);
    if (qty <= 0) {
      await prisma.storeCartItem.delete({ where: { id: item.id } });
    } else {
      const avail = item.variant
        ? item.variant.stockQuantity - item.variant.reservedQuantity
        : item.product.stockQuantity - item.product.reservedQuantity;
      if (qty > avail) throw ApiError.conflict(`Only ${Math.max(0, avail)} unit(s) available`, 'INSUFFICIENT_STOCK');
      await prisma.storeCartItem.update({ where: { id: item.id }, data: { quantity: qty } });
    }
    return this.getCartSummary(actor);
  }

  public async clearCart(actor: StoreActor) {
    const cart = await this.getOrCreateActiveCart(actor);
    await prisma.storeCartItem.deleteMany({ where: { cartId: cart.id } });
    await prisma.storeCart.update({ where: { id: cart.id }, data: { couponId: null } });
    return this.getCartSummary(actor);
  }

  public async mergeGuestCartIntoCustomer(websiteId: string, guestToken: string, customerId: string) {
    const crypto = await import('node:crypto');
    const tokenHash = crypto.createHash('sha256').update(guestToken, 'utf8').digest('hex');
    const guestSession = await prisma.storeGuestSession.findFirst({
      where: { websiteId, tokenHash, mergedToCustomerId: null },
    });
    if (!guestSession) return { mergedItems: 0 };

    const guestCart = await prisma.storeCart.findFirst({
      where: { websiteId, guestSessionId: guestSession.id, status: 'ACTIVE' },
      include: { items: true },
    });
    if (!guestCart) {
      await prisma.storeGuestSession.update({ where: { id: guestSession.id }, data: { mergedToCustomerId: customerId } });
      return { mergedItems: 0 };
    }

    const custCart = await this.getOrCreateActiveCart({ websiteId, organizationId: '', customerId });
    let mergedItems = 0;

    await prisma.$transaction(async (tx) => {
      for (const gi of guestCart.items) {
        const prod = await tx.storeProduct.findUnique({ where: { id: gi.productId } });
        const varRec = gi.variantId ? await tx.storeProductVariant.findUnique({ where: { id: gi.variantId } }) : null;
        if (!prod || prod.status !== 'ACTIVE') continue;

        const maxStock = varRec
          ? Math.max(0, varRec.stockQuantity - varRec.reservedQuantity)
          : Math.max(0, prod.stockQuantity - prod.reservedQuantity);

        const existing = await tx.storeCartItem.findFirst({
          where: { cartId: custCart.id, productId: gi.productId, variantId: gi.variantId },
        });
        const desired = (existing?.quantity ?? 0) + gi.quantity;
        const clamped = Math.min(desired, maxStock);
        if (clamped <= 0) continue;

        if (existing) {
          await tx.storeCartItem.update({ where: { id: existing.id }, data: { quantity: clamped } });
        } else {
          await tx.storeCartItem.create({
            data: { cartId: custCart.id, productId: gi.productId, variantId: gi.variantId, quantity: clamped },
          });
        }
        mergedItems++;
      }

      // Merge guest wishlist too
      await tx.storeWishlistItem.updateMany({
        where: { websiteId, guestSessionId: guestSession.id },
        data: { customerId, guestSessionId: null },
      });

      await tx.storeCart.update({ where: { id: guestCart.id }, data: { status: 'MERGED' } });
      await tx.storeGuestSession.update({ where: { id: guestSession.id }, data: { mergedToCustomerId: customerId } });
    });

    return { mergedItems };
  }

  public async applyCoupon(actor: StoreActor, rawCode: string) {
    const code = rawCode.trim().toUpperCase();
    const coupon = await prisma.storeCoupon.findFirst({
      where: { websiteId: actor.websiteId, code, isActive: true },
    });
    if (!coupon) throw ApiError.notFound('Coupon not found or inactive', 'COUPON_INVALID');
    const now = new Date();
    if (coupon.startDate > now || coupon.expiryDate < now) {
      throw ApiError.badRequest('Coupon is not valid at this time', 'COUPON_EXPIRED');
    }
    if (coupon.totalUsageLimit !== null && coupon.usedCount >= coupon.totalUsageLimit) {
      throw ApiError.conflict('Coupon usage limit reached', 'COUPON_EXHAUSTED');
    }
    if (actor.customerId && coupon.perCustomerLimit > 0) {
      const usedByCust = await prisma.storeCouponRedemption.count({
        where: { couponId: coupon.id, customerId: actor.customerId },
      });
      if (usedByCust >= coupon.perCustomerLimit) {
        throw ApiError.conflict('You have already used this coupon', 'COUPON_CUSTOMER_LIMIT_REACHED');
      }
    }

    const cart = await this.getOrCreateActiveCart(actor);
    await prisma.storeCart.update({ where: { id: cart.id }, data: { couponId: coupon.id } });
    return this.getCartSummary(actor);
  }

  public async createCoupon(
    organizationId: string,
    websiteId: string,
    input: {
      code: string;
      discountType: CouponDiscountType;
      discountValue: number | string;
      maxDiscount?: number | string;
      minOrderValue?: number | string;
      startDate: string;
      expiryDate: string;
      totalUsageLimit?: number;
      perCustomerLimit?: number;
      firstOrderOnly?: boolean;
    },
  ) {
    return prisma.storeCoupon.create({
      data: {
        organizationId,
        websiteId,
        code: input.code.trim().toUpperCase(),
        discountType: input.discountType,
        discountValue: money(input.discountValue),
        maxDiscount: input.maxDiscount !== undefined ? money(input.maxDiscount) : null,
        minOrderValue: money(input.minOrderValue ?? 0),
        startDate: new Date(input.startDate),
        expiryDate: new Date(input.expiryDate),
        totalUsageLimit: input.totalUsageLimit ?? null,
        perCustomerLimit: input.perCustomerLimit ?? 1,
        firstOrderOnly: input.firstOrderOnly ?? false,
      },
    });
  }

  // ---------- Wishlist ----------
  public async addToWishlist(actor: StoreActor, productId: string) {
    const existing = await prisma.storeWishlistItem.findFirst({
      where: {
        websiteId: actor.websiteId,
        productId,
        ...(actor.customerId ? { customerId: actor.customerId } : { guestSessionId: actor.guestSessionId }),
      },
    });
    if (existing) return existing;
    return prisma.storeWishlistItem.create({
      data: {
        websiteId: actor.websiteId,
        customerId: actor.customerId ?? null,
        guestSessionId: actor.customerId ? null : (actor.guestSessionId ?? null),
        productId,
      },
    });
  }

  public async listWishlist(actor: StoreActor) {
    return prisma.storeWishlistItem.findMany({
      where: {
        websiteId: actor.websiteId,
        ...(actor.customerId ? { customerId: actor.customerId } : { guestSessionId: actor.guestSessionId }),
      },
      include: { product: { select: { id: true, name: true, slug: true, sku: true, originalPrice: true, sellingPrice: true, status: true, stockQuantity: true, reservedQuantity: true } } },
    });
  }

  public async removeFromWishlist(actor: StoreActor, productId: string) {
    await prisma.storeWishlistItem.deleteMany({
      where: {
        websiteId: actor.websiteId,
        productId,
        ...(actor.customerId ? { customerId: actor.customerId } : { guestSessionId: actor.guestSessionId }),
      },
    });
    return { removed: true };
  }

  // ---------- Addresses ----------
  public async addAddress(
    customerId: string,
    input: {
      fullName: string;
      mobile: string;
      alternateMobile?: string;
      addressLine1: string;
      addressLine2?: string;
      landmark?: string;
      city: string;
      district?: string;
      state: string;
      pincode: string;
      country?: string;
      addressType?: string;
      isDefaultShipping?: boolean;
      isDefaultBilling?: boolean;
    },
  ) {
    return prisma.$transaction(async (tx) => {
      if (input.isDefaultShipping) {
        await tx.storeCustomerAddress.updateMany({ where: { customerId }, data: { isDefaultShipping: false } });
      }
      if (input.isDefaultBilling) {
        await tx.storeCustomerAddress.updateMany({ where: { customerId }, data: { isDefaultBilling: false } });
      }
      return tx.storeCustomerAddress.create({
        data: { customerId, ...input },
      });
    });
  }

  public async listAddresses(customerId: string) {
    return prisma.storeCustomerAddress.findMany({
      where: { customerId, deletedAt: null },
      orderBy: [{ isDefaultShipping: 'desc' }, { createdAt: 'desc' }],
    });
  }

  public async deleteAddress(customerId: string, addressId: string) {
    await prisma.storeCustomerAddress.updateMany({
      where: { id: addressId, customerId },
      data: { deletedAt: new Date() },
    });
    return { deleted: true };
  }

  public async expireStaleCartsAndGuests() {
    const now = new Date();
    const [carts, guests] = await Promise.all([
      prisma.storeCart.updateMany({ where: { status: 'ACTIVE', expiresAt: { lt: now } }, data: { status: 'EXPIRED' } }),
      prisma.storeGuestSession.deleteMany({ where: { expiresAt: { lt: now }, orders: { none: {} } } }),
    ]);
    return { expiredCarts: carts.count, cleanedGuests: guests.count };
  }
}

export const storeCartService = new StoreCartService();
