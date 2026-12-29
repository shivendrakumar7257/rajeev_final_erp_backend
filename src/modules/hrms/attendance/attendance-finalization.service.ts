import os from 'node:os';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { auditService } from '../../audit/audit.service.js';
import { calculateDailyAttendance } from './attendance-calc.service.js';
import { getTrustedServerNow } from './clock.js';
import { attendanceSettingsService } from './attendance-settings.service.js';

const FINALIZATION_JOB_NAME = 'hrms_attendance_finalization';
const LOCK_DURATION_MS = 10 * 60 * 1000;

export interface FinalizationSummary {
  skippedDueToLock: boolean;
  jobId: string | null;
  referenceTime: string;
  processedEntries: number;
  finalizedDays: number;
  absentDays: number;
  missedCheckouts: number;
  incompleteDays: number;
  errorCount: number;
}

/**
 * Multi-worker safe, idempotent attendance finalization engine.
 * Uses PostgreSQL `scheduled_job_locks` so multiple PM2 workers or repeated cron runs
 * never create duplicate attendance days or race against each other.
 * NEVER invents checkout times or credits unrecorded time.
 */
export class AttendanceFinalizationService {
  private async acquireLock(workerId: string, now: Date): Promise<boolean> {
    const lockUntil = new Date(now.getTime() + LOCK_DURATION_MS);
    const rows = await prisma.$queryRaw<Array<{ locked_by: string }>>`
      INSERT INTO "scheduled_job_locks" ("job_name", "locked_until", "locked_by", "updated_at")
      VALUES (${FINALIZATION_JOB_NAME}, ${lockUntil}::timestamptz, ${workerId}, NOW())
      ON CONFLICT ("job_name") DO UPDATE
      SET "locked_until" = ${lockUntil}::timestamptz,
          "locked_by" = ${workerId},
          "updated_at" = NOW()
      WHERE "scheduled_job_locks"."locked_until" < ${now}::timestamptz
      RETURNING "locked_by"
    `;
    return rows.length > 0 && rows[0]?.locked_by === workerId;
  }

  private async releaseLock(workerId: string, status: string): Promise<void> {
    await prisma.scheduledJobLock.updateMany({
      where: { jobName: FINALIZATION_JOB_NAME, lockedBy: workerId },
      data: {
        lockedUntil: new Date(0),
        lastRunAt: getTrustedServerNow(),
        lastStatus: status,
      },
    });
  }

