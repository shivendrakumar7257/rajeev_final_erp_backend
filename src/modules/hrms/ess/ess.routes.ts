import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { UUID_REGEX } from '../hrms.constants.js';
import { essService } from './ess.service.js';

const idParam = z.object({ id: z.string().regex(UUID_REGEX, 'Must be a valid UUID') });

export const essSelfRouter = Router();
essSelfRouter.use(authenticate, requireOnboardedUser);

essSelfRouter.get('/dashboard', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My dashboard retrieved', await essService.getMyDashboard(req.auth!));
  } catch (err) { next(err); }
});

essSelfRouter.get('/notifications/unread-count', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Unread notification count retrieved', await essService.getMyUnreadNotificationCount(req.auth!));
  } catch (err) { next(err); }
});

essSelfRouter.post('/notifications/read-all', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'All notifications marked read', await essService.markAllNotificationsRead(req.auth!));
  } catch (err) { next(err); }
});

essSelfRouter.post('/notifications/:id/read', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Notification marked read', await essService.markNotificationRead(req.auth!, req.params.id as string));
  } catch (err) { next(err); }
});

essSelfRouter.get('/notifications', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My notifications retrieved', await essService.getMyNotifications(req.auth!));
  } catch (err) { next(err); }
});

essSelfRouter.get('/request-summary', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My request summary retrieved', await essService.getMyRequestSummary(req.auth!));
  } catch (err) { next(err); }
});

essSelfRouter.get('/navigation', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My navigation retrieved', await essService.getMyNavigation(req.auth!));
  } catch (err) { next(err); }
});
