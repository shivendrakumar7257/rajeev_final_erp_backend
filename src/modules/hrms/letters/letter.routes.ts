import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  createLetterTemplateController,
  downloadLetterController,
  downloadMyLetterController,
  getLetterTemplateController,
  issueLetterController,
  listEmployeeLettersController,
  listLetterTemplatesController,
  listMyLettersController,
  previewLetterController,
  revokeLetterController,
  updateLetterTemplateController,
} from './letter.controller.js';
import {
  createLetterTemplateBodySchema,
  letterEmployeeIdParamsSchema,
  letterIdParamsSchema,
  previewOrIssueLetterBodySchema,
  revokeLetterBodySchema,
  updateLetterTemplateBodySchema,
} from './letter.validation.js';

export const letterTemplateRouter = Router();
letterTemplateRouter.use(authenticate, requireOnboardedUser);
letterTemplateRouter.post('/', validate({ body: createLetterTemplateBodySchema }), createLetterTemplateController);
letterTemplateRouter.get('/', listLetterTemplatesController);
letterTemplateRouter.get('/:id', validate({ params: letterIdParamsSchema }), getLetterTemplateController);
letterTemplateRouter.patch('/:id', validate({ params: letterIdParamsSchema, body: updateLetterTemplateBodySchema }), updateLetterTemplateController);

export const employeeLettersNestedRouter = Router();
employeeLettersNestedRouter.use(authenticate, requireOnboardedUser);
employeeLettersNestedRouter.post('/:employeeId/letters/preview', validate({ params: letterEmployeeIdParamsSchema, body: previewOrIssueLetterBodySchema }), previewLetterController);
employeeLettersNestedRouter.post('/:employeeId/letters/issue', validate({ params: letterEmployeeIdParamsSchema, body: previewOrIssueLetterBodySchema }), issueLetterController);
employeeLettersNestedRouter.get('/:employeeId/letters', validate({ params: letterEmployeeIdParamsSchema }), listEmployeeLettersController);

export const letterRouter = Router();
letterRouter.use(authenticate, requireOnboardedUser);
letterRouter.get('/:id/download', validate({ params: letterIdParamsSchema }), downloadLetterController);
letterRouter.post('/:id/revoke', validate({ params: letterIdParamsSchema, body: revokeLetterBodySchema }), revokeLetterController);

export const letterSelfRouter = Router();
letterSelfRouter.use(authenticate, requireOnboardedUser);
letterSelfRouter.get('/letters', listMyLettersController);
letterSelfRouter.get('/letters/:id/download', validate({ params: letterIdParamsSchema }), downloadMyLetterController);
