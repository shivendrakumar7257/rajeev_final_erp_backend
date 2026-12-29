import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { validatedBody, validatedQuery } from '../phase13/phase13.helpers.js';
import { probationService } from './probation.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');

const idParam = z.object({ id: uuid });
const listQuery = z.object({
  status: z
    .enum([
      'ACTIVE',
      'REVIEW_DUE',
      'EXTENSION_REQUESTED',
      'EXTENDED',
      'CONFIRMATION_PENDING',
      'CONFIRMED',
      'NOT_CONFIRMED',
      'CANCELLED',
    ])
    .optional(),
  branchId: uuid.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const createProbBody = z.object({
  startDate: isoDate.optional(),
  durationDays: z.number().int().min(1).max(365).optional(),
  reportingManagerId: uuid.optional(),
});
const reviewBody = z.object({
  reviewerRole: z.enum(['DEPARTMENT_HEAD', 'REPORTING_MANAGER', 'HR']),
  reviewDate: isoDate.optional(),
  recommendation: z.enum(['CONFIRM', 'EXTEND', 'NOT_CONFIRM']),
  feedback: z.string().trim().min(3).max(4000),
  rating: z.number().min(0).max(10).optional(),
});
const extendBody = z.object({
  newEndDate: isoDate,
  reason: z.string().trim().min(3).max(2000),
});
const confirmBody = z.object({
  confirmationDate: isoDate.optional(),
  remarks: z.string().trim().max(2000).optional(),
});
const notConfirmBody = z.object({
  reason: z.string().trim().min(3).max(2000),
});

export const probationSelfRouter = Router();
probationSelfRouter.use(authenticate, requireOnboardedUser);
probationSelfRouter.get('/probation', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My probation retrieved', await probationService.getMyProbation(req.auth!));
  } catch (err) {
    next(err);
  }
});

export const probationRouter = Router();
probationRouter.use(authenticate, requireOnboardedUser);

probationRouter.get('/', validate({ query: listQuery }), async (req, res, next) => {
  try {
    const data = await probationService.listProbations(
      req.auth!,
      validatedQuery<z.infer<typeof listQuery>>(res),
      'all',
    );
    sendSuccess(res, 200, 'Probations retrieved', data);
  } catch (err) {
    next(err);
  }
});

probationRouter.get('/upcoming', validate({ query: listQuery }), async (req, res, next) => {
  try {
    const data = await probationService.listProbations(
      req.auth!,
      validatedQuery<z.infer<typeof listQuery>>(res),
      'upcoming',
    );
    sendSuccess(res, 200, 'Upcoming probations retrieved', data);
  } catch (err) {
    next(err);
  }
});

probationRouter.get('/overdue', validate({ query: listQuery }), async (req, res, next) => {
  try {
    const data = await probationService.listProbations(
      req.auth!,
      validatedQuery<z.infer<typeof listQuery>>(res),
      'overdue',
    );
    sendSuccess(res, 200, 'Overdue probations retrieved', data);
  } catch (err) {
    next(err);
  }
});

probationRouter.post(
  '/:id/review',
  validate({ params: idParam, body: reviewBody }),
  async (req, res, next) => {
    try {
      const data = await probationService.submitReview(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof reviewBody>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Probation review submitted', data);
    } catch (err) {
      next(err);
    }
  },
);

probationRouter.post(
  '/:id/extend',
  validate({ params: idParam, body: extendBody }),
  async (req, res, next) => {
    try {
      const data = await probationService.extendProbation(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof extendBody>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Probation extended', data);
    } catch (err) {
      next(err);
    }
  },
);

probationRouter.post(
  '/:id/confirm',
  validate({ params: idParam, body: confirmBody }),
  async (req, res, next) => {
    try {
      const data = await probationService.confirmEmployee(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof confirmBody>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Employee confirmed', data);
    } catch (err) {
      next(err);
    }
  },
);

probationRouter.post(
  '/:id/not-confirm',
  validate({ params: idParam, body: notConfirmBody }),
  async (req, res, next) => {
    try {
      const body = validatedBody<z.infer<typeof notConfirmBody>>(res);
      const data = await probationService.markNotConfirmed(
        req.auth!,
        req.params.id as string,
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Probation marked not confirmed', data);
    } catch (err) {
      next(err);
    }
  },
);

probationRouter.get('/:id/history', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(
      res,
      200,
      'Probation history retrieved',
      await probationService.getProbationHistory(req.auth!, req.params.id as string),
    );
  } catch (err) {
    next(err);
  }
});

// Nested under /employees/:id/probation
export const employeeProbationNestedRouter = Router();
employeeProbationNestedRouter.use(authenticate, requireOnboardedUser);

employeeProbationNestedRouter.post(
  '/:id/probation',
  validate({ params: idParam, body: createProbBody }),
  async (req, res, next) => {
    try {
      const data = await probationService.createProbation(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof createProbBody>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Probation initialized', data);
    } catch (err) {
      next(err);
    }
  },
);

employeeProbationNestedRouter.get(
  '/:id/probation',
  validate({ params: idParam }),
  async (req, res, next) => {
    try {
      sendSuccess(
        res,
        200,
        'Employee probation retrieved',
        await probationService.getEmployeeProbation(req.auth!, req.params.id as string),
      );
    } catch (err) {
      next(err);
    }
  },
);
