import type { Request } from 'express';
import { Router } from 'express';
import multer from 'multer';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { ApiError } from '../../utils/apiError.js';
import { sendSuccess } from '../../utils/response.js';
import { paymentGateway } from '../billing-management/payment-gateway.provider.js';
import { getAuditMeta } from '../doctor-management/doctor.helpers.js';
import { resolvePublicWebsiteMiddleware } from '../website-hub/website-access.service.js';
import { storeAuthService } from './store-auth.service.js';
import { authenticateStoreCustomer, resolveStoreCustomerOrGuest } from './store-auth.middleware.js';
import { storeBulkImportService } from './store-bulk-import.service.js';
import { storeCartService, type StoreActor } from './store-cart.service.js';
import { storeCatalogService } from './store-catalog.service.js';
import { storeInventoryService } from './store-inventory.service.js';
import { storeOrdersService } from './store-orders.service.js';

const excelUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function reqAuth(req: Request) {
  if (!req.auth) throw ApiError.unauthorized();
  return req.auth;
}

function getActor(req: Request, websiteId: string, organizationId: string): StoreActor {
  if (req.storeAuth) {
    return { websiteId, organizationId, customerId: req.storeAuth.customerId };
  }
  return { websiteId, organizationId, guestSessionId: req.storeGuestSessionId };
}

