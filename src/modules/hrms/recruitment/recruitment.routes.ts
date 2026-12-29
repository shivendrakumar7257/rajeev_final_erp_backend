import { Router } from 'express';
import type { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import {
  createPhase13MemoryUpload,
  setPrivateFileHeaders,
  validatedBody,
  validatedQuery,
} from '../phase13/phase13.helpers.js';
import { recruitmentService } from './recruitment.service.js';
import {
  cancelInterviewSchema,
  convertCandidateSchema,
  createCandidateSchema,
  createJobOpeningSchema,
  createOfferSchema,
  idParamSchema,
  interviewFeedbackSchema,
  jobActionReasonSchema,
  listCandidatesQuerySchema,
  listInterviewsQuerySchema,
  listJobsQuerySchema,
  rescheduleInterviewSchema,
  scheduleInterviewSchema,
  updateCandidateSchema,
  updateCandidateStageSchema,
  updateJobOpeningSchema,
} from './recruitment.validation.js';

export const jobsRouter = Router();
jobsRouter.use(authenticate, requireOnboardedUser);

jobsRouter.post('/', validate({ body: createJobOpeningSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.createJobOpening(
      req.auth!,
      validatedBody<z.infer<typeof createJobOpeningSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Job opening created', data);
  } catch (err) {
    next(err);
  }
});

jobsRouter.get('/', validate({ query: listJobsQuerySchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.listJobOpenings(
      req.auth!,
      validatedQuery<z.infer<typeof listJobsQuerySchema>>(res),
    );
    sendSuccess(res, 200, 'Job openings retrieved', data);
  } catch (err) {
    next(err);
  }
});

jobsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.getJobOpeningById(req.auth!, req.params.id as string);
    sendSuccess(res, 200, 'Job opening retrieved', data);
  } catch (err) {
    next(err);
  }
});

jobsRouter.patch(
  '/:id',
  validate({ params: idParamSchema, body: updateJobOpeningSchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.updateJobOpening(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof updateJobOpeningSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Job opening updated', data);
    } catch (err) {
      next(err);
    }
  },
);

for (const action of ['submit', 'approve', 'publish', 'hold', 'close'] as const) {
  jobsRouter.post(
    `/:id/${action}`,
    validate({ params: idParamSchema, body: jobActionReasonSchema }),
    async (req, res, next) => {
      try {
        const body = validatedBody<z.infer<typeof jobActionReasonSchema>>(res);
        const data = await recruitmentService.transitionJobOpening(
          req.auth!,
          req.params.id as string,
          action,
          body?.reason,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, `Job opening ${action} succeeded`, data);
      } catch (err) {
        next(err);
      }
    },
  );
}

// Candidates (/candidates)
export const candidatesRouter = Router();
candidatesRouter.use(authenticate, requireOnboardedUser);

candidatesRouter.post(
  '/',
  createPhase13MemoryUpload('resume', 10 * 1024 * 1024, false),
  validate({ body: createCandidateSchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.createCandidate(
        req.auth!,
        validatedBody<z.infer<typeof createCandidateSchema>>(res),
        req.file,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Candidate application created', data);
    } catch (err) {
      next(err);
    }
  },
);

candidatesRouter.get('/', validate({ query: listCandidatesQuerySchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.listCandidates(
      req.auth!,
      validatedQuery<z.infer<typeof listCandidatesQuerySchema>>(res),
    );
    sendSuccess(res, 200, 'Candidates retrieved', data);
  } catch (err) {
    next(err);
  }
});

candidatesRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.getCandidateById(req.auth!, req.params.id as string);
    sendSuccess(res, 200, 'Candidate retrieved', data);
  } catch (err) {
    next(err);
  }
});

candidatesRouter.patch(
  '/:id',
  validate({ params: idParamSchema, body: updateCandidateSchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.updateCandidate(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof updateCandidateSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Candidate updated', data);
    } catch (err) {
      next(err);
    }
  },
);

candidatesRouter.post(
  '/:id/stage',
  validate({ params: idParamSchema, body: updateCandidateStageSchema }),
  async (req, res, next) => {
    try {
      const body = validatedBody<z.infer<typeof updateCandidateStageSchema>>(res);
      const data = await recruitmentService.changeCandidateStage(
        req.auth!,
        req.params.id as string,
        body.stage,
        body.remarks,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Candidate stage updated', data);
    } catch (err) {
      next(err);
    }
  },
);

candidatesRouter.get('/:id/history', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.getCandidateHistory(req.auth!, req.params.id as string);
    sendSuccess(res, 200, 'Candidate history retrieved', data);
  } catch (err) {
    next(err);
  }
});

candidatesRouter.get('/:id/resume', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const file = await recruitmentService.downloadCandidateResume(
      req.auth!,
      req.params.id as string,
      getAuditMeta(req, res),
    );
    setPrivateFileHeaders(res, file.mimeType, file.filename, file.buffer);
  } catch (err) {
    next(err);
  }
});

