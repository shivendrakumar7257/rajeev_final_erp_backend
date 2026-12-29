import { Router } from 'express';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { sanitizeDownloadFilename } from '../hrms.constants.js';
import { approveActionBodySchema, rejectActionBodySchema, requestChangesBodySchema } from '../approvals/approval.validation.js';
import { createPhase10AttachmentUpload, getAuditMeta } from '../phase10/phase10.helpers.js';
import { regularizationService } from './regularization.service.js';
import {
  attendanceIdParamsSchema,
  createRegularizationBodySchema,
  listRegularizationsQuerySchema,
  regularizationAttachmentParamsSchema,
  regularizationIdParamsSchema,
  updateRegularizationBodySchema,
} from './regularization.validation.js';

const optionalAttachment = createPhase10AttachmentUpload(
  'file',
  env.HRMS_REGULARIZATION_ATTACHMENT_MAX_SIZE_BYTES,
  true,
);

export const regularizationSelfRouter = Router();
regularizationSelfRouter.use(authenticate, requireOnboardedUser);

regularizationSelfRouter.post(
  '/regularizations',
  optionalAttachment,
  validate({ body: createRegularizationBodySchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.createSelf(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof regularizationService.createSelf>[1],
        req.file,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Attendance regularization request created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationSelfRouter.get('/regularizations', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20) || 20));
    const data = await regularizationService.listSelf(req.auth!, page, limit);
    sendSuccess(res, 200, 'My regularization requests fetched successfully', data);
  } catch (err) {
    next(err);
  }
});

regularizationSelfRouter.get(
  '/regularizations/:id',
  validate({ params: regularizationIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.getSelfById(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Regularization request fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationSelfRouter.patch(
  '/regularizations/:id',
  validate({ params: regularizationIdParamsSchema, body: updateRegularizationBodySchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.updateSelf(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof regularizationService.updateSelf>[2],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Regularization request updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationSelfRouter.post(
  '/regularizations/:id/submit',
  validate({ params: regularizationIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.submitSelf(req.auth!, String(req.params.id), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Regularization request submitted for approval', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationSelfRouter.post(
  '/regularizations/:id/withdraw',
  validate({ params: regularizationIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.withdrawSelf(req.auth!, String(req.params.id), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Regularization request withdrawn successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationSelfRouter.post(
  '/regularizations/:id/resubmit',
  validate({ params: regularizationIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.submitSelf(req.auth!, String(req.params.id), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Regularization request resubmitted for approval', data);
    } catch (err) {
      next(err);
    }
  },
);

export const regularizationHrRouter = Router();
regularizationHrRouter.use(authenticate, requireOnboardedUser);

// Static route BEFORE /:id
regularizationHrRouter.get(
  '/dashboard',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_REGULARIZATION', 'READ'),
  async (req, res, next) => {
    try {
      const data = await regularizationService.getDashboard(req.auth!);
      sendSuccess(res, 200, 'Regularization dashboard fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationHrRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_REGULARIZATION', 'READ'),
  validate({ query: listRegularizationsQuerySchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.listForHr(
        req.auth!,
        res.locals.validated!.query as Parameters<typeof regularizationService.listForHr>[1],
      );
      sendSuccess(res, 200, 'Regularization requests fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationHrRouter.get(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_REGULARIZATION', 'READ'),
  validate({ params: regularizationIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.getForHrById(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Regularization request fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationHrRouter.post(
  '/:id/approve',
  validate({ params: regularizationIdParamsSchema, body: approveActionBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { comment?: string };
      const data = await regularizationService.approveByHr(
        req.auth!,
        String(req.params.id),
        body.comment,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Regularization approval processed successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationHrRouter.post(
  '/:id/reject',
  validate({ params: regularizationIdParamsSchema, body: rejectActionBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { reason: string };
      const data = await regularizationService.rejectByHr(
        req.auth!,
        String(req.params.id),
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Regularization request rejected successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationHrRouter.post(
  '/:id/request-changes',
  validate({ params: regularizationIdParamsSchema, body: requestChangesBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { comment: string };
      const data = await regularizationService.requestChangesByHr(
        req.auth!,
        String(req.params.id),
        body.comment,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Changes requested successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationHrRouter.get(
  '/:id/history',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_REGULARIZATION', 'READ'),
  validate({ params: regularizationIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.getHistoryForHr(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Regularization history fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

regularizationHrRouter.get(
  '/:id/attachments/:attachmentId',
  validate({ params: regularizationAttachmentParamsSchema }),
  async (req, res, next) => {
    try {
      const file = await regularizationService.downloadAttachment(
        req.auth!,
        String(req.params.id),
        String(req.params.attachmentId),
        getAuditMeta(req, res),
      );
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizeDownloadFilename(file.originalFileName)}"`,
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(file.buffer);
    } catch (err) {
      next(err);
    }
  },
);

export const attendanceAdjustmentsNestedRouter = Router();
attendanceAdjustmentsNestedRouter.use(authenticate, requireOnboardedUser);

attendanceAdjustmentsNestedRouter.get(
  '/:attendanceId/adjustments',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_REGULARIZATION', 'READ'),
  validate({ params: attendanceIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.getAdjustmentsForAttendance(
        req.auth!,
        String(req.params.attendanceId),
      );
      sendSuccess(res, 200, 'Attendance adjustments fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceAdjustmentsNestedRouter.get(
  '/:attendanceId/effective',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_REGULARIZATION', 'READ'),
  validate({ params: attendanceIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await regularizationService.getEffectiveForAttendance(
        req.auth!,
        String(req.params.attendanceId),
      );
      sendSuccess(res, 200, 'Effective attendance fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);
