import type { ReceptionCapability, ReceptionCounterStatus, ReceptionStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { sendSuccess } from '../../utils/response.js';
import { requireOnboardedUser } from '../access/authorization.service.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor-management/doctor.helpers.js';
import { doctorSlotsService } from '../doctor-management/doctor-slots/doctor-slots.service.js';
import { receptionAccessService } from './reception-access.service.js';
import { receptionDashboardService } from './reception-dashboard.service.js';
import { receptionProfilesService } from './reception-profiles.service.js';
import { RECEPTION_REPORT_TYPES, receptionReportsService, type ReceptionReportType } from './reception-reports.service.js';
import { receptionSessionsService } from './reception-sessions.service.js';
import { ALL_RECEPTION_CAPABILITIES, isValidIsoCalendarDate, parseIsoDateOnly } from './reception.constants.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const capabilityEnum = z.enum(ALL_RECEPTION_CAPABILITIES as unknown as [ReceptionCapability, ...ReceptionCapability[]]);

export const receptionRouter = Router();
receptionRouter.use(authenticate, requireOnboardedUser);

// 1. Module Configuration & Capabilities
receptionRouter.get('/configuration', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const config = await receptionAccessService.getConfiguration(auth.organizationId);
    sendSuccess(res, 200, 'Reception configuration fetched', {
      configured: Boolean(config),
      configuration: config,
      capabilities: receptionAccessService.listCapabilities(),
    });
  } catch (err) {
    next(err);
  }
});

