import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { isValidIsoCalendarDate } from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../doctor.helpers.js';
import { doctorBranchesService } from './doctor-branches.service.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const assignSchema = z.object({
  branchId: z.string().uuid(),
  assignmentType: z.enum(['REGULAR', 'VISITING', 'TEMPORARY', 'ONLINE']).optional(),
  isPrimaryBranch: z.boolean().optional(),
  cabinNumber: z.string().max(40).optional(),
  roomNumber: z.string().max(40).optional(),
  consultationLocation: z.string().max(160).optional(),
  assignmentStartDate: isoDate,
  assignmentEndDate: isoDate.optional(),
  onlineBookingEnabled: z.boolean().optional(),
  walkInBookingEnabled: z.boolean().optional(),
  consultationEnabled: z.boolean().optional(),
});

const updateSchema = assignSchema
  .omit({ branchId: true, assignmentStartDate: true })
  .partial()
  .extend({ assignmentEndDate: isoDate.nullable().optional(), reason: z.string().max(500).optional() });

export const doctorBranchesNestedRouter = Router();
doctorBranchesNestedRouter.use(authenticate, requireOnboardedUser);

doctorBranchesNestedRouter.post(
  '/:doctorId/branches',
  validate({ params: z.object({ doctorId: z.string().uuid() }), body: assignSchema }),
  async (req, res, next) => {
    try {
      const data = await doctorBranchesService.assignBranch(
        getAuth(req),
        getParam(req, 'doctorId'),
        getValidatedBody<z.infer<typeof assignSchema>>(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Doctor assigned to branch', data);
    } catch (err) {
      next(err);
    }
  },
);

doctorBranchesNestedRouter.get(
  '/:doctorId/branches',
  validate({ params: z.object({ doctorId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const assignments = await doctorBranchesService.listAssignments(
        getAuth(req),
        getParam(req, 'doctorId'),
      );
      sendSuccess(res, 200, 'Doctor branch assignments fetched', { assignments });
    } catch (err) {
      next(err);
    }
  },
);

doctorBranchesNestedRouter.patch(
  '/:doctorId/branches/:assignmentId',
  validate({
    params: z.object({ doctorId: z.string().uuid(), assignmentId: z.string().uuid() }),
    body: updateSchema,
  }),
  async (req, res, next) => {
    try {
      const data = await doctorBranchesService.updateAssignment(
        getAuth(req),
        getParam(req, 'doctorId'),
        getParam(req, 'assignmentId'),
        getValidatedBody<z.infer<typeof updateSchema>>(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor branch assignment updated', data);
    } catch (err) {
      next(err);
    }
  },
);

doctorBranchesNestedRouter.delete(
  '/:doctorId/branches/:assignmentId',
  validate({
    params: z.object({ doctorId: z.string().uuid(), assignmentId: z.string().uuid() }),
    body: z.object({ reason: z.string().max(500).optional() }).optional(),
  }),
  async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { reason?: string };
      const data = await doctorBranchesService.removeAssignment(
        getAuth(req),
        getParam(req, 'doctorId'),
        getParam(req, 'assignmentId'),
        body.reason,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Doctor branch assignment ended', data);
    } catch (err) {
      next(err);
    }
  },
);
