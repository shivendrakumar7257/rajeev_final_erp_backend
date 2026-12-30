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

function bodyRecord(req: Request): Record<string, unknown> {
  return typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
}

function bodyAs<T>(req: Request): T {
  return bodyRecord(req) as unknown as T;
}

function queryStr(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function bodyStr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function bodyOptStr(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function extractRazorpayPaymentEntity(body: unknown): { order_id: string; id: string } | null {
  if (typeof body !== 'object' || body === null) return null;
  const payload = (body as { payload?: unknown }).payload;
  if (typeof payload !== 'object' || payload === null) return null;
  const payment = (payload as { payment?: unknown }).payment;
  if (typeof payment !== 'object' || payment === null) return null;
  const entity = (payment as { entity?: unknown }).entity;
  if (typeof entity !== 'object' || entity === null) return null;
  const { order_id, id } = entity as { order_id?: unknown; id?: unknown };
  if (typeof order_id === 'string' && order_id && typeof id === 'string' && id) {
    return { order_id, id };
  }
  return null;
}

export function createStoreAdminRouter(): Router {
  const router = Router();
  router.use(authenticate);

  // Categories
  router.post('/:websiteId/categories', async (req, res, next) => {
    try {
      const data = await storeCatalogService.createCategory(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof storeCatalogService.createCategory>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Category created', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/categories/:categoryId', async (req, res, next) => {
    try {
      const data = await storeCatalogService.updateCategory(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.categoryId),
        bodyAs<Parameters<typeof storeCatalogService.updateCategory>[3]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Category updated', data);
    } catch (err) {
      next(err);
    }
  });

  // Products & Variants
  router.post('/:websiteId/products', async (req, res, next) => {
    try {
      const data = await storeCatalogService.createProduct(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof storeCatalogService.createProduct>[2]>(req),
        getAuditMeta(req, res),
      );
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
      const data = await storeCatalogService.updateProduct(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.productId),
        bodyRecord(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Product updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/products/:productId/variants', async (req, res, next) => {
    try {
      const data = await storeCatalogService.createVariant(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.productId),
        bodyAs<Parameters<typeof storeCatalogService.createVariant>[3]>(req),
        getAuditMeta(req, res),
      );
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
      const body = bodyRecord(req);
      const rawRows = Array.isArray(body.rows) ? (body.rows as Parameters<typeof storeBulkImportService.createPreviewJob>[2]['rows']) : [];
      const rows = req.file ? await storeBulkImportService.parseExcelBuffer(req.file.buffer) : rawRows;
      const fileName = req.file?.originalname ?? bodyOptStr(body.fileName) ?? 'bulk-import.xlsx';
      const idempotencyKey = bodyOptStr(body.idempotencyKey) ?? `imp-${Date.now()}`;
      const data = await storeBulkImportService.createPreviewJob(
        reqAuth(req),
        String(req.params.websiteId),
        {
          fileName,
          idempotencyKey,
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
      const data = await storeInventoryService.adjustStock(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof storeInventoryService.adjustStock>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Stock adjusted', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/inventory/batches', async (req, res, next) => {
    try {
      const data = await storeInventoryService.addBatch(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof storeInventoryService.addBatch>[2]>(req),
        getAuditMeta(req, res),
      );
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
      const data = await storeCartService.createCoupon(
        reqAuth(req).organizationId,
        String(req.params.websiteId),
        bodyAs<Parameters<typeof storeCartService.createCoupon>[2]>(req),
      );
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
      const body = bodyAs<{ status: Parameters<typeof storeOrdersService.updateOrderStatus>[3]; note?: string }>(req);
      const data = await storeOrdersService.updateOrderStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.orderId),
        body.status,
        body.note,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Order status updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/orders/:orderId/prescription-review', async (req, res, next) => {
    try {
      const body = bodyAs<{ decision: Parameters<typeof storeOrdersService.reviewPrescription>[3]; reviewNotes?: string }>(req);
      const data = await storeOrdersService.reviewPrescription(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.orderId),
        body.decision,
        body.reviewNotes,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Prescription reviewed', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/orders/:orderId/shipments', async (req, res, next) => {
    try {
      const data = await storeOrdersService.createShipment(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.orderId),
        bodyAs<Parameters<typeof storeOrdersService.createShipment>[3]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Shipment created', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/shipments/:shipmentId/status', async (req, res, next) => {
    try {
      const body = bodyAs<{
        status: Parameters<typeof storeOrdersService.updateShipmentStatus>[3];
        location?: string;
        description?: string;
      }>(req);
      const data = await storeOrdersService.updateShipmentStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.shipmentId),
        body.status,
        body.location,
        body.description ?? body.status,
      );
      sendSuccess(res, 200, 'Shipment status updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/orders/:orderId/refunds', async (req, res, next) => {
    try {
      const data = await storeOrdersService.refundOrder(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.orderId),
        bodyAs<Parameters<typeof storeOrdersService.refundOrder>[3]>(req),
        getAuditMeta(req, res),
      );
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
      const body = bodyAs<{
        status: Parameters<typeof storeOrdersService.updateEnquiryStatus>[3];
        internalRemarks?: string;
      }>(req);
      const data = await storeOrdersService.updateEnquiryStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.enquiryId),
        body.status,
        body.internalRemarks,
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
      const body = bodyAs<{
        fullName: string;
        email: string;
        mobile?: string;
        password: string;
        acceptedTermsVersion?: string;
      }>(req);
      const data = await storeAuthService.signup({
        organizationId: w.organizationId,
        websiteId: w.id,
        websiteName: w.websiteName,
        fullName: body.fullName,
        email: body.email,
        mobile: body.mobile,
        password: body.password,
        acceptedTermsVersion: body.acceptedTermsVersion,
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
      const body = bodyAs<{ email: string; password: string }>(req);
      const data = await storeAuthService.login({
        websiteId: w.id,
        email: body.email,
        password: body.password,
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
      const body = bodyRecord(req);
      const data = await storeAuthService.refresh(bodyStr(body.refreshToken));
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
      const data = await storeAuthService.updateProfile(
        req.storeAuth!.customerId,
        bodyAs<Parameters<typeof storeAuthService.updateProfile>[1]>(req),
      );
      sendSuccess(res, 200, 'Profile updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/auth/change-password', authenticateStoreCustomer, async (req, res, next) => {
    try {
      const body = bodyAs<{ currentPassword: string; newPassword: string }>(req);
      const data = await storeAuthService.changePassword(
        req.storeAuth!.customerId,
        body.currentPassword,
        body.newPassword,
      );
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
      const data = await storeCartService.addItem(
        getActor(req, w.id, w.organizationId),
        bodyAs<Parameters<typeof storeCartService.addItem>[1]>(req),
      );
      sendSuccess(res, 200, 'Item added to cart', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/cart/items/:itemId', resolveStoreCustomerOrGuest, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const body = bodyRecord(req);
      const data = await storeCartService.updateItemQuantity(
        getActor(req, w.id, w.organizationId),
        String(req.params.itemId),
        Number(body.quantity),
      );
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
      const body = bodyRecord(req);
      const data = await storeCartService.applyCoupon(getActor(req, w.id, w.organizationId), bodyStr(body.code));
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
      const body = bodyRecord(req);
      const data = await storeCartService.addToWishlist(getActor(req, w.id, w.organizationId), bodyStr(body.productId));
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
      const data = await storeCartService.addAddress(
        req.storeAuth!.customerId,
        bodyAs<Parameters<typeof storeCartService.addAddress>[1]>(req),
      );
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
      const data = await storeOrdersService.checkout(
        getActor(req, w.id, w.organizationId),
        w.websiteName,
        bodyAs<Parameters<typeof storeOrdersService.checkout>[2]>(req),
      );
      sendSuccess(res, 201, 'Order created', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/payments/verify', async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const body = bodyRecord(req);
      const data = await storeOrdersService.verifyOrderPayment({
        organizationId: w.organizationId,
        websiteId: w.id,
        websiteName: w.websiteName,
        providerOrderId: bodyStr(body.orderId),
        providerPaymentId: bodyStr(body.paymentId),
        signature: bodyStr(body.signature),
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
      const entity = extractRazorpayPaymentEntity(req.body);
      if (entity) {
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
        queryStr(req.query.orderNumber),
        queryStr(req.query.trackingToken) || (req.header('x-tracking-token') ?? ''),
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
      const data = await storeOrdersService.submitEnquiry(
        w.organizationId,
        w.id,
        bodyAs<Parameters<typeof storeOrdersService.submitEnquiry>[2]>(req),
      );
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