export function createStoreAdminRouter(): Router {
  const router = Router();
  router.use(authenticate);

  // Categories
  router.post('/:websiteId/categories', async (req, res, next) => {
    try {
      const data = await storeCatalogService.createCategory(reqAuth(req), String(req.params.websiteId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 201, 'Category created', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/categories/:categoryId', async (req, res, next) => {
    try {
      const data = await storeCatalogService.updateCategory(reqAuth(req), String(req.params.websiteId), String(req.params.categoryId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 200, 'Category updated', data);
    } catch (err) {
      next(err);
    }
  });

  // Products & Variants
  router.post('/:websiteId/products', async (req, res, next) => {
    try {
      const data = await storeCatalogService.createProduct(reqAuth(req), String(req.params.websiteId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 201, 'Product created', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/products', async (req, res, next) => {
    try {
      const data = await storeCatalogService.listProducts(String(req.params.websiteId), {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      sendSuccess(res, 200, 'Products fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/products/:productId', async (req, res, next) => {
    try {
      const data = await storeCatalogService.updateProduct(reqAuth(req), String(req.params.websiteId), String(req.params.productId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 200, 'Product updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/products/:productId/variants', async (req, res, next) => {
    try {
      const data = await storeCatalogService.createVariant(reqAuth(req), String(req.params.websiteId), String(req.params.productId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 201, 'Variant created', data);
    } catch (err) {
      next(err);
    }
  });

  // Bulk Import
  router.get('/:websiteId/products/import-template', async (req, res, next) => {
    try {
      const includeSamples = req.query.sample === 'true';
      const buf = await storeBulkImportService.buildTemplateWorkbook(includeSamples);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="medicine-import-${includeSamples ? 'sample' : 'template'}.xlsx"`);
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/products/bulk-import/preview', excelUpload.single('file'), async (req, res, next) => {
    try {
      const rows = req.file ? await storeBulkImportService.parseExcelBuffer(req.file.buffer) : (req.body.rows ?? []);
      const data = await storeBulkImportService.createPreviewJob(
        reqAuth(req),
        String(req.params.websiteId),
        {
          fileName: req.file?.originalname ?? req.body.fileName ?? 'bulk-import.xlsx',
          idempotencyKey: req.body.idempotencyKey ?? `imp-${Date.now()}`,
          rows,
        },
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Bulk import preview ready', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/products/bulk-import/:jobId/confirm', async (req, res, next) => {
    try {
      const data = await storeBulkImportService.confirmImport(reqAuth(req), String(req.params.websiteId), String(req.params.jobId), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Bulk import processed', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/products/bulk-import/:jobId/errors', async (req, res, next) => {
    try {
      const buf = await storeBulkImportService.buildErrorReportWorkbook(String(req.params.jobId), String(req.params.websiteId));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="import-errors-${req.params.jobId}.xlsx"`);
      res.send(buf);
    } catch (err) {
      next(err);
    }
  });

  // Inventory
  router.post('/:websiteId/inventory/adjust', async (req, res, next) => {
    try {
      const data = await storeInventoryService.adjustStock(reqAuth(req), String(req.params.websiteId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 200, 'Stock adjusted', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/inventory/batches', async (req, res, next) => {
    try {
      const data = await storeInventoryService.addBatch(reqAuth(req), String(req.params.websiteId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 201, 'Batch added', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/inventory/low-stock', async (req, res, next) => {
    try {
      const data = await storeInventoryService.getLowStock(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Low stock products fetched', { items: data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/inventory/expiring', async (req, res, next) => {
    try {
      const data = await storeInventoryService.getExpiringBatches(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Expiring batches fetched', { items: data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/inventory/movements', async (req, res, next) => {
    try {
      const data = await storeInventoryService.getMovements(
        reqAuth(req),
        String(req.params.websiteId),
        typeof req.query.productId === 'string' ? req.query.productId : undefined,
      );
      sendSuccess(res, 200, 'Inventory movements fetched', { items: data });
    } catch (err) {
      next(err);
    }
  });

  // Coupons
  router.post('/:websiteId/coupons', async (req, res, next) => {
    try {
      const data = await storeCartService.createCoupon(reqAuth(req).organizationId, String(req.params.websiteId), req.body);
      sendSuccess(res, 201, 'Coupon created', data);
    } catch (err) {
      next(err);
    }
  });

  // Orders, Prescriptions, Shipments, Refunds
  router.get('/:websiteId/orders', async (req, res, next) => {
    try {
      const data = await storeOrdersService.listAdminOrders(reqAuth(req), String(req.params.websiteId), {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        status: typeof req.query.status === 'string' ? (req.query.status as never) : undefined,
      });
      sendSuccess(res, 200, 'Orders fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/orders/:orderId/status', async (req, res, next) => {
    try {
      const data = await storeOrdersService.updateOrderStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.orderId),
        req.body.status,
        req.body.note,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Order status updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/orders/:orderId/prescription-review', async (req, res, next) => {
    try {
      const data = await storeOrdersService.reviewPrescription(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.orderId),
        req.body.decision,
        req.body.reviewNotes,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Prescription reviewed', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/orders/:orderId/shipments', async (req, res, next) => {
    try {
      const data = await storeOrdersService.createShipment(reqAuth(req), String(req.params.websiteId), String(req.params.orderId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 201, 'Shipment created', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/shipments/:shipmentId/status', async (req, res, next) => {
    try {
      const data = await storeOrdersService.updateShipmentStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.shipmentId),
        req.body.status,
        req.body.location,
        req.body.description ?? req.body.status,
      );
      sendSuccess(res, 200, 'Shipment status updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/orders/:orderId/refunds', async (req, res, next) => {
    try {
      const data = await storeOrdersService.refundOrder(reqAuth(req), String(req.params.websiteId), String(req.params.orderId), req.body, getAuditMeta(req, res));
      sendSuccess(res, 200, 'Refund processed', data);
    } catch (err) {
      next(err);
    }
  });

  // Enquiries & Reports
  router.get('/:websiteId/enquiries', async (req, res, next) => {
    try {
      const data = await storeOrdersService.listEnquiries(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Enquiries fetched', { items: data });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/enquiries/:enquiryId', async (req, res, next) => {
    try {
      const data = await storeOrdersService.updateEnquiryStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.enquiryId),
        req.body.status,
        req.body.internalRemarks,
      );
      sendSuccess(res, 200, 'Enquiry updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/reports', async (req, res, next) => {
    try {
      const data = await storeOrdersService.getReports(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Store reports generated', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/reports/orders.csv', async (req, res, next) => {
    try {
      const csv = await storeOrdersService.exportOrdersCsv(reqAuth(req), String(req.params.websiteId));
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="store-orders.csv"');
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createStoreCustomerRouter(): Router {
  const router = Router();
  router.use(resolvePublicWebsiteMiddleware({ expectedType: 'MEDICINE_STORE', defaultTypeIfMissing: 'MEDICINE_STORE' }));

  // Auth & Guest Session
  router.post('/auth/guest-session', async (_req, res, next) => {
    try {
      const data = await storeAuthService.createGuestSession(res.locals.website!.id);
      sendSuccess(res, 201, 'Guest session created', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/signup', async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeAuthService.signup({
        organizationId: w.organizationId,
        websiteId: w.id,
        websiteName: w.websiteName,
        fullName: req.body.fullName,
        email: req.body.email,
        mobile: req.body.mobile,
        password: req.body.password,
        acceptedTermsVersion: req.body.acceptedTermsVersion,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      sendSuccess(res, 201, 'Customer account created', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeAuthService.login({
        websiteId: w.id,
        email: req.body.email,
        password: req.body.password,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      // Automatically merge guest cart if X-Guest-Token header present
      const guestToken = req.header('x-guest-token');
      let mergedCart = { mergedItems: 0 };
      if (guestToken) {
        mergedCart = await storeCartService.mergeGuestCartIntoCustomer(w.id, guestToken, data.customer.id);
      }
      sendSuccess(res, 200, 'Login successful', { ...data, mergedCart });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/refresh', async (req, res, next) => {
    try {
      const data = await storeAuthService.refresh(String(req.body.refreshToken ?? ''));
      sendSuccess(res, 200, 'Token refreshed', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeAuthService.logout(req.storeAuth!.sessionId, req.storeAuth!.customerId);
      sendSuccess(res, 200, 'Logged out', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout-all', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeAuthService.logoutAll(req.storeAuth!.customerId);
      sendSuccess(res, 200, 'Logged out from all devices', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/profile', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeAuthService.getProfile(req.storeAuth!.customerId);
      sendSuccess(res, 200, 'Profile fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/auth/profile', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeAuthService.updateProfile(req.storeAuth!.customerId, req.body);
      sendSuccess(res, 200, 'Profile updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/auth/change-password', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeAuthService.changePassword(req.storeAuth!.customerId, req.body.currentPassword, req.body.newPassword);
      sendSuccess(res, 200, 'Password changed', data);
    } catch (err) {
      next(err);
    }
  });

  // Public Catalog
  router.get('/categories', async (_req, res, next) => {
    try {
      const data = await storeCatalogService.listPublicCategories(res.locals.website!.id);
      sendSuccess(res, 200, 'Categories fetched', { categories: data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/products', async (req, res, next) => {
    try {
      const data = await storeCatalogService.listProducts(res.locals.website!.id, {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        categorySlug: typeof req.query.category === 'string' ? req.query.category : undefined,
        featured: req.query.featured === 'true',
        onlyActivePublic: true,
      });
      sendSuccess(res, 200, 'Products fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/products/:slug', async (req, res, next) => {
    try {
      const data = await storeCatalogService.getPublicProductBySlug(res.locals.website!.id, String(req.params.slug));
      sendSuccess(res, 200, 'Product details fetched', data);
    } catch (err) {
      next(err);
    }
  });

  // Cart (Guest OR Customer)
  router.get('/cart', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeCartService.getCartSummary(getActor(req, w.id, w.organizationId));
      sendSuccess(res, 200, 'Cart fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/cart/items', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeCartService.addItem(getActor(req, w.id, w.organizationId), req.body);
      sendSuccess(res, 200, 'Item added to cart', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/cart/items/:itemId', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeCartService.updateItemQuantity(getActor(req, w.id, w.organizationId), String(req.params.itemId), Number(req.body.quantity));
      sendSuccess(res, 200, 'Cart updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/cart', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeCartService.clearCart(getActor(req, w.id, w.organizationId));
      sendSuccess(res, 200, 'Cart cleared', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/cart/coupon', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeCartService.applyCoupon(getActor(req, w.id, w.organizationId), String(req.body.code ?? ''));
      sendSuccess(res, 200, 'Coupon applied', data);
    } catch (err) {
      next(err);
    }
  });

  // Wishlist (Guest OR Customer)
  router.get('/wishlist', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeCartService.listWishlist(getActor(req, w.id, w.organizationId));
      sendSuccess(res, 200, 'Wishlist fetched', { items: data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/wishlist', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeCartService.addToWishlist(getActor(req, w.id, w.organizationId), String(req.body.productId));
      sendSuccess(res, 201, 'Added to wishlist', data);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/wishlist/:productId', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeCartService.removeFromWishlist(getActor(req, w.id, w.organizationId), String(req.params.productId));
      sendSuccess(res, 200, 'Removed from wishlist', data);
    } catch (err) {
      next(err);
    }
  });

  // Addresses (Authenticated Customer)
  router.get('/addresses', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeCartService.listAddresses(req.storeAuth!.customerId);
      sendSuccess(res, 200, 'Addresses fetched', { addresses: data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/addresses', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeCartService.addAddress(req.storeAuth!.customerId, req.body);
      sendSuccess(res, 201, 'Address added', data);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/addresses/:addressId', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeCartService.deleteAddress(req.storeAuth!.customerId, String(req.params.addressId));
      sendSuccess(res, 200, 'Address deleted', data);
    } catch (err) {
      next(err);
    }
  });

  // Checkout & Payments
  router.post('/checkout', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeOrdersService.checkout(getActor(req, w.id, w.organizationId), w.websiteName, req.body);
      sendSuccess(res, 201, 'Order created', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/payments/verify', async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeOrdersService.verifyOrderPayment({
        organizationId: w.organizationId,
        websiteId: w.id,
        websiteName: w.websiteName,
        providerOrderId: String(req.body.orderId),
        providerPaymentId: String(req.body.paymentId),
        signature: String(req.body.signature),
      });
      sendSuccess(res, 200, 'Store payment verified', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/payments/webhook', async (req, res, next) => {
    try {
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ?? JSON.stringify(req.body);
      const sig = req.header('x-razorpay-signature') ?? '';
      if (!paymentGateway.active.verifyWebhookSignature(rawBody, sig)) {
        throw ApiError.unauthorized('Invalid webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
      }
      const w = res.locals.website!;
      const entity = req.body?.payload?.payment?.entity;
      if (entity?.order_id && entity?.id) {
        await storeOrdersService.verifyOrderPayment({
          organizationId: w.organizationId,
          websiteId: w.id,
          websiteName: w.websiteName,
          providerOrderId: entity.order_id,
          providerPaymentId: entity.id,
          signature: sig,
          skipSignatureForWebhook: true,
        });
      }
      sendSuccess(res, 200, 'Webhook processed', { received: true });
    } catch (err) {
      next(err);
    }
  });

  // Orders
  router.get('/orders', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const data = await storeOrdersService.listCustomerOrders(res.locals.website!.id, req.storeAuth!.customerId);
      sendSuccess(res, 200, 'Customer orders fetched', { orders: data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders/track', async (req, res, next) => {
    try {
      const data = await storeOrdersService.trackGuestOrder(
        res.locals.website!.id,
        String(req.query.orderNumber ?? ''),
        String(req.query.trackingToken ?? req.header('x-tracking-token') ?? ''),
      );
      sendSuccess(res, 200, 'Order tracking details fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/orders/:orderId/invoice', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const pdf = await storeOrdersService.getCustomerOrderInvoicePdf(
        res.locals.website!.id,
        req.storeAuth!.customerId,
        String(req.params.orderId),
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
      res.send(pdf.buffer);
    } catch (err) {
      next(err);
    }
  });

  router.get('/payments', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const payments = await prisma.commercePayment.findMany({
        where: { websiteId: res.locals.website!.id, payerId: req.storeAuth!.customerId, paymentPurpose: 'MEDICINE_ORDER' },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, 200, 'Payments fetched', { payments });
    } catch (err) {
      next(err);
    }
  });

  // Contact Enquiry
  router.post('/contact', async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await storeOrdersService.submitEnquiry(w.organizationId, w.id, req.body);
      sendSuccess(res, 201, 'Enquiry submitted', data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function mountMedicineStoreRoutes(router: Router): void {
  router.use('/store-admin', createStoreAdminRouter());
  router.use('/store', createStoreCustomerRouter());
}
