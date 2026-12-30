import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import {
  calculatePatientAge,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
} from '../patient.constants.js';
import { getAuth, getValidatedQuery } from '../patient.helpers.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

export const patientDashboardRouter = Router();
patientDashboardRouter.use(authenticate, requireOnboardedUser);

patientDashboardRouter.get(
  '/',
  validate({ query: z.object({ branchId: z.string().uuid().optional() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{ branchId?: string }>(res);
      await patientAccessService.assertCapability(auth, 'PATIENT_REPORT_VIEW', 'READ', q.branchId);
      const config = await patientAccessService.requireConfiguration(auth.organizationId);

      const now = DateTime.now().setZone(config.defaultTimezone);
      const todayDate = parseIsoDateOnly(now.toISODate()!);
      const weekAgo = parseIsoDateOnly(now.minus({ days: 7 }).toISODate()!);
      const monthStart = parseIsoDateOnly(now.startOf('month').toISODate()!);
      const orgBranchWhere = {
        organizationId: auth.organizationId,
        ...(q.branchId ? { registrationBranchId: q.branchId } : {}),
      };

      const [
        totalRegistered,
        todayRegistrations,
        weeklyRegistrations,
        monthlyRegistrations,
        incompleteRegistrations,
        archivedPatients,
        verifiedPatients,
        pendingVerification,
        pendingDuplicates,
        pendingDocVerification,
        bySource,
        byBranch,
      ] = await Promise.all([
        prisma.patient.count({ where: { ...orgBranchWhere, patientStatus: { not: 'MERGED' } } }),
        prisma.patient.count({ where: { ...orgBranchWhere, registrationDate: todayDate } }),
        prisma.patient.count({ where: { ...orgBranchWhere, registrationDate: { gte: weekAgo } } }),
        prisma.patient.count({ where: { ...orgBranchWhere, registrationDate: { gte: monthStart } } }),
        prisma.patient.count({ where: { ...orgBranchWhere, patientStatus: 'PROVISIONAL' } }),
        prisma.patient.count({ where: { ...orgBranchWhere, patientStatus: 'ARCHIVED' } }),
        prisma.patient.count({ where: { ...orgBranchWhere, verificationStatus: 'VERIFIED' } }),
        prisma.patient.count({ where: { ...orgBranchWhere, verificationStatus: 'UNVERIFIED', patientStatus: { not: 'MERGED' } } }),
        prisma.patientDuplicateCandidate.count({ where: { organizationId: auth.organizationId, reviewStatus: 'PENDING' } }),
        prisma.patientDocument.count({ where: { organizationId: auth.organizationId, verificationStatus: 'UNVERIFIED', archivedAt: null } }),
        prisma.patient.groupBy({ by: ['registrationSource'], where: orgBranchWhere, _count: { _all: true } }),
        prisma.patient.groupBy({ by: ['registrationBranchId'], where: orgBranchWhere, _count: { _all: true } }),
      ]);

      sendSuccess(res, 200, 'Patient dashboard fetched', {
        totalRegistered,
        todayRegistrations,
        weeklyRegistrations,
        monthlyRegistrations,
        incompleteRegistrations,
        archivedPatients,
        verifiedPatients,
        pendingVerification,
        pendingDuplicates,
        pendingDocVerification,
        sourceDistribution: bySource.map((s) => ({ source: s.registrationSource, count: s._count._all })),
        branchDistribution: byBranch.map((b) => ({ branchId: b.registrationBranchId, count: b._count._all })),
        appointmentDerivedStats: { available: false, reason: 'APPOINTMENT_MODULE_UNAVAILABLE' },
      });
    } catch (err) {
      next(err);
    }
  },
);

export const patientReportsRouter = Router();
patientReportsRouter.use(authenticate, requireOnboardedUser);

const reportQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  fromDate: isoDate.optional(),
  toDate: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

function dateRangeWhere(q: { fromDate?: string; toDate?: string }) {
  if (!q.fromDate && !q.toDate) return {};
  return {
    registrationDate: {
      ...(q.fromDate ? { gte: parseIsoDateOnly(q.fromDate) } : {}),
      ...(q.toDate ? { lte: parseIsoDateOnly(q.toDate) } : {}),
    },
  };
}

patientReportsRouter.get('/registrations', validate({ query: reportQuerySchema }), async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const q = getValidatedQuery<z.infer<typeof reportQuerySchema>>(res);
    await patientAccessService.assertCapability(auth, 'PATIENT_REPORT_VIEW', 'READ', q.branchId);
    const rows = await prisma.patient.groupBy({
      by: ['registrationDate', 'registrationSource', 'patientStatus'],
      where: { organizationId: auth.organizationId, ...(q.branchId ? { registrationBranchId: q.branchId } : {}), ...dateRangeWhere(q) },
      _count: { _all: true },
      orderBy: { registrationDate: 'desc' },
      take: q.limit,
    });
    sendSuccess(res, 200, 'Patient registration report', rows);
  } catch (err) {
    next(err);
  }
});

patientReportsRouter.get('/branches', validate({ query: reportQuerySchema }), async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const q = getValidatedQuery<z.infer<typeof reportQuerySchema>>(res);
    await patientAccessService.assertCapability(auth, 'PATIENT_REPORT_VIEW', 'READ', q.branchId);
    const grouped = await prisma.patient.groupBy({
      by: ['registrationBranchId'],
      where: { organizationId: auth.organizationId, patientStatus: { not: 'MERGED' }, ...dateRangeWhere(q) },
      _count: { _all: true },
    });
    const branches = await prisma.branch.findMany({
      where: { organizationId: auth.organizationId },
      select: { id: true, branchCode: true, branchName: true },
    });
    const map = new Map(branches.map((b) => [b.id, b]));
    sendSuccess(res, 200, 'Branch-wise patient report', grouped.map((g) => ({
      branch: map.get(g.registrationBranchId) ?? { id: g.registrationBranchId },
      count: g._count._all,
    })));
  } catch (err) {
    next(err);
  }
});

