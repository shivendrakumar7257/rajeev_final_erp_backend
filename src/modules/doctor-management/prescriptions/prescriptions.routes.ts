import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { isValidIsoCalendarDate } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { prescriptionsService } from './prescriptions.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const itemSchema = z.object({
  medicineId: z.string().uuid().optional(),
  medicineNameSnapshot: z.string().min(1).max(200),
  medicineCategory: z.string().max(80).optional(),
  formulation: z.string().max(80).optional(),
  potency: z.string().max(40).optional(),
  strength: z.string().max(60).optional(),
  dosage: z.string().max(80).optional(),
  dosageUnit: z.string().max(40).optional(),
  frequency: z.string().max(100).optional(),
  route: z.string().max(60).optional(),
  duration: z.string().max(80).optional(),
  quantity: z.number().positive().max(10000).optional(),
  timing: z.string().max(80).optional(),
  foodInstructions: z.string().max(160).optional(),
  administrationInstructions: z.string().max(400).optional(),
  specialInstructions: z.string().max(400).optional(),
  displayOrder: z.number().int().min(0).optional(),
});

export const prescriptionsRouter = Router();
prescriptionsRouter.use(authenticate, requireOnboardedUser);

prescriptionsRouter.post(
  '/',
  validate({
    body: z.object({
      encounterId: z.string().uuid(),
      prescriptionDate: isoDate.optional(),
      diagnosisReference: z.string().max(1000).optional(),
      generalAdvice: z.string().max(2000).optional(),
      dietAdvice: z.string().max(2000).optional(),
      lifestyleAdvice: z.string().max(2000).optional(),
      precautions: z.string().max(2000).optional(),
      followUpDate: isoDate.optional(),
      patientNameSnap: z.string().max(160).optional(),
      patientAgeSnap: z.string().max(20).optional(),
      patientGenderSnap: z.string().max(20).optional(),
      items: z.array(itemSchema).min(1).max(50),
    }),
  }),
  async (req, res, next) => {
    try {
      const rx = await prescriptionsService.createDraft(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Draft prescription created', rx);
    } catch (err) {
      next(err);
    }
  },
);

prescriptionsRouter.get(
  '/',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      patientId: z.string().uuid().optional(),
      encounterId: z.string().uuid().optional(),
      status: z.enum(['DRAFT', 'SIGNED', 'AMENDED', 'CANCELLED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await prescriptionsService.listPrescriptions(getAuth(req), getValidatedQuery(res));
      sendSuccess(res, 200, 'Prescriptions fetched', result);
    } catch (err) {
      next(err);
    }
  },
);

prescriptionsRouter.post(
  '/:id/finalize',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      expectedVersion: z.number().int().positive(),
      confirmDoctorReviewed: z.boolean(),
    }),
  }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<{ expectedVersion: number; confirmDoctorReviewed: boolean }>(req, res);
      const rx = await prescriptionsService.signPrescription(
        getAuth(req),
        getParam(req, 'id'),
        body,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Prescription signed successfully', rx);
    } catch (err) {
      next(err);
    }
  },
);

prescriptionsRouter.post(
  '/:id/amendments',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      expectedVersion: z.number().int().positive(),
      amendmentReason: z.string().min(3).max(1000),
      generalAdvice: z.string().max(2000).optional(),
      items: z.array(itemSchema).min(1).max(50).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const rx = await prescriptionsService.amendPrescription(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Prescription amended', rx);
    } catch (err) {
      next(err);
    }
  },
);

prescriptionsRouter.post(
  '/:id/cancel',
  validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ reason: z.string().min(3).max(500) }) }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<{ reason: string }>(req, res);
      const rx = await prescriptionsService.cancelPrescription(
        getAuth(req),
        getParam(req, 'id'),
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Prescription cancelled', rx);
    } catch (err) {
      next(err);
    }
  },
);

prescriptionsRouter.get(
  '/:id/pdf',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const { buffer, fileName } = await prescriptionsService.renderPdf(
        getAuth(req),
        getParam(req, 'id'),
        getAuditMeta(req, res),
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(buffer);
    } catch (err) {
      next(err);
    }
  },
);
