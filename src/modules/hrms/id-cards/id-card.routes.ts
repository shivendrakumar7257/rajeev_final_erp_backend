import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { createHrmsDocumentUploadMiddleware } from '../documents/document.upload.js';
import {
  bulkGenerateIdCardsController,
  downloadBulkJobController,
  downloadIdCardController,
  downloadMyIdCardController,
  generateIdCardController,
  getBulkJobController,
  getIdCardController,
  getIdCardSettingsController,
  getMyIdCardController,
  listEmployeeIdCardsController,
  markLostIdCardController,
  publicVerifyIdCardController,
  regenerateIdCardController,
  replaceIdCardController,
  revokeIdCardController,
  uploadIdCardLogoController,
  uploadIdCardSignatureController,
  upsertIdCardSettingsController,
} from './id-card.controller.js';
import {
  bulkGenerateIdCardsBodySchema,
  bulkJobIdParamsSchema,
  idCardEmployeeIdParamsSchema,
  idCardIdParamsSchema,
  publicVerifyTokenParamsSchema,
  revokeIdCardBodySchema,
  upsertIdCardSettingsBodySchema,
} from './id-card.validation.js';

const brandingUpload = createHrmsDocumentUploadMiddleware('file');

export const idCardSettingsRouter = Router();
idCardSettingsRouter.use(authenticate, requireOnboardedUser);
idCardSettingsRouter.get('/', getIdCardSettingsController);
idCardSettingsRouter.put('/', validate({ body: upsertIdCardSettingsBodySchema }), upsertIdCardSettingsController);
idCardSettingsRouter.post('/logo', brandingUpload, uploadIdCardLogoController);
idCardSettingsRouter.post('/signature', brandingUpload, uploadIdCardSignatureController);

export const employeeIdCardsNestedRouter = Router();
employeeIdCardsNestedRouter.use(authenticate, requireOnboardedUser);
employeeIdCardsNestedRouter.post('/:employeeId/id-cards', validate({ params: idCardEmployeeIdParamsSchema }), generateIdCardController);
employeeIdCardsNestedRouter.get('/:employeeId/id-cards', validate({ params: idCardEmployeeIdParamsSchema }), listEmployeeIdCardsController);

export const idCardRouter = Router();
idCardRouter.use(authenticate, requireOnboardedUser);
// Static routes before dynamic /:cardId
idCardRouter.post('/bulk-generate', validate({ body: bulkGenerateIdCardsBodySchema }), bulkGenerateIdCardsController);
idCardRouter.get('/bulk-jobs/:jobId', validate({ params: bulkJobIdParamsSchema }), getBulkJobController);
idCardRouter.get('/bulk-jobs/:jobId/download', validate({ params: bulkJobIdParamsSchema }), downloadBulkJobController);

idCardRouter.get('/:cardId', validate({ params: idCardIdParamsSchema }), getIdCardController);
idCardRouter.get('/:cardId/download', validate({ params: idCardIdParamsSchema }), downloadIdCardController);
idCardRouter.post('/:cardId/regenerate', validate({ params: idCardIdParamsSchema }), regenerateIdCardController);
idCardRouter.post('/:cardId/revoke', validate({ params: idCardIdParamsSchema, body: revokeIdCardBodySchema }), revokeIdCardController);
idCardRouter.post('/:cardId/mark-lost', validate({ params: idCardIdParamsSchema, body: revokeIdCardBodySchema }), markLostIdCardController);
idCardRouter.post('/:cardId/replace', validate({ params: idCardIdParamsSchema, body: revokeIdCardBodySchema }), replaceIdCardController);

export const idCardSelfRouter = Router();
idCardSelfRouter.use(authenticate, requireOnboardedUser);
idCardSelfRouter.get('/id-card', getMyIdCardController);
idCardSelfRouter.get('/id-card/download', downloadMyIdCardController);

// Public verification endpoint with strict rate limiting & no authentication
export const publicIdCardVerifyRouter = Router();
const publicVerifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
publicIdCardVerifyRouter.get(
  '/employee-cards/verify/:token',
  publicVerifyLimiter,
  validate({ params: publicVerifyTokenParamsSchema }),
  publicVerifyIdCardController,
);
