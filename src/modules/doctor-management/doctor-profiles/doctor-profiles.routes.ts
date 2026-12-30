import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { isValidIsoCalendarDate } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor.helpers.js';
import { doctorProfilesService } from './doctor-profiles.service.js';

const isoDateSchema = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export const createDoctorBodySchema = z.object({
  employeeId: z.string().uuid(),
  professionalDisplayName: z.string().min(2).max(160),
  professionalTitle: z.string().max(80).optional(),
  qualificationSummary: z.string().max(240).optional(),
  professionalBiography: z.string().max(5000).optional(),
  shortBiography: z.string().max(600).optional(),
  practiceStartDate: isoDateSchema.optional(),
  experienceYearsOverride: z.number().int().min(0).max(80).optional(),
  registrationNumber: z.string().max(100).optional(),
  registrationCouncil: z.string().max(160).optional(),
  registrationState: z.string().max(100).optional(),
  registrationDate: isoDateSchema.optional(),
  registrationExpiryDate: isoDateSchema.optional(),
  consultationLanguages: z.array(z.string().min(1).max(40)).max(20).optional(),
  employmentCategory: z.string().max(80).optional(),
  primarySpecialisationId: z.string().uuid().optional(),
  primaryBranchId: z.string().uuid().optional(),
  isOnlineConsultationEnabled: z.boolean().optional(),
  isOfflineConsultationEnabled: z.boolean().optional(),
  isAcceptingNewPatients: z.boolean().optional(),
  isAcceptingFollowUps: z.boolean().optional(),
  isWebsiteVisible: z.boolean().optional(),
  displayOrder: z.number().int().min(0).optional(),
});

export const updateDoctorBodySchema = createDoctorBodySchema
  .omit({ employeeId: true })
  .partial()
  .extend({ expectedVersion: z.number().int().positive() });

