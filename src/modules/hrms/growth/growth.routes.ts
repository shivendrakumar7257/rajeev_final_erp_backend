import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { validatedBody } from '../phase13/phase13.helpers.js';
import { growthService } from './growth.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const moneyStr = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Must be a valid positive number');

const idParam = z.object({ id: uuid });
const remarksBody = z.object({ remarks: z.string().trim().max(2000).optional() });
const rejectBody = z.object({ reason: z.string().trim().min(3).max(2000) });

const createPromotionSchema = z.object({
  employeeProfileId: uuid,
  toBranchId: uuid,
  toDepartmentId: uuid,
  toDesignationId: uuid,
  effectiveDate: isoDate,
  reason: z.string().trim().min(3).max(2000),
});

const previewIncrementSchema = z.object({
  employeeProfileId: uuid,
  incrementType: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
  incrementValue: moneyStr,
  effectiveDate: isoDate,
});

const createIncrementSchema = previewIncrementSchema.extend({
  reason: z.string().trim().min(3).max(2000),
});

const createTransferSchema = z.object({
  employeeProfileId: uuid,
  transferType: z.enum(['TEMPORARY', 'PERMANENT']),
  toBranchId: uuid,
  toDepartmentId: uuid,
  toDesignationId: uuid,
  toManagerId: uuid.optional(),
  effectiveDate: isoDate,
  endDate: isoDate.optional(),
  reason: z.string().trim().min(3).max(2000),
});

export const promotionsRouter = Router();
promotionsRouter.use(authenticate, requireOnboardedUser);

promotionsRouter.post('/', validate({ body: createPromotionSchema }), async (req, res, next) => {
  try {
    const data = await growthService.createPromotion(
      req.auth!,
      validatedBody<z.infer<typeof createPromotionSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Promotion request created', data);
  } catch (err) {
    next(err);
  }
});

promotionsRouter.get('/', async (req, res, next) => {
  try {
    const empId = typeof req.query.employeeProfileId === 'string' ? req.query.employeeProfileId : undefined;
    sendSuccess(res, 200, 'Promotions retrieved', await growthService.listPromotions(req.auth!, empId));
  } catch (err) {
    next(err);
  }
});

promotionsRouter.post(
  '/:id/approve',
  validate({ params: idParam, body: remarksBody }),
  async (req, res, next) => {
    try {
      const data = await growthService.approvePromotion(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof remarksBody>>(res)?.remarks,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Promotion approved', data);
    } catch (err) {
      next(err);
    }
  },
);

promotionsRouter.post(
  '/:id/reject',
  validate({ params: idParam, body: rejectBody }),
  async (req, res, next) => {
    try {
      const data = await growthService.rejectPromotion(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof rejectBody>>(res).reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Promotion rejected', data);
    } catch (err) {
      next(err);
    }
  },
);

// Increments (/increments)
export const incrementsRouter = Router();
incrementsRouter.use(authenticate, requireOnboardedUser);

incrementsRouter.post('/preview', validate({ body: previewIncrementSchema }), async (req, res, next) => {
  try {
    const data = await growthService.previewIncrement(
      req.auth!,
      validatedBody<z.infer<typeof previewIncrementSchema>>(res),
    );
    sendSuccess(res, 200, 'Increment preview calculated', data);
  } catch (err) {
    next(err);
  }
});

incrementsRouter.post('/', validate({ body: createIncrementSchema }), async (req, res, next) => {
  try {
    const data = await growthService.createIncrement(
      req.auth!,
      validatedBody<z.infer<typeof createIncrementSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Increment request created', data);
  } catch (err) {
    next(err);
  }
});

incrementsRouter.get('/', async (req, res, next) => {
  try {
    const empId = typeof req.query.employeeProfileId === 'string' ? req.query.employeeProfileId : undefined;
    sendSuccess(res, 200, 'Increments retrieved', await growthService.listIncrements(req.auth!, empId));
  } catch (err) {
    next(err);
  }
});

incrementsRouter.post(
  '/:id/approve',
  validate({ params: idParam, body: remarksBody }),
  async (req, res, next) => {
    try {
      const data = await growthService.approveIncrement(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof remarksBody>>(res)?.remarks,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Increment approved', data);
    } catch (err) {
      next(err);
    }
  },
);

incrementsRouter.post(
  '/:id/reject',
  validate({ params: idParam, body: rejectBody }),
  async (req, res, next) => {
    try {
      const data = await growthService.rejectIncrement(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof rejectBody>>(res).reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Increment rejected', data);
    } catch (err) {
      next(err);
    }
  },
);

// Transfers (/transfers)
export const transfersRouter = Router();
transfersRouter.use(authenticate, requireOnboardedUser);

transfersRouter.post('/', validate({ body: createTransferSchema }), async (req, res, next) => {
  try {
    const data = await growthService.createTransfer(
      req.auth!,
      validatedBody<z.infer<typeof createTransferSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Transfer request created', data);
  } catch (err) {
    next(err);
  }
});

transfersRouter.get('/', async (req, res, next) => {
  try {
    const empId = typeof req.query.employeeProfileId === 'string' ? req.query.employeeProfileId : undefined;
    sendSuccess(res, 200, 'Transfers retrieved', await growthService.listTransfers(req.auth!, empId));
  } catch (err) {
    next(err);
  }
});

transfersRouter.post(
  '/:id/approve',
  validate({ params: idParam, body: remarksBody }),
  async (req, res, next) => {
    try {
      const data = await growthService.approveTransfer(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof remarksBody>>(res)?.remarks,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Transfer approved', data);
    } catch (err) {
      next(err);
    }
  },
);

transfersRouter.post(
  '/:id/reject',
  validate({ params: idParam, body: rejectBody }),
  async (req, res, next) => {
    try {
      const data = await growthService.rejectTransfer(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof rejectBody>>(res).reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Transfer rejected', data);
    } catch (err) {
      next(err);
    }
  },
);

transfersRouter.post(
  '/:id/cancel',
  validate({ params: idParam, body: remarksBody }),
  async (req, res, next) => {
    try {
      const data = await growthService.cancelTransfer(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof remarksBody>>(res)?.remarks,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Transfer cancelled', data);
    } catch (err) {
      next(err);
    }
  },
);

// Employment history nested under /employees/:id/employment-history & /me/employment-history
export const employeeHistoryNestedRouter = Router();
employeeHistoryNestedRouter.use(authenticate, requireOnboardedUser);
employeeHistoryNestedRouter.get(
  '/:id/employment-history',
  validate({ params: idParam }),
  async (req, res, next) => {
    try {
      sendSuccess(
        res,
        200,
        'Employment history retrieved',
        await growthService.getEmploymentHistory(req.auth!, req.params.id as string),
      );
    } catch (err) {
      next(err);
    }
  },
);

export const growthSelfRouter = Router();
growthSelfRouter.use(authenticate, requireOnboardedUser);
growthSelfRouter.get('/employment-history', async (req, res, next) => {
  try {
    sendSuccess(
      res,
      200,
      'My employment history retrieved',
      await growthService.getMyEmploymentHistory(req.auth!),
    );
  } catch (err) {
    next(err);
  }
});
