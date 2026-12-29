import type {
  GeofenceValidationStatus,
  NetworkValidationStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import { decryptIdentityDocument, encryptIdentityDocument } from '../../../utils/encryption.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  diffDaysBetweenIsoDates,
  formatDateOnly,
  isPgErrorCode,
  parseIsoDateOnly,
  readStreamToBuffer,
} from '../hrms.constants.js';
import {
  calculateDailyAttendance,
  calculateSessionDurations,
} from './attendance-calc.service.js';
import {
  buildAttendanceCsvBuffer,
  buildAttendanceXlsxBuffer,
  formatSecondsToHHMM,
  secondsToRoundedMinutes,
  type AttendanceExportRow,
} from './attendance-export.service.js';
import { attendanceSettingsService } from './attendance-settings.service.js';
import { getTrustedServerNow } from './clock.js';
import {
  evaluateGeofence,
  evaluateOfficeNetworks,
  isValidLatitude,
  isValidLongitude,
} from './geo-network.utils.js';
import {
  checkIdempotencyRecord,
  computeIdempotencyPayloadHash,
  saveIdempotencyRecord,
} from './idempotency.service.js';
import {
  buildAttendanceSelfieStorageKey,
  validateProcessAndEncryptSelfie,
} from './selfie.upload.js';
import {
  getDutyDateInTimezone,
  getMonthDateRange,
  secondsBetween,
} from './timezone.utils.js';

interface PunchEvidenceInput {
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  capturedAt?: string;
  selfieFile?: Express.Multer.File;
  clientIp: string | null;
  phase: 'CHECK_IN' | 'CHECK_OUT';
}

interface ValidatedEvidenceResult {
  encryptedLocation: string | null;
  accuracyMeters: number | null;
  locationCapturedAt: Date | null;
  matchedLocationId: string | null;
  distanceMeters: number | null;
  geofenceStatus: GeofenceValidationStatus;
  networkStatus: NetworkValidationStatus;
  matchedNetworkLabel: string | null;
  processedSelfie: Awaited<ReturnType<typeof validateProcessAndEncryptSelfie>> | null;
  retentionUntil: Date | null;
}

