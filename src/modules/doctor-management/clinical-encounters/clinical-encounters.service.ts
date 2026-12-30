import type {
  ClinicalAttachmentCategory,
  ClinicalVisibilityClassification,
  DiagnosisStatus,
  DiagnosisType,
  DoctorConsultationMode,
  Prisma,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { doctorEventsService } from '../doctor-events.service.js';
import {
  buildClinicalAttachmentStorageKey,
  readDecryptedPrivateFile,
  storeEncryptedPrivateFile,
  validateDoctorUploadedFile,
} from '../doctor-upload.js';
import {
  buildPagination,
  calculateBmi,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isPrismaUniqueError,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
  toDecimal,
} from '../doctor.constants.js';
import { nextEncounterNumber } from '../doctor.helpers.js';
import { doctorIntegrations } from '../integrations/doctor-integrations.registry.js';

export class ClinicalEncountersService {
  public async createEncounter(
    auth: AdminAuthorizationContext,
    input: {
      branchId: string;
      patientId: string;
      appointmentId?: string;
      consultationTypeId?: string;
      consultationMode?: DoctorConsultationMode;
      consultationDate?: string;
      chiefComplaintsText?: string;
      templateVersionId?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_CREATE', 'WRITE', input.branchId);
    const doctor = await doctorAccessService.requireActiveDoctor(auth);

    // Prevent orphan patient references when Patient Management is unavailable
    if (!doctorIntegrations.patient.isAvailable) {
      throw ApiError.serviceUnavailable(
        'Patient Management module is not yet integrated. Cannot start clinical encounter without verified patient reference.',
        'PATIENT_MODULE_UNAVAILABLE',
      );
    }
    const patient = await doctorIntegrations.patient.getPatientById(auth.organizationId, input.patientId);
    if (!patient) {
      throw ApiError.notFound('Patient not found in organization', 'PATIENT_NOT_FOUND');
    }

    const config = await doctorAccessService.requireConfiguration(auth.organizationId);
    const dateIso = input.consultationDate ?? getTodayIsoDateInTimezone(config.defaultTimezone);

    try {
      const created = await prisma.$transaction(async (tx) => {
        const encounterNumber = await nextEncounterNumber(tx, auth.organizationId, config.defaultTimezone);
        const enc = await tx.clinicalEncounter.create({
          data: {
            organizationId: auth.organizationId,
            branchId: input.branchId,
            encounterNumber,
            patientId: input.patientId,
            patientUhidSnapshot: patient.uhid,
            appointmentId: input.appointmentId ?? null,
            doctorId: doctor.doctorId,
            consultationTypeId: input.consultationTypeId ?? null,
            consultationMode: input.consultationMode ?? 'IN_CLINIC',
            consultationDate: parseIsoDateOnly(dateIso),
            chiefComplaintsText: input.chiefComplaintsText?.trim() ?? null,
            templateVersionId: input.templateVersionId ?? null,
            status: 'DRAFT',
            createdBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'CLINICAL_ENCOUNTER_CREATED',
            entityType: 'ClinicalEncounter',
            entityId: enc.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { encounterNumber, doctorId: doctor.doctorId, branchId: input.branchId },
          },
          tx,
        );

        return enc;
      });

      return this.formatEncounter(created, true);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'An active clinical encounter already exists for this appointment',
          'ENCOUNTER_DUPLICATE_APPOINTMENT',
        );
      }
      throw err;
    }
  }

  public async listEncounters(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; branchId?: string; patientId?: string; status?: string },
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_CREATE', 'READ', query.branchId);
    const selfDoc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
    if (!selfDoc) {
      throw ApiError.forbidden('Only authorized doctors may view clinical encounters', 'DOCTOR_PROFILE_REQUIRED');
    }

    const where: Prisma.ClinicalEncounterWhereInput = {
      organizationId: auth.organizationId,
      doctorId: selfDoc.doctorId,
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.status ? { status: query.status as Prisma.EnumClinicalEncounterStatusFilter } : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.clinicalEncounter.count({ where }),
      prisma.clinicalEncounter.findMany({
        where,
        orderBy: [{ consultationDate: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      encounters: rows.map((r) => this.formatEncounter(r, r.doctorId === selfDoc.doctorId)),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  public async getEncounterById(auth: AdminAuthorizationContext, encounterId: string) {
    const enc = await prisma.clinicalEncounter.findFirst({
      where: { id: encounterId, organizationId: auth.organizationId },
      include: {
        complaints: { orderBy: { displayOrder: 'asc' } },
        caseTaking: true,
        vitals: { where: { isSuperseded: false }, orderBy: { measuredAt: 'desc' } },
        examinations: { orderBy: { createdAt: 'asc' } },
        diagnoses: { orderBy: { createdAt: 'asc' } },
        attachments: {
          select: {
            id: true,
            attachmentCategory: true,
            visibilityClassification: true,
            description: true,
            originalFileName: true,
            mimeType: true,
            fileSize: true,
            uploadedAt: true,
          },
        },
        versions: { orderBy: { version: 'desc' } },
      },
    });
    if (!enc) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');

    const doctor = await doctorAccessService.requireActiveDoctor(auth);
    if (enc.doctorId !== doctor.doctorId) {
      throw ApiError.forbidden('Cannot access another doctor\'s private clinical encounter', 'DOCTOR_FORBIDDEN');
    }

    return {
      ...this.formatEncounter(enc, true),
      complaints: enc.complaints,
      caseTaking: enc.caseTaking,
      vitals: enc.vitals,
      examinations: enc.examinations,
      diagnoses: enc.diagnoses,
      attachments: enc.attachments,
      versions: enc.versions,
    };
  }

  public async updateDraft(
    auth: AdminAuthorizationContext,
    encounterId: string,
    input: {
      expectedVersion: number;
      chiefComplaintsText?: string;
      presentingHistory?: string;
      examinationFindings?: string;
      provisionalDiagnosis?: string;
      finalDiagnosis?: string;
      differentialDiagnosis?: string;
      clinicalAssessment?: string;
      treatmentPlan?: string;
      clinicalNotes?: string;
      confidentialNotes?: string;
      patientAdvice?: string;
      followUpRequired?: boolean;
      followUpDate?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_UPDATE', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);

    return prisma.$transaction(async (tx) => {
      const existing = await tx.clinicalEncounter.findFirst({
        where: { id: encounterId, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
      if (existing.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Cannot edit another doctor\'s consultation', 'DOCTOR_FORBIDDEN');
      }
      if (existing.status === 'FINALIZED' || existing.status === 'AMENDED' || existing.status === 'CANCELLED') {
        throw ApiError.conflict(
          `Signed or closed encounters cannot be overwritten directly (status: ${existing.status}). Use the amendment endpoint.`,
          'ENCOUNTER_IMMUTABLE',
        );
      }

      const res = await tx.clinicalEncounter.updateMany({
        where: { id: encounterId, version: input.expectedVersion },
        data: {
          status: 'IN_PROGRESS',
          ...(input.chiefComplaintsText !== undefined ? { chiefComplaintsText: input.chiefComplaintsText } : {}),
          ...(input.presentingHistory !== undefined ? { presentingHistory: input.presentingHistory } : {}),
          ...(input.examinationFindings !== undefined ? { examinationFindings: input.examinationFindings } : {}),
          ...(input.provisionalDiagnosis !== undefined ? { provisionalDiagnosis: input.provisionalDiagnosis } : {}),
          ...(input.finalDiagnosis !== undefined ? { finalDiagnosis: input.finalDiagnosis } : {}),
          ...(input.differentialDiagnosis !== undefined ? { differentialDiagnosis: input.differentialDiagnosis } : {}),
          ...(input.clinicalAssessment !== undefined ? { clinicalAssessment: input.clinicalAssessment } : {}),
          ...(input.treatmentPlan !== undefined ? { treatmentPlan: input.treatmentPlan } : {}),
          ...(input.clinicalNotes !== undefined ? { clinicalNotes: input.clinicalNotes } : {}),
          ...(input.confidentialNotes !== undefined ? { confidentialNotes: input.confidentialNotes } : {}),
          ...(input.patientAdvice !== undefined ? { patientAdvice: input.patientAdvice } : {}),
          ...(input.followUpRequired !== undefined ? { followUpRequired: input.followUpRequired } : {}),
          ...(input.followUpDate !== undefined
            ? { followUpDate: input.followUpDate ? parseIsoDateOnly(input.followUpDate) : null }
            : {}),
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw ApiError.conflict('Encounter was modified concurrently. Refresh and retry.', 'OPTIMISTIC_LOCK_CONFLICT');
      }

      const fresh = await tx.clinicalEncounter.findUniqueOrThrow({ where: { id: encounterId } });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'CLINICAL_ENCOUNTER_UPDATED',
          entityType: 'ClinicalEncounter',
          entityId: encounterId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { version: fresh.version },
        },
        tx,
      );
      return this.formatEncounter(fresh, true);
    });
  }

  public async finalizeEncounter(
    auth: AdminAuthorizationContext,
    encounterId: string,
    expectedVersion: number,
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_FINALIZE', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "clinical_encounters"
        WHERE "id" = ${encounterId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      const existing = await tx.clinicalEncounter.findUnique({ where: { id: encounterId } });
      if (!existing) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
      if (existing.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Only the authoring doctor may finalize this encounter', 'DOCTOR_FORBIDDEN');
      }
      if (existing.status === 'FINALIZED' || existing.status === 'AMENDED') {
        throw ApiError.conflict('Encounter is already finalized', 'ENCOUNTER_ALREADY_FINALIZED');
      }
      if (existing.version !== expectedVersion) {
        throw ApiError.conflict('Encounter version mismatch. Refresh and retry.', 'OPTIMISTIC_LOCK_CONFLICT');
      }

      const now = new Date();
      const finalized = await tx.clinicalEncounter.update({
        where: { id: encounterId },
        data: {
          status: 'FINALIZED',
          completedAt: now,
          signedAt: now,
          signedBy: auth.userId,
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });

      await tx.clinicalEncounterVersion.create({
        data: {
          encounterId,
          version: finalized.version,
          status: 'FINALIZED',
          snapshot: this.buildImmutableSnapshot(finalized) as Prisma.InputJsonValue,
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'CLINICAL_ENCOUNTER_FINALIZED',
          entityType: 'ClinicalEncounter',
          entityId: encounterId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { encounterNumber: finalized.encounterNumber, version: finalized.version },
        },
        tx,
      );

      await doctorEventsService.publish(
        {
          organizationId: auth.organizationId,
          eventType: 'DOCTOR_CONSULTATION_COMPLETED',
          entityType: 'ClinicalEncounter',
          entityId: encounterId,
          eventKey: `CONSULTATION_COMPLETED:${encounterId}`,
          payload: { encounterId, encounterNumber: finalized.encounterNumber, doctorId: doctor.doctorId },
        },
        tx,
      );

      return this.formatEncounter(finalized, true);
    });
  }

  public async amendEncounter(
    auth: AdminAuthorizationContext,
    encounterId: string,
    input: {
      expectedVersion: number;
      amendmentReason: string;
      clinicalAssessment?: string;
      treatmentPlan?: string;
      finalDiagnosis?: string;
      clinicalNotes?: string;
      patientAdvice?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_AMEND', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "clinical_encounters" WHERE "id" = ${encounterId}::uuid FOR UPDATE`;
      const existing = await tx.clinicalEncounter.findFirst({
        where: { id: encounterId, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
      if (existing.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Only the authoring doctor may amend this encounter', 'DOCTOR_FORBIDDEN');
      }
      if (existing.status !== 'FINALIZED' && existing.status !== 'AMENDED') {
        throw ApiError.conflict('Only finalized encounters can be amended', 'ENCOUNTER_NOT_FINALIZED');
      }
      if (existing.version !== input.expectedVersion) {
        throw ApiError.conflict('Encounter version mismatch. Refresh and retry.', 'OPTIMISTIC_LOCK_CONFLICT');
      }

      const amended = await tx.clinicalEncounter.update({
        where: { id: encounterId },
        data: {
          status: 'AMENDED',
          amendmentReason: input.amendmentReason.trim(),
          ...(input.clinicalAssessment !== undefined ? { clinicalAssessment: input.clinicalAssessment } : {}),
          ...(input.treatmentPlan !== undefined ? { treatmentPlan: input.treatmentPlan } : {}),
          ...(input.finalDiagnosis !== undefined ? { finalDiagnosis: input.finalDiagnosis } : {}),
          ...(input.clinicalNotes !== undefined ? { clinicalNotes: input.clinicalNotes } : {}),
          ...(input.patientAdvice !== undefined ? { patientAdvice: input.patientAdvice } : {}),
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
      });

      await tx.clinicalEncounterVersion.create({
        data: {
          encounterId,
          version: amended.version,
          status: 'AMENDED',
          snapshot: this.buildImmutableSnapshot(amended) as Prisma.InputJsonValue,
          amendmentReason: input.amendmentReason.trim(),
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'CLINICAL_ENCOUNTER_AMENDED',
          entityType: 'ClinicalEncounter',
          entityId: encounterId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { version: amended.version, reasonProvided: true },
        },
        tx,
      );

      return this.formatEncounter(amended, true);
    });
  }

  // Vitals (with BMI auto-calc + immutable correction chain)
  public async addVital(
    auth: AdminAuthorizationContext,
    encounterId: string,
    input: {
      heightCm?: number;
      weightKg?: number;
      systolicBp?: number;
      diastolicBp?: number;
      pulseRate?: number;
      respiratoryRate?: number;
      temperature?: number;
      temperatureUnit?: 'F' | 'C';
      spo2?: number;
      bloodGlucose?: number;
      bloodGlucoseUnit?: string;
      measurementSource?: string;
      remarks?: string;
      correctVitalId?: string;
      correctionReason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_UPDATE', 'WRITE');
    const enc = await prisma.clinicalEncounter.findFirst({
      where: { id: encounterId, organizationId: auth.organizationId },
    });
    if (!enc) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');

    const bmi = calculateBmi(input.heightCm, input.weightKg);

    return prisma.$transaction(async (tx) => {
      if (input.correctVitalId) {
        if (!input.correctionReason?.trim()) {
          throw ApiError.validation([{ field: 'correctionReason', message: 'Correction reason is required' }]);
        }
        await tx.clinicalVital.updateMany({
          where: { id: input.correctVitalId, encounterId },
          data: { isSuperseded: true },
        });
      }

      const vital = await tx.clinicalVital.create({
        data: {
          encounterId,
          patientId: enc.patientId,
          heightCm: input.heightCm !== undefined ? toDecimal(input.heightCm) : null,
          weightKg: input.weightKg !== undefined ? toDecimal(input.weightKg) : null,
          bmi,
          systolicBp: input.systolicBp ?? null,
          diastolicBp: input.diastolicBp ?? null,
          pulseRate: input.pulseRate ?? null,
          respiratoryRate: input.respiratoryRate ?? null,
          temperature: input.temperature !== undefined ? toDecimal(input.temperature) : null,
          temperatureUnit: input.temperatureUnit ?? 'F',
          spo2: input.spo2 !== undefined ? toDecimal(input.spo2) : null,
          bloodGlucose: input.bloodGlucose !== undefined ? toDecimal(input.bloodGlucose) : null,
          bloodGlucoseUnit: input.bloodGlucoseUnit ?? null,
          measurementSource: input.measurementSource ?? 'CLINIC',
          remarks: input.remarks ?? null,
          recordedBy: auth.userId,
          correctedFromId: input.correctVitalId ?? null,
          correctionReason: input.correctionReason?.trim() ?? null,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: input.correctVitalId ? 'CLINICAL_VITAL_CORRECTED' : 'CLINICAL_VITAL_RECORDED',
          entityType: 'ClinicalVital',
          entityId: vital.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { encounterId, isCorrection: Boolean(input.correctVitalId) },
        },
        tx,
      );
      return vital;
    });
  }

  public async addDiagnosis(
    auth: AdminAuthorizationContext,
    encounterId: string,
    input: {
      diseaseMasterId?: string;
      diagnosisName: string;
      diagnosisType?: DiagnosisType;
      diseaseCategory?: string;
      diagnosisDate?: string;
      diagnosisStatus?: DiagnosisStatus;
      codingSystem?: string;
      icdCode?: string;
      clinicalRemarks?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_UPDATE', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);
    const enc = await prisma.clinicalEncounter.findFirst({
      where: { id: encounterId, organizationId: auth.organizationId },
    });
    if (!enc) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
    if (enc.doctorId !== doctor.doctorId) {
      throw ApiError.forbidden('Only the authoring doctor may record diagnoses', 'DOCTOR_FORBIDDEN');
    }

    const diag = await prisma.clinicalDiagnosis.create({
      data: {
        encounterId,
        patientId: enc.patientId,
        diseaseMasterId: input.diseaseMasterId ?? null,
        diagnosisName: input.diagnosisName.trim(),
        diagnosisType: input.diagnosisType ?? 'PROVISIONAL',
        diseaseCategory: input.diseaseCategory?.trim() ?? null,
        diagnosisDate: parseIsoDateOnly(input.diagnosisDate ?? getTodayIsoDateInTimezone()),
        diagnosisStatus: input.diagnosisStatus ?? 'ACTIVE',
        codingSystem: input.codingSystem?.trim() ?? null,
        icdCode: input.icdCode?.trim() ?? null,
        clinicalRemarks: input.clinicalRemarks?.trim() ?? null,
        recordedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'CLINICAL_DIAGNOSIS_CREATED',
      entityType: 'ClinicalDiagnosis',
      entityId: diag.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { encounterId, diagnosisType: diag.diagnosisType },
    });
    return diag;
  }

  public async uploadAttachment(
    auth: AdminAuthorizationContext,
    encounterId: string,
    file: Express.Multer.File | undefined,
    input: {
      attachmentCategory: ClinicalAttachmentCategory;
      visibilityClassification?: ClinicalVisibilityClassification;
      description?: string;
      consentReference?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_CONSULTATION_UPDATE', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);
    const enc = await prisma.clinicalEncounter.findFirst({
      where: { id: encounterId, organizationId: auth.organizationId },
    });
    if (!enc) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
    if (enc.doctorId !== doctor.doctorId) {
      throw ApiError.forbidden('Cannot upload attachment to another doctor\'s encounter', 'DOCTOR_FORBIDDEN');
    }

    const processed = await validateDoctorUploadedFile(file);
    const storageKey = buildClinicalAttachmentStorageKey(auth.organizationId, enc.patientId, processed.extension);
    await storeEncryptedPrivateFile(storageKey, processed.buffer, processed.mimeType);

    const attachment = await prisma.clinicalAttachment.create({
      data: {
        organizationId: auth.organizationId,
        encounterId,
        patientId: enc.patientId,
        attachmentCategory: input.attachmentCategory,
        visibilityClassification: input.visibilityClassification ?? 'CLINICAL_TEAM',
        description: input.description?.trim() ?? null,
        consentReference: input.consentReference?.trim() ?? null,
        storageKey,
        originalFileName: processed.originalFileName,
        mimeType: processed.mimeType,
        fileSize: processed.size,
        isEncrypted: true,
        uploadedBy: auth.userId,
      },
      select: {
        id: true,
        encounterId: true,
        patientId: true,
        attachmentCategory: true,
        visibilityClassification: true,
        description: true,
        consentReference: true,
        originalFileName: true,
        mimeType: true,
        fileSize: true,
        uploadedAt: true,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'CLINICAL_ATTACHMENT_UPLOADED',
      entityType: 'ClinicalAttachment',
      entityId: attachment.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { encounterId, category: input.attachmentCategory },
    });

    return attachment;
  }

  public async downloadAttachment(
    auth: AdminAuthorizationContext,
    encounterId: string,
    attachmentId: string,
    meta: RequestAuditMeta,
  ) {
    const doctor = await doctorAccessService.requireActiveDoctor(auth);
    const att = await prisma.clinicalAttachment.findFirst({
      where: { id: attachmentId, encounterId, organizationId: auth.organizationId },
      include: { encounter: { select: { doctorId: true } } },
    });
    if (!att) throw ApiError.notFound('Attachment not found', 'ATTACHMENT_NOT_FOUND');
    if (att.encounter && att.encounter.doctorId !== doctor.doctorId) {
      throw ApiError.forbidden('Unauthorized clinical attachment access', 'DOCTOR_FORBIDDEN');
    }

    const buffer = await readDecryptedPrivateFile(att.storageKey);
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'CLINICAL_ATTACHMENT_DOWNLOADED',
      entityType: 'ClinicalAttachment',
      entityId: att.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return {
      buffer,
      mimeType: att.mimeType,
      fileName: sanitizeDownloadFilename(att.originalFileName, 'clinical-attachment'),
    };
  }

  private buildImmutableSnapshot(enc: {
    encounterNumber: string;
    consultationDate: Date;
    chiefComplaintsText: string | null;
    presentingHistory: string | null;
    examinationFindings: string | null;
    provisionalDiagnosis: string | null;
    finalDiagnosis: string | null;
    differentialDiagnosis: string | null;
    clinicalAssessment: string | null;
    treatmentPlan: string | null;
    clinicalNotes: string | null;
    patientAdvice: string | null;
    followUpRequired: boolean;
    followUpDate: Date | null;
    status: string;
    version: number;
  }) {
    return {
      encounterNumber: enc.encounterNumber,
      consultationDate: formatDateOnly(enc.consultationDate),
      chiefComplaintsText: enc.chiefComplaintsText,
      presentingHistory: enc.presentingHistory,
      examinationFindings: enc.examinationFindings,
      provisionalDiagnosis: enc.provisionalDiagnosis,
      finalDiagnosis: enc.finalDiagnosis,
      differentialDiagnosis: enc.differentialDiagnosis,
      clinicalAssessment: enc.clinicalAssessment,
      treatmentPlan: enc.treatmentPlan,
      clinicalNotes: enc.clinicalNotes,
      patientAdvice: enc.patientAdvice,
      followUpRequired: enc.followUpRequired,
      followUpDate: enc.followUpDate ? formatDateOnly(enc.followUpDate) : null,
      status: enc.status,
      version: enc.version,
    };
  }

  private formatEncounter<T extends { consultationDate: Date; followUpDate: Date | null; confidentialNotes: string | null }>(
    row: T,
    includeConfidential: boolean,
  ) {
    const out = {
      ...row,
      consultationDate: formatDateOnly(row.consultationDate),
      followUpDate: row.followUpDate ? formatDateOnly(row.followUpDate) : null,
    };
    if (!includeConfidential) {
      delete (out as Record<string, unknown>).confidentialNotes;
    }
    return out;
  }
}

export const clinicalEncountersService = new ClinicalEncountersService();
