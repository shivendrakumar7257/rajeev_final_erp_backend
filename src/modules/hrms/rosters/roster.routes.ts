import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { rosterService } from './roster.service.js';
import {
  bulkRosterEntriesBodySchema,
  cancelRosterBodySchema,
  createRosterBodySchema,
  createRosterEntryBodySchema,
  createShiftSwapBodySchema,
  listRostersQuerySchema,
  listShiftSwapsQuerySchema,
  myRosterQuerySchema,
  replaceRosterEntryBodySchema,
  rosterCalendarQuerySchema,
  rosterEntryParamsSchema,
  rosterIdParamsSchema,
  swapIdParamsSchema,
  swapNoteBodySchema,
  updateRosterBodySchema,
  updateRosterEntryBodySchema,
} from './roster.validation.js';

function auditMeta(req: Express.Request, res: Express.Response) {
  const r = req as unknown as { ip?: string; header(n: string): string | undefined };
  const s = res as unknown as { locals: { requestId?: string } };
  return {
    requestId: s.locals.requestId ?? 'unknown',
    ipAddress: extractClientIp(r.ip),
    userAgent: extractUserAgent(r.header('user-agent')),
  };
}

export const rosterRouter = Router();
rosterRouter.use(authenticate, requireOnboardedUser);

