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
import { buildPagination, formatDateOnly } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedQuery } from '../doctor.helpers.js';
import { doctorIntegrations } from '../integrations/doctor-integrations.registry.js';

export const patientHistoryRouter = Router();
patientHistoryRouter.use(authenticate, requireOnboardedUser);

/**
 * Care-relationship gated chronological clinical timeline.
 * Doctors CANNOT browse arbitrary patients solely because they share an organization.
 */
patientHistoryRouter.get(
  '/:patientId/timeline',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    query: z.object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const q = getValidatedQuery<{ page: number; limit: number }>(res);
      const meta = getAuditMeta(req, res);

      await doctorAccessService.assertCapability(auth, 'DOCTOR_PATIENT_HISTORY_READ', 'READ');
      const doctor = await doctorAccessService.requireActiveDoctor(auth);

      // Verify explicit care relationship: either existing encounter/prescription/follow-up OR PatientDirectoryPort confirms it
      const [localCareCount, externalCare] = await Promise.all([
        prisma.clinicalEncounter.count({
          where: { organizationId: auth.organizationId, patientId, doctorId: doctor.doctorId },
        }),
        doctorIntegrations.patient.isAvailable
          ? doctorIntegrations.patient.verifyCareRelationship(auth.organizationId, doctor.doctorId, patientId)
          : Promise.resolve(false),
      ]);

      if (localCareCount === 0 && !externalCare) {
        throw ApiError.forbidden(
          'No authorized care relationship exists for this patient.',
          'CARE_RELATIONSHIP_REQUIRED',
        );
      }

      const [patientSummary, encTotal, encounters, prescriptions, investigations, followUps, labReports] =
        await Promise.all([
          doctorIntegrations.patient.isAvailable
            ? doctorIntegrations.patient.getPatientById(auth.organizationId, patientId)
            : Promise.resolve(null),
          prisma.clinicalEncounter.count({ where: { organizationId: auth.organizationId, patientId } }),
          prisma.clinicalEncounter.findMany({
            where: { organizationId: auth.organizationId, patientId },
            select: {
              id: true,
              encounterNumber: true,
              consultationDate: true,
              consultationMode: true,
              chiefComplaintsText: true,
              provisionalDiagnosis: true,
              finalDiagnosis: true,
              status: true,
              doctorId: true,
              // confidentialNotes visible ONLY to authoring doctor!
              confidentialNotes: true,
              doctor: { select: { doctorCode: true, professionalDisplayName: true } },
              vitals: { where: { isSuperseded: false }, orderBy: { measuredAt: 'desc' }, take: 1 },
              diagnoses: { select: { diagnosisName: true, diagnosisType: true, diagnosisStatus: true, icdCode: true } },
            },
            orderBy: { consultationDate: 'desc' },
            skip: (q.page - 1) * q.limit,
            take: q.limit,
          }),
          prisma.doctorPrescription.findMany({
            where: { organizationId: auth.organizationId, patientId, status: { in: ['SIGNED', 'AMENDED'] } },
            select: {
              id: true,
              prescriptionNumber: true,
              prescriptionDate: true,
              status: true,
              followUpDate: true,
              items: { select: { medicineNameSnapshot: true, potency: true, dosage: true, frequency: true, duration: true } },
            },
            orderBy: { prescriptionDate: 'desc' },
            take: 25,
          }),
          prisma.doctorInvestigationRequest.findMany({
            where: { organizationId: auth.organizationId, patientId },
            include: { items: true },
            orderBy: { requestedAt: 'desc' },
            take: 25,
          }),
          prisma.doctorFollowUp.findMany({
            where: { organizationId: auth.organizationId, patientId },
            orderBy: { recommendedDate: 'desc' },
            take: 25,
          }),
          doctorIntegrations.lab.isAvailable
            ? doctorIntegrations.lab.getReportsForPatient(auth.organizationId, patientId)
            : Promise.resolve(null),
        ]);

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'CLINICAL_PATIENT_HISTORY_ACCESSED',
        entityType: 'PatientClinicalHistory',
        entityId: patientId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { doctorId: doctor.doctorId, encounterCount: encounters.length },
      });

      sendSuccess(res, 200, 'Patient clinical timeline fetched', {
        patientId,
        patient: patientSummary ?? {
          available: false,
          status: 'PATIENT_MODULE_UNAVAILABLE',
          message: 'Patient demographics & UHID are owned by the Patient Management module.',
        },
        encounters: encounters.map((e) => ({
          ...e,
          consultationDate: formatDateOnly(e.consultationDate),
          confidentialNotes: e.doctorId === doctor.doctorId ? e.confidentialNotes : undefined,
        })),
        prescriptions: prescriptions.map((p) => ({
          ...p,
          prescriptionDate: formatDateOnly(p.prescriptionDate),
          followUpDate: p.followUpDate ? formatDateOnly(p.followUpDate) : null,
        })),
        investigations,
        followUps: followUps.map((f) => ({
          ...f,
          recommendedDate: formatDateOnly(f.recommendedDate),
        })),
        labReports: labReports ?? {
          available: false,
          status: 'LAB_MODULE_UNAVAILABLE',
        },
        pagination: buildPagination(q.page, q.limit, encTotal),
      });
    } catch (err) {
      next(err);
    }
  },
);
