import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { approvalWorkflowService } from './approval.service.js';
import {
  approvalIdParamsSchema,
  approvalInboxQuerySchema,
  approveActionBodySchema,
  createWorkflowBodySchema,
  createWorkflowVersionBodySchema,
  escalateActionBodySchema,
  listWorkflowsQuerySchema,
  reassignActionBodySchema,
  rejectActionBodySchema,
  requestChangesBodySchema,
  updateWorkflowBodySchema,
  updateWorkflowStatusBodySchema,
  workflowIdParamsSchema,
  workflowVersionParamsSchema,
} from './approval.validation.js';

export const approvalWorkflowRouter = Router();
approvalWorkflowRouter.use(authenticate, requireOnboardedUser);

approvalWorkflowRouter.post(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_APPROVAL_WORKFLOW_SETTINGS', 'WRITE'),
  validate({ body: createWorkflowBodySchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.createWorkflow(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof approvalWorkflowService.createWorkflow>[1],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Approval workflow created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalWorkflowRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_APPROVAL_WORKFLOW_SETTINGS', 'READ'),
  validate({ query: listWorkflowsQuerySchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.listWorkflows(
        req.auth!,
        res.locals.validated!.query as Parameters<typeof approvalWorkflowService.listWorkflows>[1],
      );
      sendSuccess(res, 200, 'Approval workflows fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalWorkflowRouter.get(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_APPROVAL_WORKFLOW_SETTINGS', 'READ'),
  validate({ params: workflowIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.getWorkflowById(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Approval workflow fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalWorkflowRouter.patch(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_APPROVAL_WORKFLOW_SETTINGS', 'WRITE'),
  validate({ params: workflowIdParamsSchema, body: updateWorkflowBodySchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.updateWorkflow(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof approvalWorkflowService.updateWorkflow>[2],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Approval workflow updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalWorkflowRouter.post(
  '/:id/versions',
  hrmsAccessService.requireHrmsAccess('HR_APPROVAL_WORKFLOW_SETTINGS', 'WRITE'),
  validate({ params: workflowIdParamsSchema, body: createWorkflowVersionBodySchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.createWorkflowVersion(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof approvalWorkflowService.createWorkflowVersion>[2],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Approval workflow version created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalWorkflowRouter.post(
  '/:id/versions/:versionId/publish',
  hrmsAccessService.requireHrmsAccess('HR_APPROVAL_WORKFLOW_SETTINGS', 'WRITE'),
  validate({ params: workflowVersionParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.publishWorkflowVersion(
        req.auth!,
        String(req.params.id),
        String(req.params.versionId),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Approval workflow version published successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalWorkflowRouter.patch(
  '/:id/status',
  hrmsAccessService.requireHrmsAccess('HR_APPROVAL_WORKFLOW_SETTINGS', 'WRITE'),
  validate({ params: workflowIdParamsSchema, body: updateWorkflowStatusBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' };
      const data = await approvalWorkflowService.updateWorkflowStatus(
        req.auth!,
        String(req.params.id),
        body.status,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Approval workflow status updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

export const approvalInboxRouter = Router();
approvalInboxRouter.use(authenticate, requireOnboardedUser);

// Static paths BEFORE /:id
approvalInboxRouter.get(
  '/inbox',
  validate({ query: approvalInboxQuerySchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.getInbox(
        req.auth!,
        res.locals.validated!.query as Parameters<typeof approvalWorkflowService.getInbox>[1],
      );
      sendSuccess(res, 200, 'Approval inbox fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalInboxRouter.get('/summary', async (req, res, next) => {
  try {
    const data = await approvalWorkflowService.getSummary(req.auth!);
    sendSuccess(res, 200, 'Approval summary fetched successfully', data);
  } catch (err) {
    next(err);
  }
});

approvalInboxRouter.get(
  '/:id',
  validate({ params: approvalIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.getById(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Approval request fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalInboxRouter.get(
  '/:id/history',
  validate({ params: approvalIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.getHistory(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Approval history fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalInboxRouter.post(
  '/:id/approve',
  validate({ params: approvalIdParamsSchema, body: approveActionBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { comment?: string };
      const data = await approvalWorkflowService.approve(
        req.auth!,
        String(req.params.id),
        body.comment,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Approval recorded successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalInboxRouter.post(
  '/:id/reject',
  validate({ params: approvalIdParamsSchema, body: rejectActionBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { reason: string };
      const data = await approvalWorkflowService.reject(
        req.auth!,
        String(req.params.id),
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Request rejected successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalInboxRouter.post(
  '/:id/request-changes',
  validate({ params: approvalIdParamsSchema, body: requestChangesBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { comment: string };
      const data = await approvalWorkflowService.requestChanges(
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

approvalInboxRouter.post(
  '/:id/reassign',
  validate({ params: approvalIdParamsSchema, body: reassignActionBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { targetUserId: string; reason: string };
      const data = await approvalWorkflowService.reassign(
        req.auth!,
        String(req.params.id),
        body.targetUserId,
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Approval reassigned successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

approvalInboxRouter.post(
  '/:id/escalate',
  validate({ params: approvalIdParamsSchema, body: escalateActionBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { targetUserId?: string; reason: string };
      const data = await approvalWorkflowService.escalate(
        req.auth!,
        String(req.params.id),
        body.targetUserId,
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Approval escalated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

export const approvalSelfRouter = Router();
approvalSelfRouter.use(authenticate, requireOnboardedUser);

approvalSelfRouter.get(
  '/requests',
  validate({ query: approvalInboxQuerySchema }),
  async (req, res, next) => {
    try {
      const data = await approvalWorkflowService.getMyRequests(
        req.auth!,
        res.locals.validated!.query as Parameters<typeof approvalWorkflowService.getMyRequests>[1],
      );
      sendSuccess(res, 200, 'My requests fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);
