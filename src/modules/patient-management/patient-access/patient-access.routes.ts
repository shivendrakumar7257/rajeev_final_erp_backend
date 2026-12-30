import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ALL_PATIENT_CAPABILITIES, isValidIanaTimezone } from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';
import { patientMessaging } from '../patient-notifications/patient-events.service.js';
import { patientAccessService } from './patient-access.service.js';

const capabilityEnum = z.enum(ALL_PATIENT_CAPABILITIES as unknown as [string, ...string[]]);

export const patientAccessRouter = Router();
patientAccessRouter.use(authenticate, requireOnboardedUser);

patientAccessRouter.get('/configuration', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const config = await patientAccessService.getConfiguration(auth.organizationId);
    sendSuccess(res, 200, 'Patient module configuration fetched', config ?? { configured: false });
  } catch (err) {
    next(err);
  }
});

patientAccessRouter.put(
  '/configuration',
  validate({
    body: z.object({
      erpModuleId: z.string().uuid(),
      uhidPrefix: z.string().trim().min(2).max(12).regex(/^[A-Za-z0-9-]+$/).optional(),
      uhidPadding: z.number().int().min(4).max(12).optional(),
      uhidUseYear: z.boolean().optional(),
      defaultTimezone: z.string().refine(isValidIanaTimezone, 'Invalid IANA timezone').optional(),
      minorAgeThreshold: z.number().int().min(1).max(25).optional(),
      allowProvisionalEmergency: z.boolean().optional(),
      allowOnlineRegistration: z.boolean().optional(),
      requireDuplicateOverride: z.boolean().optional(),
      requireIdentityDocForFull: z.boolean().optional(),
      otpExpirySeconds: z.number().int().min(60).max(1800).optional(),
      otpMaxAttempts: z.number().int().min(1).max(10).optional(),
      otpCooldownSeconds: z.number().int().min(10).max(600).optional(),
      cardPrimaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      cardSecondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      cardInstructions: z.string().max(1000).nullable().optional(),
      cardShowEmergencyContact: z.boolean().optional(),
      publicCardVerifyEnabled: z.boolean().optional(),
      registrationSourcesAllowed: z.array(z.string().min(2).max(40)).min(1).optional(),
      confirmRebind: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      const result = await patientAccessService.configureModule(
        auth,
        body as Parameters<typeof patientAccessService.configureModule>[1],
        getAuditMeta(req, res),
      );
      sendSuccess(
        res,
        result.created ? 201 : 200,
        result.created ? 'Patient Management module configured' : 'Patient Management configuration updated',
        result.configuration,
      );
    } catch (err) {
      next(err);
    }
  },
);

patientAccessRouter.get('/my-access', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const access = await patientAccessService.getEffectiveAccess(auth.userId);
    sendSuccess(res, 200, 'Effective patient module access fetched', access);
  } catch (err) {
    next(err);
  }
});

patientAccessRouter.get('/integrations/status', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    await patientAccessService.requireConfiguration(auth.organizationId);
    sendSuccess(res, 200, 'Patient module integration status', {
      messaging: patientMessaging.getStatus(),
      doctorManagement: { available: true, owner: 'Doctor Management Module' },
      appointmentManagement: { available: false, owner: 'Appointment & Receptionist Module' },
      billingManagement: { available: false, owner: 'Billing & Payment Module' },
      labManagement: { available: false, owner: 'Lab Management Module' },
      pharmacyManagement: { available: false, owner: 'Pharmacy / Medicine Master Module' },
      patientPortal: { available: false, owner: 'Patient Portal Authentication Module' },
      websiteBooking: { contractReady: true, available: false, owner: 'Website Hub Module' },
    });
  } catch (err) {
    next(err);
  }
});

patientAccessRouter.put(
  '/access/:userId',
  validate({
    params: z.object({ userId: z.string().uuid() }),
    body: z.object({
      branches: z.array(
        z.object({
          branchId: z.string().uuid(),
          permissions: z.array(
            z.object({
              capability: capabilityEnum,
              canRead: z.boolean(),
              canWrite: z.boolean(),
              isExplicitDeny: z.boolean().optional(),
            }),
          ),
        }),
      ),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{
        branches: Array<{
          branchId: string;
          permissions: Array<{
            capability: Parameters<typeof patientAccessService.replaceUserGrants>[2][number]['permissions'][number]['capability'];
            canRead: boolean;
            canWrite: boolean;
            isExplicitDeny?: boolean;
          }>;
        }>;
      }>(req, res);
      const updated = await patientAccessService.replaceUserGrants(
        auth,
        getParam(req, 'userId'),
        body.branches,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Patient module permissions updated', updated);
    } catch (err) {
      next(err);
    }
  },
);

patientAccessRouter.delete(
  '/access/:userId',
  validate({
    params: z.object({ userId: z.string().uuid() }),
    query: z.object({ branchId: z.string().uuid().optional() }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
      const result = await patientAccessService.revokeUserGrants(
        auth,
        getParam(req, 'userId'),
        branchId,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Patient module permissions revoked', result);
    } catch (err) {
      next(err);
    }
  },
);