  public async finalize(options: {
    referenceTime?: Date;
    organizationId?: string;
    workerId?: string;
    batchSize?: number;
  } = {}): Promise<FinalizationSummary> {
    const now = options.referenceTime ?? getTrustedServerNow();
    const workerId = options.workerId ?? `${os.hostname()}:${process.pid}:${Math.random().toString(36).slice(2, 8)}`;
    const batchSize = options.batchSize ?? env.ATTENDANCE_FINALIZATION_BATCH_SIZE;

    const acquired = await this.acquireLock(workerId, now);
    if (!acquired) {
      return {
        skippedDueToLock: true,
        jobId: null,
        referenceTime: now.toISOString(),
        processedEntries: 0,
        finalizedDays: 0,
        absentDays: 0,
        missedCheckouts: 0,
        incompleteDays: 0,
        errorCount: 0,
      };
    }

    const job = await prisma.attendanceFinalizationJob.create({
      data: {
        organizationId: options.organizationId ?? null,
        workerId,
        referenceTime: now,
        status: 'RUNNING',
      },
    });

    let processedEntries = 0;
    let finalizedDays = 0;
    let absentDays = 0;
    let missedCheckouts = 0;
    let incompleteDays = 0;
    const errors: string[] = [];

    try {
      // 1. Detect stale OPEN sessions exceeding branch maxOpenDurationMinutes
      const openSessions = await prisma.attendanceSession.findMany({
        where: {
          status: 'OPEN',
          ...(options.organizationId ? { organizationId: options.organizationId } : {}),
        },
        take: batchSize,
        include: {
          attendanceDay: true,
          breaks: true,
          rosterEntry: { include: { segments: true } },
        },
      });

      const branchConfigCache = new Map<string, Awaited<ReturnType<typeof attendanceSettingsService.getResolvedBranchConfig>>>();
      const getConfig = async (orgId: string, branchId: string) => {
        const key = `${orgId}:${branchId}`;
        let c = branchConfigCache.get(key);
        if (!c) {
          c = await attendanceSettingsService.getResolvedBranchConfig(orgId, branchId);
          branchConfigCache.set(key, c);
        }
        return c;
      };

      for (const session of openSessions) {
        try {
          const cfg = await getConfig(session.organizationId, session.branchId);
          const maxOpenMs = cfg.maxOpenDurationMinutes * 60 * 1000;
          const scheduledEnd = session.rosterEntry?.scheduledEndAt;
          const isStale =
            now.getTime() - session.checkInAt.getTime() > maxOpenMs ||
            (scheduledEnd ? now.getTime() - scheduledEnd.getTime() > maxOpenMs : false);

          if (isStale) {
            await prisma.$transaction(async (tx) => {
              await tx.attendanceSession.update({
                where: { id: session.id },
                data: { status: 'MISSED_CHECKOUT' },
              });
              await tx.attendanceDay.update({
                where: { id: session.attendanceDayId },
                data: {
                  operationalState: 'MISSED_CHECKOUT',
                  attendanceStatus: 'INCOMPLETE',
                  hasMissedPunch: true,
                  hasOpenSession: false,
                  requiresReview: true,
                  reviewReason: 'Session exceeded maximum open duration without checkout',
                },
              });
              if (session.rosterEntryId) {
                await tx.dutyRosterEntry.update({
                  where: { id: session.rosterEntryId },
                  data: { status: 'INCOMPLETE' },
                });
              }
              await auditService.record(
                {
                  organizationId: session.organizationId,
                  actorId: null,
                  action: 'ATTENDANCE_MISSED_CHECKOUT',
                  entityType: 'AttendanceDay',
                  entityId: session.attendanceDayId,
                  metadata: {
                    branchId: session.branchId,
                    employeeProfileId: session.employeeProfileId,
                    sessionId: session.id,
                  },
                },
                tx,
              );
            });
            missedCheckouts += 1;
            processedEntries += 1;
          }
        } catch (err) {
          errors.push(`session:${session.id}:${err instanceof Error ? err.message : 'error'}`);
        }
      }

      // 2. Evaluate expired published roster entries (end time passed)
      const expiredEntries = await prisma.dutyRosterEntry.findMany({
        where: {
          isPublishedActive: true,
          status: 'SCHEDULED',
          ...(options.organizationId ? { organizationId: options.organizationId } : {}),
          OR: [
            { dutyType: 'WEEKLY_OFF', dutyDate: { lt: new Date(now.toISOString().slice(0, 10) + 'T00:00:00.000Z') } },
            { scheduledEndAt: { lt: now } },
          ],
        },
        take: batchSize,
        include: {
          segments: { orderBy: { segmentOrder: 'asc' } },
          attendanceSessions: { include: { breaks: true } },
        },
      });

      for (const entry of expiredEntries) {
        try {
          const existingDay = await prisma.attendanceDay.findUnique({
            where: {
              employeeProfileId_dutyDate: {
                employeeProfileId: entry.employeeProfileId,
                dutyDate: entry.dutyDate,
              },
            },
            include: { sessions: { include: { breaks: true } } },
          });

          const sessions = existingDay?.sessions ?? entry.attendanceSessions;
          if (sessions.some((s) => s.status === 'OPEN')) {
            // Do not prematurely finalize an open session (stale detection handles it above)
            continue;
          }

          const shiftSnap = (entry.shiftSnapshot ?? {}) as Record<string, unknown>;
          const policySnap = (entry.policySnapshot ?? {}) as Record<string, unknown>;

          const shiftType = (shiftSnap.shiftType as 'FIXED' | 'FLEXIBLE' | 'ROTATIONAL' | 'SPLIT') ?? 'FIXED';
          const graceMin = Number(shiftSnap.gracePeriodMinutes ?? policySnap.gracePeriodMinutes ?? 0);
          const earlyTolMin = Number(
            shiftSnap.earlyExitToleranceMinutes ?? policySnap.earlyCheckoutToleranceMinutes ?? 0,
          );
          const reqMin = Number(
            shiftSnap.flexibleRequiredWorkingMinutes ?? policySnap.defaultWorkingMinutes ?? 480,
          );
          const fullMin = Number(shiftSnap.minimumFullDayMinutes ?? policySnap.minimumFullDayMinutes ?? 420);
          const halfMin = Number(shiftSnap.minimumHalfDayMinutes ?? policySnap.minimumHalfDayMinutes ?? 240);
          const breakMin = Number(shiftSnap.defaultBreakMinutes ?? policySnap.defaultBreakMinutes ?? 60);

          const calc = calculateDailyAttendance({
            dutyType: entry.dutyType,
            scheduledSegments: entry.segments.map((s) => ({
              scheduledStartAt: s.scheduledStartAt,
              scheduledEndAt: s.scheduledEndAt,
            })),
            sessions: sessions.map((s) => ({
              checkInAt: s.checkInAt,
              checkOutAt: s.checkOutAt,
              breaks: s.breaks.map((b) => ({
                startedAt: b.startedAt,
                endedAt: b.endedAt,
                isPaid: b.isPaid,
                allowedSeconds: b.allowedSeconds,
              })),
            })),
            thresholds: {
              shiftType,
              gracePeriodSeconds: graceMin * 60,
              earlyExitToleranceSeconds: earlyTolMin * 60,
              requiredWorkingSeconds: reqMin * 60,
              minimumFullDaySeconds: fullMin * 60,
              minimumHalfDaySeconds: halfMin * 60,
              defaultBreakSeconds: breakMin * 60,
              breakPaid: Boolean(shiftSnap.breakPaid ?? false),
            },
            asOf: now,
            isDutyWindowEnded: true,
            isMissedCheckout: Boolean(existingDay?.hasMissedPunch),
            requiresReview: Boolean(existingDay?.requiresReview),
          });

          const isFinalizable =
            calc.attendanceStatus === 'PRESENT' ||
            calc.attendanceStatus === 'HALF_DAY' ||
            calc.attendanceStatus === 'ABSENT' ||
            calc.attendanceStatus === 'WEEKLY_OFF';

          await prisma.$transaction(async (tx) => {
            const upsertedDay = await tx.attendanceDay.upsert({
              where: {
                employeeProfileId_dutyDate: {
                  employeeProfileId: entry.employeeProfileId,
                  dutyDate: entry.dutyDate,
                },
              },
              create: {
                organizationId: entry.organizationId,
                employeeProfileId: entry.employeeProfileId,
                branchId: entry.branchId,
                dutyDate: entry.dutyDate,
                timezone: entry.timezone,
                scheduledSeconds: calc.scheduledSeconds,
                requiredWorkingSeconds: calc.requiredWorkingSeconds,
                grossWorkingSeconds: calc.grossWorkingSeconds,
                totalBreakSeconds: calc.totalBreakSeconds,
                paidBreakSeconds: calc.paidBreakSeconds,
                unpaidBreakSeconds: calc.unpaidBreakSeconds,
                netWorkingSeconds: calc.netWorkingSeconds,
                lateSeconds: calc.lateSeconds,
                earlyExitSeconds: calc.earlyExitSeconds,
                extraWorkingSeconds: calc.extraWorkingSeconds,
                excessBreakSeconds: calc.excessBreakSeconds,
                operationalState: isFinalizable ? 'FINALIZED' : calc.operationalState,
                attendanceStatus: calc.attendanceStatus,
                isLate: calc.isLate,
                isEarlyExit: calc.isEarlyExit,
                hasMissedPunch: calc.hasMissedPunch,
                hasOpenSession: false,
                hasExcessBreak: calc.hasExcessBreak,
                hasExtraWorkingTime: calc.hasExtraWorkingTime,
                requiresReview: calc.requiresReview,
                finalizedAt: isFinalizable ? now : null,
              },
              update: {
                scheduledSeconds: calc.scheduledSeconds,
                requiredWorkingSeconds: calc.requiredWorkingSeconds,
                grossWorkingSeconds: calc.grossWorkingSeconds,
                totalBreakSeconds: calc.totalBreakSeconds,
                paidBreakSeconds: calc.paidBreakSeconds,
                unpaidBreakSeconds: calc.unpaidBreakSeconds,
                netWorkingSeconds: calc.netWorkingSeconds,
                lateSeconds: calc.lateSeconds,
                earlyExitSeconds: calc.earlyExitSeconds,
                extraWorkingSeconds: calc.extraWorkingSeconds,
                excessBreakSeconds: calc.excessBreakSeconds,
                operationalState: isFinalizable ? 'FINALIZED' : calc.operationalState,
                attendanceStatus: calc.attendanceStatus,
                isLate: calc.isLate,
                isEarlyExit: calc.isEarlyExit,
                hasMissedPunch: calc.hasMissedPunch,
                hasOpenSession: false,
                hasExcessBreak: calc.hasExcessBreak,
                hasExtraWorkingTime: calc.hasExtraWorkingTime,
                requiresReview: calc.requiresReview,
                finalizedAt: isFinalizable ? now : null,
              },
            });

            await tx.dutyRosterEntry.update({
              where: { id: entry.id },
              data: {
                status:
                  calc.attendanceStatus === 'ABSENT'
                    ? 'NO_SHOW'
                    : calc.attendanceStatus === 'INCOMPLETE'
                      ? 'INCOMPLETE'
                      : 'COMPLETED',
              },
            });

            await auditService.record(
              {
                organizationId: entry.organizationId,
                actorId: null,
                action: 'ATTENDANCE_FINALIZED',
                entityType: 'AttendanceDay',
                entityId: upsertedDay.id,
                metadata: {
                  branchId: entry.branchId,
                  employeeProfileId: entry.employeeProfileId,
                  attendanceStatus: calc.attendanceStatus,
                },
              },
              tx,
            );
          });

          processedEntries += 1;
          if (calc.attendanceStatus === 'ABSENT') absentDays += 1;
          else if (calc.attendanceStatus === 'INCOMPLETE') incompleteDays += 1;
          if (isFinalizable) finalizedDays += 1;
        } catch (err) {
          errors.push(`entry:${entry.id}:${err instanceof Error ? err.message : 'error'}`);
        }
      }

      const finalStatus = errors.length === 0 ? 'COMPLETED' : 'PARTIAL_FAILURE';
      await prisma.attendanceFinalizationJob.update({
        where: { id: job.id },
        data: {
          status: finalStatus,
          processedEntries,
          finalizedDays,
          absentDays,
          missedCheckouts,
          incompleteDays,
          errorCount: errors.length,
          sanitizedErrors: errors.slice(0, 50),
          completedAt: getTrustedServerNow(),
        },
      });
      await this.releaseLock(workerId, finalStatus);

      return {
        skippedDueToLock: false,
        jobId: job.id,
        referenceTime: now.toISOString(),
        processedEntries,
        finalizedDays,
        absentDays,
        missedCheckouts,
        incompleteDays,
        errorCount: errors.length,
      };
    } catch (err) {
      await prisma.attendanceFinalizationJob.update({
        where: { id: job.id },
        data: {
          status: 'FAILED',
          errorCount: errors.length + 1,
          sanitizedErrors: [...errors, err instanceof Error ? err.message : 'fatal'].slice(0, 50),
          completedAt: getTrustedServerNow(),
        },
      });
      await this.releaseLock(workerId, 'FAILED');
      throw err;
    }
  }
}

export const attendanceFinalizationService = new AttendanceFinalizationService();
