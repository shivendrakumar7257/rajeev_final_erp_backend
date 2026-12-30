import type { Request } from 'express';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { ApiError } from '../../utils/apiError.js';
import { sendSuccess } from '../../utils/response.js';
import { getAuditMeta, getValidatedBody, getValidatedQuery } from '../doctor-management/doctor.helpers.js';
import { resolvePublicWebsiteMiddleware } from './website-access.service.js';
import { websiteBlogsService } from './website-blogs.service.js';
import { websiteDashboardService } from './website-dashboard.service.js';
import { websiteEventsService } from './website-events.service.js';
import { websiteGalleryService } from './website-gallery.service.js';
import { ALL_WEBSITE_CAPABILITIES } from './website-hub.constants.js';
import { websiteManagementService } from './website-management.service.js';
import { websiteMediaService } from './website-media.service.js';

function bodyRecord(req: Request): Record<string, unknown> {
  return typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
}

function bodyAs<T>(req: Request): T {
  return bodyRecord(req) as unknown as T;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

const websiteTypeEnum = z.enum(['CLINIC', 'MEDICINE_STORE', 'WELLNESS_ACADEMY', 'AWARENESS']);
const websiteFeatureEnum = z.enum([
  'BLOG', 'EVENT', 'GALLERY', 'EXISTING_CLINIC_BOOKING', 'EXISTING_PATIENT_PORTAL',
  'PRODUCT', 'CATEGORY', 'INVENTORY', 'CUSTOMER', 'CART', 'WISHLIST', 'CHECKOUT',
  'ORDER', 'PAYMENT', 'SHIPMENT', 'REFUND', 'CONTACT',
  'COURSE', 'COURSE_CATEGORY', 'COURSE_MEDIA', 'STUDENT', 'ENROLMENT', 'COURSE_PAYMENT', 'COURSE_PROGRESS',
]);
const capabilityEnum = z.enum(ALL_WEBSITE_CAPABILITIES as unknown as [string, ...string[]]);

function reqAuth(req: Request) {
  if (!req.auth) throw ApiError.unauthorized();
  return req.auth;
}

export function createWebsiteHubAdminRouter(): Router {
  const router = Router();
  router.use(authenticate);

  // Selector API for ERP Sidebar
  router.get('/selector', async (req, res, next) => {
    try {
      const data = await websiteManagementService.getSelectorForUser(reqAuth(req));
      sendSuccess(res, 200, 'Accessible websites fetched', { websites: data });
    } catch (err) {
      next(err);
    }
  });

  // Dashboard
  router.get(
    '/dashboard',
    validate({
      query: z.object({
        websiteId: z.string().uuid().optional(),
        preset: z.enum(['TODAY', 'LAST_7_DAYS', 'LAST_30_DAYS', 'CURRENT_MONTH', 'CURRENT_FINANCIAL_YEAR']).optional(),
        from: z.string().optional(),
        to: z.string().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const q = getValidatedQuery<Record<string, string | undefined>>(res);
        const data = await websiteDashboardService.getDashboard(reqAuth(req), q);
        sendSuccess(res, 200, 'Website Hub dashboard loaded', data);
      } catch (err) {
        next(err);
      }
    },
  );

  // Website Management CRUD
  router.post(
    '/websites',
    validate({
      body: z.object({
        websiteCode: z.string().min(3).max(40),
        websiteName: z.string().min(2).max(160),
        websiteType: websiteTypeEnum,
        primaryDomain: z.string().min(3).max(200),
        alternateDomains: z.array(z.string()).optional(),
        websiteUrl: z.string().optional(),
        contactEmail: z.string().email().optional().nullable(),
        contactPhone: z.string().max(30).optional().nullable(),
        supportEmail: z.string().email().optional().nullable(),
        supportPhone: z.string().max(30).optional().nullable(),
        defaultLanguage: z.string().max(10).optional(),
        supportedLanguages: z.array(z.string()).optional(),
        timezone: z.string().max(60).optional(),
        currency: z.string().length(3).optional(),
        enabledFeatures: z.array(websiteFeatureEnum).optional(),
        settingsJson: z.record(z.string(), z.unknown()).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await websiteManagementService.createWebsite(reqAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'Website registered successfully', data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/websites',
    validate({
      query: z.object({
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
        status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']).optional(),
        websiteType: websiteTypeEnum.optional(),
        search: z.string().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await websiteManagementService.listWebsites(reqAuth(req), getValidatedQuery(res));
        sendSuccess(res, 200, 'Websites listed', data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/websites/:websiteId', async (req, res, next) => {
    try {
      const data = await websiteManagementService.getWebsite(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Website details fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/websites/:websiteId', async (req, res, next) => {
    try {
      const data = await websiteManagementService.updateWebsite(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof websiteManagementService.updateWebsite>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Website updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/websites/:websiteId/status',
    validate({ body: z.object({ status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']), reason: z.string().optional() }) }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED'; reason?: string }>(req, res);
        const data = await websiteManagementService.changeStatus(reqAuth(req), String(req.params.websiteId), b.status, b.reason, getAuditMeta(req, res));
        sendSuccess(res, 200, `Website status changed to ${b.status}`, data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/websites/:websiteId/history', async (req, res, next) => {
    try {
      const data = await websiteManagementService.getChangeHistory(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Website change history fetched', { history: data });
    } catch (err) {
      next(err);
    }
  });

  // Permissions & Admin Assignment
  router.get('/websites/:websiteId/admins', async (req, res, next) => {
    try {
      const data = await websiteManagementService.listAdmins(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Website admins fetched', { admins: data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/websites/:websiteId/admins',
    validate({ body: z.object({ userId: z.string().uuid(), capabilities: z.array(capabilityEnum).min(1) }) }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ userId: string; capabilities: never[] }>(req, res);
        const data = await websiteManagementService.assignAdmin(reqAuth(req), String(req.params.websiteId), b, getAuditMeta(req, res));
        sendSuccess(res, 200, 'Website admin permissions assigned', data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/websites/:websiteId/admins/:userId', async (req, res, next) => {
    try {
      const data = await websiteManagementService.revokeAdmin(reqAuth(req), String(req.params.websiteId), String(req.params.userId), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Website admin revoked', data);
    } catch (err) {
      next(err);
    }
  });

  // Media Management
  router.post('/media', upload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) throw ApiError.validation([{ field: 'file', message: 'File is required' }]);
      const body = bodyRecord(req);
      const storageClass = (typeof body.storageClass === 'string' ? body.storageClass : 'PUBLIC_WEBSITE_MEDIA') as 'PUBLIC_WEBSITE_MEDIA';
      const data = await websiteMediaService.uploadMedia({
        auth: reqAuth(req),
        organizationId: reqAuth(req).organizationId,
        websiteId: typeof body.websiteId === 'string' && body.websiteId ? body.websiteId : null,
        storageClass,
        originalFileName: req.file.originalname,
        buffer: req.file.buffer,
        declaredMimeType: req.file.mimetype,
        altText: typeof body.altText === 'string' ? body.altText : undefined,
        meta: getAuditMeta(req, res),
      });
      sendSuccess(res, 201, 'Media uploaded', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/media', async (req, res, next) => {
    try {
      const data = await websiteMediaService.listMedia(reqAuth(req), {
        websiteId: typeof req.query.websiteId === 'string' ? req.query.websiteId : undefined,
      });
      sendSuccess(res, 200, 'Media assets fetched', { items: data });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/media/:assetId', async (req, res, next) => {
    try {
      const data = await websiteMediaService.deleteMedia(reqAuth(req), String(req.params.assetId), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Media deleted', data);
    } catch (err) {
      next(err);
    }
  });

  // Blog Categories & Blogs
  router.post('/blog-categories/:websiteId', async (req, res, next) => {
    try {
      const data = await websiteBlogsService.createCategory(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof websiteBlogsService.createCategory>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Blog category created', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/blog-categories/:websiteId', async (req, res, next) => {
    try {
      const data = await websiteBlogsService.listCategories(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Blog categories fetched', { categories: data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/blog-categories/:websiteId/:categoryId/archive', async (req, res, next) => {
    try {
      const body = bodyRecord(req);
      const data = await websiteBlogsService.archiveCategory(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.categoryId),
        typeof body.reassignToCategoryId === 'string' ? body.reassignToCategoryId : undefined,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Blog category archived', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/blogs/:websiteId', async (req, res, next) => {
    try {
      const data = await websiteBlogsService.createBlog(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof websiteBlogsService.createBlog>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Blog draft created', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/blogs/:websiteId', async (req, res, next) => {
    try {
      const data = await websiteBlogsService.listAdminBlogs(reqAuth(req), String(req.params.websiteId), {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        status: typeof req.query.status === 'string' ? (req.query.status as never) : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      sendSuccess(res, 200, 'Blogs fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/blogs/:websiteId/:blogId', async (req, res, next) => {
    try {
      const data = await websiteBlogsService.updateBlog(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.blogId),
        bodyRecord(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Blog updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/blogs/:websiteId/:blogId/duplicate', async (req, res, next) => {
    try {
      const data = await websiteBlogsService.duplicateBlog(reqAuth(req), String(req.params.websiteId), String(req.params.blogId), getAuditMeta(req, res));
      sendSuccess(res, 201, 'Blog duplicated to draft', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/blogs/:websiteId/:blogId/publish', async (req, res, next) => {
    try {
      const data = await websiteBlogsService.publishBlog(reqAuth(req), String(req.params.websiteId), String(req.params.blogId), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Blog published', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/blogs/:websiteId/:blogId/schedule', async (req, res, next) => {
    try {
      const body = bodyRecord(req);
      const data = await websiteBlogsService.scheduleBlog(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.blogId),
        typeof body.scheduledPublishAt === 'string' ? body.scheduledPublishAt : '',
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Blog scheduled', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/blogs/:websiteId/:blogId/status', async (req, res, next) => {
    try {
      const body = bodyAs<{ status: Parameters<typeof websiteBlogsService.setBlogStatus>[3] }>(req);
      const data = await websiteBlogsService.setBlogStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.blogId),
        body.status,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Blog status updated', data);
    } catch (err) {
      next(err);
    }
  });

  // Events (Clinic only — strictly rejected on Awareness/Store/Academy)
  router.post('/events/:websiteId', async (req, res, next) => {
    try {
      const data = await websiteEventsService.createEvent(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof websiteEventsService.createEvent>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Event draft created', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/events/:websiteId', async (req, res, next) => {
    try {
      const data = await websiteEventsService.listAdminEvents(reqAuth(req), String(req.params.websiteId), {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        status: typeof req.query.status === 'string' ? (req.query.status as never) : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      sendSuccess(res, 200, 'Events fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/events/:websiteId/:eventId/status', async (req, res, next) => {
    try {
      const body = bodyAs<{ status: Parameters<typeof websiteEventsService.setEventStatus>[3] }>(req);
      const data = await websiteEventsService.setEventStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.eventId),
        body.status,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Event status updated', data);
    } catch (err) {
      next(err);
    }
  });

  // Gallery
  router.post('/gallery/:websiteId/albums', async (req, res, next) => {
    try {
      const data = await websiteGalleryService.createAlbum(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof websiteGalleryService.createAlbum>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Gallery album created', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/gallery/:websiteId/albums', async (req, res, next) => {
    try {
      const data = await websiteGalleryService.listAdminAlbums(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Gallery albums fetched', { albums: data });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/gallery/:websiteId/albums/:albumId/status', async (req, res, next) => {
    try {
      const body = bodyAs<{ status: Parameters<typeof websiteGalleryService.setAlbumStatus>[3] }>(req);
      const data = await websiteGalleryService.setAlbumStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.albumId),
        body.status,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Gallery album status updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/gallery/:websiteId/albums/:albumId/items', async (req, res, next) => {
    try {
      const body = bodyRecord(req);
      const items = Array.isArray(body.items) ? (body.items as Parameters<typeof websiteGalleryService.addItems>[3]) : [];
      const data = await websiteGalleryService.addItems(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.albumId),
        items,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Gallery items added', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/gallery/:websiteId/albums/:albumId/reorder', async (req, res, next) => {
    try {
      const body = bodyRecord(req);
      const orderedIds = Array.isArray(body.orderedIds) ? (body.orderedIds as string[]) : [];
      const data = await websiteGalleryService.reorderItems(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.albumId),
        orderedIds,
      );
      sendSuccess(res, 200, 'Gallery items reordered', data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createPublicWebsiteContentRouter(): Router {
  const router = Router();

  // Strictly public-only media streaming (NEVER serves private course/order/clinical files!)
  router.get('/media/:assetId', async (req, res, next) => {
    try {
      const variant = typeof req.query.variant === 'string' ? req.query.variant : undefined;
      const result = await websiteMediaService.streamPublicMedia(String(req.params.assetId), variant);
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      result.stream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  // Public Blogs
  router.get('/websites/:websiteCode/blogs', resolvePublicWebsiteMiddleware({ requiredFeature: 'BLOG' }), async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const data = await websiteBlogsService.listPublicBlogs(w.id, {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        categorySlug: typeof req.query.category === 'string' ? req.query.category : undefined,
        tag: typeof req.query.tag === 'string' ? req.query.tag : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      });
      res.setHeader('Cache-Control', 'public, max-age=60');
      sendSuccess(res, 200, 'Published blogs fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/websites/:websiteCode/featured-blogs', resolvePublicWebsiteMiddleware({ requiredFeature: 'BLOG' }), async (_req, res, next) => {
    try {
      const data = await websiteBlogsService.listPublicBlogs(res.locals.website!.id, { featured: true, limit: 10 });
      sendSuccess(res, 200, 'Featured blogs fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/websites/:websiteCode/blog-categories', resolvePublicWebsiteMiddleware({ requiredFeature: 'BLOG' }), async (_req, res, next) => {
    try {
      const data = await websiteBlogsService.listPublicCategories(res.locals.website!.id);
      sendSuccess(res, 200, 'Blog categories fetched', { categories: data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/websites/:websiteCode/blogs/:slug', resolvePublicWebsiteMiddleware({ requiredFeature: 'BLOG' }), async (req, res, next) => {
    try {
      const data = await websiteBlogsService.getPublicBlogBySlug(res.locals.website!.id, String(req.params.slug));
      sendSuccess(res, 200, 'Blog details fetched', data);
    } catch (err) {
      next(err);
    }
  });

  // Public Events (Clinic only)
  router.get('/websites/:websiteCode/events', resolvePublicWebsiteMiddleware({ requiredFeature: 'EVENT' }), async (req, res, next) => {
    try {
      const data = await websiteEventsService.listPublicEvents(res.locals.website!.id, {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        phase: typeof req.query.phase === 'string' ? (req.query.phase.toUpperCase() as never) : undefined,
      });
      sendSuccess(res, 200, 'Published events fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/websites/:websiteCode/upcoming-events', resolvePublicWebsiteMiddleware({ requiredFeature: 'EVENT' }), async (_req, res, next) => {
    try {
      const data = await websiteEventsService.listPublicEvents(res.locals.website!.id, { phase: 'UPCOMING', limit: 20 });
      sendSuccess(res, 200, 'Upcoming events fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/websites/:websiteCode/events/:slug', resolvePublicWebsiteMiddleware({ requiredFeature: 'EVENT' }), async (req, res, next) => {
    try {
      const data = await websiteEventsService.getPublicEventBySlug(res.locals.website!.id, String(req.params.slug));
      sendSuccess(res, 200, 'Event details fetched', data);
    } catch (err) {
      next(err);
    }
  });

  // Public Gallery
  router.get('/websites/:websiteCode/gallery', resolvePublicWebsiteMiddleware({ requiredFeature: 'GALLERY' }), async (req, res, next) => {
    try {
      const data = await websiteGalleryService.listPublicGallery(res.locals.website!.id, {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
      });
      sendSuccess(res, 200, 'Published gallery fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/websites/:websiteCode/gallery/:slug', resolvePublicWebsiteMiddleware({ requiredFeature: 'GALLERY' }), async (req, res, next) => {
    try {
      const data = await websiteGalleryService.getPublicAlbumBySlug(res.locals.website!.id, String(req.params.slug));
      sendSuccess(res, 200, 'Gallery album fetched', data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function mountWebsiteHubRoutes(router: Router): void {
  router.use('/website-hub', createWebsiteHubAdminRouter());
  router.use('/public', createPublicWebsiteContentRouter());
}
