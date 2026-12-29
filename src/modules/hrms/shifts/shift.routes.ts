import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { shiftService } from './shift.service.js';
import {
  assignShiftBranchesBodySchema,
  createRotationPatternBodySchema,
  createShiftBodySchema,
  createShiftVersionBodySchema,
  listShiftsQuerySchema,
  shiftBranchParamsSchema,
  shiftIdParamsSchema,
  updateShiftBodySchema,
  updateShiftStatusBodySchema,
} from './shift.validation.js';

function auditMeta(req: Express.Request, res: Express.Response) {
  const r = req as unknown as { ip?: string; header(n: string): string | undefined };
  const s = res as unknown as { locals: { requestId?: string } };
  return {
    requestId: s.locals.requestId ?? 'unknown',
    ipAddress: extractClientIp(r.ip),
    userAgent: extractUserAgent(r.header('user-agent')),
  };
}

export const shiftRouter = Router();
shiftRouter.use(authenticate, requireOnboardedUser);

shiftRouter.post(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ body: createShiftBodySchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.createShift(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof shiftService.createShift>[1],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Shift created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'READ'),
  validate({ query: listShiftsQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof shiftService.listShifts>[1];
      const data = await shiftService.listShifts(req.auth!, q);
      sendSuccess(res, 200, 'Shifts retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.get(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'READ'),
  validate({ params: shiftIdParamsSchema }),
  async (req, res, next) => {
    try {
      const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
      const data = await shiftService.getShiftById(req.auth!, String(req.params.id), branchId);
      sendSuccess(res, 200, 'Shift retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.patch(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ params: shiftIdParamsSchema, body: updateShiftBodySchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.updateShift(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof shiftService.updateShift>[2],
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Shift updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.patch(
  '/:id/status',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ params: shiftIdParamsSchema, body: updateShiftStatusBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { isActive: boolean };
      const data = await shiftService.updateShiftStatus(
        req.auth!,
        String(req.params.id),
        body.isActive,
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Shift status updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.delete(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ params: shiftIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.softDeleteShift(req.auth!, String(req.params.id), auditMeta(req, res));
      sendSuccess(res, 200, 'Shift deactivated and deleted successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.patch(
  '/:id/restore',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ params: shiftIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.restoreShift(req.auth!, String(req.params.id), auditMeta(req, res));
      sendSuccess(res, 200, 'Shift restored successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.post(
  '/:id/versions',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ params: shiftIdParamsSchema, body: createShiftVersionBodySchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.createShiftVersion(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof shiftService.createShiftVersion>[2],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Shift version created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.get(
  '/:id/versions',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'READ'),
  validate({ params: shiftIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.listShiftVersions(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Shift versions retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.post(
  '/:id/branches',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ params: shiftIdParamsSchema, body: assignShiftBranchesBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { branchIds: string[] };
      const data = await shiftService.assignBranches(
        req.auth!,
        String(req.params.id),
        body.branchIds,
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Shift branches updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.delete(
  '/:id/branches/:branchId',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ params: shiftBranchParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.removeBranch(
        req.auth!,
        String(req.params.id),
        String(req.params.branchId),
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Branch unassigned from shift successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.post(
  '/:id/rotation-patterns',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'WRITE'),
  validate({ params: shiftIdParamsSchema, body: createRotationPatternBodySchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.createRotationPattern(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof shiftService.createRotationPattern>[2],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Rotation pattern created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

shiftRouter.get(
  '/:id/rotation-patterns',
  hrmsAccessService.requireHrmsAccess('HR_SHIFT_MANAGEMENT', 'READ'),
  validate({ params: shiftIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await shiftService.listRotationPatterns(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Rotation patterns retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);
