import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { listSessionsController, revokeSessionController } from './session.controller.js';
import { sessionIdParamsSchema } from './session.validation.js';

const router = Router();

router.get('/sessions', authenticate, listSessionsController);
router.delete(
  '/sessions/:sessionId',
  authenticate,
  validate({ params: sessionIdParamsSchema }),
  revokeSessionController,
);

export const sessionRouter = router;