export const listDoctorsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().max(100).optional(),
  status: z.enum(['DRAFT', 'PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'INACTIVE', 'ARCHIVED']).optional(),
  verificationStatus: z.enum(['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED']).optional(),
  branchId: z.string().uuid().optional(),
  specialisationId: z.string().uuid().optional(),
  includeArchived: z.coerce.boolean().optional(),
  sortBy: z.enum(['createdAt', 'doctorCode', 'professionalDisplayName', 'displayOrder']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

const doctorIdParams = z.object({ doctorId: z.string().uuid() });
const qualificationBodySchema = z.object({
  qualificationName: z.string().min(2).max(160),
  degreeType: z.string().min(1).max(80),
  specialization: z.string().max(120).optional(),
  university: z.string().max(160).optional(),
  institution: z.string().max(160).optional(),
  country: z.string().max(80).optional(),
  state: z.string().max(80).optional(),
  passingYear: z.number().int().min(1940).max(2100).optional(),
  registrationReference: z.string().max(100).optional(),
  certificateDocumentId: z.string().uuid().optional(),
  displayOrder: z.number().int().min(0).optional(),
  isPrimary: z.boolean().optional(),
});

const reasonSchema = z.object({ reason: z.string().max(500).optional() });
const verifySchema = z.object({
  status: z.enum(['VERIFIED', 'REJECTED']),
  notes: z.string().max(1000).optional(),
  verifyRegistration: z.boolean().optional(),
});

export const doctorProfilesRouter = Router();
doctorProfilesRouter.use(authenticate, requireOnboardedUser);

// Static /me MUST be mounted before /:doctorId
doctorProfilesRouter.get('/me', async (req, res, next) => {
  try {
    const profile = await doctorProfilesService.getMyProfile(getAuth(req));
    sendSuccess(res, 200, 'Doctor self profile fetched', profile);
  } catch (err) {
    next(err);
  }
});

doctorProfilesRouter.post('/', validate({ body: createDoctorBodySchema }), async (req, res, next) => {
  try {
    const body = getValidatedBody<z.infer<typeof createDoctorBodySchema>>(req, res);
    const created = await doctorProfilesService.createProfile(getAuth(req), body, getAuditMeta(req, res));
    sendSuccess(res, 201, 'Doctor profile created successfully', created);
  } catch (err) {
    next(err);
  }
});

doctorProfilesRouter.get('/', validate({ query: listDoctorsQuerySchema }), async (req, res, next) => {
  try {
    const query = getValidatedQuery<z.infer<typeof listDoctorsQuerySchema>>(res);
    const result = await doctorProfilesService.listProfiles(getAuth(req), query);
    sendSuccess(res, 200, 'Doctors fetched successfully', result);
  } catch (err) {
    next(err);
  }
});

doctorProfilesRouter.get('/:doctorId', validate({ params: doctorIdParams }), async (req, res, next) => {
  try {
    const data = await doctorProfilesService.getProfileById(getAuth(req), getParam(req, 'doctorId'));
    sendSuccess(res, 200, 'Doctor profile fetched', data);
  } catch (err) {
    next(err);
  }
});

doctorProfilesRouter.patch(
  '/:doctorId',
  validate({ params: doctorIdParams, body: updateDoctorBodySchema }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<z.infer<typeof updateDoctorBodySchema>>(req, res);
      const data = await doctorProfilesService.updateProfile(
        getAuth(req),
        getParam(req, 'doctorId'),
        body,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor profile updated', data);
    } catch (err) {
      next(err);
    }
  },
);

doctorProfilesRouter.post(
  '/:doctorId/verify',
  validate({ params: doctorIdParams, body: verifySchema }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<z.infer<typeof verifySchema>>(req, res);
      const data = await doctorProfilesService.verifyProfile(
        getAuth(req),
        getParam(req, 'doctorId'),
        body,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor verification status updated', data);
    } catch (err) {
      next(err);
    }
  },
);

for (const [pathSuffix, status, msg] of [
  ['activate', 'ACTIVE', 'Doctor activated'],
  ['suspend', 'SUSPENDED', 'Doctor suspended'],
  ['deactivate', 'INACTIVE', 'Doctor deactivated'],
  ['archive', 'ARCHIVED', 'Doctor archived'],
  ['restore', 'INACTIVE', 'Doctor restored (inactive pending review)'],
] as const) {
  doctorProfilesRouter.post(
    `/:doctorId/${pathSuffix}`,
    validate({ params: doctorIdParams, body: reasonSchema }),
    async (req, res, next) => {
      try {
        const body = getValidatedBody<z.infer<typeof reasonSchema>>(req, res);
        const data = await doctorProfilesService.transitionStatus(
          getAuth(req),
          getParam(req, 'doctorId'),
          status,
          body.reason,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, msg, data);
      } catch (err) {
        next(err);
      }
    },
  );
}

doctorProfilesRouter.get('/:doctorId/history', validate({ params: doctorIdParams }), async (req, res, next) => {
  try {
    const history = await doctorProfilesService.getHistory(getAuth(req), getParam(req, 'doctorId'));
    sendSuccess(res, 200, 'Doctor profile change history fetched', { history });
  } catch (err) {
    next(err);
  }
});

// Qualifications nested endpoints
doctorProfilesRouter.post(
  '/:doctorId/qualifications',
  validate({ params: doctorIdParams, body: qualificationBodySchema }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<z.infer<typeof qualificationBodySchema>>(req, res);
      const q = await doctorProfilesService.addQualification(
        getAuth(req),
        getParam(req, 'doctorId'),
        body,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Doctor qualification added', q);
    } catch (err) {
      next(err);
    }
  },
);

doctorProfilesRouter.get('/:doctorId/qualifications', validate({ params: doctorIdParams }), async (req, res, next) => {
  try {
    const items = await doctorProfilesService.listQualifications(getAuth(req), getParam(req, 'doctorId'));
    sendSuccess(res, 200, 'Doctor qualifications fetched', { qualifications: items });
  } catch (err) {
    next(err);
  }
});

doctorProfilesRouter.post(
  '/:doctorId/qualifications/:qualificationId/verify',
  validate({
    params: z.object({ doctorId: z.string().uuid(), qualificationId: z.string().uuid() }),
    body: z.object({ status: z.enum(['VERIFIED', 'REJECTED']), notes: z.string().max(1000).optional() }),
  }),
  async (req, res, next) => {
    try {
      const body = getValidatedBody<{ status: 'VERIFIED' | 'REJECTED'; notes?: string }>(req, res);
      const q = await doctorProfilesService.verifyQualification(
        getAuth(req),
        getParam(req, 'doctorId'),
        getParam(req, 'qualificationId'),
        body,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor qualification verification updated', q);
    } catch (err) {
      next(err);
    }
  },
);

doctorProfilesRouter.delete(
  '/:doctorId/qualifications/:qualificationId',
  validate({ params: z.object({ doctorId: z.string().uuid(), qualificationId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const q = await doctorProfilesService.archiveQualification(
        getAuth(req),
        getParam(req, 'doctorId'),
        getParam(req, 'qualificationId'),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor qualification archived', q);
    } catch (err) {
      next(err);
    }
  },
);
