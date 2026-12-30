import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  cleanupTempFile,
  doctorFileUploadMiddleware,
  validateWithDoctorFileCleanup,
} from '../doctor-upload.js';
import { isValidIsoCalendarDate } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { clinicalEncountersService } from './clinical-encounters.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const modeEnum = z.enum(['IN_CLINIC', 'ONLINE', 'VIDEO', 'PHONE', 'HOME_VISIT']);
const idParams = z.object({ id: z.string().uuid() });

export const clinicalEncountersRouter = Router();
clinicalEncountersRouter.use(authenticate, requireOnboardedUser);

clinicalEncountersRouter.post(
  '/',
  validate({
    body: z.object({
      branchId: z.string().uuid(),
      patientId: z.string().uuid(),
      appointmentId: z.string().uuid().optional(),
      consultationTypeId: z.string().uuid().optional(),
      consultationMode: modeEnum.optional(),
      consultationDate: isoDate.optional(),
      chiefComplaintsText: z.string().max(4000).optional(),
      templateVersionId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const enc = await clinicalEncountersService.createEncounter(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Clinical encounter created', enc);
    } catch (err) {
      next(err);
    }
  },
);

clinicalEncountersRouter.get(
  '/',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      branchId: z.string().uuid().optional(),
      patientId: z.string().uuid().optional(),
      status: z.enum(['DRAFT', 'IN_PROGRESS', 'FINALIZED', 'AMENDED', 'CANCELLED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const result = await clinicalEncountersService.listEncounters(getAuth(req), getValidatedQuery(res));
      sendSuccess(res, 200, 'Clinical encounters fetched', result);
    } catch (err) {
      next(err);
    }
  },
);

clinicalEncountersRouter.get('/:id', validate({ params: idParams }), async (req, res, next) => {
  try {
    const enc = await clinicalEncountersService.getEncounterById(getAuth(req), getParam(req, 'id'));
    sendSuccess(res, 200, 'Clinical encounter fetched', enc);
  } catch (err) {
    next(err);
  }
});

clinicalEncountersRouter.patch(
  '/:id',
  validate({
    params: idParams,
    body: z.object({
      expectedVersion: z.number().int().positive(),
      chiefComplaintsText: z.string().max(4000).optional(),
      presentingHistory: z.string().max(8000).optional(),
      examinationFindings: z.string().max(8000).optional(),
      provisionalDiagnosis: z.string().max(2000).optional(),
      finalDiagnosis: z.string().max(2000).optional(),
      differentialDiagnosis: z.string().max(2000).optional(),
      clinicalAssessment: z.string().max(6000).optional(),
      treatmentPlan: z.string().max(6000).optional(),
      clinicalNotes: z.string().max(8000).optional(),
      confidentialNotes: z.string().max(8000).optional(),
      patientAdvice: z.string().max(4000).optional(),
      followUpRequired: z.boolean().optional(),
      followUpDate: isoDate.nullable().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const enc = await clinicalEncountersService.updateDraft(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Clinical encounter draft saved', enc);
    } catch (err) {
      next(err);
    }
  },
);

clinicalEncountersRouter.post(
  '/:id/finalize',
  validate({ params: idParams, body: z.object({ expectedVersion: z.number().int().positive() }) }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<{ expectedVersion: number }>(req, res);
      const enc = await clinicalEncountersService.finalizeEncounter(
        getAuth(req),
        getParam(req, 'id'),
        body.expectedVersion,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Clinical encounter finalized', enc);
    } catch (err) {
      next(err);
    }
  },
);

clinicalEncountersRouter.post(
  '/:id/amendments',
  validate({
    params: idParams,
    body: z.object({
      expectedVersion: z.number().int().positive(),
      amendmentReason: z.string().min(3).max(1000),
      clinicalAssessment: z.string().max(6000).optional(),
      treatmentPlan: z.string().max(6000).optional(),
      finalDiagnosis: z.string().max(2000).optional(),
      clinicalNotes: z.string().max(8000).optional(),
      patientAdvice: z.string().max(4000).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const enc = await clinicalEncountersService.amendEncounter(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Clinical encounter amended with audit trail', enc);
    } catch (err) {
      next(err);
    }
  },
);

clinicalEncountersRouter.post(
  '/:id/vitals',
  validate({
    params: idParams,
    body: z.object({
      heightCm: z.number().positive().max(300).optional(),
      weightKg: z.number().positive().max(500).optional(),
      systolicBp: z.number().int().min(40).max(300).optional(),
      diastolicBp: z.number().int().min(20).max(200).optional(),
      pulseRate: z.number().int().min(20).max(250).optional(),
      respiratoryRate: z.number().int().min(4).max(80).optional(),
      temperature: z.number().min(80).max(115).optional(),
      temperatureUnit: z.enum(['F', 'C']).optional(),
      spo2: z.number().min(40).max(100).optional(),
      bloodGlucose: z.number().positive().max(1000).optional(),
      bloodGlucoseUnit: z.string().max(20).optional(),
      measurementSource: z.string().max(40).optional(),
      remarks: z.string().max(500).optional(),
      correctVitalId: z.string().uuid().optional(),
      correctionReason: z.string().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const vital = await clinicalEncountersService.addVital(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Clinical vitals recorded', vital);
    } catch (err) {
      next(err);
    }
  },
);

clinicalEncountersRouter.post(
  '/:id/diagnoses',
  validate({
    params: idParams,
    body: z.object({
      diseaseMasterId: z.string().uuid().optional(),
      diagnosisName: z.string().min(2).max(200),
      diagnosisType: z.enum(['PROVISIONAL', 'CONFIRMED', 'DIFFERENTIAL', 'PRIMARY', 'SECONDARY']).optional(),
      diseaseCategory: z.string().max(100).optional(),
      diagnosisDate: isoDate.optional(),
      diagnosisStatus: z.enum(['ACTIVE', 'RESOLVED', 'CHRONIC', 'RULED_OUT']).optional(),
      codingSystem: z.string().max(40).optional(),
      icdCode: z.string().max(40).optional(),
      clinicalRemarks: z.string().max(1000).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const diag = await clinicalEncountersService.addDiagnosis(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Clinical diagnosis recorded', diag);
    } catch (err) {
      next(err);
    }
  },
);

clinicalEncountersRouter.post(
  '/:id/attachments',
  doctorFileUploadMiddleware,
  validateWithDoctorFileCleanup(
    validate({
      params: idParams,
      body: z.object({
        attachmentCategory: z.enum([
          'PREVIOUS_MEDICAL_REPORT',
          'EXTERNAL_LAB_REPORT',
          'CLINICAL_PHOTOGRAPH',
          'PREVIOUS_PRESCRIPTION',
          'SCANNED_MEDICAL_DOCUMENT',
          'INVESTIGATION_ATTACHMENT',
          'FOLLOW_UP_PHOTOGRAPH',
        ]),
        visibilityClassification: z.enum(['DOCTOR_ONLY', 'CLINICAL_TEAM', 'PATIENT_VISIBLE']).optional(),
        description: z.string().max(500).optional(),
        consentReference: z.string().max(120).optional(),
      }),
    }),
  ),
  async (req, res, next) => {
    try {
      const att = await clinicalEncountersService.uploadAttachment(
        getAuth(req),
        getParam(req, 'id'),
        req.file,
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Clinical attachment uploaded securely', att);
    } catch (err) {
      next(err);
    } finally {
      await cleanupTempFile(req.file);
    }
  },
);

clinicalEncountersRouter.get(
  '/:id/attachments/:attachmentId/download',
  validate({ params: z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const result = await clinicalEncountersService.downloadAttachment(
        getAuth(req),
        getParam(req, 'id'),
        getParam(req, 'attachmentId'),
        getAuditMeta(req, res),
      );
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(result.buffer);
    } catch (err) {
      next(err);
    }
  },
);
