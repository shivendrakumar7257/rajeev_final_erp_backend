import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { validatedBody, validatedQuery } from '../phase13/phase13.helpers.js';
import { performanceService } from './performance.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const idParam = z.object({ id: uuid });

const createCycleSchema = z.object({
  cycleCode: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(160),
  cycleType: z.enum(['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'CUSTOM']),
  startDate: isoDate,
  endDate: isoDate,
  selfReviewDue: isoDate.optional(),
  managerReviewDue: isoDate.optional(),
  hrReviewDue: isoDate.optional(),
  description: z.string().trim().max(2000).optional(),
});

const updateCycleSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  status: z
    .enum([
      'DRAFT',
      'ACTIVE',
      'SELF_REVIEW_OPEN',
      'MANAGER_REVIEW_OPEN',
      'HR_REVIEW_OPEN',
      'COMPLETED',
      'ARCHIVED',
    ])
    .optional(),
  selfReviewDue: isoDate.optional(),
  managerReviewDue: isoDate.optional(),
  hrReviewDue: isoDate.optional(),
  description: z.string().trim().max(2000).optional(),
});

const createTemplateSchema = z.object({
  templateCode: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(160),
  departmentId: uuid.optional(),
  designationId: uuid.optional(),
  description: z.string().trim().max(2000).optional(),
  criteria: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(160),
        description: z.string().trim().max(1000).optional(),
        weight: z.number().positive().max(100),
        minScore: z.number().min(0).optional(),
        maxScore: z.number().positive().max(100).optional(),
      }),
    )
    .min(1)
    .max(30),
});

const createGoalSchema = z.object({
  cycleId: uuid,
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).optional(),
  kpis: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(160),
        description: z.string().trim().max(1000).optional(),
        targetValue: z.union([z.number(), z.string()]),
        measurementUnit: z.string().trim().min(1).max(40),
        weight: z.number().positive().max(100),
        minScore: z.number().min(0).optional(),
        maxScore: z.number().positive().max(100).optional(),
      }),
    )
    .min(1)
    .max(20),
});

const createReviewSchema = z.object({
  cycleId: uuid,
  templateId: uuid.optional(),
  employeeProfileId: uuid,
  reviewerId: uuid.optional(),
  hrReviewerId: uuid.optional(),
});

const reviewListQuery = z.object({
  cycleId: uuid.optional(),
  status: z
    .enum([
      'DRAFT',
      'SELF_REVIEW_SUBMITTED',
      'MANAGER_REVIEW_SUBMITTED',
      'HR_REVIEW_SUBMITTED',
      'FINALIZED',
      'ACKNOWLEDGED',
    ])
    .optional(),
  branchId: uuid.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const responsesBodySchema = z.object({
  responses: z
    .array(
      z.object({
        criteriaId: uuid.optional(),
        kpiId: uuid.optional(),
        label: z.string().trim().min(1).max(200),
        weight: z.number().positive().max(100),
        score: z.number().min(0).max(100),
        maxScore: z.number().positive().max(100),
        remarks: z.string().trim().max(2000).optional(),
      }),
    )
    .min(1)
    .max(50),
  comments: z.string().trim().max(4000).optional(),
});

const hrReviewSchema = z.object({
  hrScore: z.number().min(0).max(100),
  comments: z.string().trim().max(4000).optional(),
  recommendation: z
    .object({
      recommendationType: z.enum(['PROMOTION', 'INCREMENT', 'INCENTIVE', 'TRAINING', 'PIP', 'NONE']),
      details: z.string().trim().min(3).max(2000),
      recommendedAmount: z.string().optional(),
      recommendedPct: z.number().min(0).max(500).optional(),
    })
    .optional(),
});

const finalizeSchema = z.object({
  finalScore: z.number().min(0).max(100),
  ratingCode: z.string().trim().min(1).max(40),
  ratingLabel: z.string().trim().min(1).max(120),
});

const acknowledgeSchema = z.object({
  note: z.string().trim().max(2000).optional(),
});

const createPipSchema = z.object({
  employeeProfileId: uuid,
  reviewId: uuid.optional(),
  managerId: uuid,
  title: z.string().trim().min(2).max(200),
  objectives: z.string().trim().min(5).max(4000),
  startDate: isoDate,
  endDate: isoDate,
});

// Self-service
export const performanceSelfRouter = Router();
performanceSelfRouter.use(authenticate, requireOnboardedUser);

performanceSelfRouter.get('/goals', async (req, res, next) => {
  try {
    const cycleId = typeof req.query.cycleId === 'string' ? req.query.cycleId : undefined;
    sendSuccess(res, 200, 'My goals retrieved', await performanceService.getMyGoals(req.auth!, cycleId));
  } catch (err) {
    next(err);
  }
});

performanceSelfRouter.get('/performance', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My performance reviews retrieved', await performanceService.getMyPerformance(req.auth!));
  } catch (err) {
    next(err);
  }
});