patientReportsRouter.get('/sources', validate({ query: reportQuerySchema }), async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const q = getValidatedQuery<z.infer<typeof reportQuerySchema>>(res);
    await patientAccessService.assertCapability(auth, 'PATIENT_REPORT_VIEW', 'READ', q.branchId);
    const rows = await prisma.patient.groupBy({
      by: ['registrationSource'],
      where: { organizationId: auth.organizationId, ...(q.branchId ? { registrationBranchId: q.branchId } : {}), ...dateRangeWhere(q) },
      _count: { _all: true },
    });
    sendSuccess(res, 200, 'Registration source report', rows.map((r) => ({ source: r.registrationSource, count: r._count._all })));
  } catch (err) {
    next(err);
  }
});

patientReportsRouter.get('/demographics', validate({ query: reportQuerySchema }), async (req, res, next) => {
  try {
    const auth = getAuth(req);
    const q = getValidatedQuery<z.infer<typeof reportQuerySchema>>(res);
    await patientAccessService.assertCapability(auth, 'PATIENT_REPORT_VIEW', 'READ', q.branchId);
    const patients = await prisma.patient.findMany({
      where: { organizationId: auth.organizationId, patientStatus: { not: 'MERGED' }, ...(q.branchId ? { registrationBranchId: q.branchId } : {}), ...dateRangeWhere(q) },
      select: { gender: true, dateOfBirth: true, approximateAge: true, ageRecordedAt: true },
      take: 10000,
    });
    const byGender: Record<string, number> = {};
    const byAgeGroup: Record<string, number> = { '0-17': 0, '18-30': 0, '31-45': 0, '46-60': 0, '61+': 0, UNKNOWN: 0 };
    for (const p of patients) {
      byGender[p.gender] = (byGender[p.gender] ?? 0) + 1;
      const { ageYears } = calculatePatientAge(p);
      if (ageYears === null) byAgeGroup.UNKNOWN!++;
      else if (ageYears < 18) byAgeGroup['0-17']!++;
      else if (ageYears <= 30) byAgeGroup['18-30']!++;
      else if (ageYears <= 45) byAgeGroup['31-45']!++;
      else if (ageYears <= 60) byAgeGroup['46-60']!++;
      else byAgeGroup['61+']!++;
    }
    sendSuccess(res, 200, 'Age-group and gender summary report', { total: patients.length, byGender, byAgeGroup });
  } catch (err) {
    next(err);
  }
});

patientReportsRouter.get('/duplicates', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    await patientAccessService.assertCapability(auth, 'PATIENT_REPORT_VIEW', 'READ');
    const [candidates, merges] = await Promise.all([
      prisma.patientDuplicateCandidate.groupBy({ by: ['reviewStatus', 'matchType'], where: { organizationId: auth.organizationId }, _count: { _all: true } }),
      prisma.patientMergeExecution.findMany({ where: { organizationId: auth.organizationId }, orderBy: { executedAt: 'desc' }, take: 50 }),
    ]);
    sendSuccess(res, 200, 'Duplicate and merge history report', { candidates, recentMerges: merges });
  } catch (err) {
    next(err);
  }
});

patientReportsRouter.get('/consents', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    await patientAccessService.assertCapability(auth, 'PATIENT_REPORT_VIEW', 'READ');
    const rows = await prisma.patientConsent.groupBy({
      by: ['consentType', 'status'],
      where: { organizationId: auth.organizationId },
      _count: { _all: true },
    });
    sendSuccess(res, 200, 'Consent status report', rows);
  } catch (err) {
    next(err);
  }
});

patientReportsRouter.get('/operations', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    await patientAccessService.assertCapability(auth, 'PATIENT_REPORT_VIEW', 'READ');
    const soon = new Date(Date.now() + 30 * 86_400_000);
    const [docVer, expiringReps, familyCount, idCards, imports, archived] = await Promise.all([
      prisma.patientDocument.groupBy({ by: ['verificationStatus'], where: { organizationId: auth.organizationId, archivedAt: null }, _count: { _all: true } }),
      prisma.patientRepresentative.count({ where: { organizationId: auth.organizationId, status: 'ACTIVE', validUntil: { lte: soon } } }),
      prisma.patientFamilyRelationship.count({ where: { organizationId: auth.organizationId, isActive: true } }),
      prisma.patientIdCard.groupBy({ by: ['status'], where: { organizationId: auth.organizationId }, _count: { _all: true } }),
      prisma.patientImportBatch.findMany({ where: { organizationId: auth.organizationId }, orderBy: { createdAt: 'desc' }, take: 20 }),
      prisma.patient.count({ where: { organizationId: auth.organizationId, patientStatus: 'ARCHIVED' } }),
    ]);
    sendSuccess(res, 200, 'Operational patient reports summary', {
      documentVerification: docVer,
      expiringRepresentativesNext30Days: expiringReps,
      activeFamilyRelationships: familyCount,
      idCards,
      recentImports: imports,
      archivedPatients: archived,
    });
  } catch (err) {
    next(err);
  }
});
