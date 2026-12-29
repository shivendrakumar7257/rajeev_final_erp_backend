import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { validatedBody } from '../phase13/phase13.helpers.js';
import { announcementService } from './announcement.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const idParam = z.object({ id: uuid });

const createSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().min(3).max(10000),
  announcementType: z.enum(['ANNOUNCEMENT', 'CIRCULAR', 'POLICY_UPDATE', 'MEMO']).optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  isPinned: z.boolean().optional(),
  requiresAcknowledgment: z.boolean().optional(),
  notifyEmail: z.boolean().optional(),
  notifyInApp: z.boolean().optional(),
  publishAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
  audiences: z
    .array(
      z.object({
        audienceType: z.enum(['ORGANIZATION', 'BRANCH', 'DEPARTMENT', 'DESIGNATION', 'EMPLOYEE']),
        targetId: uuid.optional(),
      }),
    )
    .min(1)
    .max(50),
});

const updateSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().min(3).max(10000).optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).optional(),
  isPinned: z.boolean().optional(),
  expiresAt: z.string().datetime().optional(),
});

export const announcementsRouter = Router();
announcementsRouter.use(authenticate, requireOnboardedUser);

announcementsRouter.post('/', validate({ body: createSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Announcement created', await announcementService.createAnnouncement(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

announcementsRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Announcements retrieved', await announcementService.listAnnouncements(req.auth!));
  } catch (err) {
    next(err);
  }
});

announcementsRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Announcement retrieved', await announcementService.getAnnouncementById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

announcementsRouter.patch('/:id', validate({ params: idParam, body: updateSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Announcement updated', await announcementService.updateAnnouncement(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

for (const action of ['submit', 'approve', 'publish', 'archive'] as const) {
  announcementsRouter.post(`/:id/${action}`, validate({ params: idParam }), async (req, res, next) => {
    try {
      sendSuccess(res, 200, `Announcement ${action} succeeded`, await announcementService.transitionAnnouncement(req.auth!, req.params.id as string, action, getAuditMeta(req, res)));
    } catch (err) {
      next(err);
    }
  });
}

announcementsRouter.get('/:id/read-status', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Read status retrieved', await announcementService.getReadStatus(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

announcementsRouter.get('/:id/history', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Announcement history retrieved', await announcementService.getHistory(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

// Self-service
export const announcementsSelfRouter = Router();
announcementsSelfRouter.use(authenticate, requireOnboardedUser);

announcementsSelfRouter.get('/announcements/unread-count', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Unread announcement count retrieved', await announcementService.getMyUnreadCount(req.auth!));
  } catch (err) {
    next(err);
  }
});

announcementsSelfRouter.get('/announcements', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My announcements retrieved', await announcementService.getMyAnnouncements(req.auth!));
  } catch (err) {
    next(err);
  }
});

announcementsSelfRouter.post('/announcements/:id/read', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Announcement marked read', await announcementService.markRead(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

announcementsSelfRouter.post('/announcements/:id/acknowledge', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Announcement acknowledged', await announcementService.acknowledge(req.auth!, req.params.id as string, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});
