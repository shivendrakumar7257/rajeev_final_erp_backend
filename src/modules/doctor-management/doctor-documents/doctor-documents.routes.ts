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
import { doctorDocumentsService } from './doctor-documents.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const uploadBodySchema = z.object({
  documentCategory: z.enum([
    'MEDICAL_REGISTRATION_CERTIFICATE',
    'DEGREE_CERTIFICATE',
    'EXPERIENCE_CERTIFICATE',
    'SPECIALISATION_CERTIFICATE',
    'PROFESSIONAL_LICENSE',
    'SIGNATURE',
    'DOCTOR_STAMP',
    'ADDITIONAL_PROFESSIONAL_DOCUMENT',
  ]),
  documentNumber: z.string().max(100).optional(),
  title: z.string().max(160).optional(),
  issuingAuthority: z.string().max(160).optional(),
  issueDate: isoDate.optional(),
  expiryDate: isoDate.optional(),
  replaceDocumentGroupId: z.string().uuid().optional(),
});

export const doctorDocumentsNestedRouter = Router();
doctorDocumentsNestedRouter.use(authenticate, requireOnboardedUser);

doctorDocumentsNestedRouter.post(
  '/:doctorId/documents',
  doctorFileUploadMiddleware,
  validateWithDoctorFileCleanup(validate({ params: z.object({ doctorId: z.string().uuid() }), body: uploadBodySchema })),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<z.infer<typeof uploadBodySchema>>(req, res);
      const doc = await doctorDocumentsService.uploadDocument(
        getAuth(req),
        getParam(req, 'doctorId'),
        req.file,
        body,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Doctor document uploaded securely', doc);
    } catch (err) {
      next(err);
    } finally {
      await cleanupTempFile(req.file);
    }
  },
);

doctorDocumentsNestedRouter.get(
  '/:doctorId/documents',
  validate({
    params: z.object({ doctorId: z.string().uuid() }),
    query: z.object({ includeHistory: z.coerce.boolean().optional() }),
  }),
  async (req, res, next) => {
    try {
      const query = getValidatedQuery<{ includeHistory?: boolean }>(res);
      const docs = await doctorDocumentsService.listDocuments(
        getAuth(req),
        getParam(req, 'doctorId'),
        Boolean(query.includeHistory),
      );
      sendSuccess(res, 200, 'Doctor documents fetched', { documents: docs });
    } catch (err) {
      next(err);
    }
  },
);

export const doctorDocumentsRouter = Router();
doctorDocumentsRouter.use(authenticate, requireOnboardedUser);

doctorDocumentsRouter.get(
  '/expiring',
  validate({
    query: z.object({
      daysAhead: z.coerce.number().int().min(1).max(365).default(30),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
  }),
  async (req, res, next) => {
    try {
      const q = getValidatedQuery<{ daysAhead: number; page: number; limit: number }>(res);
      const result = await doctorDocumentsService.listExpiringOrExpired(getAuth(req), {
        mode: 'expiring',
        ...q,
      });
      sendSuccess(res, 200, 'Expiring doctor documents fetched', result);
    } catch (err) {
      next(err);
    }
  },
);

doctorDocumentsRouter.get(
  '/expired',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
  }),
  async (req, res, next) => {
    try {
      const q = getValidatedQuery<{ page: number; limit: number }>(res);
      const result = await doctorDocumentsService.listExpiringOrExpired(getAuth(req), {
        mode: 'expired',
        daysAhead: 0,
        ...q,
      });
      sendSuccess(res, 200, 'Expired doctor documents fetched', result);
    } catch (err) {
      next(err);
    }
  },
);

doctorDocumentsRouter.post(
  '/:documentId/verify',
  validate({
    params: z.object({ documentId: z.string().uuid() }),
    body: z.object({
      status: z.enum(['VERIFIED', 'REJECTED']),
      rejectionReason: z.string().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<{ status: 'VERIFIED' | 'REJECTED'; rejectionReason?: string }>(req, res);
      const updated = await doctorDocumentsService.verifyDocument(
        getAuth(req),
        getParam(req, 'documentId'),
        body,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor document verification updated', updated);
    } catch (err) {
      next(err);
    }
  },
);

doctorDocumentsRouter.get(
  '/:documentId/download',
  validate({ params: z.object({ documentId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const result = await doctorDocumentsService.downloadDocument(
        getAuth(req),
        getParam(req, 'documentId'),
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
