import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../../doctor-management/doctor-access/doctor-access.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { formatDateOnly, isValidIsoCalendarDate, parseIsoDateOnly } from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedQuery } from '../patient.helpers.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export interface TimelineItem {
  id: string;
  category:
    | 'REGISTRATION'
    | 'PROFILE_STATUS'
    | 'MEDICAL_HISTORY'
    | 'ALLERGY'
    | 'ENCOUNTER'
    | 'PRESCRIPTION'
    | 'INVESTIGATION'
    | 'FOLLOW_UP'
    | 'DOCUMENT'
    | 'CONSENT'
    | 'APPOINTMENT'
    | 'INVOICE'
    | 'LAB_ORDER'
    | 'LAB_REPORT';
  timestamp: string;
  title: string;
  summary: string;
  branchId?: string | null;
  doctorId?: string | null;
  referenceId: string;
}

export const patientTimelineNestedRouter = Router();
patientTimelineNestedRouter.use(authenticate, requireOnboardedUser);

/**
 * Unified chronological patient timeline projecting from owning tables (NO duplicate medical record store!).
 * Strictly gates clinical projections & NEVER exposes confidential doctor notes.
 */
patientTimelineNestedRouter.get(
  '/:patientId/timeline',
  validate({
    params: z.object({ patientId: z.string().uuid() }),
    query: z.object({
      category: z.string().trim().max(40).optional(),
      branchId: z.string().uuid().optional(),
      doctorId: z.string().uuid().optional(),
      fromDate: isoDate.optional(),
      toDate: isoDate.optional(),
      limit: z.coerce.number().int().min(1).max(100).default(30),
      cursor: z.string().datetime().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const patientId = getParam(req, 'patientId');
      const q = getValidatedQuery<{
        category?: string;
        branchId?: string;
        doctorId?: string;
        fromDate?: string;
        toDate?: string;
        limit: number;
        cursor?: string;
      }>(res);

      const patient = await patientAccessService.assertPatientBranchAccess(
        auth,
        patientId,
        'PATIENT_TIMELINE_READ',
        'READ',
      );

      // Doctor care-relationship check
      const activeDoc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
      if (activeDoc) {
        const hasCare = await patientAccessService.verifyDoctorCareRelationship(
          auth.organizationId,
          activeDoc.doctorId,
          patientId,
        );
        const canSensitive = await patientAccessService.hasCapability(
          auth.userId,
          'PATIENT_SENSITIVE_DATA_READ',
          'READ',
        );
        if (!hasCare && !canSensitive) {
          throw ApiError.forbidden(
            'Active care relationship required to view clinical timeline',
            'CARE_RELATIONSHIP_REQUIRED',
          );
        }
      }

      const [
        statusHist,
        medHist,
        allergies,
        encounters,
        prescriptions,
        investigations,
        followUps,
        documents,
        consents,
        appointments,
        invoices,
        labOrders,
        labReports,
      ] = await Promise.all([
        prisma.patientStatusHistory.findMany({ where: { patientId, organizationId: auth.organizationId }, take: 25, orderBy: { changedAt: 'desc' } }),
        prisma.patientMedicalHistory.findMany({ where: { patientId, organizationId: auth.organizationId }, take: 25, orderBy: { createdAt: 'desc' } }),
        prisma.patientAllergy.findMany({ where: { patientId, organizationId: auth.organizationId, status: 'ACTIVE' }, take: 25, orderBy: { createdAt: 'desc' } }),
        prisma.clinicalEncounter.findMany({
          where: {
            organizationId: auth.organizationId,
            patientId,
            ...(q.branchId ? { branchId: q.branchId } : {}),
            ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          },
          select: {
            id: true,
            encounterNumber: true,
            consultationDate: true,
            consultationMode: true,
            status: true,
            branchId: true,
            doctorId: true,
            chiefComplaintsText: true,
            createdAt: true,
            // NEVER project confidentialNotes!
          },
          take: 30,
          orderBy: { consultationDate: 'desc' },
        }),
        prisma.doctorPrescription.findMany({
          where: {
            organizationId: auth.organizationId,
            patientId,
            status: { in: ['SIGNED', 'AMENDED'] },
            ...(q.branchId ? { branchId: q.branchId } : {}),
            ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          },
          select: {
            id: true,
            prescriptionNumber: true,
            prescriptionDate: true,
            status: true,
            branchId: true,
            doctorId: true,
            createdAt: true,
          },
          take: 30,
          orderBy: { prescriptionDate: 'desc' },
        }),
        prisma.doctorInvestigationRequest.findMany({
          where: {
            organizationId: auth.organizationId,
            patientId,
            ...(q.branchId ? { branchId: q.branchId } : {}),
            ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          },
          select: {
            id: true,
            investigationRequestNumber: true,
            status: true,
            branchId: true,
            doctorId: true,
            requestedAt: true,
          },
          take: 25,
          orderBy: { requestedAt: 'desc' },
        }),
        prisma.doctorFollowUp.findMany({
          where: {
            organizationId: auth.organizationId,
            patientId,
            ...(q.branchId ? { branchId: q.branchId } : {}),
            ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          },
          select: {
            id: true,
            followUpNumber: true,
            recommendedDate: true,
            status: true,
            branchId: true,
            doctorId: true,
            createdAt: true,
          },
          take: 25,
          orderBy: { recommendedDate: 'desc' },
        }),
        prisma.patientDocument.findMany({
          where: { organizationId: auth.organizationId, patientId, archivedAt: null },
          select: { id: true, documentName: true, verificationStatus: true, createdAt: true },
          take: 25,
          orderBy: { createdAt: 'desc' },
        }),
        prisma.patientConsent.findMany({
          where: { organizationId: auth.organizationId, patientId },
          select: { id: true, consentType: true, status: true, grantedAt: true, branchId: true },
          take: 25,
          orderBy: { grantedAt: 'desc' },
        }),
        prisma.appointment.findMany({
          where: {
            organizationId: auth.organizationId,
            patientId,
            ...(q.branchId ? { branchId: q.branchId } : {}),
            ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          },
          select: {
            id: true,
            appointmentNumber: true,
            appointmentDate: true,
            appointmentStatus: true,
            bookingSource: true,
            paymentStatusProjection: true,
            branchId: true,
            doctorId: true,
            createdAt: true,
          },
          take: 25,
          orderBy: { appointmentDate: 'desc' },
        }),
        prisma.billingInvoice.findMany({
          where: {
            organizationId: auth.organizationId,
            patientId,
            status: { notIn: ['DRAFT', 'VOID'] },
          },
          select: {
            id: true,
            invoiceNumber: true,
            invoiceDate: true,
            status: true,
            grandTotal: true,
            outstandingBalance: true,
            branchId: true,
            doctorId: true,
            createdAt: true,
          },
          take: 25,
          orderBy: { invoiceDate: 'desc' },
        }),
        prisma.labOrder.findMany({
          where: {
            organizationId: auth.organizationId,
            patientId,
            ...(q.branchId ? { branchId: q.branchId } : {}),
            ...(q.doctorId ? { doctorId: q.doctorId } : {}),
          },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            priority: true,
            branchId: true,
            doctorId: true,
            createdAt: true,
          },
          take: 25,
          orderBy: { createdAt: 'desc' },
        }),
        prisma.labReportDocument.findMany({
          where: {
            organizationId: auth.organizationId,
            patientId,
            status: 'RELEASED',
            isCurrent: true,
            ...(q.branchId ? { branchId: q.branchId } : {}),
          },
          select: {
            id: true,
            reportNumber: true,
            versionNumber: true,
            releasedAt: true,
            branchId: true,
          },
          take: 25,
          orderBy: { releasedAt: 'desc' },
        }),
      ]);

      const items: TimelineItem[] = [
        {
          id: `reg:${patient.id}`,
          category: 'REGISTRATION',
          timestamp: patient.registeredAt.toISOString(),
          title: `Patient Registered (${patient.uhid})`,
          summary: `Registered via ${patient.registrationSource} (${patient.registrationType})`,
          branchId: patient.registrationBranchId,
          referenceId: patient.id,
        },
        ...statusHist.map((s) => ({
          id: `st:${s.id}`,
          category: 'PROFILE_STATUS' as const,
          timestamp: s.changedAt.toISOString(),
          title: `Status Changed to ${s.newStatus}`,
          summary: s.reason ?? `Transition from ${s.previousStatus ?? 'NEW'}`,
          referenceId: s.id,
        })),
        ...medHist.map((h) => ({
          id: `mh:${h.id}`,
          category: 'MEDICAL_HISTORY' as const,
          timestamp: h.createdAt.toISOString(),
          title: `${h.historyCategory}: ${h.conditionName}`,
          summary: `Source: ${h.source} • Verification: ${h.verificationStatus}`,
          referenceId: h.id,
        })),
        ...allergies.map((a) => ({
          id: `al:${a.id}`,
          category: 'ALLERGY' as const,
          timestamp: a.createdAt.toISOString(),
          title: `Allergy Record: ${a.allergenName}`,
          summary: `State: ${a.allergyState} • Type: ${a.allergenType}`,
          referenceId: a.id,
        })),
        ...encounters.map((e) => ({
          id: `enc:${e.id}`,
          category: 'ENCOUNTER' as const,
          timestamp: e.createdAt.toISOString(),
          title: `Consultation ${e.encounterNumber}`,
          summary: `Date: ${formatDateOnly(e.consultationDate)} • Mode: ${e.consultationMode} • Status: ${e.status}`,
          branchId: e.branchId,
          doctorId: e.doctorId,
          referenceId: e.id,
        })),
        ...prescriptions.map((p) => ({
          id: `rx:${p.id}`,
          category: 'PRESCRIPTION' as const,
          timestamp: p.createdAt.toISOString(),
          title: `Prescription ${p.prescriptionNumber}`,
          summary: `Date: ${formatDateOnly(p.prescriptionDate)} • Status: ${p.status}`,
          branchId: p.branchId,
          doctorId: p.doctorId,
          referenceId: p.id,
        })),
        ...investigations.map((i) => ({
          id: `inv:${i.id}`,
          category: 'INVESTIGATION' as const,
          timestamp: i.requestedAt.toISOString(),
          title: `Investigation Request ${i.investigationRequestNumber}`,
          summary: `Status: ${i.status}`,
          branchId: i.branchId,
          doctorId: i.doctorId,
          referenceId: i.id,
        })),
        ...followUps.map((f) => ({
          id: `fup:${f.id}`,
          category: 'FOLLOW_UP' as const,
          timestamp: f.createdAt.toISOString(),
          title: `Follow-up ${f.followUpNumber}`,
          summary: `Recommended: ${formatDateOnly(f.recommendedDate)} • Status: ${f.status}`,
          branchId: f.branchId,
          doctorId: f.doctorId,
          referenceId: f.id,
        })),
        ...documents.map((d) => ({
          id: `doc:${d.id}`,
          category: 'DOCUMENT' as const,
          timestamp: d.createdAt.toISOString(),
          title: `Document: ${d.documentName}`,
          summary: `Verification: ${d.verificationStatus}`,
          referenceId: d.id,
        })),
        ...consents.map((c) => ({
          id: `con:${c.id}`,
          category: 'CONSENT' as const,
          timestamp: c.grantedAt.toISOString(),
          title: `Consent: ${c.consentType}`,
          summary: `Status: ${c.status}`,
          branchId: c.branchId,
          referenceId: c.id,
        })),
        ...appointments.map((a) => ({
          id: `apt:${a.id}`,
          category: 'APPOINTMENT' as const,
          timestamp: a.createdAt.toISOString(),
          title: `Appointment ${a.appointmentNumber}`,
          summary: `Date: ${formatDateOnly(a.appointmentDate)} • Source: ${a.bookingSource} • Status: ${a.appointmentStatus} • Payment: ${a.paymentStatusProjection}`,
          branchId: a.branchId,
          doctorId: a.doctorId,
          referenceId: a.id,
        })),
        ...invoices.map((inv) => ({
          id: `bill:${inv.id}`,
          category: 'INVOICE' as const,
          timestamp: inv.createdAt.toISOString(),
          title: `Invoice ${inv.invoiceNumber}`,
          summary: `Total: INR ${inv.grandTotal.toFixed(2)} • Balance: INR ${inv.outstandingBalance.toFixed(2)} • Status: ${inv.status}`,
          branchId: inv.branchId,
          doctorId: inv.doctorId,
          referenceId: inv.id,
        })),
        ...labOrders.map((lo) => ({
          id: `labo:${lo.id}`,
          category: 'LAB_ORDER' as const,
          timestamp: lo.createdAt.toISOString(),
          title: `Lab Order ${lo.orderNumber}`,
          summary: `Priority: ${lo.priority} • Status: ${lo.status}`,
          branchId: lo.branchId,
          doctorId: lo.doctorId,
          referenceId: lo.id,
        })),
        ...labReports.map((lr) => ({
          id: `labr:${lr.id}`,
          category: 'LAB_REPORT' as const,
          timestamp: (lr.releasedAt ?? new Date()).toISOString(),
          title: `Lab Report Released ${lr.reportNumber} (v${lr.versionNumber})`,
          summary: `Released report available for authorized review`,
          branchId: lr.branchId,
          referenceId: lr.id,
        })),
      ];

      const fromMs = q.fromDate ? parseIsoDateOnly(q.fromDate).getTime() : null;
      const toMs = q.toDate ? parseIsoDateOnly(q.toDate).getTime() + 86_400_000 : null;
      const cursorMs = q.cursor ? new Date(q.cursor).getTime() : null;

      const filtered = items
        .filter((it) => !q.category || it.category === q.category.toUpperCase())
        .filter((it) => {
          const ts = new Date(it.timestamp).getTime();
          if (fromMs !== null && ts < fromMs) return false;
          if (toMs !== null && ts >= toMs) return false;
          if (cursorMs !== null && ts >= cursorMs) return false;
          return true;
        })
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      const pageItems = filtered.slice(0, q.limit);
      const nextCursor = pageItems.length === q.limit ? pageItems[pageItems.length - 1]!.timestamp : null;

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_SENSITIVE_DATA_ACCESSED',
        entityType: 'PatientTimeline',
        entityId: patientId,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { returned: pageItems.length },
      });

      sendSuccess(res, 200, 'Patient timeline fetched', {
        patientId,
        uhid: patient.uhid,
        items: pageItems,
        nextCursor,
        futureIntegrations: {
          appointments: { available: true },
          labReports: { available: true },
          invoices: { available: true },
          pharmacyDispensing: { available: false },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
