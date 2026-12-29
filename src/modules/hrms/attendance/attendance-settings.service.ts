import type { AttendanceNetworkMode, MissedCheckoutPolicy, UnscheduledAttendancePolicy } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getTodayIsoDateUtc } from '../hrms.constants.js';
import { policyResolverService } from '../policies/policy-resolver.service.js';

export class AttendanceSettingsService {
  /**
   * Resolves effective operational attendance config for a branch by combining
   * Phase 7 effective HR policy with Phase 9 branch_attendance_settings.
   * Documented precedence: explicit branch_attendance_settings > Phase 7 HR policy > safe disabled defaults.
   */
  public async getResolvedBranchConfig(
    organizationId: string,
    branchId: string,
    dateIso?: string,
  ) {
    const targetDate = dateIso ?? getTodayIsoDateUtc();
    const [policy, settings, locations, networks, org] = await Promise.all([
      policyResolverService.resolveEffectivePolicy(organizationId, branchId, targetDate),
      prisma.branchAttendanceSettings.findUnique({ where: { branchId } }),
      prisma.branchAttendanceLocation.findMany({
        where: { organizationId, branchId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.branchOfficeNetwork.findMany({
        where: { organizationId, branchId },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } }),
    ]);

    const ps = policy.effectiveSettings;
    const gpsRequired = settings?.gpsRequired ?? ps?.gpsAttendanceEnabled ?? false;
    const geofenceRequired = settings?.geofenceRequired ?? ps?.geofenceEnabled ?? false;
    const selfieCheckIn = settings?.selfieRequiredAtCheckIn ?? ps?.selfieAttendanceEnabled ?? false;
    const selfieCheckOut = settings?.selfieRequiredAtCheckOut ?? false;
    const officeIpRestrictionEnabled = settings?.officeIpRestrictionEnabled ?? false;

    let networkMode: AttendanceNetworkMode = settings?.networkValidationMode ?? 'NONE';
    if (!settings) {
      if (gpsRequired || geofenceRequired) networkMode = 'GPS_ONLY';
    }

    return {
      branchId,
      timezone: ps?.timezone ?? org?.timezone ?? 'Asia/Kolkata',
      attendanceEnabled: settings?.attendanceEnabled ?? true,
      networkValidationMode: networkMode,
      gpsRequired,
      geofenceRequired,
      maxLocationAccuracyMeters: settings?.maxLocationAccuracyMeters ?? 100,
      locationMaxAgeSeconds: settings?.locationMaxAgeSeconds ?? env.ATTENDANCE_LOCATION_MAX_AGE_SECONDS,
      selfieRequiredAtCheckIn: selfieCheckIn,
      selfieRequiredAtCheckOut: selfieCheckOut,
      officeIpRestrictionEnabled,
      unscheduledAttendancePolicy: settings?.unscheduledAttendancePolicy ?? 'DISALLOW',
      earlyCheckInWindowMinutes: settings?.earlyCheckInWindowMinutes ?? 60,
      maximumLateCheckInMinutes: settings?.maximumLateCheckInMinutes ?? 240,
      maxOpenDurationMinutes: settings?.maxOpenDurationMinutes ?? 960,
      missedCheckoutPolicy: settings?.missedCheckoutPolicy ?? 'MARK_MISSED_FOR_REVIEW',
      requireEndBreakBeforeCheckout: settings?.requireEndBreakBeforeCheckout ?? true,
      maxBreaksPerShift: settings?.maxBreaksPerShift ?? null,
      maxDailyBreakMinutes: settings?.maxDailyBreakMinutes ?? null,
      evidenceRetentionDays:
        settings?.evidenceRetentionDays ?? env.ATTENDANCE_EVIDENCE_RETENTION_DAYS ?? null,
      policyReference: {
        organizationPolicyVersionId: policy.organizationPolicy?.versionId ?? null,
        branchPolicyVersionId: policy.branchPolicy?.versionId ?? null,
        geofenceRadiusMetersFromPolicy: ps?.geofenceRadiusMeters ?? null,
        manualAttendanceAllowedFromPolicy: ps?.manualAttendanceAllowed ?? true,
      },
      locations: locations.map((l) => ({
        id: l.id,
        branchId: l.branchId,
        locationName: l.locationName,
        latitude: Number(l.latitude),
        longitude: Number(l.longitude),
        allowedRadiusMeters: l.allowedRadiusMeters,
        isActive: l.isActive,
        createdAt: l.createdAt.toISOString(),
      })),
      officeNetworks: networks.map((n) => ({
        id: n.id,
        label: n.label,
        cidrOrIp: n.cidrOrIp,
        isActive: n.isActive,
      })),
      notices: {
        gpsLimitation:
          'Browser GPS accuracy and coordinates cannot independently guarantee physical presence.',
        selfieLimitation:
          'Selfie upload does not perform face recognition or guarantee live camera capture.',
        privacyNotice:
          'Organizations must notify employees before collecting GPS location or selfie attendance evidence.',
      },
    };
  }

  public async getBranchSettingsForHr(auth: AdminAuthorizationContext, branchId: string) {
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_ATTENDANCE_SETTINGS', 'READ', branchId);
    return this.getResolvedBranchConfig(auth.organizationId, branchId);
  }

  public async upsertBranchSettings(
    auth: AdminAuthorizationContext,
    branchId: string,
    input: {
      attendanceEnabled?: boolean;
      networkValidationMode?: AttendanceNetworkMode;
      gpsRequired?: boolean | null;
      geofenceRequired?: boolean | null;
      maxLocationAccuracyMeters?: number;
      locationMaxAgeSeconds?: number;
      selfieRequiredAtCheckIn?: boolean | null;
      selfieRequiredAtCheckOut?: boolean | null;
      officeIpRestrictionEnabled?: boolean;
      unscheduledAttendancePolicy?: UnscheduledAttendancePolicy;
      earlyCheckInWindowMinutes?: number;
      maximumLateCheckInMinutes?: number;
      maxOpenDurationMinutes?: number;
      missedCheckoutPolicy?: MissedCheckoutPolicy;
      requireEndBreakBeforeCheckout?: boolean;
      maxBreaksPerShift?: number | null;
      maxDailyBreakMinutes?: number | null;
      evidenceRetentionDays?: number | null;
      officeNetworks?: Array<{ label: string; cidrOrIp: string; isActive: boolean }>;
    },
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(auth, 'HR_ATTENDANCE_SETTINGS', 'WRITE', branchId);

    // Require explicit retention policy in production before persisting GPS or selfie evidence
    const enablesEvidence =
      input.gpsRequired === true ||
      input.geofenceRequired === true ||
      input.selfieRequiredAtCheckIn === true ||
      input.selfieRequiredAtCheckOut === true ||
      input.networkValidationMode === 'GPS_ONLY' ||
      input.networkValidationMode === 'GPS_AND_IP' ||
      input.networkValidationMode === 'GPS_OR_IP';

    if (
      env.IS_PRODUCTION &&
      enablesEvidence &&
      !input.evidenceRetentionDays &&
      !env.ATTENDANCE_EVIDENCE_RETENTION_DAYS
    ) {
      throw ApiError.validation([
        {
          field: 'evidenceRetentionDays',
          message:
            'Explicit evidence retention policy is mandatory in production before enabling GPS or selfie attendance',
        },
      ]);
    }

    await prisma.$transaction(async (tx) => {
      const { officeNetworks, ...settingsData } = input;
      await tx.branchAttendanceSettings.upsert({
        where: { branchId },
        create: {
          organizationId: auth.organizationId,
          branchId,
          ...settingsData,
          updatedBy: auth.userId,
        },
        update: {
          ...settingsData,
          updatedBy: auth.userId,
        },
      });

      if (officeNetworks !== undefined) {
        await tx.branchOfficeNetwork.deleteMany({ where: { branchId, organizationId: auth.organizationId } });
        if (officeNetworks.length > 0) {
          await tx.branchOfficeNetwork.createMany({
            data: officeNetworks.map((n) => ({
              organizationId: auth.organizationId,
              branchId,
              label: n.label,
              cidrOrIp: n.cidrOrIp,
              isActive: n.isActive,
              createdBy: auth.userId,
            })),
          });
        }
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ATTENDANCE_SETTINGS_UPDATED',
          entityType: 'BranchAttendanceSettings',
          entityId: branchId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            branchId,
            networkValidationMode: input.networkValidationMode,
            officeIpRestrictionEnabled: input.officeIpRestrictionEnabled,
          },
        },
        tx,
      );
    });

    return this.getResolvedBranchConfig(auth.organizationId, branchId);
  }

