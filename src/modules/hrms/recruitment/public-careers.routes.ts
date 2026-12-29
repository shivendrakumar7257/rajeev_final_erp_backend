import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { z } from 'zod';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import {
  createPhase13MemoryUpload,
  validatedBody,
  validatedQuery,
} from '../phase13/phase13.helpers.js';
import { recruitmentService } from './recruitment.service.js';
import {
  idParamSchema,
  publicApplySchema,
  publicJobsQuerySchema,
  publicOfferResponseSchema,
} from './recruitment.validation.js';

export const publicCareersRouter = Router();

const careerApplyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many applications submitted. Please try again later.' },
});

publicCareersRouter.get(
  '/careers/jobs',
  validate({ query: publicJobsQuerySchema }),
  async (_req, res, next) => {
    try {
      const data = await recruitmentService.listPublicJobs(
        validatedQuery<z.infer<typeof publicJobsQuerySchema>>(res),
      );
      sendSuccess(res, 200, 'Public job openings retrieved', data);
    } catch (err) {
      next(err);
    }
  },
);

publicCareersRouter.get(
  '/careers/jobs/:id',
  validate({ params: idParamSchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.getPublicJobById(req.params.id as string);
      sendSuccess(res, 200, 'Public job opening retrieved', data);
    } catch (err) {
      next(err);
    }
  },
);

publicCareersRouter.post(
  '/careers/jobs/:id/apply',
  careerApplyLimiter,
  validate({ params: idParamSchema }),
  createPhase13MemoryUpload('resume', 10 * 1024 * 1024, false),
  validate({ body: publicApplySchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.applyPublicJob(
        req.params.id as string,
        validatedBody<z.infer<typeof publicApplySchema>>(res),
        req.file,
      );
      sendSuccess(res, 201, 'Application submitted', data);
    } catch (err) {
      next(err);
    }
  },
);

publicCareersRouter.post(
  '/careers/offers/accept',
  careerApplyLimiter,
  validate({ body: publicOfferResponseSchema }),
  async (_req, res, next) => {
    try {
      const body = validatedBody<z.infer<typeof publicOfferResponseSchema>>(res);
      const data = await recruitmentService.respondToOfferByToken('ACCEPT', body.token, body.remarks);
      sendSuccess(res, 200, 'Offer accepted', data);
    } catch (err) {
      next(err);
    }
  },
);

publicCareersRouter.post(
  '/careers/offers/reject',
  careerApplyLimiter,
  validate({ body: publicOfferResponseSchema }),
  async (_req, res, next) => {
    try {
      const body = validatedBody<z.infer<typeof publicOfferResponseSchema>>(res);
      const data = await recruitmentService.respondToOfferByToken('REJECT', body.token, body.remarks);
      sendSuccess(res, 200, 'Offer rejected', data);
    } catch (err) {
      next(err);
    }
  },
);
