import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { patientEventsService } from '../patient-notifications/patient-events.service.js';
import { addDaysIso, getTodayIsoDateInTimezone, isMinorPatient, parseIsoDateOnly } from '../patient.constants.js';

export interface PatientJobRunResult {
  jobName: string;
  acquired: boolean;
  dryRun: boolean;
  summary: Record<string, unknown>;
}

async function withJobLock(
  jobName: string,
  ttlSeconds: number,
  dryRun: boolean,
  fn: () => Promise<Record<string, unknown>>,
): Promise<PatientJobRunResult> {
  const workerId = `${os.hostname()}:${process.pid}`;
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + ttlSeconds * 1000);

  const acquired = await prisma.$transaction(async (tx) => {
    const existing = await tx.scheduledJobLock.findUnique({ where: { jobName } });
    if (existing && existing.lockedUntil > now) return false;
    await tx.scheduledJobLock.upsert({
      where: { jobName },
      create: { jobName, lockedUntil, lockedBy: workerId, lastStatus: 'RUNNING' },
      update: { lockedUntil, lockedBy: workerId, lastStatus: 'RUNNING' },
    });
    return true;
  });

  if (!acquired) {
    return { jobName, acquired: false, dryRun, summary: { skipped: 'LOCK_HELD_BY_ANOTHER_WORKER' } };
  }

  try {
    const summary = await fn();
    await prisma.scheduledJobLock.update({
      where: { jobName },
      data: { lockedUntil: new Date(), lastRunAt: new Date(), lastStatus: 'SUCCESS' },
    });
    return { jobName, acquired: true, dryRun, summary };
  } catch (err) {
    await prisma.scheduledJobLock.update({
      where: { jobName },
      data: { lockedUntil: new Date(), lastRunAt: new Date(), lastStatus: 'FAILED' },
    });
    throw err;
  }
}

export class PatientJobsService {
  /**
   * Invalidates expired unconsumed OTP challenges.
   */
  public async runVerificationExpiryCleanup(organizationId: string, dryRun = false) {
    return withJobLock(`patient:otp-cleanup:${organizationId}`, 60, dryRun, async () => {
      const now = new Date();
      const where = { organizationId, expiresAt: { lte: now }, consumedAt: null, invalidatedAt: null };
      if (dryRun) {
        return { wouldInvalidate: await prisma.patientContactVerification.count({ where }) };
      }
      const res = await prisma.patientContactVerification.updateMany({
        where,
        data: { invalidatedAt: now },
      });
      return { invalidatedCount: res.count };
    });
  }

  /**
   * Marks expired ACTIVE representatives as EXPIRED (supplementary — live DB check still enforces expiry immediately!).
   */
  public async runRepresentativeExpiryReview(organizationId: string, dryRun = false) {
    return withJobLock(`patient:rep-expiry:${organizationId}`, 120, dryRun, async () => {
      const now = new Date();
      const expired = await prisma.patientRepresentative.findMany({
        where: { organizationId, status: 'ACTIVE', validUntil: { not: null, lte: now } },
        take: 200,
      });
      if (!dryRun) {
        for (const r of expired) {
          await prisma.patientRepresentative.update({
            where: { id: r.id },
            data: { status: 'EXPIRED' },
          });
          await patientEventsService.publish({
            organizationId,
            eventType: 'PATIENT_REPRESENTATIVE_EXPIRED',
            entityType: 'PatientRepresentative',
            entityId: r.id,
            eventKey: `REP_EXPIRED:${r.id}`,
            payload: { patientId: r.patientId, representativeId: r.id },
          });
        }
      }
      return { expiredCount: expired.length };
    });
  }

  /**
   * Flags active MINOR_GUARDIAN authorizations whose patients have turned adults.
   */
  public async runMinorToAdultReview(organizationId: string, dryRun = false) {
    return withJobLock(`patient:minor-adult-review:${organizationId}`, 120, dryRun, async () => {
      const config = await prisma.patientConfiguration.findUnique({ where: { organizationId } });
      const threshold = config?.minorAgeThreshold ?? 18;
      const activeGuardians = await prisma.patientRepresentative.findMany({
        where: { organizationId, authorityType: 'MINOR_GUARDIAN', status: 'ACTIVE' },
        include: { patient: { select: { dateOfBirth: true, approximateAge: true, ageRecordedAt: true } } },
        take: 200,
      });
      const transitioned = activeGuardians.filter((g) => !isMinorPatient(g.patient, threshold));
      if (!dryRun) {
        for (const g of transitioned) {
          await prisma.patientRepresentative.update({
            where: { id: g.id },
            data: { status: 'REVIEW_REQUIRED', minorTransitionReviewedAt: new Date() },
          });
        }
      }
      return { flaggedForReview: transitioned.length };
    });
  }

  /**
   * Reviews expired active consents and updates status for reporting hygiene.
   */
  public async runConsentExpiryReview(organizationId: string, dryRun = false) {
    return withJobLock(`patient:consent-expiry:${organizationId}`, 120, dryRun, async () => {
      const now = new Date();
      const where = { organizationId, status: 'ACTIVE' as const, validUntil: { not: null, lte: now } };
      if (dryRun) {
        return { wouldExpire: await prisma.patientConsent.count({ where }) };
      }
      const res = await prisma.patientConsent.updateMany({ where, data: { status: 'EXPIRED' } });
      return { expiredConsents: res.count };
    });
  }

  /**
   * Publishes expiring document reminders (idempotent event keys per day).
   */
  public async runDocumentExpiryReminders(organizationId: string, daysAhead = 30, dryRun = false) {
    return withJobLock(`patient:doc-expiry:${organizationId}`, 120, dryRun, async () => {
      const todayIso = getTodayIsoDateInTimezone();
      const cutoff = parseIsoDateOnly(addDaysIso(todayIso, daysAhead));
      const docs = await prisma.patientDocument.findMany({
        where: { organizationId, archivedAt: null, expiryDate: { not: null, lte: cutoff } },
        take: 200,
      });
      if (!dryRun) {
        for (const d of docs) {
          await patientEventsService.publish({
            organizationId,
            eventType: 'PATIENT_DOCUMENT_EXPIRING',
            entityType: 'PatientDocument',
            entityId: d.id,
            eventKey: `PATIENT_DOC_EXPIRY:${d.id}:${todayIso}`,
            payload: { patientId: d.patientId, documentId: d.id },
          });
        }
      }
      return { matchedDocuments: docs.length, remindersPublished: dryRun ? 0 : docs.length };
    });
  }

  /**
   * Marks expired booking intents so future website reservation state stays clean.
   */
  public async runBookingIntentCleanup(organizationId: string, dryRun = false) {
    return withJobLock(`patient:booking-intent-cleanup:${organizationId}`, 60, dryRun, async () => {
      const now = new Date();
      const where = { organizationId, status: { in: ['INITIATED', 'CONTACT_VERIFIED'] }, expiresAt: { lte: now } };
      if (dryRun) return { wouldExpire: await prisma.patientBookingIntent.count({ where }) };
      const res = await prisma.patientBookingIntent.updateMany({ where, data: { status: 'EXPIRED' } });
      return { expiredIntents: res.count };
    });
  }
}

export const patientJobsService = new PatientJobsService();