  public async createLocation(
    auth: AdminAuthorizationContext,
    input: {
      branchId: string;
      locationName: string;
      latitude: number;
      longitude: number;
      allowedRadiusMeters: number;
    },
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ATTENDANCE_SETTINGS',
      'WRITE',
      input.branchId,
    );

    const loc = await prisma.$transaction(async (tx) => {
      const created = await tx.branchAttendanceLocation.create({
        data: {
          organizationId: auth.organizationId,
          branchId: input.branchId,
          locationName: input.locationName,
          latitude: input.latitude,
          longitude: input.longitude,
          allowedRadiusMeters: input.allowedRadiusMeters,
          isActive: true,
          createdBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ATTENDANCE_LOCATION_CREATED',
          entityType: 'BranchAttendanceLocation',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          // Never log raw coordinates in audit logs
          metadata: { branchId: input.branchId, locationName: input.locationName, allowedRadiusMeters: input.allowedRadiusMeters },
        },
        tx,
      );
      return created;
    });

    return {
      id: loc.id,
      branchId: loc.branchId,
      locationName: loc.locationName,
      latitude: Number(loc.latitude),
      longitude: Number(loc.longitude),
      allowedRadiusMeters: loc.allowedRadiusMeters,
      isActive: loc.isActive,
      createdAt: loc.createdAt.toISOString(),
    };
  }

