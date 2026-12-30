import { prisma } from '../../../config/database.js';
import type {
  ExternalPatientSummary,
  PatientDirectoryPort,
} from '../../doctor-management/integrations/doctor-integrations.types.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import { calculatePatientAge, UUID_REGEX } from '../patient.constants.js';

/**
 * REAL Phase 17 Centralized Patient Management Adapter for Phase 16 Doctor Management.
 *
 * Replaces ONLY `doctorIntegrations.patient` (leaving appointment, lab, pharmacy, and
 * billing strictly fail-closed until their owning modules are implemented).
 */
export class PatientManagementDoctorAdapter implements PatientDirectoryPort {
  public readonly isAvailable = true;

  /**
   * Resolve canonical patient ID safely through merge aliases.
   */
  public async resolveCanonicalPatientId(
    organizationId: string,
    patientIdOrAlias: string,
  ): Promise<string | null> {
    if (!UUID_REGEX.test(organizationId) || !UUID_REGEX.test(patientIdOrAlias)) return null;
    const p = await prisma.patient.findFirst({
      where: { id: patientIdOrAlias, organizationId },
      select: { id: true, patientStatus: true, canonicalPatientId: true },
    });
    if (!p) return null;
    if (p.patientStatus === 'MERGED' && p.canonicalPatientId) {
      return p.canonicalPatientId;
    }
    return p.id;
  }

  public async getPatientById(
    organizationId: string,
    patientId: string,
  ): Promise<ExternalPatientSummary | null> {
    if (!UUID_REGEX.test(organizationId) || !UUID_REGEX.test(patientId)) return null;

    const canonicalId = await this.resolveCanonicalPatientId(organizationId, patientId);
    if (!canonicalId) return null;

    const patient = await prisma.patient.findFirst({
      where: {
        id: canonicalId,
        organizationId,
        // Archived/merged/deceased patients must not silently start new routine work
        patientStatus: { in: ['ACTIVE', 'PROVISIONAL'] },
      },
      include: {
        medicalHistory: {
          where: { currentStatus: 'ACTIVE' },
          select: { historyCategory: true, conditionName: true, description: true },
          take: 25,
        },
        allergies: {
          where: { status: 'ACTIVE', allergyState: { in: ['KNOWN_ALLERGY', 'PENDING_VERIFICATION'] } },
          select: { allergenName: true, allergenType: true, severity: true },
          take: 25,
        },
        consents: {
          where: {
            status: 'ACTIVE',
            OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }],
          },
          select: { id: true, consentType: true, grantedAt: true },
          take: 25,
        },
      },
    });
    if (!patient) return null;

    const { ageYears } = calculatePatientAge(patient);
    const generalHist = patient.medicalHistory
      .filter((h) => h.historyCategory !== 'FAMILY_MEDICAL_HISTORY' && h.historyCategory !== 'SURGICAL_HISTORY')
      .map((h) => h.conditionName)
      .join('; ');
    const familyHist = patient.medicalHistory
      .filter((h) => h.historyCategory === 'FAMILY_MEDICAL_HISTORY')
      .map((h) => h.conditionName)
      .join('; ');
    const surgicalHist = patient.medicalHistory
      .filter((h) => h.historyCategory === 'SURGICAL_HISTORY')
      .map((h) => h.conditionName)
      .join('; ');

    return {
      patientId: patient.id,
      uhid: patient.uhid,
      fullName: patient.displayName,
      ageYears,
      gender: patient.gender,
      organizationId: patient.organizationId,
      medicalHistory: generalHist || null,
      familyHistory: familyHist || null,
      surgicalHistory: surgicalHist || null,
      allergies: patient.allergies.map((a) => `${a.allergenName} (${a.allergenType}, ${a.severity})`),
      consents: patient.consents.map((c) => ({
        consentId: c.id,
        scope: c.consentType,
        grantedAt: c.grantedAt.toISOString(),
      })),
    };
  }

  public async verifyCareRelationship(
    organizationId: string,
    doctorId: string,
    patientId: string,
  ): Promise<boolean> {
    const canonicalId = await this.resolveCanonicalPatientId(organizationId, patientId);
    if (!canonicalId) return false;
    return patientAccessService.verifyDoctorCareRelationship(organizationId, doctorId, canonicalId);
  }
}

export const patientDoctorAdapter = new PatientManagementDoctorAdapter();