performanceSelfRouter.post(
  '/performance/:id/self-review',
  validate({ params: idParam, body: responsesBodySchema }),
  async (req, res, next) => {
    try {
      const data = await performanceService.submitSelfReview(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof responsesBodySchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Self review submitted', data);
    } catch (err) {
      next(err);
    }
  },
);

performanceSelfRouter.post(
  '/performance/:id/acknowledge',
  validate({ params: idParam, body: acknowledgeSchema }),
  async (req, res, next) => {
    try {
      const body = validatedBody<z.infer<typeof acknowledgeSchema>>(res);
      const data = await performanceService.acknowledgeMyReview(
        req.auth!,
        req.params.id as string,
        body?.note,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Performance review acknowledged', data);
    } catch (err) {
      next(err);
    }
  },
);

// Cycles (/performance-cycles)
export const performanceCyclesRouter = Router();
performanceCyclesRouter.use(authenticate, requireOnboardedUser);

performanceCyclesRouter.post('/', validate({ body: createCycleSchema }), async (req, res, next) => {
  try {
    const data = await performanceService.createCycle(
      req.auth!,
      validatedBody<z.infer<typeof createCycleSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Performance cycle created', data);
  } catch (err) {
    next(err);
  }
});

performanceCyclesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Performance cycles retrieved', await performanceService.listCycles(req.auth!));
  } catch (err) {
    next(err);
  }
});

performanceCyclesRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Performance cycle retrieved', await performanceService.getCycleById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

performanceCyclesRouter.patch(
  '/:id',
  validate({ params: idParam, body: updateCycleSchema }),
  async (req, res, next) => {
    try {
      const data = await performanceService.updateCycle(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof updateCycleSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Performance cycle updated', data);
    } catch (err) {
      next(err);
    }
  },
);

// Templates (/performance-templates)
export const performanceTemplatesRouter = Router();
performanceTemplatesRouter.use(authenticate, requireOnboardedUser);

performanceTemplatesRouter.post('/', validate({ body: createTemplateSchema }), async (req, res, next) => {
  try {
    const data = await performanceService.createTemplate(
      req.auth!,
      validatedBody<z.infer<typeof createTemplateSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Performance template created', data);
  } catch (err) {
    next(err);
  }
});

performanceTemplatesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Performance templates retrieved', await performanceService.listTemplates(req.auth!));
  } catch (err) {
    next(err);
  }
});

// Reviews (/performance-reviews)
export const performanceReviewsRouter = Router();
performanceReviewsRouter.use(authenticate, requireOnboardedUser);

performanceReviewsRouter.post('/', validate({ body: createReviewSchema }), async (req, res, next) => {
  try {
    const data = await performanceService.createReview(
      req.auth!,
      validatedBody<z.infer<typeof createReviewSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Performance review created', data);
  } catch (err) {
    next(err);
  }
});

performanceReviewsRouter.get('/', validate({ query: reviewListQuery }), async (req, res, next) => {
  try {
    const data = await performanceService.listReviews(
      req.auth!,
      validatedQuery<z.infer<typeof reviewListQuery>>(res),
    );
    sendSuccess(res, 200, 'Performance reviews retrieved', data);
  } catch (err) {
    next(err);
  }
});

performanceReviewsRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Performance review retrieved', await performanceService.getReviewById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

performanceReviewsRouter.post(
  '/:id/manager-review',
  validate({ params: idParam, body: responsesBodySchema }),
  async (req, res, next) => {
    try {
      const data = await performanceService.submitManagerReview(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof responsesBodySchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Manager review submitted', data);
    } catch (err) {
      next(err);
    }
  },
);

performanceReviewsRouter.post(
  '/:id/hr-review',
  validate({ params: idParam, body: hrReviewSchema }),
  async (req, res, next) => {
    try {
      const data = await performanceService.submitHrReview(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof hrReviewSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'HR review submitted', data);
    } catch (err) {
      next(err);
    }
  },
);

performanceReviewsRouter.post(
  '/:id/finalize',
  validate({ params: idParam, body: finalizeSchema }),
  async (req, res, next) => {
    try {
      const data = await performanceService.finalizeReview(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof finalizeSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Performance review finalized', data);
    } catch (err) {
      next(err);
    }
  },
);

// PIPs (/performance-improvement-plans)
export const pipRouter = Router();
pipRouter.use(authenticate, requireOnboardedUser);

pipRouter.post('/', validate({ body: createPipSchema }), async (req, res, next) => {
  try {
    const data = await performanceService.createPip(
      req.auth!,
      validatedBody<z.infer<typeof createPipSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Performance improvement plan created', data);
  } catch (err) {
    next(err);
  }
});

pipRouter.get('/', async (req, res, next) => {
  try {
    const empId = typeof req.query.employeeProfileId === 'string' ? req.query.employeeProfileId : undefined;
    sendSuccess(res, 200, 'PIPs retrieved', await performanceService.listPips(req.auth!, empId));
  } catch (err) {
    next(err);
  }
});

// Nested under /employees/:id/goals
export const employeeGoalsNestedRouter = Router();
employeeGoalsNestedRouter.use(authenticate, requireOnboardedUser);

employeeGoalsNestedRouter.post(
  '/:id/goals',
  validate({ params: idParam, body: createGoalSchema }),
  async (req, res, next) => {
    try {
      const data = await performanceService.createEmployeeGoal(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof createGoalSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Employee goal created', data);
    } catch (err) {
      next(err);
    }
  },
);

employeeGoalsNestedRouter.get('/:id/goals', validate({ params: idParam }), async (req, res, next) => {
  try {
    const cycleId = typeof req.query.cycleId === 'string' ? req.query.cycleId : undefined;
    sendSuccess(
      res,
      200,
      'Employee goals retrieved',
      await performanceService.getEmployeeGoals(req.auth!, req.params.id as string, cycleId),
    );
  } catch (err) {
    next(err);
  }
});