// Static route BEFORE /:id
rosterRouter.get(
  '/calendar',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'READ'),
  validate({ query: rosterCalendarQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof rosterService.getRosterCalendar>[1];
      const data = await rosterService.getRosterCalendar(req.auth!, q);
      sendSuccess(res, 200, 'Roster calendar retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.post(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'WRITE'),
  validate({ body: createRosterBodySchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.createRoster(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof rosterService.createRoster>[1],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Duty roster created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'READ'),
  validate({ query: listRostersQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof rosterService.listRosters>[1];
      const data = await rosterService.listRosters(req.auth!, q);
      sendSuccess(res, 200, 'Duty rosters retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.get(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'READ'),
  validate({ params: rosterIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.getRosterById(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Duty roster retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.patch(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'WRITE'),
  validate({ params: rosterIdParamsSchema, body: updateRosterBodySchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.updateRoster(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof rosterService.updateRoster>[2],
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Duty roster updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.post(
  '/:id/entries/bulk',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'WRITE'),
  validate({ params: rosterIdParamsSchema, body: bulkRosterEntriesBodySchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.addBulkRosterEntries(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof rosterService.addBulkRosterEntries>[2],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Roster entries assigned successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.post(
  '/:id/entries',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'WRITE'),
  validate({ params: rosterIdParamsSchema, body: createRosterEntryBodySchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.addRosterEntry(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof rosterService.addRosterEntry>[2],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Roster entry added successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.patch(
  '/:id/entries/:entryId',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'WRITE'),
  validate({ params: rosterEntryParamsSchema, body: updateRosterEntryBodySchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.updateRosterEntry(
        req.auth!,
        String(req.params.id),
        String(req.params.entryId),
        res.locals.validated!.body as Parameters<typeof rosterService.updateRosterEntry>[3],
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Roster entry updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.delete(
  '/:id/entries/:entryId',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'WRITE'),
  validate({ params: rosterEntryParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.deleteRosterEntry(
        req.auth!,
        String(req.params.id),
        String(req.params.entryId),
      );
      sendSuccess(res, 200, 'Roster entry deleted successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.post(
  '/:id/entries/:entryId/replace',
  hrmsAccessService.requireHrmsAccess('HR_ROSTER_APPROVAL', 'WRITE'),
  validate({ params: rosterEntryParamsSchema, body: replaceRosterEntryBodySchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.replaceEntry(
        req.auth!,
        String(req.params.id),
        String(req.params.entryId),
        res.locals.validated!.body as Parameters<typeof rosterService.replaceEntry>[3],
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Duty replaced successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.post(
  '/:id/check-conflicts',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'READ'),
  validate({ params: rosterIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.checkConflicts(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Conflict check completed', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.post(
  '/:id/publish',
  hrmsAccessService.requireHrmsAccess('HR_ROSTER_APPROVAL', 'WRITE'),
  validate({ params: rosterIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.publishRoster(req.auth!, String(req.params.id), auditMeta(req, res));
      sendSuccess(res, 200, 'Duty roster published successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.post(
  '/:id/cancel',
  hrmsAccessService.requireHrmsAccess('HR_ROSTER_APPROVAL', 'WRITE'),
  validate({ params: rosterIdParamsSchema, body: cancelRosterBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { reason: string };
      const data = await rosterService.cancelRoster(
        req.auth!,
        String(req.params.id),
        body.reason,
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Duty roster cancelled successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterRouter.get(
  '/:id/history',
  hrmsAccessService.requireHrmsAccess('HR_DUTY_ROSTER', 'READ'),
  validate({ params: rosterIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.getRosterHistory(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Roster history retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

// Self-service roster & shift swaps mounted under /api/v1/hrms/me
export const rosterSelfRouter = Router();
rosterSelfRouter.use(authenticate, requireOnboardedUser);

rosterSelfRouter.get('/roster/today', async (req, res, next) => {
  try {
    const data = await rosterService.getMyRosterToday(req.auth!);
    sendSuccess(res, 200, 'Today roster retrieved successfully', data);
  } catch (err) {
    next(err);
  }
});

rosterSelfRouter.get(
  '/roster',
  validate({ query: myRosterQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof rosterService.getMyRoster>[1];
      const data = await rosterService.getMyRoster(req.auth!, q);
      sendSuccess(res, 200, 'My roster retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterSelfRouter.post(
  '/shift-swaps',
  validate({ body: createShiftSwapBodySchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.createShiftSwapRequest(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof rosterService.createShiftSwapRequest>[1],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Shift swap request submitted successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterSelfRouter.get('/shift-swaps', async (req, res, next) => {
  try {
    const data = await rosterService.listMyShiftSwaps(req.auth!);
    sendSuccess(res, 200, 'My shift swaps retrieved successfully', data);
  } catch (err) {
    next(err);
  }
});

rosterSelfRouter.post(
  '/shift-swaps/:id/accept',
  validate({ params: swapIdParamsSchema, body: swapNoteBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { note?: string } | undefined;
      const data = await rosterService.respondToMyShiftSwap(
        req.auth!,
        String(req.params.id),
        'ACCEPT',
        body?.note,
      );
      sendSuccess(res, 200, 'Shift swap accepted and sent for approval', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterSelfRouter.post(
  '/shift-swaps/:id/reject',
  validate({ params: swapIdParamsSchema, body: swapNoteBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { note?: string } | undefined;
      const data = await rosterService.respondToMyShiftSwap(
        req.auth!,
        String(req.params.id),
        'REJECT',
        body?.note,
      );
      sendSuccess(res, 200, 'Shift swap rejected', data);
    } catch (err) {
      next(err);
    }
  },
);

rosterSelfRouter.post(
  '/shift-swaps/:id/cancel',
  validate({ params: swapIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await rosterService.respondToMyShiftSwap(
        req.auth!,
        String(req.params.id),
        'CANCEL',
      );
      sendSuccess(res, 200, 'Shift swap cancelled', data);
    } catch (err) {
      next(err);
    }
  },
);

// HR shift swap approvals mounted under /api/v1/hrms/shift-swaps
export const shiftSwapHrRouter = Router();
shiftSwapHrRouter.use(authenticate, requireOnboardedUser);

shiftSwapHrRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_SWAP_APPROVAL', 'READ'),
  validate({ query: listShiftSwapsQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof rosterService.listShiftSwapsForHr>[1];
      const data = await rosterService.listShiftSwapsForHr(req.auth!, q);
      sendSuccess(res, 200, 'Shift swap requests retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftSwapHrRouter.post(
  '/:id/approve',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_SWAP_APPROVAL', 'WRITE'),
  validate({ params: swapIdParamsSchema, body: swapNoteBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { note?: string } | undefined;
      const data = await rosterService.reviewShiftSwap(
        req.auth!,
        String(req.params.id),
        'APPROVE',
        body?.note,
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Shift swap approved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftSwapHrRouter.post(
  '/:id/reject',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_SWAP_APPROVAL', 'WRITE'),
  validate({ params: swapIdParamsSchema, body: swapNoteBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { note?: string } | undefined;
      const data = await rosterService.reviewShiftSwap(
        req.auth!,
        String(req.params.id),
        'REJECT',
        body?.note,
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Shift swap rejected successfully', data);
    } catch (err) {
      next(err);
    }
  },
);
