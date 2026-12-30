import type {
  PatientBloodGroup,
  PatientCommunicationChannel,
  PatientGender,
  PatientMaritalStatus,
  PatientRegistrationSource,
  PatientRegistrationType,
  PatientStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { patientDuplicatesService } from '../patient-duplicates/patient-duplicates.service.js';
import { patientEventsService } from '../patient-notifications/patient-events.service.js';
import {
  calculatePatientAge,
  canonicalPairOrder,
  composePatientDisplayName,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isMinorPatient,
  isPrismaUniqueError,
  isValidPostalCode,
  maskEmail,
  maskPhoneNumber,
  normalizeEmail,
  normalizePersonName,
  normalizePhoneNumber,
  parseIsoDateOnly,
} from '../patient.constants.js';
import { allocateNextUhid } from '../patient.helpers.js';

export interface RegisterPatientInput {
  registrationBranchId: string;
  registrationSource?: PatientRegistrationSource;
  registrationType?: PatientRegistrationType;
  registrationDate?: string;
  title?: string;
  firstName: string;
  middleName?: string;
  lastName?: string;
  dateOfBirth?: string | null;
  approximateAge?: number | null;
  gender?: PatientGender;
  bloodGroup?: PatientBloodGroup;
  maritalStatus?: PatientMaritalStatus;
  occupation?: string;
  preferredLanguage?: string;
  nationality?: string;
  mobileNumber?: string | null;
  alternateMobileNumber?: string | null;
  whatsappNumber?: string | null;
  email?: string | null;
  preferredCommunicationChannel?: PatientCommunicationChannel;
  communicationPreferences?: Record<string, unknown>;
  referralSource?: string;
  referredBy?: string;
  sourceReference?: string;
  websiteIdentifier?: string;
  importReference?: string;
  externalPatientId?: string;
  idempotencyKey?: string;
  duplicateOverrideReason?: string;
  address?: {
    addressType?: 'CURRENT' | 'PERMANENT' | 'HOME' | 'OFFICE' | 'OTHER';
    addressLine1: string;
    addressLine2?: string;
    landmark?: string;
    village?: string;
    city: string;
    district?: string;
    state: string;
    country?: string;
    postalCode: string;
  };
  emergencyContact?: {
    name: string;
    relationship: string;
    mobile: string;
    alternateMobile?: string;
    email?: string;
    address?: string;
    remarks?: string;
  };
}

export function formatPatientResponse<
  T extends {
    dateOfBirth: Date | null;
    approximateAge: number | null;
    ageRecordedAt: Date | null;
    registrationDate: Date;
    mobileNumber: string | null;
    alternateMobileNumber: string | null;
    whatsappNumber: string | null;
    email: string | null;
  },
>(patient: T, options: { maskContacts?: boolean; minorAgeThreshold?: number } = {}) {
  const { ageYears, isApproximate } = calculatePatientAge(patient);
  const minor = isMinorPatient(patient, options.minorAgeThreshold);
  return {
    ...patient,
    registrationDate: formatDateOnly(patient.registrationDate),
    dateOfBirth: patient.dateOfBirth ? formatDateOnly(patient.dateOfBirth) : null,
    ageRecordedAt: patient.ageRecordedAt ? formatDateOnly(patient.ageRecordedAt) : null,
    calculatedAge: ageYears,
    isAgeApproximate: isApproximate,
    isMinor: minor,
    ...(options.maskContacts
      ? {
          mobileNumber: maskPhoneNumber(patient.mobileNumber),
          alternateMobileNumber: maskPhoneNumber(patient.alternateMobileNumber),
          whatsappNumber: maskPhoneNumber(patient.whatsappNumber),
          email: maskEmail(patient.email),
        }
      : {}),
  };
}

export class PatientRegistrationService {
  public async registerPatient(
    auth: AdminAuthorizationContext,
    input: RegisterPatientInput,
    meta: RequestAuditMeta,
    options: { skipPermissionCheck?: boolean } = {},
  ) {
    if (!options.skipPermissionCheck) {
      await patientAccessService.assertCapability(
        auth,
        'PATIENT_REGISTER',
        'WRITE',
        input.registrationBranchId,
      );
    }

    const config = await patientAccessService.requireConfiguration(auth.organizationId);

    // Validate registration branch belongs to organization and is active
    const branch = await prisma.branch.findFirst({
      where: {
        id: input.registrationBranchId,
        organizationId: auth.organizationId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true, branchCode: true, branchName: true },
    });
    if (!branch) {
      throw ApiError.notFound('Active registration branch not found in organization', 'BRANCH_NOT_FOUND');
    }

    const regSource = input.registrationSource ?? 'RECEPTION';
    const regType = input.registrationType ?? 'FULL';
    if (regType === 'EMERGENCY' || regType === 'PROVISIONAL') {
      if (!config.allowProvisionalEmergency) {
        throw ApiError.forbidden(
          'Provisional/emergency registrations are disabled by organization configuration',
          'PROVISIONAL_DISABLED',
        );
      }
    }

    if (input.address && !isValidPostalCode(input.address.postalCode, input.address.country ?? 'India')) {
      throw ApiError.validation([
        { field: 'address.postalCode', message: 'Invalid postal code for selected country' },
      ]);
    }

    // Idempotency replay protection BEFORE allocating UHID or checking duplicates
    if (input.idempotencyKey) {
      const existingByKey = await prisma.patient.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: auth.organizationId,
            idempotencyKey: input.idempotencyKey,
          },
        },
        include: { registrationBranch: { select: { id: true, branchCode: true, branchName: true } } },
      });
      if (existingByKey) {
        return {
          patient: formatPatientResponse(existingByKey, {
            minorAgeThreshold: config.minorAgeThreshold,
          }),
          idempotentReplay: true,
          duplicateWarning: null,
        };
      }
    }

    const normMobile = normalizePhoneNumber(input.mobileNumber);
    const normAltMobile = normalizePhoneNumber(input.alternateMobileNumber);
    const normWhatsapp = normalizePhoneNumber(input.whatsappNumber);
    const normEmail = normalizeEmail(input.email);
    const displayName = composePatientDisplayName({
      title: input.title,
      firstName: input.firstName,
      middleName: input.middleName,
      lastName: input.lastName,
    });
    const normName = normalizePersonName(displayName);

    // Duplicate detection (shared phone with different name returns SHARED_CONTACT and does NOT block)
    const dupCheck = await patientDuplicatesService.findDuplicateCandidates(auth.organizationId, {
      firstName: input.firstName,
      middleName: input.middleName,
      lastName: input.lastName,
      fullName: displayName,
      mobileNumber: normMobile,
      email: normEmail,
      dateOfBirth: input.dateOfBirth ?? null,
      approximateAge: input.approximateAge ?? null,
      gender: input.gender ?? 'UNKNOWN',
    });

    const isBlockingDuplicate =
      dupCheck.classification === 'HIGH_CONFIDENCE_MATCH' ||
      dupCheck.classification === 'EXACT_IDENTIFIER_MATCH';

    if (isBlockingDuplicate && config.requireDuplicateOverride && !input.duplicateOverrideReason?.trim()) {
      const topSummary = dupCheck.candidates
        .slice(0, 3)
        .map((c) => `${c.uhid} (${c.matchType})`)
        .join(', ');
      throw ApiError.conflict(
        `Potential duplicate patient detected (${dupCheck.classification}: ${topSummary}). Review candidates or provide an explicit duplicateOverrideReason.`,
        'DUPLICATE_PATIENT_WARNING',
      );
    }

    const initialStatus: PatientStatus =
      regType === 'PROVISIONAL' || regType === 'EMERGENCY' ? 'PROVISIONAL' : 'ACTIVE';
    const regDateIso = input.registrationDate ?? getTodayIsoDateInTimezone(config.defaultTimezone);
    const regDateObj = parseIsoDateOnly(regDateIso);

    // Serialize concurrent identical registrations with same normalized name+mobile/email using advisory lock
    const lockKey = `${auth.organizationId}:${normName}:${normMobile ?? normEmail ?? 'nomob'}:${input.dateOfBirth ?? 'nodob'}`;

    let createdPatient: Prisma.PatientGetPayload<{
      include: { registrationBranch: { select: { id: true; branchCode: true; branchName: true } } };
    }>;
    let idempotentReplay = false;

    try {
      const txResult = await prisma.$transaction(async (tx) => {
        if (input.idempotencyKey) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`idem:${auth.organizationId}:${input.idempotencyKey}`}))`;
          const recheck = await tx.patient.findUnique({
            where: {
              organizationId_idempotencyKey: {
                organizationId: auth.organizationId,
                idempotencyKey: input.idempotencyKey,
              },
            },
            include: { registrationBranch: { select: { id: true, branchCode: true, branchName: true } } },
          });
          if (recheck) {
            return { patient: recheck, replay: true };
          }
        }

        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

        const { uhid, patientNumber } = await allocateNextUhid(tx, auth.organizationId, {
          uhidPrefix: config.uhidPrefix,
          uhidPadding: config.uhidPadding,
          uhidUseYear: config.uhidUseYear,
          timezone: config.defaultTimezone,
        });

        const patient = await tx.patient.create({
          data: {
            organizationId: auth.organizationId,
            uhid,
            patientNumber,
            registrationBranchId: input.registrationBranchId,
            registrationSource: regSource,
            registrationType: regType,
            registrationDate: regDateObj,
            title: input.title?.trim() || null,
            firstName: input.firstName.trim(),
            middleName: input.middleName?.trim() || null,
            lastName: input.lastName?.trim() || null,
            displayName,
            normalizedName: normName,
            // Never invent a fake DOB when only approximateAge is known
            dateOfBirth: input.dateOfBirth ? parseIsoDateOnly(input.dateOfBirth) : null,
            approximateAge: input.dateOfBirth ? null : (input.approximateAge ?? null),
            ageRecordedAt: input.dateOfBirth ? null : (input.approximateAge !== null && input.approximateAge !== undefined ? regDateObj : null),
            gender: input.gender ?? 'UNKNOWN',
            bloodGroup: input.bloodGroup ?? 'UNKNOWN',
            maritalStatus: input.maritalStatus ?? 'UNKNOWN',
            occupation: input.occupation?.trim() || null,
            preferredLanguage: input.preferredLanguage?.trim() || null,
            nationality: input.nationality?.trim() || 'Indian',
            mobileNumber: input.mobileNumber?.trim() || null,
            normalizedMobileNumber: normMobile,
            alternateMobileNumber: input.alternateMobileNumber?.trim() || null,
            whatsappNumber: input.whatsappNumber?.trim() || null,
            email: input.email?.trim() || null,
            normalizedEmail: normEmail,
            preferredCommunicationChannel: input.preferredCommunicationChannel ?? 'WHATSAPP',
            communicationPreferences: (input.communicationPreferences ?? {}) as Prisma.InputJsonValue,
            referralSource: input.referralSource?.trim() || null,
            referredBy: input.referredBy?.trim() || null,
            sourceReference: input.sourceReference?.trim() || null,
            websiteIdentifier: input.websiteIdentifier?.trim() || null,
            importReference: input.importReference?.trim() || null,
            externalPatientId: input.externalPatientId?.trim() || null,
            duplicateOverrideReason: input.duplicateOverrideReason?.trim() || null,
            patientStatus: initialStatus,
            verificationStatus: 'UNVERIFIED',
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: auth.userId,
          },
          include: { registrationBranch: { select: { id: true, branchCode: true, branchName: true } } },
        });

        await tx.patientStatusHistory.create({
          data: {
            organizationId: auth.organizationId,
            patientId: patient.id,
            previousStatus: null,
            newStatus: initialStatus,
            reason: `Initial ${regType} registration via ${regSource}`,
            changedBy: auth.userId,
          },
        });

        await tx.patientBranchRelationship.create({
          data: {
            organizationId: auth.organizationId,
            patientId: patient.id,
            branchId: input.registrationBranchId,
            isRegistrationBranch: true,
            relationshipType: 'REGISTRATION',
            linkedBy: auth.userId,
          },
        });

        if (normMobile) {
          await tx.patientContact.create({
            data: {
              organizationId: auth.organizationId,
              patientId: patient.id,
              contactType: 'MOBILE',
              contactValue: input.mobileNumber!.trim(),
              normalizedValue: normMobile,
              isPrimary: true,
              isWhatsappEnabled: normWhatsapp === normMobile,
              belongsTo: regType === 'DEPENDENT' ? 'GUARDIAN' : 'SELF',
              createdBy: auth.userId,
            },
          });
        }

        if (normAltMobile) {
          await tx.patientContact.create({
            data: {
              organizationId: auth.organizationId,
              patientId: patient.id,
              contactType: 'ALTERNATE_MOBILE',
              contactValue: input.alternateMobileNumber!.trim(),
              normalizedValue: normAltMobile,
              isPrimary: true,
              createdBy: auth.userId,
            },
          });
        }

        if (normWhatsapp) {
          await tx.patientContact.create({
            data: {
              organizationId: auth.organizationId,
              patientId: patient.id,
              contactType: 'WHATSAPP',
              contactValue: input.whatsappNumber!.trim(),
              normalizedValue: normWhatsapp,
              isPrimary: true,
              isWhatsappEnabled: true,
              createdBy: auth.userId,
            },
          });
        }

        if (normEmail) {
          await tx.patientContact.create({
            data: {
              organizationId: auth.organizationId,
              patientId: patient.id,
              contactType: 'EMAIL',
              contactValue: input.email!.trim(),
              normalizedValue: normEmail,
              isPrimary: true,
              createdBy: auth.userId,
            },
          });
        }

        if (input.address) {
          await tx.patientAddress.create({
            data: {
              organizationId: auth.organizationId,
              patientId: patient.id,
              addressType: input.address.addressType ?? 'CURRENT',
              addressLine1: input.address.addressLine1.trim(),
              addressLine2: input.address.addressLine2?.trim() || null,
              landmark: input.address.landmark?.trim() || null,
              village: input.address.village?.trim() || null,
              city: input.address.city.trim(),
              district: input.address.district?.trim() || null,
              state: input.address.state.trim(),
              country: input.address.country?.trim() || 'India',
              postalCode: input.address.postalCode.trim(),
              isPrimary: true,
              isPermanent: input.address.addressType === 'PERMANENT',
              isCommunicationAddress: true,
              createdBy: auth.userId,
            },
          });
        }

        if (input.emergencyContact) {
          await tx.patientEmergencyContact.create({
            data: {
              organizationId: auth.organizationId,
              patientId: patient.id,
              name: input.emergencyContact.name.trim(),
              relationship: input.emergencyContact.relationship.trim(),
              mobile: input.emergencyContact.mobile.trim(),
              alternateMobile: input.emergencyContact.alternateMobile?.trim() || null,
              email: input.emergencyContact.email?.trim() || null,
              address: input.emergencyContact.address?.trim() || null,
              remarks: input.emergencyContact.remarks?.trim() || null,
              isPrimary: true,
              createdBy: auth.userId,
            },
          });
        }

        // Persist non-blocking/overridden duplicate candidate links for staff review
        for (const cand of dupCheck.candidates.slice(0, 5)) {
          if (cand.matchType === 'NO_MATCH' || cand.matchType === 'SHARED_CONTACT') continue;
          const [aId, bId] = canonicalPairOrder(patient.id, cand.patientId);
          await tx.patientDuplicateCandidate.upsert({
            where: {
              organizationId_patientAId_patientBId: {
                organizationId: auth.organizationId,
                patientAId: aId,
                patientBId: bId,
              },
            },
            create: {
              organizationId: auth.organizationId,
              patientAId: aId,
              patientBId: bId,
              matchType: cand.matchType,
              matchScore: cand.matchScore,
              matchReasons: cand.matchReasons as Prisma.InputJsonValue,
              reviewStatus: 'PENDING',
            },
            update: {},
          });
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PATIENT_REGISTERED',
            entityType: 'Patient',
            entityId: patient.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              uhid: patient.uhid,
              registrationBranchId: input.registrationBranchId,
              registrationSource: regSource,
              registrationType: regType,
              duplicateOverrideUsed: Boolean(input.duplicateOverrideReason),
            },
          },
          tx,
        );

        await patientEventsService.publish(
          {
            organizationId: auth.organizationId,
            eventType: 'PATIENT_REGISTERED',
            entityType: 'Patient',
            entityId: patient.id,
            eventKey: `PATIENT_REGISTERED:${patient.id}`,
            payload: {
              patientId: patient.id,
              uhid: patient.uhid,
              registrationBranchId: input.registrationBranchId,
              registrationSource: regSource,
              registrationType: regType,
            },
          },
          tx,
        );

        return { patient, replay: false };
      });

      createdPatient = txResult.patient;
      idempotentReplay = txResult.replay;
    } catch (err) {
      if (isPrismaUniqueError(err) && input.idempotencyKey) {
        const existing = await prisma.patient.findUnique({
          where: {
            organizationId_idempotencyKey: {
              organizationId: auth.organizationId,
              idempotencyKey: input.idempotencyKey,
            },
          },
          include: { registrationBranch: { select: { id: true, branchCode: true, branchName: true } } },
        });
        if (existing) {
          return {
            patient: formatPatientResponse(existing, { minorAgeThreshold: config.minorAgeThreshold }),
            idempotentReplay: true,
            duplicateWarning: null,
          };
        }
      }
      throw err;
    }

    return {
      patient: formatPatientResponse(createdPatient, { minorAgeThreshold: config.minorAgeThreshold }),
      idempotentReplay,
      duplicateWarning:
        dupCheck.classification !== 'NO_MATCH'
          ? { classification: dupCheck.classification, count: dupCheck.candidates.length }
          : null,
    };
  }
}

export const patientRegistrationService = new PatientRegistrationService();
