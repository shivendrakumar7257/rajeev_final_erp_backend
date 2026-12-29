import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  acknowledgeMyPolicyController,
  approveOnboardingController,
  completeOnboardingController,
  completeOnboardingTaskController,
  createOnboardingTemplateController,
  getEmployeeOnboardingController,
  getMyOnboardingController,
  getOnboardingByIdController,
  getOnboardingTemplateController,
  listMyPoliciesController,
  listOnboardingsController,
  listOnboardingTemplatesController,
  requestOnboardingChangesController,
  reviewOnboardingTaskController,
  startEmployeeOnboardingController,
  submitOnboardingController,
  updateOnboardingTemplateController,
  updateOnboardingTemplateStatusController,
} from './onboarding.controller.js';
import {
  approveOnboardingBodySchema,
  completeTaskBodySchema,
  createOnboardingTemplateBodySchema,
  listOnboardingsQuerySchema,
  onboardingEmployeeIdParamsSchema,
  onboardingIdParamsSchema,
  onboardingTaskParamsSchema,
  policyVersionIdParamsSchema,
  requestChangesBodySchema,
  reviewTaskBodySchema,
  startOnboardingBodySchema,
  templateStatusBodySchema,
  updateOnboardingTemplateBodySchema,
} from './onboarding.validation.js';

export const onboardingTemplateRouter = Router();
onboardingTemplateRouter.use(authenticate, requireOnboardedUser);
onboardingTemplateRouter.post('/', validate({ body: createOnboardingTemplateBodySchema }), createOnboardingTemplateController);
onboardingTemplateRouter.get('/', listOnboardingTemplatesController);
onboardingTemplateRouter.get('/:id', validate({ params: onboardingIdParamsSchema }), getOnboardingTemplateController);
onboardingTemplateRouter.patch('/:id', validate({ params: onboardingIdParamsSchema, body: updateOnboardingTemplateBodySchema }), updateOnboardingTemplateController);
onboardingTemplateRouter.patch('/:id/status', validate({ params: onboardingIdParamsSchema, body: templateStatusBodySchema }), updateOnboardingTemplateStatusController);

export const employeeOnboardingNestedRouter = Router();
employeeOnboardingNestedRouter.use(authenticate, requireOnboardedUser);
employeeOnboardingNestedRouter.post('/:employeeId/onboarding/start', validate({ params: onboardingEmployeeIdParamsSchema, body: startOnboardingBodySchema }), startEmployeeOnboardingController);
employeeOnboardingNestedRouter.get('/:employeeId/onboarding', validate({ params: onboardingEmployeeIdParamsSchema }), getEmployeeOnboardingController);

export const onboardingRouter = Router();
onboardingRouter.use(authenticate, requireOnboardedUser);
onboardingRouter.get('/', validate({ query: listOnboardingsQuerySchema }), listOnboardingsController);
onboardingRouter.get('/:id', validate({ params: onboardingIdParamsSchema }), getOnboardingByIdController);
onboardingRouter.post('/:id/tasks/:taskId/complete', validate({ params: onboardingTaskParamsSchema, body: completeTaskBodySchema }), completeOnboardingTaskController);
onboardingRouter.post('/:id/tasks/:taskId/review', validate({ params: onboardingTaskParamsSchema, body: reviewTaskBodySchema }), reviewOnboardingTaskController);
onboardingRouter.post('/:id/submit', validate({ params: onboardingIdParamsSchema }), submitOnboardingController);
onboardingRouter.post('/:id/approve', validate({ params: onboardingIdParamsSchema, body: approveOnboardingBodySchema }), approveOnboardingController);
onboardingRouter.post('/:id/request-changes', validate({ params: onboardingIdParamsSchema, body: requestChangesBodySchema }), requestOnboardingChangesController);
onboardingRouter.post('/:id/complete', validate({ params: onboardingIdParamsSchema }), completeOnboardingController);

export const onboardingSelfRouter = Router();
onboardingSelfRouter.use(authenticate, requireOnboardedUser);
onboardingSelfRouter.get('/onboarding', getMyOnboardingController);
onboardingSelfRouter.get('/policies', listMyPoliciesController);
onboardingSelfRouter.post('/policies/:versionId/acknowledge', validate({ params: policyVersionIdParamsSchema }), acknowledgeMyPolicyController);
