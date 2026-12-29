import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { breakService } from './break.service.js';
import {
  breakEmployeeIdParamsSchema,
  breakTypeIdParamsSchema,
  breakTypeStatusBodySchema,
  createBreakTypeBodySchema,
  endBreakBodySchema,
  listBreaksQuerySchema,
  listBreakTypesQuerySchema,
  startBreakBodySchema,
  updateBreakTypeBodySchema,
} from './break.validation.js';

function auditMeta(req: Express.Request, res: Express.Response) {
  const r = req as unknown as { ip?: string; header(n: string): string | undefined };
  const s = res as unknown as { locals: { requestId?: string } };
  return {
    requestId: s.locals.requestId ?? 'unknown',
    ipAddress: extractClientIp(r.ip),
    userAgent: extractUserAgent(r.header('user-agent')),
  };
}

export const breakTypesRouter = Router();
breakTypesRouter.use(authenticate, requireOnboardedUser);

breakTypesRouter.post(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'WRITE'),
  validate({ body: createBreakTypeBodySchema }),
  async (req, res, next) => {
    try {
      const data = await breakService.createBreakType(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof breakService.createBreakType>[1],
      );
      sendSuccess(res, 201, 'Break type created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

breakTypesRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'READ'),
  validate({ query: listBreakTypesQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof breakService.listBreakTypes>[1];
      const data = await breakService.listBreakTypes(req.auth!, q);
      sendSuccess(res, 200, 'Break types retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

breakTypesRouter.get(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'READ'),
  validate({ params: breakTypeIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await breakService.getBreakTypeById(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Break type retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

breakTypesRouter.patch(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'WRITE'),
  validate({ params: breakTypeIdParamsSchema, body: updateBreakTypeBodySchema }),
  async (req, res, next) => {
    try {
      const data = await breakService.updateBreakType(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof breakService.updateBreakType>[2],
      );
      sendSuccess(res, 200, 'Break type updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

breakTypesRouter.patch(
  '/:id/status',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'WRITE'),
  validate({ params: breakTypeIdParamsSchema, body: breakTypeStatusBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { isActive: boolean };
      const data = await breakService.updateBreakType(req.auth!, String(req.params.id), {
        isActive: body.isActive,
      });
      sendSuccess(res, 200, 'Break type status updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

breakTypesRouter.delete(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'WRITE'),
  validate({ params: breakTypeIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await breakService.deleteBreakType(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Break type deleted successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

export const breaksSelfRouter = Router();
breaksSelfRouter.use(authenticate, requireOnboardedUser);

breaksSelfRouter.get('/break-types', async (req, res, next) => {
  try {
    const data = await breakService.getMyBreakTypes(req.auth!);
    sendSuccess(res, 200, 'Available break types retrieved successfully', data);
  } catch (err) {
    next(err);
  }
});

breaksSelfRouter.post(
  '/breaks/start',
  validate({ body: startBreakBodySchema }),
  async (req, res, next) => {
    try {
      const idempotencyKey = req.header('idempotency-key') ?? undefined;
      const result = await breakService.startBreak(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof breakService.startBreak>[1],
        idempotencyKey,
        auditMeta(req, res),
      );
      sendSuccess(res, result.statusCode, 'Break started successfully', result.body);
    } catch (err) {
      next(err);
    }
  },
);

breaksSelfRouter.post(
  '/breaks/end',
  validate({ body: endBreakBodySchema }),
  async (req, res, next) => {
    try {
      const idempotencyKey = req.header('idempotency-key') ?? undefined;
      const result = await breakService.endBreak(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof breakService.endBreak>[1],
        idempotencyKey,
        auditMeta(req, res),
      );
      sendSuccess(res, result.statusCode, 'Break ended successfully', result.body);
    } catch (err) {
      next(err);
    }
  },
);

breaksSelfRouter.get('/breaks/current', async (req, res, next) => {
  try {
    const data = await breakService.getMyCurrentBreak(req.auth!);
    sendSuccess(res, 200, 'Current break retrieved successfully', data);
  } catch (err) {
    next(err);
  }
});

breaksSelfRouter.get('/breaks/history', async (req, res, next) => {
  try {
    const data = await breakService.getMyBreakHistory(req.auth!);
    sendSuccess(res, 200, 'Break history retrieved successfully', data);
  } catch (err) {
    next(err);
  }
});

export const breaksHrRouter = Router();
breaksHrRouter.use(authenticate, requireOnboardedUser);

breaksHrRouter.get(
  '/active',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'READ'),
  validate({ query: listBreaksQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof breakService.listBreaksForHr>[1];
      const data = await breakService.listBreaksForHr(req.auth!, { ...q, activeOnly: true });
      sendSuccess(res, 200, 'Active breaks retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

breaksHrRouter.get(
  '/excess',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'READ'),
  validate({ query: listBreaksQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof breakService.listBreaksForHr>[1];
      const data = await breakService.listBreaksForHr(req.auth!, { ...q, isExcess: true });
      sendSuccess(res, 200, 'Excess breaks retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

breaksHrRouter.get(
  '/employees/:employeeId',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'READ'),
  validate({ params: breakEmployeeIdParamsSchema, query: listBreaksQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof breakService.listBreaksForHr>[1];
      const data = await breakService.listBreaksForHr(req.auth!, {
        ...q,
        employeeId: String(req.params.employeeId),
      });
      sendSuccess(res, 200, 'Employee breaks retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

breaksHrRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_BREAK_MANAGEMENT', 'READ'),
  validate({ query: listBreaksQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof breakService.listBreaksForHr>[1];
      const data = await breakService.listBreaksForHr(req.auth!, q);
      sendSuccess(res, 200, 'Breaks retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);
