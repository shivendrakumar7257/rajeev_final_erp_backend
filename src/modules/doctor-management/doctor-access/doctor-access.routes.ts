import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ALL_DOCTOR_CAPABILITIES, isValidIanaTimezone } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../doctor.helpers.js';
import { doctorIntegrations } from '../integrations/doctor-integrations.registry.js';
import { doctorAccessService } from './doctor-access.service.js';

const capabilityEnum = z.enum(ALL_DOCTOR_CAPABILITIES as unknown as [string, ...string[]]);

export const configureDoctorModuleSchema = z.object({
  erpModuleId: z.string().uuid(),
  defaultTimezone: z
    .string()
    .refine((tz) => isValidIanaTimezone(tz), 'Invalid IANA timezone')
    .optional(),
  defaultSlotHoldMinutes: z.number().int().min(1).max(60).optional(),
  travelBufferMinutes: z.number().int().min(0).max(240).optional(),
  blockOnBranchHoliday: z.boolean().optional(),
  checkDutyRoster: z.boolean().optional(),
  confirmRebind: z.boolean().optional(),
});

export const replaceGrantsSchema = z.object({
  branches: z
    .array(
      z.object({
        branchId: z.string().uuid(),
        permissions: z
          .array(
            z.object({
              capability: capabilityEnum,
              canRead: z.boolean(),
              canWrite: z.boolean(),
              isExplicitDeny: z.boolean().optional(),
            }),
          )
          .min(1),
      }),
    )
    .max(100),
});

export const doctorAccessRouter = Router();
doctorAccessRouter.use(authenticate, requireOnboardedUser);

doctorAccessRouter.get('/configuration', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const config = await doctorAccessService.getConfiguration(auth.organizationId);
    sendSuccess(res, 200, 'Doctor module configuration fetched', {
      configured: Boolean(config),
      configuration: config,
      integrations: doctorIntegrations.getStatus(),
    });
  } catch (err) {
    next(err);
  }
});

doctorAccessRouter.put(
  '/configuration',
  validate({ body: configureDoctorModuleSchema }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<z.infer<typeof configureDoctorModuleSchema>>(req, res);
      const result = await doctorAccessService.configureModule(
        getAuth(req),
        body,
        getAuditMeta(req, res),
      );
      sendSuccess(
        res,
        result.created ? 201 : 200,
        result.created
          ? 'Doctor module bound to ERP module successfully'
          : 'Doctor module configuration updated',
        result.configuration,
      );
    } catch (err) {
      next(err);
    }
  },
);

doctorAccessRouter.get('/my-access', async (req, res, next) => {
  try {
    const access = await doctorAccessService.getEffectiveAccess(getAuth(req).userId);
    sendSuccess(res, 200, 'Effective doctor access resolved', access);
  } catch (err) {
    next(err);
  }
});

doctorAccessRouter.get('/integrations/status', async (_req, res) => {
  sendSuccess(res, 200, 'Doctor module integration status', doctorIntegrations.getStatus());
});

doctorAccessRouter.get(
  '/access/:userId',
  validate({ params: z.object({ userId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      if (!auth.isSuperAdmin) {
        sendSuccess(res, 200, 'Own effective doctor access', await doctorAccessService.getEffectiveAccess(auth.userId));
        return;
      }
      const access = await doctorAccessService.getEffectiveAccess(getParam(req, 'userId'));
      sendSuccess(res, 200, 'User doctor access fetched', access);
    } catch (err) {
      next(err);
    }
  },
);

doctorAccessRouter.put(
  '/access/:userId',
  validate({ params: z.object({ userId: z.string().uuid() }), body: replaceGrantsSchema }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<z.infer<typeof replaceGrantsSchema>>(req, res);
      const result = await doctorAccessService.replaceUserGrants(
        getAuth(req),
        getParam(req, 'userId'),
        body.branches as Parameters<typeof doctorAccessService.replaceUserGrants>[2],
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor permission grants updated', result);
    } catch (err) {
      next(err);
    }
  },
);

doctorAccessRouter.delete(
  '/access/:userId',
  validate({
    params: z.object({ userId: z.string().uuid() }),
    query: z.object({ branchId: z.string().uuid().optional() }),
  }),
  async (req, res, next) => {
    try {
      const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
      const result = await doctorAccessService.revokeUserGrants(
        getAuth(req),
        getParam(req, 'userId'),
        branchId,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor permission grants revoked', result);
    } catch (err) {
      next(err);
    }
  },
);
