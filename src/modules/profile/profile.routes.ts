import { Router } from 'express';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { getMeController, updateMeController } from './profile.controller.js';
import { updateProfileSchema } from './profile.validation.js';

const router = Router();

router.get('/me', authenticate, getMeController);
router.patch('/me', authenticate, validate({ body: updateProfileSchema }), updateMeController);

export const profileRouter = router;
