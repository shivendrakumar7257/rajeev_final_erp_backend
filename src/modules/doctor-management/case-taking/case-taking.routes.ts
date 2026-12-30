import type { Prisma } from '@prisma/client';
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
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../doctor.helpers.js';

const anyJson = z.record(z.string(), z.unknown()).optional();

const complaintSchema = z.object({
  complaintName: z.string().min(1).max(200),
  location: z.string().max(160).optional(),
  duration: z.string().max(100).optional(),
  onset: z.string().max(100).optional(),
  severity: z.string().max(60).optional(),
  sensation: z.string().max(200).optional(),
  frequency: z.string().max(100).optional(),
  progression: z.string().max(200).optional(),
  aggravatingFactor: z.string().max(500).optional(),
  relievingFactor: z.string().max(500).optional(),
  associatedSymptom: z.string().max(500).optional(),
  previousTreatment: z.string().max(500).optional(),
  displayOrder: z.number().int().min(0).optional(),
});

/**
 * Structured Homoeopathy Case-Taking sub-router mounted under /clinical-encounters.
 * All fields are optional and clinician-entered. ZERO automated diagnosis, remedy, or potency suggestions.
 */
export const caseTakingNestedRouter = Router();
caseTakingNestedRouter.use(authenticate, requireOnboardedUser);

caseTakingNestedRouter.put(
  '/:id/case-taking',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      templateVersionId: z.string().uuid().optional(),
      chiefComplaints: z.array(complaintSchema).max(30).optional(),
      presentIllness: anyJson,
      pastMedicalHistory: anyJson,
      familyHistory: anyJson,
      personalHistory: anyJson,
      physicalGenerals: anyJson,
      mentalEmotional: anyJson,
      modalities: anyJson,
      reproductiveHistory: anyJson,
      homoeopathyNotes: anyJson,
      customResponses: anyJson,
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const encounterId = getParam(req, 'id');
      const body = getValidatedBody<Record<string, unknown>>(req, res);
      const meta = getAuditMeta(req, res);

      await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_UPDATE', 'WRITE');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);

      const saved = await prisma.$transaction(async (tx) => {
        const enc = await tx.clinicalEncounter.findFirst({
          where: { id: encounterId, organizationId: auth.organizationId },
        });
        if (!enc) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
        if (enc.doctorId !== doctor.doctorId) {
          throw ApiError.forbidden('Cannot modify another doctor\'s case taking record', 'DOCTOR_FORBIDDEN');
        }
        if (enc.status === 'FINALIZED' || enc.status === 'CANCELLED') {
          throw ApiError.conflict('Cannot edit case taking on a finalized encounter', 'ENCOUNTER_IMMUTABLE');
        }

        const complaints = body.chiefComplaints as Array<z.infer<typeof complaintSchema>> | undefined;
        if (complaints) {
          await tx.clinicalComplaint.deleteMany({ where: { encounterId } });
          if (complaints.length > 0) {
            await tx.clinicalComplaint.createMany({
              data: complaints.map((c, idx) => ({
                encounterId,
                complaintName: c.complaintName,
                location: c.location ?? null,
                duration: c.duration ?? null,
                onset: c.onset ?? null,
                severity: c.severity ?? null,
                sensation: c.sensation ?? null,
                frequency: c.frequency ?? null,
                progression: c.progression ?? null,
                aggravatingFactor: c.aggravatingFactor ?? null,
                relievingFactor: c.relievingFactor ?? null,
                associatedSymptom: c.associatedSymptom ?? null,
                previousTreatment: c.previousTreatment ?? null,
                displayOrder: c.displayOrder ?? idx,
              })),
            });
          }
        }

        const record = await tx.clinicalCaseTaking.upsert({
          where: { encounterId },
          create: {
            encounterId,
            templateVersionId: (body.templateVersionId as string | undefined) ?? null,
            presentIllness: body.presentIllness as Prisma.InputJsonValue | undefined,
            pastMedicalHistory: body.pastMedicalHistory as Prisma.InputJsonValue | undefined,
            familyHistory: body.familyHistory as Prisma.InputJsonValue | undefined,
            personalHistory: body.personalHistory as Prisma.InputJsonValue | undefined,
            physicalGenerals: body.physicalGenerals as Prisma.InputJsonValue | undefined,
            mentalEmotional: body.mentalEmotional as Prisma.InputJsonValue | undefined,
            modalities: body.modalities as Prisma.InputJsonValue | undefined,
            reproductiveHistory: body.reproductiveHistory as Prisma.InputJsonValue | undefined,
            homoeopathyNotes: body.homoeopathyNotes as Prisma.InputJsonValue | undefined,
            customResponses: body.customResponses as Prisma.InputJsonValue | undefined,
            updatedBy: auth.userId,
          },
          update: {
            ...(body.templateVersionId !== undefined ? { templateVersionId: body.templateVersionId as string } : {}),
            ...(body.presentIllness !== undefined ? { presentIllness: body.presentIllness as Prisma.InputJsonValue } : {}),
            ...(body.pastMedicalHistory !== undefined ? { pastMedicalHistory: body.pastMedicalHistory as Prisma.InputJsonValue } : {}),
            ...(body.familyHistory !== undefined ? { familyHistory: body.familyHistory as Prisma.InputJsonValue } : {}),
            ...(body.personalHistory !== undefined ? { personalHistory: body.personalHistory as Prisma.InputJsonValue } : {}),
            ...(body.physicalGenerals !== undefined ? { physicalGenerals: body.physicalGenerals as Prisma.InputJsonValue } : {}),
            ...(body.mentalEmotional !== undefined ? { mentalEmotional: body.mentalEmotional as Prisma.InputJsonValue } : {}),
            ...(body.modalities !== undefined ? { modalities: body.modalities as Prisma.InputJsonValue } : {}),
            ...(body.reproductiveHistory !== undefined ? { reproductiveHistory: body.reproductiveHistory as Prisma.InputJsonValue } : {}),
            ...(body.homoeopathyNotes !== undefined ? { homoeopathyNotes: body.homoeopathyNotes as Prisma.InputJsonValue } : {}),
            ...(body.customResponses !== undefined ? { customResponses: body.customResponses as Prisma.InputJsonValue } : {}),
            updatedBy: auth.userId,
            version: { increment: 1 },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'CLINICAL_CASE_TAKING_SAVED',
            entityType: 'ClinicalCaseTaking',
            entityId: record.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { encounterId, version: record.version },
          },
          tx,
        );

        const storedComplaints = await tx.clinicalComplaint.findMany({
          where: { encounterId },
          orderBy: { displayOrder: 'asc' },
        });
        return { caseTaking: record, chiefComplaints: storedComplaints };
      });

      sendSuccess(res, 200, 'Homoeopathy case taking saved', saved);
    } catch (err) {
      next(err);
    }
  },
);

caseTakingNestedRouter.get(
  '/:id/case-taking',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const encounterId = getParam(req, 'id');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);
      const enc = await prisma.clinicalEncounter.findFirst({
        where: { id: encounterId, organizationId: auth.organizationId },
        include: { caseTaking: true, complaints: { orderBy: { displayOrder: 'asc' } } },
      });
      if (!enc) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
      if (enc.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Cannot access another doctor\'s case taking record', 'DOCTOR_FORBIDDEN');
      }
      sendSuccess(res, 200, 'Homoeopathy case taking fetched', {
        encounterId,
        caseTaking: enc.caseTaking,
        chiefComplaints: enc.complaints,
      });
    } catch (err) {
      next(err);
    }
  },
);