candidatesRouter.post(
  '/:id/documents',
  validate({ params: idParamSchema }),
  createPhase13MemoryUpload('file', 10 * 1024 * 1024, true),
  async (req, res, next) => {
    try {
      if (!req.file) throw ApiError.validation([{ field: 'file', message: 'File is required' }]);
      const bodyObj = (req.body ?? {}) as Record<string, unknown>;
      const docType = typeof bodyObj.documentType === 'string' ? bodyObj.documentType : 'OTHER';
      const data = await recruitmentService.uploadCandidateDocument(
        req.auth!,
        req.params.id as string,
        docType,
        req.file,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Candidate document uploaded', data);
    } catch (err) {
      next(err);
    }
  },
);

candidatesRouter.post(
  '/:id/offers',
  validate({ params: idParamSchema, body: createOfferSchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.createOffer(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof createOfferSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Offer created', data);
    } catch (err) {
      next(err);
    }
  },
);

candidatesRouter.post(
  '/:id/convert-to-employee',
  validate({ params: idParamSchema, body: convertCandidateSchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.convertCandidateToEmployee(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof convertCandidateSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, data.idempotentReplay ? 200 : 201, 'Candidate converted to employee', data);
    } catch (err) {
      next(err);
    }
  },
);

// Interviews (/interviews)
export const interviewsRouter = Router();
interviewsRouter.use(authenticate, requireOnboardedUser);

interviewsRouter.post('/', validate({ body: scheduleInterviewSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.scheduleInterview(
      req.auth!,
      validatedBody<z.infer<typeof scheduleInterviewSchema>>(res),
      getAuditMeta(req, res),
    );
    sendSuccess(res, 201, 'Interview scheduled', data);
  } catch (err) {
    next(err);
  }
});

interviewsRouter.get('/', validate({ query: listInterviewsQuerySchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.listInterviews(
      req.auth!,
      validatedQuery<z.infer<typeof listInterviewsQuerySchema>>(res),
    );
    sendSuccess(res, 200, 'Interviews retrieved', data);
  } catch (err) {
    next(err);
  }
});

interviewsRouter.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.getInterviewById(req.auth!, req.params.id as string);
    sendSuccess(res, 200, 'Interview retrieved', data);
  } catch (err) {
    next(err);
  }
});

interviewsRouter.post(
  '/:id/reschedule',
  validate({ params: idParamSchema, body: rescheduleInterviewSchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.rescheduleInterview(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof rescheduleInterviewSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Interview rescheduled', data);
    } catch (err) {
      next(err);
    }
  },
);

interviewsRouter.post(
  '/:id/cancel',
  validate({ params: idParamSchema, body: cancelInterviewSchema }),
  async (req, res, next) => {
    try {
      const body = validatedBody<z.infer<typeof cancelInterviewSchema>>(res);
      const data = await recruitmentService.cancelInterview(
        req.auth!,
        req.params.id as string,
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Interview cancelled', data);
    } catch (err) {
      next(err);
    }
  },
);

interviewsRouter.post(
  '/:id/feedback',
  validate({ params: idParamSchema, body: interviewFeedbackSchema }),
  async (req, res, next) => {
    try {
      const data = await recruitmentService.submitInterviewFeedback(
        req.auth!,
        req.params.id as string,
        validatedBody<z.infer<typeof interviewFeedbackSchema>>(res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Interview feedback submitted', data);
    } catch (err) {
      next(err);
    }
  },
);

interviewsRouter.get('/:id/feedback', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.getInterviewFeedback(req.auth!, req.params.id as string);
    sendSuccess(res, 200, 'Interview feedback retrieved', data);
  } catch (err) {
    next(err);
  }
});

// Offers (/offers)
export const offersRouter = Router();
offersRouter.use(authenticate, requireOnboardedUser);

offersRouter.post('/:id/approve', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.approveOffer(
      req.auth!,
      req.params.id as string,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Offer approved', data);
  } catch (err) {
    next(err);
  }
});

offersRouter.post('/:id/issue', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const data = await recruitmentService.issueOffer(
      req.auth!,
      req.params.id as string,
      getAuditMeta(req, res),
    );
    sendSuccess(res, 200, 'Offer issued', data);
  } catch (err) {
    next(err);
  }
});

offersRouter.post(
  '/:id/withdraw',
  validate({ params: idParamSchema, body: jobActionReasonSchema }),
  async (req, res, next) => {
    try {
      const body = validatedBody<z.infer<typeof jobActionReasonSchema>>(res);
      const data = await recruitmentService.withdrawOffer(
        req.auth!,
        req.params.id as string,
        body?.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Offer withdrawn', data);
    } catch (err) {
      next(err);
    }
  },
);
