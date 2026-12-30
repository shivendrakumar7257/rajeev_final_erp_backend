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
import { buildPagination } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery, nextInvestigationRequestNumber } from '../doctor.helpers.js';

export const investigationRequestsRouter = Router();
investigationRequestsRouter.use(authenticate, requireOnboardedUser);

investigationRequestsRouter.post(
  '/',
  validate({
    body: z.object({
      encounterId: z.string().uuid(),
      investigationType: z.enum(['INTERNAL', 'EXTERNAL']).optional(),
      priority: z.enum(['ROUTINE', 'URGENT']).optional(),
      clinicalIndication: z.string().max(1000).optional(),
      instructions: z.string().max(1000).optional(),
      items: z
        .array(
          z.object({
            testReference: z.string().max(100).optional(),
            testNameSnapshot: z.string().min(1).max(200),
          }),
        )
        .min(1)
        .max(30),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{
        encounterId: string;
        investigationType?: 'INTERNAL' | 'EXTERNAL';
        priority?: 'ROUTINE' | 'URGENT';
        clinicalIndication?: string;
        instructions?: string;
        items: Array<{ testReference?: string; testNameSnapshot: string }>;
      }>(req, res);
      const meta = getAuditMeta(req, res);

      await doctorAccessService.assertCapability(auth, 'DOCTOR_INVESTIGATION_REQUEST', 'WRITE');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);
      const enc = await prisma.clinicalEncounter.findFirst({
        where: { id: body.encounterId, organizationId: auth.organizationId },
      });
      if (!enc) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
      if (enc.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Only the assigned doctor may order investigations', 'DOCTOR_FORBIDDEN');
      }

      const created = await prisma.$transaction(async (tx) => {
        const num = await nextInvestigationRequestNumber(tx, auth.organizationId);
        const reqRow = await tx.doctorInvestigationRequest.create({
          data: {
            organizationId: auth.organizationId,
            branchId: enc.branchId,
            encounterId: enc.id,
            patientId: enc.patientId,
            doctorId: doctor.doctorId,
            investigationRequestNumber: num,
            investigationType: body.investigationType ?? 'INTERNAL',
            priority: body.priority ?? 'ROUTINE',
            clinicalIndication: body.clinicalIndication?.trim() ?? null,
            instructions: body.instructions?.trim() ?? null,
            // Never auto-marks tests as completed; Lab module owns completion
            status: 'REQUESTED',
            createdBy: auth.userId,
            items: {
              createMany: {
                data: body.items.map((it) => ({
                  testReference: it.testReference?.trim() ?? null,
                  testNameSnapshot: it.testNameSnapshot.trim(),
                  labStatus: 'PENDING_LAB',
                })),
              },
            },
          },
          include: { items: true },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DOCTOR_INVESTIGATION_REQUESTED',
            entityType: 'DoctorInvestigationRequest',
            entityId: reqRow.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { requestNumber: num, itemCount: body.items.length },
          },
          tx,
        );
        return reqRow;
      });

      sendSuccess(res, 201, 'Investigation request created', created);
    } catch (err) {
      next(err);
    }
  },
);

investigationRequestsRouter.get(
  '/',
  validate({
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      patientId: z.string().uuid().optional(),
      status: z.enum(['REQUESTED', 'PARTIALLY_REVIEWED', 'REVIEWED', 'CANCELLED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ page: number; limit: number; patientId?: string; status?: string }>(res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_INVESTIGATION_REQUEST', 'READ');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);

      const where = {
        organizationId: auth.organizationId,
        doctorId: doctor.doctorId,
        ...(q.patientId ? { patientId: q.patientId } : {}),
        ...(q.status ? { status: q.status as 'REQUESTED' | 'PARTIALLY_REVIEWED' | 'REVIEWED' | 'CANCELLED' } : {}),
      };
      const [total, rows] = await Promise.all([
        prisma.doctorInvestigationRequest.count({ where }),
        prisma.doctorInvestigationRequest.findMany({
          where,
          include: { items: true },
          orderBy: { requestedAt: 'desc' },
          skip: (q.page - 1) * q.limit,
          take: q.limit,
        }),
      ]);
      sendSuccess(res, 200, 'Investigation requests fetched', {
        requests: rows,
        pagination: buildPagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

investigationRequestsRouter.post(
  '/:id/cancel',
  validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ reason: z.string().min(3).max(500) }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{ reason: string }>(req, res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_INVESTIGATION_REQUEST', 'WRITE');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);
      const existing = await prisma.doctorInvestigationRequest.findFirst({
        where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Investigation request not found', 'INVESTIGATION_NOT_FOUND');
      if (existing.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Only requesting doctor may cancel', 'DOCTOR_FORBIDDEN');
      }
      const updated = await prisma.doctorInvestigationRequest.update({
        where: { id: existing.id },
        data: { status: 'CANCELLED', cancellationReason: body.reason.trim() },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'DOCTOR_INVESTIGATION_CANCELLED',
        entityType: 'DoctorInvestigationRequest',
        entityId: existing.id,
        requestId: getAuditMeta(req, res).requestId,
      });
      sendSuccess(res, 200, 'Investigation request cancelled', updated);
    } catch (err) {
      next(err);
    }
  },
);

investigationRequestsRouter.post(
  '/:id/items/:itemId/review',
  validate({
    params: z.object({ id: z.string().uuid(), itemId: z.string().uuid() }),
    body: z.object({
      labReportRefId: z.string().max(120).optional(),
      doctorReviewNote: z.string().min(1).max(2000),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const body = getValidatedBody<{ labReportRefId?: string; doctorReviewNote: string }>(req, res);
      await doctorAccessService.assertCapability(auth, 'DOCTOR_LAB_REPORT_REVIEW', 'WRITE');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);

      const result = await prisma.$transaction(async (tx) => {
        const reqRow = await tx.doctorInvestigationRequest.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: { items: true },
        });
        if (!reqRow) throw ApiError.notFound('Investigation request not found', 'INVESTIGATION_NOT_FOUND');
        if (reqRow.doctorId !== doctor.doctorId) {
          throw ApiError.forbidden('Only the authorized doctor may review this report', 'DOCTOR_FORBIDDEN');
        }
        const item = reqRow.items.find((i) => i.id === getParam(req, 'itemId'));
        if (!item) throw ApiError.notFound('Investigation item not found', 'INVESTIGATION_ITEM_NOT_FOUND');

        const now = new Date();
        const updatedItem = await tx.doctorInvestigationItem.update({
          where: { id: item.id },
          data: {
            labReportRefId: body.labReportRefId ?? item.labReportRefId,
            doctorReviewNote: body.doctorReviewNote.trim(),
            reviewedBy: auth.userId,
            reviewedAt: now,
            acknowledgedAt: now,
          },
        });

        const allReviewed = reqRow.items.every((i) => i.id === item.id || i.reviewedAt !== null);
        await tx.doctorInvestigationRequest.update({
          where: { id: reqRow.id },
          data: { status: allReviewed ? 'REVIEWED' : 'PARTIALLY_REVIEWED' },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DOCTOR_INVESTIGATION_REVIEWED',
            entityType: 'DoctorInvestigationItem',
            entityId: item.id,
            requestId: getAuditMeta(req, res).requestId,
          },
          tx,
        );
        return updatedItem;
      });

      sendSuccess(res, 200, 'Investigation report reviewed and acknowledged', result);
    } catch (err) {
      next(err);
    }
  },
);
