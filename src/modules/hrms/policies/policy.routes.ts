import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  createPolicyController,
  createPolicyVersionController,
  getEffectivePolicyController,
  getPolicyByIdController,
  getPolicyVersionByIdController,
  listPoliciesController,
  listPolicyVersionsController,
  publishPolicyVersionController,
  updatePolicyController,
} from './policy.controller.js';
import {
  createPolicyBodySchema,
  createPolicyVersionBodySchema,
  effectivePolicyQuerySchema,
  listPoliciesQuerySchema,
  policyIdParamsSchema,
  policyVersionParamsSchema,
  publishPolicyVersionBodySchema,
  updatePolicyBodySchema,
} from './policy.validation.js';

export const policyRouter = Router();

policyRouter.use(authenticate, requireOnboardedUser);

// Static route /effective MUST be registered BEFORE dynamic /:id routes
policyRouter.get(
  '/effective',
  validate({ query: effectivePolicyQuerySchema }),
  getEffectivePolicyController,
);

policyRouter.post('/', validate({ body: createPolicyBodySchema }), createPolicyController);
policyRouter.get('/', validate({ query: listPoliciesQuerySchema }), listPoliciesController);
policyRouter.get('/:id', validate({ params: policyIdParamsSchema }), getPolicyByIdController);
policyRouter.patch(
  '/:id',
  validate({ params: policyIdParamsSchema, body: updatePolicyBodySchema }),
  updatePolicyController,
);
policyRouter.post(
  '/:id/versions',
  validate({ params: policyIdParamsSchema, body: createPolicyVersionBodySchema }),
  createPolicyVersionController,
);
policyRouter.post(
  '/:id/versions/:versionId/publish',
  validate({ params: policyVersionParamsSchema, body: publishPolicyVersionBodySchema }),
  publishPolicyVersionController,
);
policyRouter.get(
  '/:id/versions',
  validate({ params: policyIdParamsSchema }),
  listPolicyVersionsController,
);
policyRouter.get(
  '/:id/versions/:versionId',
  validate({ params: policyVersionParamsSchema }),
  getPolicyVersionByIdController,
);
