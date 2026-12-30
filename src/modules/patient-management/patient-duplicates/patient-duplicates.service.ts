import type { PatientDuplicateMatchType, PatientGender } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import {
  formatDateOnly,
  hmacBlindIndex,
  maskEmail,
  maskPhoneNumber,
  nameSimilarityScore,
  normalizeEmail,
  normalizePersonName,
  normalizePhoneNumber,
} from '../patient.constants.js';
import { getPatientIdentifierHmacSecret } from '../patient.helpers.js';

export interface DuplicateCheckInput {
  uhid?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  fullName?: string | null;
  mobileNumber?: string | null;
  email?: string | null;
  dateOfBirth?: string | null;
  approximateAge?: number | null;
  gender?: PatientGender | null;
  identifierType?: string | null;
  identifierValue?: string | null;
  excludePatientId?: string | null;
}

export interface DuplicateCandidateMatch {
  patientId: string;
  uhid: string;
  displayName: string;
  gender: PatientGender;
  dateOfBirth: string | null;
  maskedMobile: string | null;
  maskedEmail: string | null;
  patientStatus: string;
  registrationBranchId: string;
  matchType: PatientDuplicateMatchType;
  matchScore: number;
  matchReasons: string[];
}

export class PatientDuplicatesService {
  /**
   * Detect potential duplicate patient records inside an organization WITHOUT merging or
   * leaking unmasked contact information or clinical details.
   * Shared phone numbers alone are classified as SHARED_CONTACT (never auto-merged).
   */
  public async findDuplicateCandidates(
    organizationId: string,
    input: DuplicateCheckInput,
    db: PrismaDbClient = prisma,
  ): Promise<{ classification: PatientDuplicateMatchType; candidates: DuplicateCandidateMatch[] }> {
    const normMobile = normalizePhoneNumber(input.mobileNumber);
    const normEmail = normalizeEmail(input.email);
    const rawName =
      input.fullName ??
      [input.firstName, input.middleName, input.lastName].filter(Boolean).join(' ');
    const normName = normalizePersonName(rawName);
    const cleanUhid = input.uhid?.trim().toUpperCase() || null;

    const orConditions: Array<Record<string, unknown>> = [];
    if (cleanUhid) orConditions.push({ uhid: cleanUhid });
    if (normMobile) orConditions.push({ normalizedMobileNumber: normMobile });
    if (normEmail) orConditions.push({ normalizedEmail: normEmail });
    if (normName && normName.length >= 3) {
      const firstToken = normName.split(' ')[0];
      if (firstToken && firstToken.length >= 2) {
        orConditions.push({ normalizedName: { contains: firstToken } });
      }
    }

    let idMatchedPatientIds = new Set<string>();
    if (input.identifierType && input.identifierValue) {
      const secret = getPatientIdentifierHmacSecret();
      const hmac = hmacBlindIndex(
        input.identifierValue.replace(/\s+/g, '').toUpperCase(),
        secret,
        `id:${input.identifierType}`,
      );
      const idMatches = await db.patientIdentifier.findMany({
        where: {
          organizationId,
          identifierType: input.identifierType as never,
          blindIndexHmac: hmac,
          archivedAt: null,
        },
        select: { patientId: true },
        take: 10,
      });
      idMatchedPatientIds = new Set(idMatches.map((m) => m.patientId));
      if (idMatchedPatientIds.size > 0) {
        orConditions.push({ id: { in: Array.from(idMatchedPatientIds) } });
      }
    }

    if (orConditions.length === 0) {
      return { classification: 'NO_MATCH', candidates: [] };
    }

    const candidatesRaw = await db.patient.findMany({
      where: {
        organizationId,
        patientStatus: { notIn: ['MERGED'] },
        ...(input.excludePatientId ? { id: { not: input.excludePatientId } } : {}),
        OR: orConditions,
      },
      select: {
        id: true,
        uhid: true,
        displayName: true,
        normalizedName: true,
        gender: true,
        dateOfBirth: true,
        approximateAge: true,
        normalizedMobileNumber: true,
        mobileNumber: true,
        normalizedEmail: true,
        email: true,
        patientStatus: true,
        registrationBranchId: true,
      },
      take: 50,
    });

    const matches: DuplicateCandidateMatch[] = [];

    for (const c of candidatesRaw) {
      const reasons: string[] = [];
      let score = 0;

      const isUhidMatch = Boolean(cleanUhid && c.uhid.toUpperCase() === cleanUhid);
      const isIdMatch = idMatchedPatientIds.has(c.id);
      const isMobileMatch = Boolean(normMobile && c.normalizedMobileNumber === normMobile);
      const isEmailMatch = Boolean(normEmail && c.normalizedEmail === normEmail);
      const dobIso = c.dateOfBirth ? formatDateOnly(c.dateOfBirth) : null;
      const isDobMatch = Boolean(input.dateOfBirth && dobIso && input.dateOfBirth === dobIso);
      const isGenderMatch = Boolean(input.gender && input.gender !== 'UNKNOWN' && c.gender === input.gender);
      const nameSim = normName ? nameSimilarityScore(normName, c.normalizedName) : 0;

      if (isUhidMatch) {
        reasons.push('EXACT_UHID');
        score += 100;
      }
      if (isIdMatch) {
        reasons.push('EXACT_IDENTIFIER');
        score += 100;
      }
      if (isMobileMatch) {
        reasons.push('MATCHING_MOBILE');
        score += 30;
      }
      if (isEmailMatch) {
        reasons.push('MATCHING_EMAIL');
        score += 25;
      }
      if (nameSim >= 0.92) {
        reasons.push('EXACT_OR_NEAR_EXACT_NAME');
        score += 35;
      } else if (nameSim >= 0.72) {
        reasons.push('SIMILAR_NAME');
        score += 20;
      }
      if (isDobMatch) {
        reasons.push('MATCHING_DOB');
        score += 30;
      }
      if (isGenderMatch && (nameSim >= 0.72 || isMobileMatch || isDobMatch)) {
        reasons.push('MATCHING_GENDER');
        score += 10;
      }

      if (reasons.length === 0) continue;

      let matchType: PatientDuplicateMatchType = 'NO_MATCH';
      if (isUhidMatch || isIdMatch) {
        matchType = 'EXACT_IDENTIFIER_MATCH';
      } else if (nameSim >= 0.85 && (isDobMatch || (isMobileMatch && isEmailMatch))) {
        matchType = 'HIGH_CONFIDENCE_MATCH';
      } else if (nameSim >= 0.72 && (isMobileMatch || isEmailMatch || isDobMatch)) {
        matchType = 'POSSIBLE_MATCH';
      } else if (isMobileMatch && nameSim < 0.72) {
        // Explicit family/shared mobile rule: NEVER treat shared phone with different name as duplicate!
        matchType = 'SHARED_CONTACT';
      } else if (isEmailMatch && nameSim < 0.72) {
        matchType = 'SHARED_CONTACT';
      } else if (nameSim >= 0.92 && isDobMatch) {
        matchType = 'HIGH_CONFIDENCE_MATCH';
      } else if (nameSim >= 0.92) {
        matchType = 'POSSIBLE_MATCH';
      } else {
        continue;
      }

      matches.push({
        patientId: c.id,
        uhid: c.uhid,
        displayName: c.displayName,
        gender: c.gender,
        dateOfBirth: dobIso,
        maskedMobile: maskPhoneNumber(c.mobileNumber),
        maskedEmail: maskEmail(c.email),
        patientStatus: c.patientStatus,
        registrationBranchId: c.registrationBranchId,
        matchType,
        matchScore: Math.min(100, score),
        matchReasons: reasons,
      });
    }

    matches.sort((a, b) => b.matchScore - a.matchScore);

    const priority: Record<PatientDuplicateMatchType, number> = {
      EXACT_IDENTIFIER_MATCH: 4,
      HIGH_CONFIDENCE_MATCH: 3,
      POSSIBLE_MATCH: 2,
      SHARED_CONTACT: 1,
      NO_MATCH: 0,
    };

    const top = matches.reduce<PatientDuplicateMatchType>(
      (best, m) => (priority[m.matchType] > priority[best] ? m.matchType : best),
      'NO_MATCH',
    );

    return { classification: top, candidates: matches.slice(0, 15) };
  }
}

export const patientDuplicatesService = new PatientDuplicatesService();
