import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import {
  buildPagination,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
} from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery, nextFollowUpNumber } from '../doctor.helpers.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export const doctorFollowUpsRouter = Router();
doctorFollowUpsRouter.use(authenticate, requireOnboardedUser);

doctorFollowUpsRouter.post(
  '/',
  validate({
    body: z.object({
      originalEncounterId: z.string().uuid(),
      consultationTypeId: z.string().uuid().optional(),
      recommendedDate: isoDate,
      recommendedEndDate: isoDate.optional(),
      followUpReason: z.string().min(2).max(1000),
      eligibilityStatus: z.enum(['FREE_ELIGIBLE', 'DISCOUNTED_ELIGIBLE', 'PAID']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{
        originalEncounterId: string;
        consultationTypeId?: string;
        recommendedDate: string;
        recommendedEndDate?: string;
        followUpReason: string;
        eligibilityStatus?: 'FREE_ELIGIBLE' | 'DISCOUNTED_ELIGIBLE' | 'PAID';
      }>(req, res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_FOLLOWUP_MANAGE', 'WRITE');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);

      const enc = await prisma.clinicalEncounter.findFirst({
        where: { id: body.originalEncounterId, organizationId: auth.organizationId },
      });
      if (!enc) throw ApiError.notFound('Original encounter not found', 'ENCOUNTER_NOT_FOUND');
      if (enc.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Only the treating doctor may recommend follow-up', 'DOCTOR_FORBIDDEN');
      }

      const created = await prisma.$transaction(async (tx) => {
        const num = await nextFollowUpNumber(tx, auth.organizationId);
        // Note: Recommending a follow-up NEVER reserves an appointment slot automatically
        const row = await tx.doctorFollowUp.create({
          data: {
            organizationId: auth.organizationId,
            branchId: enc.branchId,
            doctorId: doctor.doctorId,
            patientId: enc.patientId,
            originalEncounterId: enc.id,
            consultationTypeId: body.consultationTypeId ?? enc.consultationTypeId ?? null,
            followUpNumber: num,
            recommendedDate: parseIsoDateOnly(body.recommendedDate),
            recommendedEndDate: body.recommendedEndDate ? parseIsoDateOnly(body.recommendedEndDate) : null,
            followUpReason: body.followUpReason.trim(),
            eligibilityStatus: body.eligibilityStatus ?? 'PAID',
            status: 'RECOMMENDED',
            createdBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DOCTOR_FOLLOWUP_CREATED',
            entityType: 'DoctorFollowUp',
            entityId: row.id,
            requestId: getAuditMeta(req, res).requestId,
          },
          tx,
        );
        return row;
      });

      sendSuccess(res, 201, 'Follow-up recommended (no slot reserved automatically)', {
        ...created,
        recommendedDate: formatDateOnly(created.recommendedDate),
        recommendedEndDate: created.recommendedEndDate ? formatDateOnly(created.recommendedEndDate) : null,
      });
    } catch (err) {
      next(err);
    }
  },
);

doctorFollowUpsRouter.get(
  '/',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      bucket: z.enum(['due', 'upcoming', 'missed', 'completed', 'all']).default('all'),
      patientId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ page: number; limit: number; bucket: string; patientId?: string }>(res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_FOLLOWUP_MANAGE', 'READ');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);
      const today = parseIsoDateOnly(getTodayIsoDateInTimezone());

      const bucketWhere =
        q.bucket === 'due'
          ? { recommendedDate: today, status: { in: ['RECOMMENDED', 'SCHEDULED'] as ('RECOMMENDED' | 'SCHEDULED')[] } }
          : q.bucket === 'upcoming'
            ? { recommendedDate: { gt: today }, status: { in: ['RECOMMENDED', 'SCHEDULED'] as ('RECOMMENDED' | 'SCHEDULED')[] } }
            : q.bucket === 'missed'
              ? { recommendedDate: { lt: today }, status: { in: ['RECOMMENDED', 'SCHEDULED'] as ('RECOMMENDED' | 'SCHEDULED')[] } }
              : q.bucket === 'completed'
                ? { status: 'COMPLETED' as const }
                : {};

      const where = {
        organizationId: auth.organizationId,
        doctorId: doctor.doctorId,
        ...(q.patientId ? { patientId: q.patientId } : {}),
        ...bucketWhere,
      };
      const [total, rows] = await Promise.all([
        prisma.doctorFollowUp.count({ where }),
        prisma.doctorFollowUp.findMany({
          where,
          orderBy: { recommendedDate: 'asc' },
          skip: (q.page - 1) * q.limit,
          take: q.limit,
        }),
      ]);
      sendSuccess(res, 200, 'Doctor follow-ups fetched', {
        followUps: rows.map((r) => ({
          ...r,
          recommendedDate: formatDateOnly(r.recommendedDate),
          recommendedEndDate: r.recommendedEndDate ? formatDateOnly(r.recommendedEndDate) : null,
        })),
        pagination: buildPagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

doctorFollowUpsRouter.patch(
  '/:id',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      progressNotes: z.string().max(4000).optional(),
      improvementAssessment: z.string().max(2000).optional(),
      newComplaints: z.string().max(2000).optional(),
      medicineResponse: z.string().max(2000).optional(),
      status: z.enum(['RECOMMENDED', 'SCHEDULED', 'COMPLETED', 'MISSED', 'CANCELLED']).optional(),
      followUpEncounterId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_FOLLOWUP_MANAGE', 'WRITE');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);
      const existing = await prisma.doctorFollowUp.findFirst({
        where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Follow-up not found', 'FOLLOWUP_NOT_FOUND');
      if (existing.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Only the treating doctor may update this follow-up', 'DOCTOR_FORBIDDEN');
      }

      const updated = await prisma.doctorFollowUp.update({
        where: { id: existing.id },
        data: {
          ...(body.progressNotes !== undefined ? { progressNotes: body.progressNotes as string } : {}),
          ...(body.improvementAssessment !== undefined ? { improvementAssessment: body.improvementAssessment as string } : {}),
          ...(body.newComplaints !== undefined ? { newComplaints: body.newComplaints as string } : {}),
          ...(body.medicineResponse !== undefined ? { medicineResponse: body.medicineResponse as string } : {}),
          ...(body.followUpEncounterId !== undefined ? { followUpEncounterId: body.followUpEncounterId as string } : {}),
          ...(body.status !== undefined
            ? {
                status: body.status as 'RECOMMENDED' | 'SCHEDULED' | 'COMPLETED' | 'MISSED' | 'CANCELLED',
                ...(body.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
              }
            : {}),
          updatedBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: body.status === 'COMPLETED' ? 'DOCTOR_FOLLOWUP_COMPLETED' : 'DOCTOR_FOLLOWUP_UPDATED',
        entityType: 'DoctorFollowUp',
        entityId: updated.id,
        requestId: getAuditMeta(req, res).requestId,
      });
      sendSuccess(res, 200, 'Follow-up updated', {
        ...updated,
        recommendedDate: formatDateOnly(updated.recommendedDate),
      });
    } catch (err) {
      next(err);
    }
  },
);