receptionRouter.put(
  '/configuration',
  validate({
    body: z.object({
      erpModuleId: z.string().uuid(),
      defaultTimezone: z.string().min(2).max(80).optional(),
      allowMultipleSessionsPerCounter: z.boolean().optional(),
      allowMultipleSessionsPerReception: z.boolean().optional(),
      cashDiscrepancyThreshold: z.union([z.string(), z.number()]).optional(),
      requireSupervisorOnDiscrepancy: z.boolean().optional(),
      requireOpeningCashDeclaration: z.boolean().optional(),
      confirmRebind: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const config = await receptionAccessService.configureModule(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Reception configuration updated', config);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.post(
  '/permissions/grants',
  validate({
    body: z.object({
      userId: z.string().uuid(),
      branchId: z.string().uuid().nullable().optional(),
      capability: capabilityEnum,
      canRead: z.boolean().default(true),
      canWrite: z.boolean().default(false),
      isDeny: z.boolean().default(false),
      reason: z.string().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const grant = await receptionAccessService.grantCapability(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Reception capability granted', grant);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.delete(
  '/permissions/grants/:grantId',
  validate({ params: z.object({ grantId: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const revoked = await receptionAccessService.revokeCapability(
        getAuth(req),
        getParam(req, 'grantId'),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Reception capability revoked', revoked);
    } catch (err) {
      next(err);
    }
  },
);

// 2. Receptionist Profiles (linked to existing EmployeeProfile)
receptionRouter.post(
  '/receptionists',
  validate({
    body: z.object({
      employeeId: z.string().uuid(),
      primaryBranchId: z.string().uuid().optional(),
      branchIds: z.array(z.string().uuid()).optional(),
      canCollectCash: z.boolean().optional(),
      canCollectOnline: z.boolean().optional(),
      canPrintReceipts: z.boolean().optional(),
      canPerformHandover: z.boolean().optional(),
      effectiveFrom: isoDate.optional(),
      effectiveTo: isoDate.optional(),
      notes: z.string().max(1000).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const rec = await receptionProfilesService.createReceptionist(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Receptionist profile created', rec);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/receptionists',
  validate({
    query: z.object({
      branchId: z.string().uuid().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
      search: z.string().max(120).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await receptionProfilesService.listReceptionists(
        getAuth(req),
        getValidatedQuery<{ branchId?: string; status?: ReceptionStatus; search?: string; page: number; limit: number }>(res),
      );
      sendSuccess(res, 200, 'Receptionist profiles fetched', data);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/receptionists/:id',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const data = await receptionProfilesService.getReceptionistById(getAuth(req), getParam(req, 'id'));
      sendSuccess(res, 200, 'Receptionist profile fetched', data);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.patch(
  '/receptionists/:id',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      primaryBranchId: z.string().uuid().nullable().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED', 'ARCHIVED']).optional(),
      canCollectCash: z.boolean().optional(),
      canCollectOnline: z.boolean().optional(),
      canPrintReceipts: z.boolean().optional(),
      canPerformHandover: z.boolean().optional(),
      effectiveTo: isoDate.nullable().optional(),
      notes: z.string().max(1000).nullable().optional(),
      version: z.number().int().positive().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await receptionProfilesService.updateReceptionist(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Receptionist profile updated', data);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.post(
  '/receptionists/:id/branches',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      branchId: z.string().uuid(),
      isPrimary: z.boolean().optional(),
      effectiveFrom: isoDate.optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await receptionProfilesService.assignBranch(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Branch assigned to receptionist', data);
    } catch (err) {
      next(err);
    }
  },
);

// 3. Dynamic Reception Counters
receptionRouter.post(
  '/counters',
  validate({
    body: z.object({
      branchId: z.string().uuid(),
      counterCode: z.string().min(2).max(32),
      counterName: z.string().min(2).max(120),
      floor: z.string().max(40).optional(),
      location: z.string().max(120).optional(),
      description: z.string().max(500).optional(),
      paymentCollectionEnabled: z.boolean().optional(),
      effectiveFrom: isoDate.optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const counter = await receptionProfilesService.createCounter(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Reception counter created', counter);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/counters',
  validate({
    query: z.object({
      branchId: z.string().uuid().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'ARCHIVED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await receptionProfilesService.listCounters(
        getAuth(req),
        getValidatedQuery<{ branchId?: string; status?: ReceptionCounterStatus }>(res),
      );
      sendSuccess(res, 200, 'Reception counters fetched', { counters: data });
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.patch(
  '/counters/:id',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      counterName: z.string().min(2).max(120).optional(),
      floor: z.string().max(40).nullable().optional(),
      location: z.string().max(120).nullable().optional(),
      description: z.string().max(500).nullable().optional(),
      paymentCollectionEnabled: z.boolean().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'ARCHIVED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await receptionProfilesService.updateCounter(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Reception counter updated', data);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.post(
  '/counters/:id/assign',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      receptionistId: z.string().uuid(),
      effectiveFrom: isoDate.optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await receptionProfilesService.assignCounterToReceptionist(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Receptionist assigned to counter', data);
    } catch (err) {
      next(err);
    }
  },
);

// 4. Dashboard & Operational Workspace Views (strictly non-clinical projections)
receptionRouter.get(
  '/dashboard',
  validate({
    query: z.object({
      date: isoDate.optional(),
      fromDate: isoDate.optional(),
      toDate: isoDate.optional(),
      branchId: z.string().uuid().optional(),
      doctorId: z.string().uuid().optional(),
      counterId: z.string().uuid().optional(),
      consultationTypeId: z.string().uuid().optional(),
      bookingSource: z.string().max(40).optional(),
      appointmentStatus: z.string().max(40).optional(),
      paymentStatus: z.string().max(40).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const data = await receptionDashboardService.getDashboard(
        getAuth(req),
        getValidatedQuery(res),
      );
      sendSuccess(res, 200, 'Reception dashboard fetched', data);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/patients',
  validate({
    query: z.object({
      search: z.string().max(120).optional(),
      uhid: z.string().max(40).optional(),
      mobile: z.string().max(20).optional(),
      branchId: z.string().uuid().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(25),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ search?: string; uhid?: string; mobile?: string; branchId?: string; limit: number }>(res);
      await receptionAccessService.assertCapability(auth, 'RECEPTION_PATIENT_SEARCH', 'READ', q.branchId);

      // Strictly demographic projection — NEVER expose medical history, allergies, or clinical notes!
      const rows = await prisma.patient.findMany({
        where: {
          organizationId: auth.organizationId,
          patientStatus: { in: ['ACTIVE', 'PROVISIONAL'] },
          ...(q.uhid ? { uhid: { equals: q.uhid.trim().toUpperCase() } } : {}),
          ...(q.mobile ? { normalizedMobileNumber: { contains: q.mobile.replace(/\D/g, '').slice(-10) } } : {}),
          ...(q.search
            ? {
                OR: [
                  { uhid: { contains: q.search.trim(), mode: 'insensitive' } },
                  { displayName: { contains: q.search.trim(), mode: 'insensitive' } },
                  { normalizedMobileNumber: { contains: q.search.replace(/\D/g, '') || q.search.trim() } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          uhid: true,
          displayName: true,
          gender: true,
          mobileNumber: true,
          email: true,
          patientStatus: true,
          registrationBranchId: true,
          registrationDate: true,
        },
        orderBy: { registeredAt: 'desc' },
        take: q.limit,
      });
      sendSuccess(res, 200, 'Patients fetched for reception', { patients: rows });
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/doctors',
  validate({
    query: z.object({
      branchId: z.string().uuid().optional(),
      specialisationId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ branchId?: string; specialisationId?: string }>(res);
      await receptionAccessService.assertCapability(auth, 'RECEPTION_DOCTOR_DIRECTORY_READ', 'READ', q.branchId);

      const doctors = await prisma.doctorProfile.findMany({
        where: {
          organizationId: auth.organizationId,
          profileStatus: 'ACTIVE',
          archivedAt: null,
          ...(q.specialisationId ? { primarySpecialisationId: q.specialisationId } : {}),
          ...(q.branchId
            ? {
                OR: [
                  { primaryBranchId: q.branchId },
                  { branchAssignments: { some: { branchId: q.branchId, status: 'ACTIVE' } } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          doctorCode: true,
          professionalDisplayName: true,
          primarySpecialisation: { select: { id: true, name: true } },
          primaryBranch: { select: { id: true, branchCode: true, branchName: true } },
          isOnlineConsultationEnabled: true,
          isOfflineConsultationEnabled: true,
          isAcceptingNewPatients: true,
          isAcceptingFollowUps: true,
        },
        orderBy: { professionalDisplayName: 'asc' },
      });
      sendSuccess(res, 200, 'Doctor directory fetched', { doctors });
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/availability',
  validate({
    query: z.object({
      doctorId: z.string().uuid().optional(),
      branchId: z.string().uuid().optional(),
      date: isoDate.optional(),
      fromDate: isoDate.optional(),
      toDate: isoDate.optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ doctorId?: string; branchId?: string; date?: string; fromDate?: string; toDate?: string }>(res);
      await receptionAccessService.assertCapability(auth, 'RECEPTION_DOCTOR_AVAILABILITY_READ', 'READ', q.branchId);
      const slots = await doctorSlotsService.listSlots(auth.organizationId, {
        ...q,
        onlyAvailable: true,
      });
      sendSuccess(res, 200, 'Available slots fetched', { slots });
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/appointments',
  validate({
    query: z.object({
      branchId: z.string().uuid().optional(),
      doctorId: z.string().uuid().optional(),
      date: isoDate.optional(),
      bookingSource: z.string().max(40).optional(),
      status: z.string().max(40).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{
        branchId?: string;
        doctorId?: string;
        date?: string;
        bookingSource?: string;
        status?: string;
        limit: number;
      }>(res);
      await receptionAccessService.assertCapability(auth, 'RECEPTION_APPOINTMENT_READ', 'READ', q.branchId);
      const appointments = await prisma.appointment.findMany({
        where: {
          organizationId: auth.organizationId,
          ...(q.branchId ? { branchId: q.branchId } : {}),
          ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          ...(q.date ? { appointmentDate: parseIsoDateOnly(q.date) } : {}),
          ...(q.bookingSource ? { bookingSource: q.bookingSource as never } : {}),
          ...(q.status ? { appointmentStatus: q.status as never } : {}),
        },
        include: {
          patient: { select: { id: true, uhid: true, displayName: true, mobileNumber: true } },
          doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
          branch: { select: { id: true, branchCode: true, branchName: true } },
        },
        orderBy: { startAt: 'asc' },
        take: q.limit,
      });
      sendSuccess(res, 200, 'Appointments fetched for reception', { appointments });
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/queue',
  validate({
    query: z.object({
      branchId: z.string().uuid().optional(),
      doctorId: z.string().uuid().optional(),
      date: isoDate.optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ branchId?: string; doctorId?: string; date?: string }>(res);
      await receptionAccessService.assertCapability(auth, 'RECEPTION_QUEUE_MANAGE', 'READ', q.branchId);
      const entries = await prisma.appointmentQueueEntry.findMany({
        where: {
          organizationId: auth.organizationId,
          ...(q.branchId ? { branchId: q.branchId } : {}),
          ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          ...(q.date ? { businessDate: parseIsoDateOnly(q.date) } : {}),
        },
        include: {
          patient: { select: { id: true, uhid: true, displayName: true } },
          doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
        },
        orderBy: [{ priorityRank: 'desc' }, { checkedInAt: 'asc' }],
      });
      sendSuccess(res, 200, 'Queue fetched for reception', { entries });
    } catch (err) {
      next(err);
    }
  },
);

// 5. Operational Counter Sessions & Handovers
receptionRouter.post(
  '/sessions/open',
  validate({
    body: z.object({
      counterId: z.string().uuid(),
      receptionistId: z.string().uuid().optional(),
      openingCash: z.union([z.string(), z.number()]),
      openingNotes: z.string().max(500).optional(),
      hrmsAttendanceRefId: z.string().uuid().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const session = await receptionSessionsService.openSession(
        getAuth(req),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Reception counter session opened', session);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.post(
  '/sessions/:id/close',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      actualClosingCash: z.union([z.string(), z.number()]),
      discrepancyReason: z.string().max(500).optional(),
      closingNotes: z.string().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const session = await receptionSessionsService.closeSession(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Reception counter session closed', session);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.post(
  '/sessions/:id/handover',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      toReceptionistId: z.string().uuid().optional(),
      cashHandedOver: z.union([z.string(), z.number()]).optional(),
      pendingSummary: z.string().max(1000).optional(),
      items: z
        .array(
          z.object({
            itemType: z.enum([
              'PENDING_PATIENT',
              'PENDING_APPOINTMENT',
              'PENDING_VERIFICATION',
              'PENDING_PAYMENT',
              'CASH_NOTE',
            ]),
            referenceId: z.string().max(100).optional(),
            description: z.string().min(2).max(500),
          }),
        )
        .optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const handover = await receptionSessionsService.createHandover(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Handover recorded', handover);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.post(
  '/handovers/:id/acknowledge',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      status: z.enum(['ACKNOWLEDGED', 'DISPUTED']),
      note: z.string().max(500).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const handover = await receptionSessionsService.acknowledgeHandover(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Handover updated', handover);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.post(
  '/discrepancies/:id/review',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      status: z.enum(['APPROVED', 'RESOLVED', 'ESCALATED']),
      resolutionNotes: z.string().min(3).max(1000),
    }),
  }),
  async (req, res, next) => {
    try {
      const disc = await receptionSessionsService.reviewDiscrepancy(
        getAuth(req),
        getParam(req, 'id'),
        getValidatedBody(req, res),
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Discrepancy reviewed', disc);
    } catch (err) {
      next(err);
    }
  },
);

receptionRouter.get(
  '/sessions/:id/summary',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const data = await receptionSessionsService.getSessionSummary(getAuth(req), getParam(req, 'id'));
      sendSuccess(res, 200, 'Counter session summary fetched', data);
    } catch (err) {
      next(err);
    }
  },
);

// 6. Reports & Exports
receptionRouter.get(
  '/reports',
  validate({
    query: z.object({
      reportType: z.enum(RECEPTION_REPORT_TYPES as unknown as [ReceptionReportType, ...ReceptionReportType[]]).default('daily-activity'),
      fromDate: isoDate.optional(),
      toDate: isoDate.optional(),
      branchId: z.string().uuid().optional(),
      format: z.enum(['json', 'csv', 'xlsx']).default('json'),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{
        reportType: ReceptionReportType;
        fromDate?: string;
        toDate?: string;
        branchId?: string;
        format: 'json' | 'csv' | 'xlsx';
      }>(res);
      if (q.format !== 'json') {
        await receptionAccessService.assertCapability(auth, 'RECEPTION_REPORT_EXPORT', 'READ', q.branchId);
      }
      const rows = await receptionReportsService.generateReport(auth, q.reportType, q);
      if (q.format === 'csv') {
        const buf = receptionReportsService.toCsv(rows);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="reception-${q.reportType}.csv"`);
        res.status(200).send(buf);
        return;
      }
      if (q.format === 'xlsx') {
        const buf = await receptionReportsService.toXlsx(`reception-${q.reportType}`, rows);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="reception-${q.reportType}.xlsx"`);
        res.status(200).send(buf);
        return;
      }
      sendSuccess(res, 200, 'Reception report generated', {
        reportType: q.reportType,
        totalRows: rows.length,
        rows,
      });
    } catch (err) {
      next(err);
    }
  },
);