  public async listLocations(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; isActive?: boolean },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_ATTENDANCE_SETTINGS',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_ATTENDANCE_SETTINGS READ permission', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('Branch access denied', 'FORBIDDEN');
    }
    const items = await prisma.branchAttendanceLocation.findMany({
      where: {
        organizationId: auth.organizationId,
        deletedAt: null,
        ...(query.branchId
          ? { branchId: query.branchId }
          : scope.isSuperAdmin
            ? {}
            : { branchId: { in: scope.branchIds } }),
        ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    return {
      items: items.map((l) => ({
        id: l.id,
        branchId: l.branchId,
        locationName: l.locationName,
        latitude: Number(l.latitude),
        longitude: Number(l.longitude),
        allowedRadiusMeters: l.allowedRadiusMeters,
        isActive: l.isActive,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  }

  public async updateLocation(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      locationName?: string;
      latitude?: number;
      longitude?: number;
      allowedRadiusMeters?: number;
      isActive?: boolean;
    },
  ) {
    const existing = await prisma.branchAttendanceLocation.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) throw ApiError.notFound('Attendance location not found', 'LOCATION_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ATTENDANCE_SETTINGS',
      'WRITE',
      existing.branchId,
    );
    const updated = await prisma.branchAttendanceLocation.update({
      where: { id },
      data: { ...input, updatedBy: auth.userId },
    });
    return {
      id: updated.id,
      branchId: updated.branchId,
      locationName: updated.locationName,
      latitude: Number(updated.latitude),
      longitude: Number(updated.longitude),
      allowedRadiusMeters: updated.allowedRadiusMeters,
      isActive: updated.isActive,
    };
  }

  public async deleteLocation(auth: AdminAuthorizationContext, id: string) {
    const existing = await prisma.branchAttendanceLocation.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) throw ApiError.notFound('Attendance location not found', 'LOCATION_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_ATTENDANCE_SETTINGS',
      'WRITE',
      existing.branchId,
    );
    await prisma.branchAttendanceLocation.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date(), updatedBy: auth.userId },
    });
    return { id, deleted: true };
  }
}

export const attendanceSettingsService = new AttendanceSettingsService();
