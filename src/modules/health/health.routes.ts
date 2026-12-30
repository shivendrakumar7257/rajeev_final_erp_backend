import { Router } from 'express';
import { livenessHandler, readinessHandler } from './health.controller.js';

const router = Router();

router.get('/', livenessHandler);
router.get('/live', livenessHandler);
router.get('/ready', readinessHandler);

export const healthRouter = router;