export class AttendanceService {
  private async requireEligibleEmployee(auth: AdminAuthorizationContext) {
    const emp = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      include: {
        user: { select: { id: true, fullName: true, isActive: true, mustChangePassword: true } },
      },
    });
    if (!emp) {
      throw ApiError.forbidden(
        'A valid linked EmployeeProfile is required for attendance self-service',
        'EMPLOYEE_PROFILE_REQUIRED',
      );
    }
    if (!emp.user.isActive) {
      throw ApiError.forbidden('Employee account is inactive', 'EMPLOYEE_INACTIVE');
    }
    if (emp.user.mustChangePassword) {
      throw ApiError.forbidden(
        'Complete mandatory password change before using attendance',
        'ONBOARDING_REQUIRED',
      );
    }
    return emp;
  }

  private async validatePunchEvidence(
    branchConfig: Awaited<ReturnType<typeof attendanceSettingsService.getResolvedBranchConfig>>,
    input: PunchEvidenceInput,
    now: Date,
  ): Promise<ValidatedEvidenceResult> {
    const mode = branchConfig.networkValidationMode;
    const gpsRequiredByMode =
      mode === 'GPS_ONLY' || mode === 'GPS_AND_IP' || mode === 'GPS_OR_IP';
    const ipRequiredByMode =
      mode === 'IP_ONLY' || mode === 'GPS_AND_IP' || mode === 'GPS_OR_IP';

    const needsGps = branchConfig.gpsRequired || branchConfig.geofenceRequired || gpsRequiredByMode;
    const needsGeofence = branchConfig.geofenceRequired || gpsRequiredByMode;
    const needsIp = branchConfig.officeIpRestrictionEnabled || ipRequiredByMode;
    const needsSelfie =
      input.phase === 'CHECK_IN'
        ? branchConfig.selfieRequiredAtCheckIn
        : branchConfig.selfieRequiredAtCheckOut;

    // 1. Validate selfie if required or provided
    let processedSelfie: ValidatedEvidenceResult['processedSelfie'] = null;
    if (needsSelfie && !input.selfieFile) {
      throw ApiError.validation(
        [{ field: 'selfie', message: `Selfie image is required for ${input.phase.toLowerCase().replace('_', '-')}` }],
        'Selfie required',
        'SELFIE_REQUIRED',
      );
    }
    if (input.selfieFile) {
      processedSelfie = await validateProcessAndEncryptSelfie(input.selfieFile);
    }

    // 2. Evaluate GPS / Geofence
    let geofenceStatus: GeofenceValidationStatus = 'NOT_REQUIRED';
    let gpsPassed = false;
    let encryptedLocation: string | null = null;
    let accuracyMeters: number | null = null;
    let locationCapturedAt: Date | null = null;
    let matchedLocationId: string | null = null;
    let distanceMeters: number | null = null;
    let gpsError: ApiError | null = null;

    const hasCoords = input.latitude !== undefined || input.longitude !== undefined;
    if (needsGps || hasCoords) {
      if (input.latitude === undefined || input.longitude === undefined) {
        gpsError = ApiError.validation(
          [{ field: 'latitude', message: 'GPS latitude and longitude are required for attendance' }],
          'GPS coordinates required',
          'GPS_REQUIRED',
        );
      } else if (!isValidLatitude(input.latitude) || !isValidLongitude(input.longitude)) {
        gpsError = ApiError.validation(
          [{ field: 'latitude', message: 'Invalid GPS coordinates range' }],
          'Invalid coordinates',
          'INVALID_COORDINATES',
        );
      } else {
        const acc = input.accuracyMeters ?? 0;
        if (acc < 0 || !Number.isFinite(acc)) {
          gpsError = ApiError.validation(
            [{ field: 'accuracyMeters', message: 'Location accuracy must be a non-negative finite number' }],
            'Invalid accuracy',
            'INVALID_LOCATION_ACCURACY',
          );
        } else if (needsGps && acc > branchConfig.maxLocationAccuracyMeters) {
          gpsError = ApiError.validation(
            [
              {
                field: 'accuracyMeters',
                message: `Location accuracy (${acc}m) exceeds maximum allowed (${branchConfig.maxLocationAccuracyMeters}m)`,
              },
            ],
            'Location accuracy unacceptable',
            'LOCATION_ACCURACY_TOO_POOR',
          );
        } else {
          // Validate location freshness if capturedAt provided (or required when GPS required)
          if (input.capturedAt) {
            const cap = new Date(input.capturedAt);
            const ageSec = Math.abs(now.getTime() - cap.getTime()) / 1000;
            if (needsGps && ageSec > branchConfig.locationMaxAgeSeconds) {
              gpsError = ApiError.validation(
                [
                  {
                    field: 'capturedAt',
                    message: `GPS location is stale (${Math.round(ageSec)}s old; max ${branchConfig.locationMaxAgeSeconds}s)`,
                  },
                ],
                'Stale GPS location',
                'STALE_LOCATION',
              );
            }
            locationCapturedAt = cap;
          }

          if (!gpsError) {
            accuracyMeters = acc;
            const locPayload = JSON.stringify({
              latitude: input.latitude,
              longitude: input.longitude,
            });
            encryptedLocation = encryptIdentityDocument(Buffer.from(locPayload, 'utf8')).toString(
              'base64',
            );

            if (needsGeofence) {
              const activeLocs = branchConfig.locations.filter((l) => l.isActive);
              const geoRes = evaluateGeofence(
                input.latitude,
                input.longitude,
                acc,
                activeLocs,
              );
              distanceMeters = geoRes.nearestDistanceMeters;
              matchedLocationId = geoRes.matchedLocationId;
              if (geoRes.passed) {
                geofenceStatus = 'PASSED';
                gpsPassed = true;
              } else {
                geofenceStatus = 'FAILED';
                gpsError = ApiError.forbidden(
                  activeLocs.length === 0
                    ? 'No approved office geofence locations configured for this branch'
                    : `Outside approved branch geofence (distance: ${geoRes.nearestDistanceMeters ?? 'unknown'}m, allowed: ${geoRes.allowedRadiusMeters ?? 'unknown'}m)`,
                  'OUTSIDE_GEOFENCE',
                );
              }
            } else {
              geofenceStatus = 'PASSED';
              gpsPassed = true;
            }
          }
        }
      }
    }

    // 3. Evaluate Office Network IP
    let networkStatus: NetworkValidationStatus = 'NOT_REQUIRED';
    let ipPassed = false;
    let matchedNetworkLabel: string | null = null;
    if (needsIp) {
      const netRes = evaluateOfficeNetworks(input.clientIp, branchConfig.officeNetworks);
      if (netRes.passed) {
        networkStatus = 'PASSED';
        ipPassed = true;
        matchedNetworkLabel = netRes.matchedLabel;
      } else {
        networkStatus = 'FAILED';
        ipPassed = false;
      }
    }

    // 4. Enforce combined mode strictly (never silently weaken!)
    if (mode === 'GPS_OR_IP') {
      if (!gpsPassed && !ipPassed) {
        throw (
          gpsError ??
          ApiError.forbidden(
            'Attendance requires either a valid branch GPS location or an approved office network IP',
            'LOCATION_OR_IP_REQUIRED',
          )
        );
      }
    } else if (mode === 'GPS_AND_IP') {
      if (gpsError || !gpsPassed) {
        throw gpsError ?? ApiError.forbidden('Valid branch GPS location is required', 'GPS_REQUIRED');
      }
      if (!ipPassed) {
        throw ApiError.forbidden(
          'Request IP is not in the approved branch office network allowlist',
          'OFFICE_IP_NOT_ALLOWED',
        );
      }
    } else {
      if (needsGps && (gpsError || !gpsPassed)) {
        throw gpsError ?? ApiError.forbidden('Valid branch GPS location is required', 'GPS_REQUIRED');
      }
      if (needsIp && !ipPassed) {
        throw ApiError.forbidden(
          'Request IP is not in the approved branch office network allowlist',
          'OFFICE_IP_NOT_ALLOWED',
        );
      }
    }

    const retentionDays =
      branchConfig.evidenceRetentionDays ?? env.ATTENDANCE_EVIDENCE_RETENTION_DAYS ?? null;
    const retentionUntil =
      retentionDays && (encryptedLocation || processedSelfie)
        ? new Date(now.getTime() + retentionDays * 24 * 60 * 60 * 1000)
        : null;

    return {
      encryptedLocation,
      accuracyMeters,
      locationCapturedAt,
      matchedLocationId,
      distanceMeters,
      geofenceStatus,
      networkStatus,
      matchedNetworkLabel,
      processedSelfie,
      retentionUntil,
    };
  }

  private extractThresholdsFromEntry(
    rosterEntry: {
      shiftSnapshot: unknown;
      policySnapshot: unknown;
    } | null,
    branchConfig: Awaited<ReturnType<typeof attendanceSettingsService.getResolvedBranchConfig>>,
  ) {
    const shiftSnap = (rosterEntry?.shiftSnapshot ?? {}) as Record<string, unknown>;
    const policySnap = (rosterEntry?.policySnapshot ?? {}) as Record<string, unknown>;
    const shiftType =
      (shiftSnap.shiftType as 'FIXED' | 'FLEXIBLE' | 'ROTATIONAL' | 'SPLIT') ?? 'FIXED';
    const graceMin = Number(shiftSnap.gracePeriodMinutes ?? policySnap.gracePeriodMinutes ?? 0);
    const earlyTolMin = Number(
      shiftSnap.earlyExitToleranceMinutes ?? policySnap.earlyCheckoutToleranceMinutes ?? 0,
    );
    const reqMin = Number(
      shiftSnap.flexibleRequiredWorkingMinutes ?? policySnap.defaultWorkingMinutes ?? 480,
    );
    const fullMin = Number(
      shiftSnap.minimumFullDayMinutes ?? policySnap.minimumFullDayMinutes ?? 420,
    );
    const halfMin = Number(
      shiftSnap.minimumHalfDayMinutes ?? policySnap.minimumHalfDayMinutes ?? 240,
    );
    const breakMin = Number(shiftSnap.defaultBreakMinutes ?? policySnap.defaultBreakMinutes ?? 60);
    const earlyWindowMin = Number(
      shiftSnap.earlyCheckInWindowMinutes ?? branchConfig.earlyCheckInWindowMinutes,
    );
    const maxLateMin = Number(
      shiftSnap.maximumLateCheckInMinutes ?? branchConfig.maximumLateCheckInMinutes,
    );
    const shiftName = typeof shiftSnap.shiftName === 'string' ? shiftSnap.shiftName : null;

    return {
      shiftType,
      shiftName,
      gracePeriodSeconds: graceMin * 60,
      earlyExitToleranceSeconds: earlyTolMin * 60,
      requiredWorkingSeconds: reqMin * 60,
      minimumFullDaySeconds: fullMin * 60,
      minimumHalfDaySeconds: halfMin * 60,
      defaultBreakSeconds: breakMin * 60,
      breakPaid: Boolean(shiftSnap.breakPaid ?? false),
      earlyCheckInWindowMinutes: earlyWindowMin,
      maximumLateCheckInMinutes: maxLateMin,
    };
  }

  public async checkIn(
    auth: AdminAuthorizationContext,
    input: {
      rosterEntryId?: string;
      branchId?: string;
      latitude?: number;
      longitude?: number;
      accuracyMeters?: number;
      capturedAt?: string;
      source: 'WEB' | 'MOBILE';
    },
    selfieFile: Express.Multer.File | undefined,
    idempotencyKey: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await this.requireEligibleEmployee(auth);
    const now = getTrustedServerNow();

    const payloadHash = computeIdempotencyPayloadHash({
      rosterEntryId: input.rosterEntryId ?? null,
      branchId: input.branchId ?? null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      accuracyMeters: input.accuracyMeters ?? null,
      capturedAt: input.capturedAt ?? null,
      source: input.source,
      hasSelfie: Boolean(selfieFile),
      selfieSize: selfieFile?.size ?? 0,
    });

    const cached = await checkIdempotencyRecord({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      endpoint: 'POST /me/attendance/check-in',
      idempotencyKey,
      payloadHash,
    });
    if (cached.hit) {
      return { statusCode: cached.responseStatus ?? 200, body: cached.responseBody!, replayed: true };
    }

    // Resolve published roster entry (explicit or matching current window)
    const rosterEntry = input.rosterEntryId
      ? await prisma.dutyRosterEntry.findFirst({
          where: {
            id: input.rosterEntryId,
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            isPublishedActive: true,
            status: 'SCHEDULED',
          },
          include: {
            segments: { orderBy: { segmentOrder: 'asc' } },
            branch: { select: { id: true, branchName: true, isActive: true, deletedAt: true } },
            attendanceSessions: { select: { id: true, rosterSegmentId: true, status: true } },
          },
        })
      : await prisma.dutyRosterEntry.findFirst({
          where: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            isPublishedActive: true,
            status: 'SCHEDULED',
            dutyType: { not: 'WEEKLY_OFF' },
            scheduledStartAt: { lte: new Date(now.getTime() + 12 * 60 * 60 * 1000) },
            scheduledEndAt: { gte: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
          },
          orderBy: { scheduledStartAt: 'asc' },
          include: {
            segments: { orderBy: { segmentOrder: 'asc' } },
            branch: { select: { id: true, branchName: true, isActive: true, deletedAt: true } },
            attendanceSessions: { select: { id: true, rosterSegmentId: true, status: true } },
          },
        });

    if (input.rosterEntryId && !rosterEntry) {
      throw ApiError.notFound(
        'Eligible published duty roster entry not found for your account',
        'ROSTER_ENTRY_NOT_FOUND',
      );
    }

    const branchId = rosterEntry?.branchId ?? input.branchId;
    if (!branchId) {
      throw ApiError.forbidden(
        'No eligible published duty found for check-in at this time',
        'NO_SCHEDULED_DUTY',
      );
    }

    const branch = await prisma.branch.findFirst({
      where: { id: branchId, organizationId: auth.organizationId },
      select: { id: true, branchName: true, isActive: true, deletedAt: true },
    });
    if (!branch || !branch.isActive || branch.deletedAt !== null) {
      throw ApiError.forbidden('Branch is inactive or unavailable', 'BRANCH_INACTIVE');
    }

    const branchConfig = await attendanceSettingsService.getResolvedBranchConfig(
      auth.organizationId,
      branchId,
      rosterEntry ? formatDateOnly(rosterEntry.dutyDate) : undefined,
    );
    if (!branchConfig.attendanceEnabled) {
      throw ApiError.forbidden('Attendance is disabled for this branch', 'ATTENDANCE_DISABLED');
    }

    let isUnscheduled = false;
    if (!rosterEntry) {
      if (branchConfig.unscheduledAttendancePolicy !== 'ALLOW_FOR_REVIEW') {
        throw ApiError.forbidden(
          'Unscheduled check-in is not permitted for this branch. A published duty roster entry is required.',
          'UNSCHEDULED_ATTENDANCE_DISALLOWED',
        );
      }
      isUnscheduled = true;
    } else if (rosterEntry.dutyType === 'WEEKLY_OFF') {
      throw ApiError.forbidden('Cannot check in on a scheduled weekly off', 'WEEKLY_OFF_DUTY');
    }

    // Match active/next segment for split shifts or single segment
    let targetSegment: { id: string; scheduledStartAt: Date; scheduledEndAt: Date } | null = null;
    const thresholds = this.extractThresholdsFromEntry(rosterEntry, branchConfig);

    if (rosterEntry && rosterEntry.segments.length > 0) {
      const usedSegmentIds = new Set(
        rosterEntry.attendanceSessions
          .map((s) => s.rosterSegmentId)
          .filter((id): id is string => Boolean(id)),
      );
      const remaining = rosterEntry.segments.filter((s) => !usedSegmentIds.has(s.id));
      if (remaining.length === 0) {
        throw ApiError.conflict(
          'All scheduled segments for this duty have already been checked in',
          'DUPLICATE_CHECK_IN',
        );
      }
      // Select segment whose window matches now or earliest remaining
      targetSegment =
        remaining.find((s) => {
          const earliest = s.scheduledStartAt.getTime() - thresholds.earlyCheckInWindowMinutes * 60 * 1000;
          return now.getTime() >= earliest && now.getTime() <= s.scheduledEndAt.getTime();
        }) ?? remaining[0]!;

      // Validate early check-in window & max late check-in window (non-flexible shifts)
      if (thresholds.shiftType !== 'FLEXIBLE') {
        const earliestAllowed = new Date(
          targetSegment.scheduledStartAt.getTime() - thresholds.earlyCheckInWindowMinutes * 60 * 1000,
        );
        if (now < earliestAllowed) {
          throw ApiError.forbidden(
            `Check-in is too early. Allowed window opens ${thresholds.earlyCheckInWindowMinutes} minutes before shift start.`,
            'EARLY_CHECK_IN_NOT_ALLOWED',
          );
        }
        const latestAllowed = new Date(
          targetSegment.scheduledStartAt.getTime() + thresholds.maximumLateCheckInMinutes * 60 * 1000,
        );
        if (now > latestAllowed && now > targetSegment.scheduledEndAt) {
          throw ApiError.forbidden(
            'Check-in window for this scheduled duty has expired',
            'CHECK_IN_WINDOW_EXPIRED',
          );
        }
      }
    }

    // Validate evidence (GPS, geofence, IP, selfie) BEFORE mutating DB
    const evidence = await this.validatePunchEvidence(
      branchConfig,
      {
        latitude: input.latitude,
        longitude: input.longitude,
        accuracyMeters: input.accuracyMeters,
        capturedAt: input.capturedAt,
        selfieFile,
        clientIp: meta.ipAddress,
        phase: 'CHECK_IN',
      },
      now,
    );

    const dutyDateIso = rosterEntry
      ? formatDateOnly(rosterEntry.dutyDate)
      : getDutyDateInTimezone(now, branchConfig.timezone);
    const dutyDateObj = parseIsoDateOnly(dutyDateIso);

    const uploadedStorageKeys: string[] = [];
    let resultData: Record<string, unknown>;

    try {
      resultData = await prisma.$transaction(async (tx) => {
        // Lock employee row to serialize concurrent check-in attempts across ALL branches
        await tx.$queryRaw`
          SELECT "id" FROM "employee_profiles" WHERE "id" = ${emp.id}::uuid FOR UPDATE
        `;

        const existingOpen = await tx.attendanceSession.findFirst({
          where: { employeeProfileId: emp.id, status: 'OPEN' },
          select: { id: true, branchId: true },
        });
        if (existingOpen) {
          throw ApiError.conflict(
            'You already have an open attendance session. Check out before checking in again.',
            'DUPLICATE_CHECK_IN',
          );
        }

        const day = await tx.attendanceDay.upsert({
          where: {
            employeeProfileId_dutyDate: {
              employeeProfileId: emp.id,
              dutyDate: dutyDateObj,
            },
          },
          create: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            branchId,
            dutyDate: dutyDateObj,
            timezone: branchConfig.timezone,
            requiredWorkingSeconds: thresholds.requiredWorkingSeconds,
            operationalState: 'WORKING',
            attendanceStatus: 'PENDING',
            hasOpenSession: true,
            requiresReview: isUnscheduled,
            reviewReason: isUnscheduled ? 'Unscheduled check-in requires HR review' : null,
          },
          update: {
            operationalState: 'WORKING',
            hasOpenSession: true,
          },
        });

        await tx.attendancePolicySnapshot.upsert({
          where: { attendanceDayId: day.id },
          create: {
            organizationId: auth.organizationId,
            attendanceDayId: day.id,
            policyVersionId:
              branchConfig.policyReference.branchPolicyVersionId ??
              branchConfig.policyReference.organizationPolicyVersionId,
            shiftId: rosterEntry?.shiftId ?? null,
            shiftVersionId: rosterEntry?.shiftVersionId ?? null,
            timezone: branchConfig.timezone,
            snapshotPayload: {
              shiftSnapshot: rosterEntry?.shiftSnapshot ?? null,
              policySnapshot: rosterEntry?.policySnapshot ?? branchConfig.policyReference,
              thresholds,
            },
          },
          update: {},
        });

        const session = await tx.attendanceSession.create({
          data: {
            attendanceDayId: day.id,
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            branchId,
            rosterEntryId: rosterEntry?.id ?? null,
            rosterSegmentId: targetSegment?.id ?? null,
            checkInAt: now,
            status: 'OPEN',
            checkInSource: input.source,
            isUnscheduled,
          },
        });

        let selfieKey: string | null = null;
        if (evidence.processedSelfie) {
          selfieKey = buildAttendanceSelfieStorageKey(emp.id, day.id);
          await storageService.putObject({
            key: selfieKey,
            body: evidence.processedSelfie.encryptedBuffer,
            contentType: 'application/octet-stream',
          });
          uploadedStorageKeys.push(selfieKey);
        }

        const punch = await tx.attendancePunch.create({
          data: {
            organizationId: auth.organizationId,
            attendanceSessionId: session.id,
            employeeProfileId: emp.id,
            punchType: 'CHECK_IN',
            occurredAt: now,
            recordedAt: now,
            source: input.source,
            recordedBy: auth.userId,
            idempotencyKey: idempotencyKey ? `${idempotencyKey}:check-in` : null,
          },
        });

        if (
          evidence.encryptedLocation ||
          selfieKey ||
          evidence.geofenceStatus !== 'NOT_REQUIRED' ||
          evidence.networkStatus !== 'NOT_REQUIRED'
        ) {
          await tx.attendanceEvidence.create({
            data: {
              organizationId: auth.organizationId,
              punchId: punch.id,
              encryptedLocation: evidence.encryptedLocation,
              accuracyMeters: evidence.accuracyMeters,
              locationCapturedAt: evidence.locationCapturedAt,
              matchedLocationId: evidence.matchedLocationId,
              distanceMeters: evidence.distanceMeters,
              geofenceStatus: evidence.geofenceStatus,
              networkStatus: evidence.networkStatus,
              matchedNetworkLabel: evidence.matchedNetworkLabel,
              encryptedSelfieKey: selfieKey,
              selfieMimeType: evidence.processedSelfie?.mimeType ?? null,
              selfieSizeBytes: evidence.processedSelfie?.sizeBytes ?? null,
              retentionUntil: evidence.retentionUntil,
            },
          });
        }

        // Recalculate daily status & late arrival using pure engine
        const allSessions = await tx.attendanceSession.findMany({
          where: { attendanceDayId: day.id },
          include: { breaks: true },
        });
        const calc = calculateDailyAttendance({
          dutyType: rosterEntry?.dutyType ?? 'REGULAR',
          scheduledSegments: rosterEntry
            ? rosterEntry.segments.map((s) => ({
                scheduledStartAt: s.scheduledStartAt,
                scheduledEndAt: s.scheduledEndAt,
              }))
            : [],
          sessions: allSessions.map((s) => ({
            checkInAt: s.checkInAt,
            checkOutAt: s.checkOutAt,
            breaks: s.breaks.map((b) => ({
              startedAt: b.startedAt,
              endedAt: b.endedAt,
              isPaid: b.isPaid,
              allowedSeconds: b.allowedSeconds,
            })),
          })),
          thresholds,
          asOf: now,
          isDutyWindowEnded: false,
          requiresReview: isUnscheduled || day.requiresReview,
        });

        await tx.attendanceDay.update({
          where: { id: day.id },
          data: {
            scheduledSeconds: calc.scheduledSeconds,
            requiredWorkingSeconds: calc.requiredWorkingSeconds,
            lateSeconds: calc.lateSeconds,
            isLate: calc.isLate,
            operationalState: calc.operationalState,
            attendanceStatus: calc.attendanceStatus,
            hasOpenSession: true,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_CHECKED_IN',
            entityType: 'AttendanceDay',
            entityId: day.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              branchId,
              employeeProfileId: emp.id,
              sessionId: session.id,
              isLate: calc.isLate,
              lateSeconds: calc.lateSeconds,
              isUnscheduled,
              geofenceStatus: evidence.geofenceStatus,
              networkStatus: evidence.networkStatus,
            },
          },
          tx,
        );

        const responsePayload = {
          attendanceId: day.id,
          sessionId: session.id,
          dutyDate: dutyDateIso,
          branchId,
          branchName: branch.branchName,
          shiftName: thresholds.shiftName,
          attendanceState: calc.operationalState,
          checkInAt: now.toISOString(),
          isLate: calc.isLate,
          lateSeconds: calc.lateSeconds,
          netWorkingSeconds: calc.netWorkingSeconds,
          isUnscheduled,
          canStartBreak: true,
          canCheckOut: true,
        };

        await saveIdempotencyRecord(
          {
            organizationId: auth.organizationId,
            actorUserId: auth.userId,
            endpoint: 'POST /me/attendance/check-in',
            idempotencyKey,
            payloadHash,
            responseStatus: 201,
            responseBody: responsePayload,
          },
          tx,
        );

        return responsePayload;
      });
    } catch (err) {
      if (uploadedStorageKeys.length > 0) {
        await storageService.deleteManyBestEffort(uploadedStorageKeys, 'check-in-rollback');
      }
      if (isPgErrorCode(err, '23505')) {
        throw ApiError.conflict(
          'Duplicate check-in prevented by active session constraint',
          'DUPLICATE_CHECK_IN',
        );
      }
      throw err;
    }

    return { statusCode: 201, body: resultData, replayed: false };
  }

  public async checkOut(
    auth: AdminAuthorizationContext,
    input: {
      latitude?: number;
      longitude?: number;
      accuracyMeters?: number;
      capturedAt?: string;
      source: 'WEB' | 'MOBILE';
    },
    selfieFile: Express.Multer.File | undefined,
    idempotencyKey: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await this.requireEligibleEmployee(auth);
    const now = getTrustedServerNow();

    const payloadHash = computeIdempotencyPayloadHash({
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      accuracyMeters: input.accuracyMeters ?? null,
      capturedAt: input.capturedAt ?? null,
      source: input.source,
      hasSelfie: Boolean(selfieFile),
      selfieSize: selfieFile?.size ?? 0,
    });

    const cached = await checkIdempotencyRecord({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      endpoint: 'POST /me/attendance/check-out',
      idempotencyKey,
      payloadHash,
    });
    if (cached.hit) {
      return { statusCode: cached.responseStatus ?? 200, body: cached.responseBody!, replayed: true };
    }

    // Locate employee's current OPEN session across calendar-day boundaries (night shift safe!)
    const openSession = await prisma.attendanceSession.findFirst({
      where: { employeeProfileId: emp.id, status: 'OPEN' },
      include: {
        breaks: true,
        attendanceDay: true,
        rosterEntry: { include: { segments: { orderBy: { segmentOrder: 'asc' } } } },
        branch: { select: { id: true, branchName: true } },
      },
    });
    if (!openSession) {
      throw ApiError.conflict(
        'No active open attendance session found to check out from',
        'NO_OPEN_SESSION',
      );
    }

    const branchConfig = await attendanceSettingsService.getResolvedBranchConfig(
      auth.organizationId,
      openSession.branchId,
      formatDateOnly(openSession.attendanceDay.dutyDate),
    );

    // Check open break policy (default: require employee to end break before checkout)
    const openBreak = openSession.breaks.find((b) => b.endedAt === null);
    if (openBreak && branchConfig.requireEndBreakBeforeCheckout) {
      throw ApiError.conflict(
        'You have an active break in progress. Please end your break before checking out.',
        'OPEN_BREAK_EXISTS',
      );
    }

    const evidence = await this.validatePunchEvidence(
      branchConfig,
      {
        latitude: input.latitude,
        longitude: input.longitude,
        accuracyMeters: input.accuracyMeters,
        capturedAt: input.capturedAt,
        selfieFile,
        clientIp: meta.ipAddress,
        phase: 'CHECK_OUT',
      },
      now,
    );

    const uploadedStorageKeys: string[] = [];
    let resultData: Record<string, unknown>;

    try {
      resultData = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ status: string }>>`
          SELECT "status"::text FROM "attendance_sessions" WHERE "id" = ${openSession.id}::uuid FOR UPDATE
        `;
        if (locked[0]?.status !== 'OPEN') {
          throw ApiError.conflict('Attendance session has already been checked out', 'DUPLICATE_CHECK_OUT');
        }

        // If branch allows checkout with open break, close open break cleanly at `now`
        if (openBreak && !branchConfig.requireEndBreakBeforeCheckout) {
          const bDur = secondsBetween(openBreak.startedAt, now);
          const excess =
            openBreak.allowedSeconds !== null && bDur > openBreak.allowedSeconds
              ? bDur - openBreak.allowedSeconds
              : 0;
          await tx.attendanceBreak.update({
            where: { id: openBreak.id },
            data: {
              endedAt: now,
              durationSeconds: bDur,
              isExcess: excess > 0,
              excessSeconds: excess,
            },
          });
        }

        const refreshedBreaks = await tx.attendanceBreak.findMany({
          where: { attendanceSessionId: openSession.id },
        });
        const sessionCalc = calculateSessionDurations(
          {
            checkInAt: openSession.checkInAt,
            checkOutAt: now,
            breaks: refreshedBreaks.map((b) => ({
              startedAt: b.startedAt,
              endedAt: b.endedAt,
              isPaid: b.isPaid,
              allowedSeconds: b.allowedSeconds,
            })),
          },
          now,
        );

        await tx.attendanceSession.update({
          where: { id: openSession.id },
          data: {
            checkOutAt: now,
            status: 'CLOSED',
            checkOutSource: input.source,
            grossSeconds: sessionCalc.grossSeconds,
            breakSeconds: sessionCalc.totalBreakSeconds,
            paidBreakSeconds: sessionCalc.paidBreakSeconds,
            unpaidBreakSeconds: sessionCalc.unpaidBreakSeconds,
            netWorkingSeconds: sessionCalc.netWorkingSeconds,
          },
        });

        let selfieKey: string | null = null;
        if (evidence.processedSelfie) {
          selfieKey = buildAttendanceSelfieStorageKey(emp.id, openSession.attendanceDayId);
          await storageService.putObject({
            key: selfieKey,
            body: evidence.processedSelfie.encryptedBuffer,
            contentType: 'application/octet-stream',
          });
          uploadedStorageKeys.push(selfieKey);
        }

        const punch = await tx.attendancePunch.create({
          data: {
            organizationId: auth.organizationId,
            attendanceSessionId: openSession.id,
            employeeProfileId: emp.id,
            punchType: 'CHECK_OUT',
            occurredAt: now,
            recordedAt: now,
            source: input.source,
            recordedBy: auth.userId,
            idempotencyKey: idempotencyKey ? `${idempotencyKey}:check-out` : null,
          },
        });

        if (
          evidence.encryptedLocation ||
          selfieKey ||
          evidence.geofenceStatus !== 'NOT_REQUIRED' ||
          evidence.networkStatus !== 'NOT_REQUIRED'
        ) {
          await tx.attendanceEvidence.create({
            data: {
              organizationId: auth.organizationId,
              punchId: punch.id,
              encryptedLocation: evidence.encryptedLocation,
              accuracyMeters: evidence.accuracyMeters,
              locationCapturedAt: evidence.locationCapturedAt,
              matchedLocationId: evidence.matchedLocationId,
              distanceMeters: evidence.distanceMeters,
              geofenceStatus: evidence.geofenceStatus,
              networkStatus: evidence.networkStatus,
              matchedNetworkLabel: evidence.matchedNetworkLabel,
              encryptedSelfieKey: selfieKey,
              selfieMimeType: evidence.processedSelfie?.mimeType ?? null,
              selfieSizeBytes: evidence.processedSelfie?.sizeBytes ?? null,
              retentionUntil: evidence.retentionUntil,
            },
          });
        }

        // Recalculate entire AttendanceDay across all sessions (split-shift safe!)
        const allSessions = await tx.attendanceSession.findMany({
          where: { attendanceDayId: openSession.attendanceDayId },
          include: { breaks: true },
        });
        const thresholds = this.extractThresholdsFromEntry(openSession.rosterEntry, branchConfig);
        const allSegsDone =
          !openSession.rosterEntry ||
          openSession.rosterEntry.segments.length <= 1 ||
          allSessions.length >= openSession.rosterEntry.segments.length;
        const shiftEndPassed = openSession.rosterEntry?.scheduledEndAt
          ? now >= openSession.rosterEntry.scheduledEndAt
          : true;

        const dayCalc = calculateDailyAttendance({
          dutyType: openSession.rosterEntry?.dutyType ?? 'REGULAR',
          scheduledSegments: openSession.rosterEntry
            ? openSession.rosterEntry.segments.map((s) => ({
                scheduledStartAt: s.scheduledStartAt,
                scheduledEndAt: s.scheduledEndAt,
              }))
            : [],
          sessions: allSessions.map((s) => ({
            checkInAt: s.checkInAt,
            checkOutAt: s.checkOutAt,
            breaks: s.breaks.map((b) => ({
              startedAt: b.startedAt,
              endedAt: b.endedAt,
              isPaid: b.isPaid,
              allowedSeconds: b.allowedSeconds,
            })),
          })),
          thresholds,
          asOf: now,
          isDutyWindowEnded: allSegsDone && shiftEndPassed,
          requiresReview: openSession.attendanceDay.requiresReview || openSession.isUnscheduled,
        });

        await tx.attendanceDay.update({
          where: { id: openSession.attendanceDayId },
          data: {
            scheduledSeconds: dayCalc.scheduledSeconds,
            requiredWorkingSeconds: dayCalc.requiredWorkingSeconds,
            grossWorkingSeconds: dayCalc.grossWorkingSeconds,
            totalBreakSeconds: dayCalc.totalBreakSeconds,
            paidBreakSeconds: dayCalc.paidBreakSeconds,
            unpaidBreakSeconds: dayCalc.unpaidBreakSeconds,
            netWorkingSeconds: dayCalc.netWorkingSeconds,
            lateSeconds: dayCalc.lateSeconds,
            earlyExitSeconds: dayCalc.earlyExitSeconds,
            extraWorkingSeconds: dayCalc.extraWorkingSeconds,
            excessBreakSeconds: dayCalc.excessBreakSeconds,
            operationalState: dayCalc.operationalState,
            attendanceStatus: dayCalc.attendanceStatus,
            isLate: dayCalc.isLate,
            isEarlyExit: dayCalc.isEarlyExit,
            hasOpenSession: false,
            hasExcessBreak: dayCalc.hasExcessBreak,
            hasExtraWorkingTime: dayCalc.hasExtraWorkingTime,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_CHECKED_OUT',
            entityType: 'AttendanceDay',
            entityId: openSession.attendanceDayId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              branchId: openSession.branchId,
              employeeProfileId: emp.id,
              sessionId: openSession.id,
              grossWorkingSeconds: dayCalc.grossWorkingSeconds,
              netWorkingSeconds: dayCalc.netWorkingSeconds,
              isEarlyExit: dayCalc.isEarlyExit,
            },
          },
          tx,
        );

        const responsePayload = {
          attendanceId: openSession.attendanceDayId,
          sessionId: openSession.id,
          dutyDate: formatDateOnly(openSession.attendanceDay.dutyDate),
          attendanceState: dayCalc.operationalState,
          attendanceStatus: dayCalc.attendanceStatus,
          checkInAt: openSession.checkInAt.toISOString(),
          checkOutAt: now.toISOString(),
          grossWorkingSeconds: dayCalc.grossWorkingSeconds,
          totalBreakSeconds: dayCalc.totalBreakSeconds,
          paidBreakSeconds: dayCalc.paidBreakSeconds,
          unpaidBreakSeconds: dayCalc.unpaidBreakSeconds,
          netWorkingSeconds: dayCalc.netWorkingSeconds,
          lateSeconds: dayCalc.lateSeconds,
          earlyExitSeconds: dayCalc.earlyExitSeconds,
          extraWorkingSeconds: dayCalc.extraWorkingSeconds,
          isLate: dayCalc.isLate,
          isEarlyExit: dayCalc.isEarlyExit,
          hasExcessBreak: dayCalc.hasExcessBreak,
          hasExtraWorkingTime: dayCalc.hasExtraWorkingTime,
        };

        await saveIdempotencyRecord(
          {
            organizationId: auth.organizationId,
            actorUserId: auth.userId,
            endpoint: 'POST /me/attendance/check-out',
            idempotencyKey,
            payloadHash,
            responseStatus: 200,
            responseBody: responsePayload,
          },
          tx,
        );

        return responsePayload;
      });
    } catch (err) {
      if (uploadedStorageKeys.length > 0) {
        await storageService.deleteManyBestEffort(uploadedStorageKeys, 'check-out-rollback');
      }
      throw err;
    }

    return { statusCode: 200, body: resultData, replayed: false };
  }

  public async getMyLiveAttendance(auth: AdminAuthorizationContext) {
    const emp = await this.requireEligibleEmployee(auth);
    const now = getTrustedServerNow();

    const openSession = await prisma.attendanceSession.findFirst({
      where: { employeeProfileId: emp.id, status: 'OPEN' },
      include: {
        breaks: { orderBy: { startedAt: 'asc' } },
        attendanceDay: true,
        branch: { select: { branchName: true } },
        rosterEntry: { include: { shift: { select: { shiftName: true } } } },
      },
    });

    if (openSession) {
      const liveCalc = calculateSessionDurations(
        {
          checkInAt: openSession.checkInAt,
          checkOutAt: null,
          breaks: openSession.breaks.map((b) => ({
            startedAt: b.startedAt,
            endedAt: b.endedAt,
            isPaid: b.isPaid,
            allowedSeconds: b.allowedSeconds,
          })),
        },
        now,
      );
      const isOnBreak = liveCalc.hasOpenBreak;
      const reqSec = openSession.attendanceDay.requiredWorkingSeconds;

      return {
        employeeCode: emp.employeeCode,
        attendanceId: openSession.attendanceDayId,
        sessionId: openSession.id,
        dutyDate: formatDateOnly(openSession.attendanceDay.dutyDate),
        branchName: openSession.branch.branchName,
        shiftName: openSession.rosterEntry?.shift?.shiftName ?? null,
        timezone: openSession.attendanceDay.timezone,
        state: isOnBreak ? 'ON_BREAK' : 'WORKING',
        checkInAt: openSession.checkInAt.toISOString(),
        checkOutAt: null,
        serverTime: now.toISOString(),
        grossWorkingSeconds: liveCalc.grossSeconds,
        totalBreakSeconds: liveCalc.totalBreakSeconds,
        paidBreakSeconds: liveCalc.paidBreakSeconds,
        unpaidBreakSeconds: liveCalc.unpaidBreakSeconds,
        netWorkingSeconds: liveCalc.netWorkingSeconds,
        requiredWorkingSeconds: reqSec,
        remainingWorkingSeconds: Math.max(0, reqSec - liveCalc.netWorkingSeconds),
        isLate: openSession.attendanceDay.isLate,
        isOnBreak,
        canCheckIn: false,
        canStartBreak: !isOnBreak,
        canEndBreak: isOnBreak,
        canCheckOut: !isOnBreak,
      };
    }

    const org = await prisma.organization.findUnique({
      where: { id: auth.organizationId },
      select: { timezone: true },
    });
    const todayIso = getDutyDateInTimezone(now, org?.timezone ?? 'Asia/Kolkata');
    const todayDay = await prisma.attendanceDay.findUnique({
      where: {
        employeeProfileId_dutyDate: {
          employeeProfileId: emp.id,
          dutyDate: parseIsoDateOnly(todayIso),
        },
      },
      include: { branch: { select: { branchName: true } } },
    });

    return {
      employeeCode: emp.employeeCode,
      attendanceId: todayDay?.id ?? null,
      sessionId: null,
      dutyDate: todayIso,
      branchName: todayDay?.branch.branchName ?? null,
      shiftName: null,
      timezone: todayDay?.timezone ?? org?.timezone ?? 'Asia/Kolkata',
      state: todayDay?.operationalState ?? 'NOT_CHECKED_IN',
      checkInAt: null,
      checkOutAt: null,
      serverTime: now.toISOString(),
      grossWorkingSeconds: todayDay?.grossWorkingSeconds ?? 0,
      totalBreakSeconds: todayDay?.totalBreakSeconds ?? 0,
      paidBreakSeconds: todayDay?.paidBreakSeconds ?? 0,
      unpaidBreakSeconds: todayDay?.unpaidBreakSeconds ?? 0,
      netWorkingSeconds: todayDay?.netWorkingSeconds ?? 0,
      requiredWorkingSeconds: todayDay?.requiredWorkingSeconds ?? 0,
      remainingWorkingSeconds: Math.max(
        0,
        (todayDay?.requiredWorkingSeconds ?? 0) - (todayDay?.netWorkingSeconds ?? 0),
      ),
      isLate: todayDay?.isLate ?? false,
      isOnBreak: false,
      canCheckIn: true,
      canStartBreak: false,
      canEndBreak: false,
      canCheckOut: false,
    };
  }

  public async getMyAttendanceToday(auth: AdminAuthorizationContext) {
    return this.getMyLiveAttendance(auth);
  }

  public async getMyAttendanceHistory(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; startDate?: string; endDate?: string },
  ) {
    const emp = await this.requireEligibleEmployee(auth);
    const where: Prisma.AttendanceDayWhereInput = {
      organizationId: auth.organizationId,
      employeeProfileId: emp.id,
      ...(query.startDate || query.endDate
        ? {
            dutyDate: {
              ...(query.startDate ? { gte: parseIsoDateOnly(query.startDate) } : {}),
              ...(query.endDate ? { lte: parseIsoDateOnly(query.endDate) } : {}),
            },
          }
        : {}),
    };
    const [total, items] = await Promise.all([
      prisma.attendanceDay.count({ where }),
      prisma.attendanceDay.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: { dutyDate: 'desc' },
        include: {
          branch: { select: { id: true, branchCode: true, branchName: true } },
          sessions: {
            orderBy: { checkInAt: 'asc' },
            select: {
              id: true,
              checkInAt: true,
              checkOutAt: true,
              status: true,
              grossSeconds: true,
              breakSeconds: true,
              netWorkingSeconds: true,
            },
          },
        },
      }),
    ]);

    return {
      items: items.map((d) => ({
        ...d,
        dutyDate: formatDateOnly(d.dutyDate),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  public async getMyAttendanceDetail(auth: AdminAuthorizationContext, attendanceId: string) {
    const emp = await this.requireEligibleEmployee(auth);
    const day = await prisma.attendanceDay.findFirst({
      where: {
        id: attendanceId,
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
      },
      include: {
        branch: { select: { id: true, branchCode: true, branchName: true } },
        sessions: {
          orderBy: { checkInAt: 'asc' },
          include: {
            breaks: { orderBy: { startedAt: 'asc' } },
          },
        },
      },
    });
    if (!day) {
      throw ApiError.notFound('Attendance record not found', 'ATTENDANCE_NOT_FOUND');
    }
    return { ...day, dutyDate: formatDateOnly(day.dutyDate) };
  }

  public async getMyMonthlySummary(auth: AdminAuthorizationContext, year: number, month: number) {
    const emp = await this.requireEligibleEmployee(auth);
    const { startIso, endIso } = getMonthDateRange(year, month);
    const days = await prisma.attendanceDay.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        dutyDate: { gte: parseIsoDateOnly(startIso), lte: parseIsoDateOnly(endIso) },
      },
      orderBy: { dutyDate: 'asc' },
    });

    const summary = {
      year,
      month,
      startDate: startIso,
      endDate: endIso,
      presentDays: days.filter((d) => d.attendanceStatus === 'PRESENT').length,
      halfDays: days.filter((d) => d.attendanceStatus === 'HALF_DAY').length,
      absentDays: days.filter((d) => d.attendanceStatus === 'ABSENT').length,
      weeklyOffDays: days.filter((d) => d.attendanceStatus === 'WEEKLY_OFF').length,
      incompleteDays: days.filter((d) => d.attendanceStatus === 'INCOMPLETE').length,
      pendingDays: days.filter((d) => d.attendanceStatus === 'PENDING').length,
      lateDays: days.filter((d) => d.isLate).length,
      earlyExitDays: days.filter((d) => d.isEarlyExit).length,
      totalGrossWorkingSeconds: days.reduce((s, d) => s + d.grossWorkingSeconds, 0),
      totalNetWorkingSeconds: days.reduce((s, d) => s + d.netWorkingSeconds, 0),
      totalPaidBreakSeconds: days.reduce((s, d) => s + d.paidBreakSeconds, 0),
      totalUnpaidBreakSeconds: days.reduce((s, d) => s + d.unpaidBreakSeconds, 0),
      totalExtraWorkingSeconds: days.reduce((s, d) => s + d.extraWorkingSeconds, 0),
      days: days.map((d) => ({
        attendanceId: d.id,
        dutyDate: formatDateOnly(d.dutyDate),
        attendanceStatus: d.attendanceStatus,
        operationalState: d.operationalState,
        netWorkingSeconds: d.netWorkingSeconds,
        isLate: d.isLate,
        isEarlyExit: d.isEarlyExit,
      })),
    };
    return summary;
  }

  // ============================================================================
  // HR Scope Resolution (including Department Head delegated team restriction)
  // ============================================================================

  private async resolveMonitoringScope(
    auth: AdminAuthorizationContext,
    requestedBranchId?: string,
  ): Promise<{
    isSuperAdmin: boolean;
    branchIds: string[];
    restrictedToEmployeeIds: string[] | null;
  }> {
    const mgmt = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_ATTENDANCE_MANAGEMENT',
      'READ',
    );
    const mon = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_ATTENDANCE_MONITORING',
      'READ',
    );

    if (mgmt.isSuperAdmin || mon.isSuperAdmin) {
      return {
        isSuperAdmin: true,
        branchIds: requestedBranchId ? [requestedBranchId] : mgmt.branchIds,
        restrictedToEmployeeIds: null,
      };
    }

    const fullAccessBranches = new Set(mgmt.branchIds);
    const monitoringBranches = new Set([...mgmt.branchIds, ...mon.branchIds]);

    if (monitoringBranches.size === 0) {
      throw ApiError.forbidden(
        'You do not have HR_ATTENDANCE_MONITORING or HR_ATTENDANCE_MANAGEMENT READ permission',
        'FORBIDDEN',
      );
    }

    if (requestedBranchId && !monitoringBranches.has(requestedBranchId)) {
      throw ApiError.forbidden('You do not have access to this branch attendance', 'FORBIDDEN');
    }

    const targetBranches = requestedBranchId
      ? [requestedBranchId]
      : Array.from(monitoringBranches);

    // If caller lacks HR_ATTENDANCE_MANAGEMENT on all target branches, restrict to Department Head team!
    const hasFullMgmt = targetBranches.every((b) => fullAccessBranches.has(b));
    if (!hasFullMgmt) {
      const emp = await prisma.employeeProfile.findUnique({
        where: { userId: auth.userId },
        select: { id: true },
      });
      if (emp) {
        const headed = await prisma.departmentHeadAssignment.findMany({
          where: {
            employeeProfileId: emp.id,
            organizationId: auth.organizationId,
            effectiveTo: null,
          },
          include: { departmentBranch: { select: { branchId: true, departmentId: true } } },
        });
        if (headed.length > 0) {
          const teamMembers = await prisma.employeeDepartmentAssignment.findMany({
            where: {
              organizationId: auth.organizationId,
              effectiveTo: null,
              OR: headed.map((h) => ({
                branchId: h.departmentBranch.branchId,
                departmentId: h.departmentBranch.departmentId,
              })),
            },
            select: { employeeProfileId: true },
          });
          return {
            isSuperAdmin: false,
            branchIds: targetBranches,
            restrictedToEmployeeIds: Array.from(
              new Set(teamMembers.map((t) => t.employeeProfileId)),
            ),
          };
        }
      }
    }

    return {
      isSuperAdmin: false,
      branchIds: targetBranches,
      restrictedToEmployeeIds: null,
    };
  }

  public async listAttendance(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      branchId?: string;
      departmentId?: string;
      designationId?: string;
      employeeId?: string;
      shiftId?: string;
      date?: string;
      startDate?: string;
      endDate?: string;
      status?: 'PENDING' | 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'WEEKLY_OFF' | 'INCOMPLETE';
      operationalState?:
        | 'NOT_CHECKED_IN'
        | 'WORKING'
        | 'ON_BREAK'
        | 'CHECKED_OUT'
        | 'MISSED_CHECKOUT'
        | 'PENDING_REVIEW'
        | 'FINALIZED';
      extraFilter?: 'LIVE' | 'ABSENT' | 'LATE' | 'EARLY_EXIT' | 'MISSED_PUNCH';
    },
  ) {
    const scope = await this.resolveMonitoringScope(auth, query.branchId);

    const where: Prisma.AttendanceDayWhereInput = {
      organizationId: auth.organizationId,
      branchId: { in: scope.branchIds },
      ...(scope.restrictedToEmployeeIds
        ? {
            employeeProfileId: query.employeeId
              ? scope.restrictedToEmployeeIds.includes(query.employeeId)
                ? query.employeeId
                : { in: [] }
              : { in: scope.restrictedToEmployeeIds },
          }
        : query.employeeId
          ? { employeeProfileId: query.employeeId }
          : {}),
      ...(query.date ? { dutyDate: parseIsoDateOnly(query.date) } : {}),
      ...(!query.date && (query.startDate || query.endDate)
        ? {
            dutyDate: {
              ...(query.startDate ? { gte: parseIsoDateOnly(query.startDate) } : {}),
              ...(query.endDate ? { lte: parseIsoDateOnly(query.endDate) } : {}),
            },
          }
        : {}),
      ...(query.status ? { attendanceStatus: query.status } : {}),
      ...(query.operationalState ? { operationalState: query.operationalState } : {}),
      ...(query.extraFilter === 'LIVE'
        ? { operationalState: { in: ['WORKING', 'ON_BREAK'] } }
        : query.extraFilter === 'ABSENT'
          ? { attendanceStatus: 'ABSENT' }
          : query.extraFilter === 'LATE'
            ? { isLate: true }
            : query.extraFilter === 'EARLY_EXIT'
              ? { isEarlyExit: true }
              : query.extraFilter === 'MISSED_PUNCH'
                ? { hasMissedPunch: true }
                : {}),
    };

    const [total, items] = await Promise.all([
      prisma.attendanceDay.count({ where }),
      prisma.attendanceDay.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [{ dutyDate: 'desc' }, { updatedAt: 'desc' }],
        include: {
          employeeProfile: {
            select: {
              id: true,
              employeeCode: true,
              designation: true,
              user: { select: { fullName: true } },
            },
          },
          branch: { select: { id: true, branchCode: true, branchName: true } },
          sessions: {
            orderBy: { checkInAt: 'asc' },
            select: {
              id: true,
              checkInAt: true,
              checkOutAt: true,
              status: true,
              grossSeconds: true,
              breakSeconds: true,
              netWorkingSeconds: true,
            },
          },
        },
      }),
    ]);

    return {
      items: items.map((d) => ({
        id: d.id,
        dutyDate: formatDateOnly(d.dutyDate),
        timezone: d.timezone,
        employee: {
          id: d.employeeProfile.id,
          employeeCode: d.employeeProfile.employeeCode,
          fullName: d.employeeProfile.user.fullName,
          designation: d.employeeProfile.designation,
        },
        branch: d.branch,
        scheduledSeconds: d.scheduledSeconds,
        requiredWorkingSeconds: d.requiredWorkingSeconds,
        grossWorkingSeconds: d.grossWorkingSeconds,
        paidBreakSeconds: d.paidBreakSeconds,
        unpaidBreakSeconds: d.unpaidBreakSeconds,
        netWorkingSeconds: d.netWorkingSeconds,
        lateSeconds: d.lateSeconds,
        earlyExitSeconds: d.earlyExitSeconds,
        extraWorkingSeconds: d.extraWorkingSeconds,
        excessBreakSeconds: d.excessBreakSeconds,
        operationalState: d.operationalState,
        attendanceStatus: d.attendanceStatus,
        isLate: d.isLate,
        isEarlyExit: d.isEarlyExit,
        hasMissedPunch: d.hasMissedPunch,
        hasOpenSession: d.hasOpenSession,
        hasExcessBreak: d.hasExcessBreak,
        hasExtraWorkingTime: d.hasExtraWorkingTime,
        requiresReview: d.requiresReview,
        finalizedAt: d.finalizedAt ? d.finalizedAt.toISOString() : null,
        sessions: d.sessions,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  public async getDashboard(
    auth: AdminAuthorizationContext,
    query: {
      branchId?: string;
      departmentId?: string;
      designationId?: string;
      employeeId?: string;
      shiftId?: string;
      date?: string;
      startDate?: string;
      endDate?: string;
    },
  ) {
    const scope = await this.resolveMonitoringScope(auth, query.branchId);
    const org = await prisma.organization.findUnique({
      where: { id: auth.organizationId },
      select: { timezone: true },
    });
    const now = getTrustedServerNow();
    const todayIso = getDutyDateInTimezone(now, org?.timezone ?? 'Asia/Kolkata');
    const startIso = query.startDate ?? query.date ?? todayIso;
    const endIso = query.endDate ?? query.date ?? todayIso;

    const dateFilter = {
      gte: parseIsoDateOnly(startIso),
      lte: parseIsoDateOnly(endIso),
    };

    const empRestriction = scope.restrictedToEmployeeIds
      ? { in: scope.restrictedToEmployeeIds }
      : query.employeeId
        ? query.employeeId
        : undefined;

    const [rosterEntries, days] = await Promise.all([
      prisma.dutyRosterEntry.findMany({
        where: {
          organizationId: auth.organizationId,
          branchId: { in: scope.branchIds },
          isPublishedActive: true,
          dutyDate: dateFilter,
          ...(empRestriction ? { employeeProfileId: empRestriction } : {}),
          ...(query.departmentId ? { departmentId: query.departmentId } : {}),
          ...(query.shiftId ? { shiftId: query.shiftId } : {}),
        },
        select: {
          id: true,
          employeeProfileId: true,
          dutyType: true,
          dutyDate: true,
          scheduledStartAt: true,
        },
      }),
      prisma.attendanceDay.findMany({
        where: {
          organizationId: auth.organizationId,
          branchId: { in: scope.branchIds },
          dutyDate: dateFilter,
          ...(empRestriction ? { employeeProfileId: empRestriction } : {}),
        },
      }),
    ]);

    const scheduledEmps = new Set(
      rosterEntries.filter((e) => e.dutyType !== 'WEEKLY_OFF').map((e) => e.employeeProfileId),
    );
    const weeklyOffEmps = new Set(
      rosterEntries.filter((e) => e.dutyType === 'WEEKLY_OFF').map((e) => e.employeeProfileId),
    );

    const byEmp = (fn: (d: (typeof days)[number]) => boolean) =>
      new Set(days.filter(fn).map((d) => d.employeeProfileId)).size;

    const presentDays = days.filter(
      (d) => d.attendanceStatus === 'PRESENT' || d.attendanceStatus === 'HALF_DAY',
    );
    const avgNetSeconds =
      presentDays.length > 0
        ? Math.floor(
            presentDays.reduce((s, d) => s + d.netWorkingSeconds, 0) / presentDays.length,
          )
        : 0;
    const totalExtraSeconds = days.reduce((s, d) => s + d.extraWorkingSeconds, 0);

    const checkedInEmps = new Set(days.map((d) => d.employeeProfileId));
    let notYetCheckedIn = 0;
    for (const empId of scheduledEmps) {
      if (!checkedInEmps.has(empId)) notYetCheckedIn += 1;
    }

    return {
      dateRange: { startDate: startIso, endDate: endIso },
      totalScheduledDuties: rosterEntries.filter((e) => e.dutyType !== 'WEEKLY_OFF').length,
      totalScheduledEmployees: scheduledEmps.size,
      totalPresentEmployees: byEmp((d) => d.attendanceStatus === 'PRESENT'),
      currentlyWorking: byEmp((d) => d.operationalState === 'WORKING'),
      currentlyOnBreak: byEmp((d) => d.operationalState === 'ON_BREAK'),
      checkedOutEmployees: byEmp(
        (d) => d.operationalState === 'CHECKED_OUT' || d.operationalState === 'FINALIZED',
      ),
      notYetCheckedIn,
      confirmedAbsentEmployees: byEmp((d) => d.attendanceStatus === 'ABSENT'),
      lateArrivals: byEmp((d) => d.isLate),
      earlyDepartures: byEmp((d) => d.isEarlyExit),
      halfDayEmployees: byEmp((d) => d.attendanceStatus === 'HALF_DAY'),
      missedCheckout: byEmp((d) => d.hasMissedPunch),
      excessBreakEmployees: byEmp((d) => d.hasExcessBreak),
      pendingReviewEmployees: byEmp((d) => d.requiresReview),
      weeklyOffEmployees: Math.max(
        weeklyOffEmps.size,
        byEmp((d) => d.attendanceStatus === 'WEEKLY_OFF'),
      ),
      averageCreditedSeconds: avgNetSeconds,
      averageCreditedHours: formatSecondsToHHMM(avgNetSeconds),
      totalObservedExtraWorkingSeconds: totalExtraSeconds,
      totalObservedExtraWorkingHours: formatSecondsToHHMM(totalExtraSeconds),
    };
  }

  public async getAttendanceDetailForHr(auth: AdminAuthorizationContext, attendanceId: string) {
    const day = await prisma.attendanceDay.findFirst({
      where: { id: attendanceId, organizationId: auth.organizationId },
      include: {
        employeeProfile: {
          select: { id: true, employeeCode: true, designation: true, user: { select: { fullName: true } } },
        },
        branch: { select: { id: true, branchCode: true, branchName: true } },
        sessions: {
          orderBy: { checkInAt: 'asc' },
          include: { breaks: { orderBy: { startedAt: 'asc' } } },
        },
        policySnapshot: true,
      },
    });
    if (!day) throw ApiError.notFound('Attendance record not found', 'ATTENDANCE_NOT_FOUND');

    const scope = await this.resolveMonitoringScope(auth, day.branchId);
    if (
      scope.restrictedToEmployeeIds &&
      !scope.restrictedToEmployeeIds.includes(day.employeeProfileId)
    ) {
      throw ApiError.forbidden('You do not have access to this employee attendance', 'FORBIDDEN');
    }

    return { ...day, dutyDate: formatDateOnly(day.dutyDate) };
  }

  public async getAttendancePunches(auth: AdminAuthorizationContext, attendanceId: string) {
    const detail = await this.getAttendanceDetailForHr(auth, attendanceId);
    const punches = await prisma.attendancePunch.findMany({
      where: {
        attendanceSession: { attendanceDayId: detail.id },
      },
      orderBy: { occurredAt: 'asc' },
      select: {
        id: true,
        attendanceSessionId: true,
        punchType: true,
        occurredAt: true,
        recordedAt: true,
        source: true,
        recordedBy: true,
        createdAt: true,
      },
    });
    return { attendanceId, punches };
  }

  public async getAttendanceEvidence(
    auth: AdminAuthorizationContext,
    attendanceId: string,
    meta: RequestAuditMeta,
  ) {
    const day = await prisma.attendanceDay.findFirst({
      where: { id: attendanceId, organizationId: auth.organizationId },
      select: { id: true, branchId: true, employeeProfileId: true },
    });
    if (!day) throw ApiError.notFound('Attendance record not found', 'ATTENDANCE_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ATTENDANCE_EVIDENCE',
      'READ',
      day.branchId,
    );

    const evidenceRows = await prisma.attendanceEvidence.findMany({
      where: { punch: { attendanceSession: { attendanceDayId: day.id } } },
      include: {
        punch: { select: { id: true, punchType: true, occurredAt: true } },
        matchedLocation: { select: { id: true, locationName: true, allowedRadiusMeters: true } },
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ATTENDANCE_EVIDENCE_VIEWED',
      entityType: 'AttendanceDay',
      entityId: day.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { branchId: day.branchId, employeeProfileId: day.employeeProfileId },
    });

    return {
      attendanceId: day.id,
      evidence: evidenceRows.map((ev) => {
        let location: { latitude: number; longitude: number } | null = null;
        if (ev.encryptedLocation) {
          const decrypted = decryptIdentityDocument(Buffer.from(ev.encryptedLocation, 'base64'));
          location = JSON.parse(decrypted.toString('utf8')) as {
            latitude: number;
            longitude: number;
          };
        }
        return {
          id: ev.id,
          punchId: ev.punchId,
          punchType: ev.punch.punchType,
          occurredAt: ev.punch.occurredAt.toISOString(),
          location,
          accuracyMeters: ev.accuracyMeters ? Number(ev.accuracyMeters) : null,
          matchedLocation: ev.matchedLocation,
          distanceMeters: ev.distanceMeters ? Number(ev.distanceMeters) : null,
          geofenceStatus: ev.geofenceStatus,
          networkStatus: ev.networkStatus,
          matchedNetworkLabel: ev.matchedNetworkLabel,
          hasSelfie: Boolean(ev.encryptedSelfieKey),
          selfieDownloadUrl: ev.encryptedSelfieKey
            ? `${env.API_PREFIX}/hrms/attendance/evidence/${ev.id}/selfie`
            : null,
          retentionUntil: ev.retentionUntil ? ev.retentionUntil.toISOString() : null,
        };
      }),
    };
  }

  public async getSelfieEvidenceBuffer(
    auth: AdminAuthorizationContext,
    evidenceId: string,
    meta: RequestAuditMeta,
  ): Promise<{ buffer: Buffer; mimeType: string }> {
    const ev = await prisma.attendanceEvidence.findFirst({
      where: { id: evidenceId, organizationId: auth.organizationId },
      include: {
        punch: {
          include: {
            attendanceSession: { select: { branchId: true, attendanceDayId: true, employeeProfileId: true } },
          },
        },
      },
    });
    if (!ev || !ev.encryptedSelfieKey) {
      throw ApiError.notFound('Selfie evidence not found', 'EVIDENCE_NOT_FOUND');
    }

    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ATTENDANCE_EVIDENCE',
      'READ',
      ev.punch.attendanceSession.branchId,
    );

    const streamRes = await storageService.getObjectStream(ev.encryptedSelfieKey);
    const encryptedBytes = await readStreamToBuffer(streamRes.stream);
    const decrypted = decryptIdentityDocument(encryptedBytes);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ATTENDANCE_EVIDENCE_VIEWED',
      entityType: 'AttendanceEvidence',
      entityId: ev.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        branchId: ev.punch.attendanceSession.branchId,
        employeeProfileId: ev.punch.attendanceSession.employeeProfileId,
        type: 'SELFIE',
      },
    });

    return { buffer: decrypted, mimeType: ev.selfieMimeType ?? 'image/webp' };
  }

  public async createManualAttendance(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      branchId: string;
      dutyDate: string;
      rosterEntryId?: string;
      checkInAt: string;
      checkOutAt?: string | null;
      reason: string;
    },
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_MANUAL_ATTENDANCE',
      'WRITE',
      input.branchId,
    );

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      include: { user: { select: { id: true, isActive: true } } },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    if (emp.user.id === auth.userId && !auth.isSuperAdmin) {
      throw ApiError.forbidden(
        'Cannot create manual attendance for yourself',
        'SELF_MANUAL_ATTENDANCE_DENIED',
      );
    }

    const now = getTrustedServerNow();
    const checkIn = new Date(input.checkInAt);
    const checkOut = input.checkOutAt ? new Date(input.checkOutAt) : null;

    if (checkIn > now || (checkOut && checkOut > now)) {
      throw ApiError.validation([
        { field: 'checkInAt', message: 'Manual attendance timestamps cannot be in the future' },
      ]);
    }
    if (checkOut && checkOut <= checkIn) {
      throw ApiError.validation([
        { field: 'checkOutAt', message: 'checkOutAt must be after checkInAt' },
      ]);
    }

    // Prevent overlap with any existing session for this employee
    const overlap = await prisma.attendanceSession.findFirst({
      where: {
        employeeProfileId: emp.id,
        OR: checkOut
          ? [
              { checkInAt: { lt: checkOut }, checkOutAt: { gt: checkIn } },
              { status: 'OPEN', checkInAt: { lt: checkOut } },
            ]
          : [{ checkInAt: { lte: checkIn }, checkOutAt: { gte: checkIn } }],
      },
    });
    if (overlap) {
      throw ApiError.conflict(
        'Manual attendance overlaps an existing attendance session for this employee',
        'ATTENDANCE_OVERLAP',
      );
    }

    const dutyDateObj = parseIsoDateOnly(input.dutyDate);
    const existingDay = await prisma.attendanceDay.findUnique({
      where: {
        employeeProfileId_dutyDate: { employeeProfileId: emp.id, dutyDate: dutyDateObj },
      },
      include: { sessions: { select: { id: true } } },
    });
    if (existingDay && existingDay.sessions.length > 0 && !input.rosterEntryId) {
      throw ApiError.conflict(
        'Attendance already exists for this duty date. Modifications to recorded attendance belong to regularization.',
        'DUPLICATE_ATTENDANCE',
      );
    }

    const branchConfig = await attendanceSettingsService.getResolvedBranchConfig(
      auth.organizationId,
      input.branchId,
      input.dutyDate,
    );
    const rosterEntry = input.rosterEntryId
      ? await prisma.dutyRosterEntry.findFirst({
          where: { id: input.rosterEntryId, organizationId: auth.organizationId, employeeProfileId: emp.id },
          include: { segments: true },
        })
      : null;

    const thresholds = this.extractThresholdsFromEntry(rosterEntry, branchConfig);
    const calc = calculateDailyAttendance({
      dutyType: rosterEntry?.dutyType ?? 'REGULAR',
      scheduledSegments: rosterEntry
        ? rosterEntry.segments.map((s) => ({
            scheduledStartAt: s.scheduledStartAt,
            scheduledEndAt: s.scheduledEndAt,
          }))
        : [],
      sessions: [{ checkInAt: checkIn, checkOutAt: checkOut, breaks: [] }],
      thresholds,
      asOf: now,
      isDutyWindowEnded: Boolean(checkOut),
    });

    const created = await prisma.$transaction(async (tx) => {
      const day = await tx.attendanceDay.upsert({
        where: { employeeProfileId_dutyDate: { employeeProfileId: emp.id, dutyDate: dutyDateObj } },
        create: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          branchId: input.branchId,
          dutyDate: dutyDateObj,
          timezone: branchConfig.timezone,
          scheduledSeconds: calc.scheduledSeconds,
          requiredWorkingSeconds: calc.requiredWorkingSeconds,
          grossWorkingSeconds: calc.grossWorkingSeconds,
          netWorkingSeconds: calc.netWorkingSeconds,
          lateSeconds: calc.lateSeconds,
          earlyExitSeconds: calc.earlyExitSeconds,
          extraWorkingSeconds: calc.extraWorkingSeconds,
          operationalState: calc.operationalState,
          attendanceStatus: calc.attendanceStatus,
          isLate: calc.isLate,
          isEarlyExit: calc.isEarlyExit,
          hasOpenSession: !checkOut,
          hasExtraWorkingTime: calc.hasExtraWorkingTime,
        },
        update: {
          grossWorkingSeconds: calc.grossWorkingSeconds,
          netWorkingSeconds: calc.netWorkingSeconds,
          lateSeconds: calc.lateSeconds,
          earlyExitSeconds: calc.earlyExitSeconds,
          extraWorkingSeconds: calc.extraWorkingSeconds,
          operationalState: calc.operationalState,
          attendanceStatus: calc.attendanceStatus,
          isLate: calc.isLate,
          isEarlyExit: calc.isEarlyExit,
          hasOpenSession: !checkOut,
          hasExtraWorkingTime: calc.hasExtraWorkingTime,
        },
      });

      const session = await tx.attendanceSession.create({
        data: {
          attendanceDayId: day.id,
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          branchId: input.branchId,
          rosterEntryId: rosterEntry?.id ?? null,
          checkInAt: checkIn,
          checkOutAt: checkOut,
          status: checkOut ? 'CLOSED' : 'OPEN',
          checkInSource: 'MANUAL',
          checkOutSource: checkOut ? 'MANUAL' : null,
          grossSeconds: calc.grossWorkingSeconds,
          netWorkingSeconds: calc.netWorkingSeconds,
          manualReason: input.reason,
        },
      });

      await tx.attendancePunch.create({
        data: {
          organizationId: auth.organizationId,
          attendanceSessionId: session.id,
          employeeProfileId: emp.id,
          punchType: 'CHECK_IN',
          occurredAt: checkIn,
          recordedAt: now,
          source: 'MANUAL',
          recordedBy: auth.userId,
        },
      });

      if (checkOut) {
        await tx.attendancePunch.create({
          data: {
            organizationId: auth.organizationId,
            attendanceSessionId: session.id,
            employeeProfileId: emp.id,
            punchType: 'CHECK_OUT',
            occurredAt: checkOut,
            recordedAt: now,
            source: 'MANUAL',
            recordedBy: auth.userId,
          },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'MANUAL_ATTENDANCE_CREATED',
          entityType: 'AttendanceDay',
          entityId: day.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            branchId: input.branchId,
            employeeProfileId: emp.id,
            reason: input.reason,
          },
        },
        tx,
      );

      return { attendanceId: day.id, sessionId: session.id, dutyDate: input.dutyDate, ...calc };
    });

    return created;
  }

  public async closeIncompleteAttendance(
    auth: AdminAuthorizationContext,
    attendanceId: string,
    input: { checkOutAt: string; reason: string; closeOpenBreaks: boolean },
    meta: RequestAuditMeta,
  ) {
    const day = await prisma.attendanceDay.findFirst({
      where: { id: attendanceId, organizationId: auth.organizationId },
      include: {
        sessions: { include: { breaks: true } },
      },
    });
    if (!day) throw ApiError.notFound('Attendance record not found', 'ATTENDANCE_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ATTENDANCE_MANAGEMENT',
      'WRITE',
      day.branchId,
    );

    const openOrMissed = day.sessions.find(
      (s) => s.status === 'OPEN' || s.status === 'MISSED_CHECKOUT',
    );
    if (!openOrMissed) {
      throw ApiError.conflict('No open or missed-checkout session to close', 'NO_INCOMPLETE_SESSION');
    }

    const closeAt = new Date(input.checkOutAt);
    if (closeAt <= openOrMissed.checkInAt) {
      throw ApiError.validation([
        { field: 'checkOutAt', message: 'checkOutAt must be after checkInAt' },
      ]);
    }

    await prisma.$transaction(async (tx) => {
      if (input.closeOpenBreaks) {
        const openBreaks = openOrMissed.breaks.filter((b) => b.endedAt === null);
        for (const b of openBreaks) {
          const dur = secondsBetween(b.startedAt, closeAt);
          await tx.attendanceBreak.update({
            where: { id: b.id },
            data: { endedAt: closeAt, durationSeconds: dur, closedBy: auth.userId },
          });
        }
      }

      const breaks = await tx.attendanceBreak.findMany({
        where: { attendanceSessionId: openOrMissed.id },
      });
      const sCalc = calculateSessionDurations({
        checkInAt: openOrMissed.checkInAt,
        checkOutAt: closeAt,
        breaks: breaks.map((b) => ({
          startedAt: b.startedAt,
          endedAt: b.endedAt,
          isPaid: b.isPaid,
          allowedSeconds: b.allowedSeconds,
        })),
      });

      await tx.attendanceSession.update({
        where: { id: openOrMissed.id },
        data: {
          checkOutAt: closeAt,
          status: 'CLOSED',
          checkOutSource: 'MANUAL',
          grossSeconds: sCalc.grossSeconds,
          breakSeconds: sCalc.totalBreakSeconds,
          paidBreakSeconds: sCalc.paidBreakSeconds,
          unpaidBreakSeconds: sCalc.unpaidBreakSeconds,
          netWorkingSeconds: sCalc.netWorkingSeconds,
          manualReason: input.reason,
        },
      });

      await tx.attendancePunch.create({
        data: {
          organizationId: auth.organizationId,
          attendanceSessionId: openOrMissed.id,
          employeeProfileId: day.employeeProfileId,
          punchType: 'CHECK_OUT',
          occurredAt: closeAt,
          recordedAt: getTrustedServerNow(),
          source: 'MANUAL',
          recordedBy: auth.userId,
        },
      });

      await tx.attendanceDay.update({
        where: { id: day.id },
        data: {
          grossWorkingSeconds: sCalc.grossSeconds,
          totalBreakSeconds: sCalc.totalBreakSeconds,
          paidBreakSeconds: sCalc.paidBreakSeconds,
          unpaidBreakSeconds: sCalc.unpaidBreakSeconds,
          netWorkingSeconds: sCalc.netWorkingSeconds,
          operationalState: 'CHECKED_OUT',
          hasOpenSession: false,
          hasMissedPunch: false,
          closedIncompleteBy: auth.userId,
          closedIncompleteAt: getTrustedServerNow(),
          closedIncompleteReason: input.reason,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ATTENDANCE_INCOMPLETE_CLOSED',
          entityType: 'AttendanceDay',
          entityId: day.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { branchId: day.branchId, reason: input.reason },
        },
        tx,
      );
    });

    return this.getAttendanceDetailForHr(auth, attendanceId);
  }

  public async exportAttendance(
    auth: AdminAuthorizationContext,
    query: {
      format: 'csv' | 'xlsx';
      startDate: string;
      endDate: string;
      branchId?: string;
      departmentId?: string;
      employeeId?: string;
    },
    meta: RequestAuditMeta,
  ): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_ATTENDANCE_EXPORT',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_ATTENDANCE_EXPORT permission', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('You do not have export permission for this branch', 'FORBIDDEN');
    }

    const spanDays = diffDaysBetweenIsoDates(query.startDate, query.endDate);
    if (spanDays < 0 || spanDays > env.ATTENDANCE_EXPORT_MAX_DAYS) {
      throw ApiError.validation([
        {
          field: 'endDate',
          message: `Export date range must be between 0 and ${env.ATTENDANCE_EXPORT_MAX_DAYS} days`,
        },
      ]);
    }

    const days = await prisma.attendanceDay.findMany({
      where: {
        organizationId: auth.organizationId,
        dutyDate: { gte: parseIsoDateOnly(query.startDate), lte: parseIsoDateOnly(query.endDate) },
        ...(query.branchId
          ? { branchId: query.branchId }
          : scope.isSuperAdmin
            ? {}
            : { branchId: { in: scope.branchIds } }),
        ...(query.employeeId ? { employeeProfileId: query.employeeId } : {}),
      },
      orderBy: [{ dutyDate: 'asc' }, { employeeProfile: { employeeCode: 'asc' } }],
      include: {
        employeeProfile: {
          select: {
            employeeCode: true,
            designation: true,
            user: { select: { fullName: true } },
            departmentAssignments: {
              where: { effectiveTo: null, isPrimary: true },
              include: { department: { select: { departmentName: true } } },
              take: 1,
            },
          },
        },
        branch: { select: { branchName: true } },
        sessions: {
          orderBy: { checkInAt: 'asc' },
          include: {
            rosterEntry: {
              select: {
                scheduledStartAt: true,
                scheduledEndAt: true,
                shift: { select: { shiftName: true } },
              },
            },
          },
        },
      },
    });

    // Never include GPS coordinates, selfies, or confidential documents in exports!
    const rows: AttendanceExportRow[] = days.map((d) => {
      const first = d.sessions[0];
      const last = d.sessions[d.sessions.length - 1];
      return {
        employeeCode: d.employeeProfile.employeeCode,
        employeeName: d.employeeProfile.user.fullName,
        branchName: d.branch.branchName,
        departmentName: d.employeeProfile.departmentAssignments[0]?.department.departmentName ?? '',
        designationName: d.employeeProfile.designation,
        dutyDate: formatDateOnly(d.dutyDate),
        shiftName: first?.rosterEntry?.shift?.shiftName ?? '',
        scheduledStart: first?.rosterEntry?.scheduledStartAt?.toISOString() ?? '',
        scheduledEnd: last?.rosterEntry?.scheduledEndAt?.toISOString() ?? '',
        actualCheckIn: first?.checkInAt.toISOString() ?? '',
        actualCheckOut: last?.checkOutAt?.toISOString() ?? '',
        grossHours: formatSecondsToHHMM(d.grossWorkingSeconds),
        paidBreakMinutes: secondsToRoundedMinutes(d.paidBreakSeconds),
        unpaidBreakMinutes: secondsToRoundedMinutes(d.unpaidBreakSeconds),
        netWorkingHours: formatSecondsToHHMM(d.netWorkingSeconds),
        lateMinutes: secondsToRoundedMinutes(d.lateSeconds),
        earlyExitMinutes: secondsToRoundedMinutes(d.earlyExitSeconds),
        extraWorkingMinutes: secondsToRoundedMinutes(d.extraWorkingSeconds),
        attendanceStatus: d.attendanceStatus,
        reviewStatus: d.requiresReview ? 'REQUIRES_REVIEW' : 'CLEAR',
      };
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ATTENDANCE_EXPORTED',
      entityType: 'AttendanceExport',
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        format: query.format,
        startDate: query.startDate,
        endDate: query.endDate,
        rowCount: rows.length,
        ...(query.branchId ? { branchId: query.branchId } : {}),
      },
    });

    if (query.format === 'xlsx') {
      const buffer = await buildAttendanceXlsxBuffer(rows);
      return {
        buffer,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: `attendance_${query.startDate}_to_${query.endDate}.xlsx`,
      };
    }

    const buffer = buildAttendanceCsvBuffer(rows);
    return {
      buffer,
      contentType: 'text/csv; charset=utf-8',
      filename: `attendance_${query.startDate}_to_${query.endDate}.csv`,
    };
  }
}

export const attendanceService = new AttendanceService();
