import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { getAuditMeta, getAuth, getValidatedBody } from '../patient.helpers.js';
import { patientVerificationService } from './patient-verification.service.js';

export const patientVerificationRouter = Router();
patientVerificationRouter.use(authenticate, requireOnboardedUser);

patientVerificationRouter.post(
  '/send-otp',
  validate({
    body: z.object({
      patientId: z.string().uuid().optional(),
      contactId: z.string().uuid().optional(),
      channel: z.enum(['MOBILE', 'ALTERNATE_MOBILE', 'WHATSAPP', 'EMAIL']),
      contactValue: z.string().trim().min(5).max(160),
      purpose: z.enum(['MOBILE_VERIFY', 'EMAIL_VERIFY', 'CONTACT_CHANGE', 'ONLINE_BOOKING', 'PORTAL_LINK']),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      const result = await patientVerificationService.sendOtp(
        auth,
        {
          organizationId: auth.organizationId,
          patientId: body.patientId as string | undefined,
          contactId: body.contactId as string | undefined,
          channel: body.channel as 'MOBILE' | 'ALTERNATE_MOBILE' | 'WHATSAPP' | 'EMAIL',
          contactValue: body.contactValue as string,
          purpose: body.purpose as 'MOBILE_VERIFY' | 'EMAIL_VERIFY' | 'CONTACT_CHANGE' | 'ONLINE_BOOKING' | 'PORTAL_LINK',
        },
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, result.message, result);
    } catch (err) {
      next(err);
    }
  },
);

patientVerificationRouter.post(
  '/verify-otp',
  validate({
    body: z.object({
      challengeId: z.string().uuid(),
      otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
      purpose: z.enum(['MOBILE_VERIFY', 'EMAIL_VERIFY', 'CONTACT_CHANGE', 'ONLINE_BOOKING', 'PORTAL_LINK']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{ challengeId: string; otp: string; purpose?: 'MOBILE_VERIFY' | 'EMAIL_VERIFY' | 'CONTACT_CHANGE' | 'ONLINE_BOOKING' | 'PORTAL_LINK' }>(req, res);
      const result = await patientVerificationService.verifyOtp(
        auth,
        { organizationId: auth.organizationId, challengeId: body.challengeId, otp: body.otp, purpose: body.purpose },
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Contact verified successfully', result);
    } catch (err) {
      next(err);
    }
  },
);

patientVerificationRouter.post(
  '/resend-otp',
  validate({
    body: z.object({
      challengeId: z.string().uuid(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{ challengeId: string }>(req, res);
      const result = await patientVerificationService.resendOtp(
        auth,
        { organizationId: auth.organizationId, challengeId: body.challengeId },
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, result.message, result);
    } catch (err) {
      next(err);
    }
  },
);
