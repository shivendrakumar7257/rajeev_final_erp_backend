import { Router, type NextFunction, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { requireSuperAdmin } from '../../middlewares/requireSuperAdmin.js';
import { validate } from '../../middlewares/validate.js';
import {
  createBranchController,
  deleteBranchController,
  downloadCertificationController,
  getBranchByIdController,
  getBranchImageController,
  listBranchesController,
  removeCertificationController,
  restoreBranchController,
  updateBranchController,
  updateBranchStatusController,
} from './branch.controller.js';
import {
  branchUploadMiddleware,
  cleanupTempFiles,
  extractUploadedBranchFiles,
} from './branch.upload.js';
import {
  branchIdParamSchema,
  certificationParamsSchema,
  createBranchBodySchema,
  listBranchesQuerySchema,
  updateBranchBodySchema,
  updateBranchStatusSchema,
} from './branch.validation.js';

/**
 * Ensures Multer temp files are deleted if Zod body/param validation rejects the request
 * before the controller runs.
 */
function validateWithUploadCleanup(schemas: Parameters<typeof validate>[0]) {
  const middleware = validate(schemas);
  return (req: Request, res: Response, next: NextFunction): void => {
    middleware(req, res, (err?: unknown) => {
      if (err) {
        const uploaded = extractUploadedBranchFiles(req);
        const tempFiles = [
          ...(uploaded.branchImage ? [uploaded.branchImage] : []),
          ...uploaded.certifications,
        ];
        void cleanupTempFiles(tempFiles);
      }
      next(err);
    });
  };
}

export const branchRouter = Router();

// All Branch Management routes require live authentication and Super Admin privileges
branchRouter.use(authenticate, requireSuperAdmin);

branchRouter.post(
  '/',
  branchUploadMiddleware,
  validateWithUploadCleanup({ body: createBranchBodySchema }),
  createBranchController,
);

branchRouter.get(
  '/',
  validate({ query: listBranchesQuerySchema }),
  listBranchesController,
);

branchRouter.get(
  '/:id',
  validate({ params: branchIdParamSchema }),
  getBranchByIdController,
);

branchRouter.patch(
  '/:id',
  validate({ params: branchIdParamSchema }),
  branchUploadMiddleware,
  validateWithUploadCleanup({ params: branchIdParamSchema, body: updateBranchBodySchema }),
  updateBranchController,
);

branchRouter.patch(
  '/:id/status',
  validate({ params: branchIdParamSchema, body: updateBranchStatusSchema }),
  updateBranchStatusController,
);

branchRouter.delete(
  '/:id',
  validate({ params: branchIdParamSchema }),
  deleteBranchController,
);

branchRouter.patch(
  '/:id/restore',
  validate({ params: branchIdParamSchema }),
  restoreBranchController,
);

branchRouter.delete(
  '/:id/certifications/:certificationId',
  validate({ params: certificationParamsSchema }),
  removeCertificationController,
);

// Authenticated private file delivery endpoints
branchRouter.get(
  '/:id/image',
  validate({ params: branchIdParamSchema }),
  getBranchImageController,
);

branchRouter.get(
  '/:id/certifications/:certificationId/download',
  validate({ params: certificationParamsSchema }),
  downloadCertificationController,
);
