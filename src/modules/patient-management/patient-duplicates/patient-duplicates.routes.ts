import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { buildPagination, isValidIsoCalendarDate } from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../patient.helpers.js';
import { patientDuplicatesService } from './patient-duplicates.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export const patientDuplicatesRouter = Router();
patientDuplicatesRouter.use(authenticate, requireOnboardedUser);

patientDuplicatesRouter.post(
  '/check-duplicates',
  validate({
    body: z.object({
      uhid: z.string().trim().max(40).optional(),
      firstName: z.string().trim().max(100).optional(),
      middleName: z.string().trim().max(100).optional(),
      lastName: z.string().trim().max(100).optional(),
      fullName: z.string().trim().max(200).optional(),
      mobileNumber: z.string().trim().max(25).optional(),
      email: z.string().trim().email().optional(),
      dateOfBirth: isoDate.optional(),
      approximateAge: z.number().int().min(0).max(150).optional(),
      gender: z.enum(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY', 'UNKNOWN']).optional(),
      identifierType: z.string().trim().max(40).optional(),
      identifierValue: z.string().trim().max(80).optional(),
      excludePatientId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await patientAccessService.assertCapability(auth, 'PATIENT_SEARCH', 'READ');
      const body = getValidatedBody<Parameters<typeof patientDuplicatesService.findDuplicateCandidates>[1]>(req, res);
      const result = await patientDuplicatesService.findDuplicateCandidates(auth.organizationId, body);
      sendSuccess(res, 200, 'Duplicate check completed (shared contacts are never auto-merged)', result);
    } catch (err) {
      next(err);
    }
  },
);

patientDuplicatesRouter.get(
  '/duplicate-candidates',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      reviewStatus: z.enum(['PENDING', 'CONFIRMED_DUPLICATE', 'NOT_DUPLICATE', 'IGNORED', 'MERGED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ page: number; limit: number; reviewStatus?: string }>(res);
      await patientAccessService.assertCapability(auth, 'PATIENT_DUPLICATE_REVIEW', 'READ');

      const where = {
        organizationId: auth.organizationId,
        ...(q.reviewStatus ? { reviewStatus: q.reviewStatus as never } : {}),
      };
      const [total, rows] = await Promise.all([
        prisma.patientDuplicateCandidate.count({ where }),
        prisma.patientDuplicateCandidate.findMany({
          where,
          include: {
            patientA: { select: { id: true, uhid: true, displayName: true, gender: true, patientStatus: true } },
            patientB: { select: { id: true, uhid: true, displayName: true, gender: true, patientStatus: true } },
          },
          orderBy: [{ matchScore: 'desc' }, { createdAt: 'desc' }],
          skip: (q.page - 1) * q.limit,
          take: q.limit,
        }),
      ]);
      sendSuccess(res, 200, 'Duplicate candidates fetched', {
        candidates: rows,
        pagination: buildPagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

patientDuplicatesRouter.post(
  '/duplicate-candidates/:id/review',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      reviewStatus: z.enum(['CONFIRMED_DUPLICATE', 'NOT_DUPLICATE', 'IGNORED']),
      resolutionNotes: z.string().trim().min(3).max(500),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const id = getParam(req, 'id');
      const body = getValidatedBody<{ reviewStatus: 'CONFIRMED_DUPLICATE' | 'NOT_DUPLICATE' | 'IGNORED'; resolutionNotes: string }>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_DUPLICATE_REVIEW', 'WRITE');

      const existing = await prisma.patientDuplicateCandidate.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Duplicate candidate not found', 'DUPLICATE_CANDIDATE_NOT_FOUND');

      const updated = await prisma.patientDuplicateCandidate.update({
        where: { id },
        data: {
          reviewStatus: body.reviewStatus,
          reviewedBy: auth.userId,
          reviewedAt: new Date(),
          resolutionNotes: body.resolutionNotes,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_DUPLICATE_REVIEWED',
        entityType: 'PatientDuplicateCandidate',
        entityId: id,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { reviewStatus: body.reviewStatus },
      });
      sendSuccess(res, 200, 'Duplicate candidate reviewed', updated);
    } catch (err) {
      next(err);
    }
  },
);
