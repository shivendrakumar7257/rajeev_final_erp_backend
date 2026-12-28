import { Router, type NextFunction, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSuperAdmin } from '../../middlewares/requireSuperAdmin.js';
import { validate } from '../../middlewares/validate.js';
import {
  createAdminController,
  getAdminAadhaarDocumentController,
  getAdminByIdController,
  getAdminPhotoController,
  listAdminsController,
  resendAdminInvitationController,
  updateAdminController,
  updateAdminStatusController,
} from './admin.controller.js';
import {
  adminUploadMiddleware,
  cleanupAdminTempFiles,
  extractUploadedAdminFiles,
} from './admin.upload.js';
import {
  adminIdParamsSchema,
  createAdminBodySchema,
  listAdminsQuerySchema,
  updateAdminBodySchema,
  updateAdminStatusBodySchema,
} from './admin.validation.js';

function validateWithTempCleanup(schemas: Parameters<typeof validate>[0]) {
  const middleware = validate(schemas);
  return (req: Request, res: Response, next: NextFunction): void => {
    middleware(req, res, (err?: unknown) => {
      if (err) {
        const uploaded = extractUploadedAdminFiles(req);
        const files = [
          ...(uploaded.profilePhoto ? [uploaded.profilePhoto] : []),
          ...(uploaded.aadhaarDocument ? [uploaded.aadhaarDocument] : []),
        ];
        void cleanupAdminTempFiles(files);
      }
      next(err);
    });
  };
}

export const adminRouter = Router();

// All Admin Management routes require live authentication and Super Admin privileges
adminRouter.use(authenticate, requireSuperAdmin);

adminRouter.post(
  '/',
  adminUploadMiddleware,
  validateWithTempCleanup({ body: createAdminBodySchema }),
  createAdminController,
);

adminRouter.get(
  '/',
  validate({ query: listAdminsQuerySchema }),
  listAdminsController,
);

adminRouter.get(
  '/:id',
  validate({ params: adminIdParamsSchema }),
  getAdminByIdController,
);

adminRouter.patch(
  '/:id',
  validate({ params: adminIdParamsSchema }),
  adminUploadMiddleware,
  validateWithTempCleanup({ body: updateAdminBodySchema }),
  updateAdminController,
);

adminRouter.patch(
  '/:id/status',
  validate({ params: adminIdParamsSchema, body: updateAdminStatusBodySchema }),
  updateAdminStatusController,
);

adminRouter.post(
  '/:id/resend-invitation',
  validate({ params: adminIdParamsSchema }),
  resendAdminInvitationController,
);

adminRouter.get(
  '/:id/photo',
  validate({ params: adminIdParamsSchema }),
  getAdminPhotoController,
);

adminRouter.get(
  '/:id/aadhaar',
  validate({ params: adminIdParamsSchema }),
  getAdminAadhaarDocumentController,
);
