import { Router, type NextFunction, type Request, type Response } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  createDocumentCategoryController,
  deleteDocumentCategoryController,
  deleteDocumentController,
  downloadDocumentController,
  downloadDocumentVersionController,
  downloadMyDocumentController,
  getDocumentCategoryController,
  getDocumentController,
  listDocumentCategoriesController,
  listDocumentVersionsController,
  listEmployeeDocumentsController,
  listExpiredDocumentsController,
  listExpiringDocumentsController,
  listMyDocumentsController,
  rejectDocumentVersionController,
  requestReuploadController,
  restoreDocumentCategoryController,
  restoreDocumentController,
  updateDocumentCategoryController,
  updateDocumentCategoryStatusController,
  uploadDocumentVersionController,
  uploadEmployeeDocumentController,
  uploadMyDocumentController,
  verifyDocumentVersionController,
} from './document.controller.js';
import { cleanupTempFile, hrmsDocumentUploadMiddleware } from './document.upload.js';
import {
  categoryStatusBodySchema,
  createDocumentCategoryBodySchema,
  docEmployeeIdParamsSchema,
  documentIdParamsSchema,
  documentVersionParamsSchema,
  expiringDocumentsQuerySchema,
  idParamsSchema,
  listDocumentCategoriesQuerySchema,
  listDocumentsQuerySchema,
  rejectDocumentVersionBodySchema,
  updateDocumentCategoryBodySchema,
  uploadDocumentBodySchema,
  uploadDocumentVersionBodySchema,
  verifyDocumentVersionBodySchema,
} from './document.validation.js';

function validateWithCleanup(schemas: Parameters<typeof validate>[0]) {
  const mw = validate(schemas);
  return (req: Request, res: Response, next: NextFunction) => {
    mw(req, res, (err?: unknown) => {
      if (err) void cleanupTempFile(req.file);
      next(err);
    });
  };
}

export const documentCategoryRouter = Router();
documentCategoryRouter.use(authenticate, requireOnboardedUser);
documentCategoryRouter.post('/', validate({ body: createDocumentCategoryBodySchema }), createDocumentCategoryController);
documentCategoryRouter.get('/', validate({ query: listDocumentCategoriesQuerySchema }), listDocumentCategoriesController);
documentCategoryRouter.get('/:id', validate({ params: idParamsSchema }), getDocumentCategoryController);
documentCategoryRouter.patch('/:id', validate({ params: idParamsSchema, body: updateDocumentCategoryBodySchema }), updateDocumentCategoryController);
documentCategoryRouter.patch('/:id/status', validate({ params: idParamsSchema, body: categoryStatusBodySchema }), updateDocumentCategoryStatusController);
documentCategoryRouter.delete('/:id', validate({ params: idParamsSchema }), deleteDocumentCategoryController);
documentCategoryRouter.patch('/:id/restore', validate({ params: idParamsSchema }), restoreDocumentCategoryController);

export const employeeDocumentsNestedRouter = Router();
employeeDocumentsNestedRouter.use(authenticate, requireOnboardedUser);
employeeDocumentsNestedRouter.post(
  '/:employeeId/documents',
  hrmsDocumentUploadMiddleware,
  validateWithCleanup({ params: docEmployeeIdParamsSchema, body: uploadDocumentBodySchema }),
  uploadEmployeeDocumentController,
);
employeeDocumentsNestedRouter.get(
  '/:employeeId/documents',
  validate({ params: docEmployeeIdParamsSchema, query: listDocumentsQuerySchema }),
  listEmployeeDocumentsController,
);

export const documentRouter = Router();
documentRouter.use(authenticate, requireOnboardedUser);
// Static routes registered BEFORE dynamic /:documentId routes!
documentRouter.get('/expiring', validate({ query: expiringDocumentsQuerySchema }), listExpiringDocumentsController);
documentRouter.get('/expired', validate({ query: expiringDocumentsQuerySchema }), listExpiredDocumentsController);

documentRouter.get('/:documentId', validate({ params: documentIdParamsSchema }), getDocumentController);
documentRouter.get('/:documentId/download', validate({ params: documentIdParamsSchema }), downloadDocumentController);
documentRouter.post(
  '/:documentId/versions',
  hrmsDocumentUploadMiddleware,
  validateWithCleanup({ params: documentIdParamsSchema, body: uploadDocumentVersionBodySchema }),
  uploadDocumentVersionController,
);
documentRouter.get('/:documentId/versions', validate({ params: documentIdParamsSchema }), listDocumentVersionsController);
documentRouter.get('/:documentId/versions/:versionId/download', validate({ params: documentVersionParamsSchema }), downloadDocumentVersionController);
documentRouter.post('/:documentId/versions/:versionId/verify', validate({ params: documentVersionParamsSchema, body: verifyDocumentVersionBodySchema }), verifyDocumentVersionController);
documentRouter.post('/:documentId/versions/:versionId/reject', validate({ params: documentVersionParamsSchema, body: rejectDocumentVersionBodySchema }), rejectDocumentVersionController);
documentRouter.post('/:documentId/versions/:versionId/request-reupload', validate({ params: documentVersionParamsSchema, body: rejectDocumentVersionBodySchema }), requestReuploadController);
documentRouter.delete('/:documentId', validate({ params: documentIdParamsSchema }), deleteDocumentController);
documentRouter.patch('/:documentId/restore', validate({ params: documentIdParamsSchema }), restoreDocumentController);

export const documentSelfRouter = Router();
documentSelfRouter.use(authenticate, requireOnboardedUser);
documentSelfRouter.get('/documents', validate({ query: listDocumentsQuerySchema }), listMyDocumentsController);
documentSelfRouter.post(
  '/documents',
  hrmsDocumentUploadMiddleware,
  validateWithCleanup({ body: uploadDocumentBodySchema }),
  uploadMyDocumentController,
);
documentSelfRouter.get('/documents/:documentId/download', validate({ params: documentIdParamsSchema }), downloadMyDocumentController);
