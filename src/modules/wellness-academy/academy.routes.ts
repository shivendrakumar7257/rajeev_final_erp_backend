import type { Request } from 'express';
import { Router } from 'express';
import multer from 'multer';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { ApiError } from '../../utils/apiError.js';
import { sendSuccess } from '../../utils/response.js';
import { paymentGateway } from '../billing-management/payment-gateway.provider.js';
import { getAuditMeta } from '../doctor-management/doctor.helpers.js';
import { resolvePublicWebsiteMiddleware, websiteAccessService } from '../website-hub/website-access.service.js';
import { academyAuthService } from './academy-auth.service.js';
import { authenticateAcademyStudent } from './academy-auth.middleware.js';
import { academyCoursesService } from './academy-courses.service.js';
import { academyEnrolmentsService } from './academy-enrolments.service.js';

const mediaUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

function reqAuth(req: Request) {
  if (!req.auth) throw ApiError.unauthorized();
  return req.auth;
}

function bodyRecord(req: Request): Record<string, unknown> {
  return typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
}

function bodyAs<T>(req: Request): T {
  return bodyRecord(req) as unknown as T;
}

function bodyStr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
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

export function createAcademyAdminRouter(): Router {
  const router = Router();
  router.use(authenticate);

  // Categories
  router.post('/:websiteId/categories', async (req, res, next) => {
    try {
      const data = await academyCoursesService.createCategory(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof academyCoursesService.createCategory>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Course category created', data);
    } catch (err) {
      next(err);
    }
  });

  // Courses
  router.post('/:websiteId/courses', async (req, res, next) => {
    try {
      const data = await academyCoursesService.createCourse(
        reqAuth(req),
        String(req.params.websiteId),
        bodyAs<Parameters<typeof academyCoursesService.createCourse>[2]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Course draft created', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/courses', async (req, res, next) => {
    try {
      await websiteAccessService.assertWebsiteCapability(reqAuth(req), String(req.params.websiteId), 'ACADEMY_COURSE_MANAGE', 'COURSE');
      const courses = await prisma.academyCourse.findMany({
        where: { websiteId: String(req.params.websiteId) },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, 200, 'Courses fetched', { courses });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/courses/:courseId', async (req, res, next) => {
    try {
      const data = await academyCoursesService.updateCourse(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.courseId),
        bodyRecord(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Course updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/courses/:courseId/status', async (req, res, next) => {
    try {
      const body = bodyAs<{ status: Parameters<typeof academyCoursesService.setCourseStatus>[3] }>(req);
      const data = await academyCoursesService.setCourseStatus(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.courseId),
        body.status,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Course status updated', data);
    } catch (err) {
      next(err);
    }
  });

  // Modules & Chapters
  router.post('/:websiteId/courses/:courseId/modules', async (req, res, next) => {
    try {
      const data = await academyCoursesService.createModule(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.courseId),
        bodyAs<Parameters<typeof academyCoursesService.createModule>[3]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Module created', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/modules/:moduleId/chapters', async (req, res, next) => {
    try {
      const data = await academyCoursesService.createChapter(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.moduleId),
        bodyAs<Parameters<typeof academyCoursesService.createChapter>[3]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Chapter created', data);
    } catch (err) {
      next(err);
    }
  });

  // Assets (Direct upload & Multipart S3 init/complete)
  router.post('/:websiteId/chapters/:chapterId/assets', mediaUpload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) throw ApiError.validation([{ field: 'file', message: 'File is required' }]);
      const body = bodyAs<{
        kind?: Parameters<typeof academyCoursesService.uploadChapterAsset>[0]['kind'];
        title?: string;
        allowDownload?: boolean | string;
        durationSeconds?: number | string;
      }>(req);
      const data = await academyCoursesService.uploadChapterAsset({
        auth: reqAuth(req),
        websiteId: String(req.params.websiteId),
        chapterId: String(req.params.chapterId),
        kind: body.kind ?? 'PDF',
        title: typeof body.title === 'string' ? body.title : req.file.originalname,
        originalFileName: req.file.originalname,
        buffer: req.file.buffer,
        allowDownload: body.allowDownload === 'true' || body.allowDownload === true,
        durationSeconds: body.durationSeconds ? Number(body.durationSeconds) : undefined,
        meta: getAuditMeta(req, res),
      });
      sendSuccess(res, 201, 'Course asset uploaded', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/chapters/:chapterId/assets/multipart/init', async (req, res, next) => {
    try {
      const data = await academyCoursesService.initMultipartUpload(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.chapterId),
        bodyAs<Parameters<typeof academyCoursesService.initMultipartUpload>[3]>(req),
      );
      sendSuccess(res, 201, 'Multipart upload initialized', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/assets/:assetId/multipart/complete', async (req, res, next) => {
    try {
      const data = await academyCoursesService.completeMultipartUpload(reqAuth(req), String(req.params.websiteId), String(req.params.assetId));
      sendSuccess(res, 200, 'Multipart upload completed', data);
    } catch (err) {
      next(err);
    }
  });

  // Students, Enrolments, Refunds & Reports (strictly protected from Clinic/Store admins!)
  router.get('/:websiteId/students', async (req, res, next) => {
    try {
      await websiteAccessService.assertWebsiteCapability(reqAuth(req), String(req.params.websiteId), 'ACADEMY_STUDENT_READ', 'STUDENT');
      const students = await prisma.academyStudent.findMany({
        where: { websiteId: String(req.params.websiteId) },
        select: { id: true, studentCode: true, fullName: true, email: true, mobile: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, 200, 'Students fetched', { students });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/enrolments', async (req, res, next) => {
    try {
      await websiteAccessService.assertWebsiteCapability(reqAuth(req), String(req.params.websiteId), 'ACADEMY_ENROLMENT_MANAGE', 'ENROLMENT');
      const enrolments = await prisma.academyEnrolment.findMany({
        where: { websiteId: String(req.params.websiteId) },
        include: { student: { select: { studentCode: true, fullName: true, email: true } }, course: { select: { courseCode: true, title: true } } },
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, 200, 'Enrolments fetched', { enrolments });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:websiteId/enrolments/:enrolmentId/access', async (req, res, next) => {
    try {
      const data = await academyEnrolmentsService.updateEnrolmentAccess(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.enrolmentId),
        bodyAs<Parameters<typeof academyEnrolmentsService.updateEnrolmentAccess>[3]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Enrolment access updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:websiteId/purchases/:purchaseId/refund', async (req, res, next) => {
    try {
      const data = await academyEnrolmentsService.refundPurchase(
        reqAuth(req),
        String(req.params.websiteId),
        String(req.params.purchaseId),
        bodyAs<Parameters<typeof academyEnrolmentsService.refundPurchase>[3]>(req),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Course purchase refunded and access revoked', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/reports', async (req, res, next) => {
    try {
      const data = await academyEnrolmentsService.getReports(reqAuth(req), String(req.params.websiteId));
      sendSuccess(res, 200, 'Academy reports generated', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:websiteId/reports/enrolments.csv', async (req, res, next) => {
    try {
      const csv = await academyEnrolmentsService.exportEnrolmentsCsv(reqAuth(req), String(req.params.websiteId));
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="academy-enrolments.csv"');
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createAcademyStudentRouter(): Router {
  const router = Router();
  router.use(resolvePublicWebsiteMiddleware({ expectedType: 'WELLNESS_ACADEMY', defaultTypeIfMissing: 'WELLNESS_ACADEMY' }));

  // Auth
  router.post('/auth/signup', async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const body = bodyAs<Omit<Parameters<typeof academyAuthService.signup>[0], 'organizationId' | 'websiteId' | 'websiteName' | 'ipAddress' | 'userAgent'>>(req);
      const data = await academyAuthService.signup({
        ...body,
        organizationId: w.organizationId,
        websiteId: w.id,
        websiteName: w.websiteName,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      sendSuccess(res, 201, 'Student registered', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const body = bodyAs<{ email: string; password: string }>(req);
      const data = await academyAuthService.login({
        websiteId: res.locals.website!.id,
        email: body.email,
        password: body.password,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
      });
      sendSuccess(res, 200, 'Login successful', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/refresh', async (req, res, next) => {
    try {
      const body = bodyRecord(req);
      const data = await academyAuthService.refresh(bodyStr(body.refreshToken));
      sendSuccess(res, 200, 'Token refreshed', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const data = await academyAuthService.logout(req.academyAuth!.sessionId, req.academyAuth!.studentId);
      sendSuccess(res, 200, 'Logged out', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout-all', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const data = await academyAuthService.logoutAll(req.academyAuth!.studentId);
      sendSuccess(res, 200, 'Logged out from all devices', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/profile', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const data = await academyAuthService.getProfile(req.academyAuth!.studentId);
      sendSuccess(res, 200, 'Student profile fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/auth/change-password', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const body = bodyAs<{ currentPassword: string; newPassword: string }>(req);
      const data = await academyAuthService.changePassword(
        req.academyAuth!.studentId,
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
      const data = await academyCoursesService.listPublicCategories(res.locals.website!.id);
      sendSuccess(res, 200, 'Course categories fetched', { categories: data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/courses', async (req, res, next) => {
    try {
      const data = await academyCoursesService.listPublicCourses(res.locals.website!.id, {
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        categorySlug: typeof req.query.category === 'string' ? req.query.category : undefined,
        language: typeof req.query.language === 'string' ? req.query.language : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        featured: req.query.featured === 'true',
      });
      sendSuccess(res, 200, 'Courses fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/courses/:slug', async (req, res, next) => {
    try {
      const data = await academyCoursesService.getPublicCourseBySlug(res.locals.website!.id, String(req.params.slug));
      sendSuccess(res, 200, 'Course details fetched', data);
    } catch (err) {
      next(err);
    }
  });

  // Purchases & Payments
  router.post('/purchases', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const body = bodyRecord(req);
      const data = await academyEnrolmentsService.createPurchase({
        organizationId: w.organizationId,
        websiteId: w.id,
        studentId: req.academyAuth!.studentId,
        courseId: bodyStr(body.courseId),
        idempotencyKey: bodyStr(body.idempotencyKey, `ap-${Date.now()}`),
      });
      sendSuccess(res, 201, 'Course purchase order created', data);
    } catch (err) {
      next(err);
    }
  });

  router.post('/payments/verify', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const w = res.locals.website!;
      const body = bodyRecord(req);
      const data = await academyEnrolmentsService.verifyPurchasePayment({
        organizationId: w.organizationId,
        websiteId: w.id,
        websiteName: w.websiteName,
        timezone: w.timezone,
        providerOrderId: bodyStr(body.orderId),
        providerPaymentId: bodyStr(body.paymentId),
        signature: bodyStr(body.signature),
      });
      sendSuccess(res, 200, 'Course payment verified and enrolment activated', data);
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
        await academyEnrolmentsService.verifyPurchasePayment({
          organizationId: w.organizationId,
          websiteId: w.id,
          websiteName: w.websiteName,
          timezone: w.timezone,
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

  // Student Dashboard & Protected Content
  router.get('/my-courses', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const data = await academyEnrolmentsService.getMyCourses(res.locals.website!.id, req.academyAuth!.studentId);
      sendSuccess(res, 200, 'My courses fetched', { courses: data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/content/courses/:courseId', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const data = await academyEnrolmentsService.getEnrolledCourseContent(
        res.locals.website!.id,
        req.academyAuth!.studentId,
        String(req.params.courseId),
      );
      sendSuccess(res, 200, 'Enrolled course content fetched', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/content/assets/:assetId', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const data = await academyEnrolmentsService.getProtectedAssetAccess({
        websiteId: res.locals.website!.id,
        studentId: req.academyAuth!.studentId,
        assetId: String(req.params.assetId),
      });
      sendSuccess(res, 200, 'Protected asset access granted', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/content/assets/:assetId/stream', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const obj = await academyEnrolmentsService.streamProtectedAsset(
        res.locals.website!.id,
        req.academyAuth!.studentId,
        String(req.params.assetId),
      );
      res.setHeader('Content-Type', obj.mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', obj.allowDownload ? `attachment; filename="${obj.fileName}"` : 'inline');
      obj.stream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  router.post('/progress', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const data = await academyEnrolmentsService.updateProgress(
        res.locals.website!.id,
        req.academyAuth!.studentId,
        bodyAs<Parameters<typeof academyEnrolmentsService.updateProgress>[2]>(req),
      );
      sendSuccess(res, 200, 'Progress updated', data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/invoices/:purchaseId', authenticateAcademyStudent, async (req, res, next) => {
    try {
      const pdf = await academyEnrolmentsService.getInvoicePdf(
        res.locals.website!.id,
        req.academyAuth!.studentId,
        String(req.params.purchaseId),
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
      res.send(pdf.buffer);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function mountWellnessAcademyRoutes(router: Router): void {
  router.use('/academy-admin', createAcademyAdminRouter());
  router.use('/academy', createAcademyStudentRouter());
}
