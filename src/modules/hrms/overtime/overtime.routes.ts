import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { overtimeService } from './overtime.service.js';
import {
  approveOvertimeBodySchema,
  createOvertimePolicyBodySchema,
  createOvertimeRequestBodySchema,
  overtimeIdParamsSchema,
  overtimeListQuerySchema,
  overtimeVersionInputSchema,
  overtimeVersionParamsSchema,
  rejectOvertimeBodySchema,
  updateOvertimePolicyBodySchema,
} from './overtime.validation.js';

export const overtimePolicyRouter = Router();
overtimePolicyRouter.use(authenticate, requireOnboardedUser);

overtimePolicyRouter.post(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_POLICY', 'WRITE'),
  validate({ body: createOvertimePolicyBodySchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.createPolicy(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof overtimeService.createPolicy>[1],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Overtime policy created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimePolicyRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_POLICY', 'READ'),
  async (req, res, next) => {
    try {
      const data = await overtimeService.listPolicies(req.auth!);
      sendSuccess(res, 200, 'Overtime policies fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimePolicyRouter.get(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_POLICY', 'READ'),
  validate({ params: overtimeIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.getPolicyById(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Overtime policy fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimePolicyRouter.patch(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_POLICY', 'WRITE'),
  validate({ params: overtimeIdParamsSchema, body: updateOvertimePolicyBodySchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.updatePolicy(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof overtimeService.updatePolicy>[2],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Overtime policy updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimePolicyRouter.post(
  '/:id/versions',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_POLICY', 'WRITE'),
  validate({ params: overtimeIdParamsSchema, body: overtimeVersionInputSchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.createPolicyVersion(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof overtimeService.createPolicyVersion>[2],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Overtime policy version created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimePolicyRouter.post(
  '/:id/versions/:versionId/publish',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_POLICY', 'WRITE'),
  validate({ params: overtimeVersionParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.publishPolicyVersion(
        req.auth!,
        String(req.params.id),
        String(req.params.versionId),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Overtime policy version published successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

export const overtimeSelfRouter = Router();
overtimeSelfRouter.use(authenticate, requireOnboardedUser);

overtimeSelfRouter.get('/overtime', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My overtime records fetched', await overtimeService.listSelf(req.auth!));
  } catch (err) {
    next(err);
  }
});

overtimeSelfRouter.get('/overtime/eligible', async (req, res, next) => {
  try {
    const items = await overtimeService.listSelf(req.auth!);
    sendSuccess(res, 200, 'Eligible overtime records fetched', items.filter((r) => r.eligibleOvertimeSeconds > 0));
  } catch (err) {
    next(err);
  }
});

overtimeSelfRouter.post(
  '/overtime/requests',
  validate({ body: createOvertimeRequestBodySchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.submitRequest(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof overtimeService.submitRequest>[1],
        true,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Overtime request submitted successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimeSelfRouter.get('/overtime/requests', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My overtime requests fetched', await overtimeService.listSelfRequests(req.auth!));
  } catch (err) {
    next(err);
  }
});

overtimeSelfRouter.post(
  '/overtime/requests/:id/withdraw',
  validate({ params: overtimeIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.withdrawSelf(req.auth!, String(req.params.id), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Overtime request withdrawn successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimeSelfRouter.get('/overtime/monthly-summary', async (req, res, next) => {
  try {
    const now = new Date();
    const year = Number(req.query.year ?? now.getUTCFullYear());
    const month = Number(req.query.month ?? now.getUTCMonth() + 1);
    const data = await overtimeService.getSelfMonthlySummary(req.auth!, year, month);
    sendSuccess(res, 200, 'Monthly overtime summary fetched', data);
  } catch (err) {
    next(err);
  }
});

overtimeSelfRouter.get('/comp-off/balance', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Compensatory off balance fetched', await overtimeService.getMyCompOffBalance(req.auth!));
  } catch (err) {
    next(err);
  }
});

overtimeSelfRouter.get('/comp-off/history', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Compensatory off history fetched', await overtimeService.getMyCompOffHistory(req.auth!));
  } catch (err) {
    next(err);
  }
});

export const overtimeHrRouter = Router();
overtimeHrRouter.use(authenticate, requireOnboardedUser);

// Static routes BEFORE /:id
overtimeHrRouter.get(
  '/dashboard',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_MANAGEMENT', 'READ'),
  async (req, res, next) => {
    try {
      sendSuccess(res, 200, 'Overtime dashboard fetched', await overtimeService.getDashboard(req.auth!));
    } catch (err) {
      next(err);
    }
  },
);

overtimeHrRouter.get(
  '/reports',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_MANAGEMENT', 'READ'),
  validate({ query: overtimeListQuerySchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.listForHr(
        req.auth!,
        res.locals.validated!.query as Parameters<typeof overtimeService.listForHr>[1],
      );
      sendSuccess(res, 200, 'Overtime reports fetched', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimeHrRouter.get(
  '/export',
  hrmsAccessService.requireHrmsAccess('HR_PHASE10_REPORT_EXPORT', 'READ'),
  async (req, res, next) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format : 'csv';
      const format = rawFormat.toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
      const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
      const exported = await overtimeService.exportOvertime(req.auth!, format, branchId, getAuditMeta(req, res));
      res.setHeader('Content-Type', exported.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${exported.fileName}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(exported.buffer);
    } catch (err) {
      next(err);
    }
  },
);

overtimeHrRouter.post(
  '/requests',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_MANAGEMENT', 'WRITE'),
  validate({ body: createOvertimeRequestBodySchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.submitRequest(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof overtimeService.submitRequest>[1],
        false,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Overtime request created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimeHrRouter.post(
  '/requests/:id/approve',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_APPROVAL', 'WRITE'),
  validate({ params: overtimeIdParamsSchema, body: approveOvertimeBodySchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.approveByHr(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof overtimeService.approveByHr>[2],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Overtime request approved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimeHrRouter.post(
  '/requests/:id/reject',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_APPROVAL', 'WRITE'),
  validate({ params: overtimeIdParamsSchema, body: rejectOvertimeBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { reason: string };
      const data = await overtimeService.rejectByHr(req.auth!, String(req.params.id), body.reason, getAuditMeta(req, res));
      sendSuccess(res, 200, 'Overtime request rejected successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimeHrRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_MANAGEMENT', 'READ'),
  validate({ query: overtimeListQuerySchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.listForHr(
        req.auth!,
        res.locals.validated!.query as Parameters<typeof overtimeService.listForHr>[1],
      );
      sendSuccess(res, 200, 'Overtime records fetched', data);
    } catch (err) {
      next(err);
    }
  },
);

overtimeHrRouter.get(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_OVERTIME_MANAGEMENT', 'READ'),
  validate({ params: overtimeIdParamsSchema }),
  async (req, res, next) => {
    try {
      sendSuccess(res, 200, 'Overtime record fetched', await overtimeService.getForHrById(req.auth!, String(req.params.id)));
    } catch (err) {
      next(err);
    }
  },
);

export const compOffHrRouter = Router();
compOffHrRouter.use(authenticate, requireOnboardedUser);

compOffHrRouter.get(
  '/expiring',
  hrmsAccessService.requireHrmsAccess('HR_COMP_OFF_MANAGEMENT', 'READ'),
  async (req, res, next) => {
    try {
      const days = Number(req.query.days ?? 30) || 30;
      sendSuccess(res, 200, 'Expiring compensatory off credits fetched', await overtimeService.getExpiringCompOff(req.auth!, days));
    } catch (err) {
      next(err);
    }
  },
);

compOffHrRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_COMP_OFF_MANAGEMENT', 'READ'),
  async (req, res, next) => {
    try {
      const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
      sendSuccess(res, 200, 'Compensatory off credits fetched', await overtimeService.listCompOffHr(req.auth!, branchId));
    } catch (err) {
      next(err);
    }
  },
);

compOffHrRouter.post(
  '/:id/approve',
  hrmsAccessService.requireHrmsAccess('HR_COMP_OFF_APPROVAL', 'WRITE'),
  validate({ params: overtimeIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await overtimeService.approveCompOff(req.auth!, String(req.params.id), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Compensatory off credit approved', data);
    } catch (err) {
      next(err);
    }
  },
);

compOffHrRouter.post(
  '/:id/reject',
  hrmsAccessService.requireHrmsAccess('HR_COMP_OFF_APPROVAL', 'WRITE'),
  validate({ params: overtimeIdParamsSchema, body: rejectOvertimeBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { reason: string };
      const data = await overtimeService.rejectCompOff(req.auth!, String(req.params.id), body.reason, getAuditMeta(req, res));
      sendSuccess(res, 200, 'Compensatory off credit rejected', data);
    } catch (err) {
      next(err);
    }
  },
);
