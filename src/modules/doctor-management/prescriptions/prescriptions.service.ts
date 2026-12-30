import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import { doctorEventsService } from '../doctor-events.service.js';
import { readDecryptedPrivateFile } from '../doctor-upload.js';
import {
  buildPagination,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  parseIsoDateOnly,
  toDecimal,
} from '../doctor.constants.js';
import { nextPrescriptionNumber } from '../doctor.helpers.js';
import { doctorIntegrations } from '../integrations/doctor-integrations.registry.js';
import { generatePrescriptionPdf } from './prescription.pdf.js';

export interface PrescriptionItemInput {
  medicineId?: string;
  medicineNameSnapshot: string;
  medicineCategory?: string;
  formulation?: string;
  potency?: string;
  strength?: string;
  dosage?: string;
  dosageUnit?: string;
  frequency?: string;
  route?: string;
  duration?: string;
  quantity?: number;
  timing?: string;
  foodInstructions?: string;
  administrationInstructions?: string;
  specialInstructions?: string;
  displayOrder?: number;
}

export class PrescriptionsService {
  public async createDraft(
    auth: AdminAuthorizationContext,
    input: {
      encounterId: string;
      prescriptionDate?: string;
      diagnosisReference?: string;
      generalAdvice?: string;
      dietAdvice?: string;
      lifestyleAdvice?: string;
      precautions?: string;
      followUpDate?: string;
      items: PrescriptionItemInput[];
      patientNameSnap?: string;
      patientAgeSnap?: string;
      patientGenderSnap?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PRESCRIPTION_CREATE', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);
    const config = await doctorAccessService.requireConfiguration(auth.organizationId);

    const enc = await prisma.clinicalEncounter.findFirst({
      where: { id: input.encounterId, organizationId: auth.organizationId },
    });
    if (!enc) throw ApiError.notFound('Clinical encounter not found', 'ENCOUNTER_NOT_FOUND');
    if (enc.doctorId !== doctor.doctorId) {
      throw ApiError.forbidden('Only the assigned doctor may create prescriptions for this encounter', 'DOCTOR_FORBIDDEN');
    }

    // Fetch live patient snapshot if Patient module is available
    let patientName = input.patientNameSnap ?? null;
    let patientAge = input.patientAgeSnap ?? null;
    let patientGender = input.patientGenderSnap ?? null;
    if (doctorIntegrations.patient.isAvailable) {
      const p = await doctorIntegrations.patient.getPatientById(auth.organizationId, enc.patientId);
      if (p) {
        patientName = p.fullName;
        patientAge = p.ageYears !== null && p.ageYears !== undefined ? `${p.ageYears}y` : patientAge;
        patientGender = p.gender ?? patientGender;
      }
    }

    const rxDate = parseIsoDateOnly(input.prescriptionDate ?? getTodayIsoDateInTimezone(config.defaultTimezone));

    const created = await prisma.$transaction(async (tx) => {
      const rxNumber = await nextPrescriptionNumber(tx, auth.organizationId, config.defaultTimezone);
      const verificationCode = `${rxNumber}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

      const rx = await tx.doctorPrescription.create({
        data: {
          organizationId: auth.organizationId,
          branchId: enc.branchId,
          encounterId: enc.id,
          patientId: enc.patientId,
          patientNameSnap: patientName,
          patientUhidSnap: enc.patientUhidSnapshot,
          patientAgeSnap: patientAge,
          patientGenderSnap: patientGender,
          doctorId: doctor.doctorId,
          prescriptionNumber: rxNumber,
          prescriptionDate: rxDate,
          diagnosisReference: input.diagnosisReference ?? enc.finalDiagnosis ?? enc.provisionalDiagnosis ?? null,
          generalAdvice: input.generalAdvice ?? null,
          dietAdvice: input.dietAdvice ?? null,
          lifestyleAdvice: input.lifestyleAdvice ?? null,
          precautions: input.precautions ?? null,
          followUpDate: input.followUpDate ? parseIsoDateOnly(input.followUpDate) : enc.followUpDate,
          verificationCode,
          status: 'DRAFT',
          reviewedByDoctor: false,
          createdBy: auth.userId,
          items: {
            createMany: {
              data: input.items.map((it, idx) => ({
                medicineId: it.medicineId ?? null,
                medicineNameSnapshot: it.medicineNameSnapshot.trim(),
                medicineCategory: it.medicineCategory ?? null,
                formulation: it.formulation ?? null,
                potency: it.potency ?? null,
                strength: it.strength ?? null,
                dosage: it.dosage ?? null,
                dosageUnit: it.dosageUnit ?? null,
                frequency: it.frequency ?? null,
                route: it.route ?? null,
                duration: it.duration ?? null,
                quantity: it.quantity !== undefined ? toDecimal(it.quantity) : null,
                timing: it.timing ?? null,
                foodInstructions: it.foodInstructions ?? null,
                administrationInstructions: it.administrationInstructions ?? null,
                specialInstructions: it.specialInstructions ?? null,
                displayOrder: it.displayOrder ?? idx,
              })),
            },
          },
        },
        include: { items: { orderBy: { displayOrder: 'asc' } } },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_PRESCRIPTION_CREATED',
          entityType: 'DoctorPrescription',
          entityId: rx.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { prescriptionNumber: rxNumber, encounterId: enc.id, itemCount: input.items.length },
        },
        tx,
      );

      return rx;
    });

    return this.format(created);
  }

  public async listPrescriptions(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; patientId?: string; encounterId?: string; status?: string },
  ) {
    const doctor = await doctorAccessService.requireActiveDoctor(auth);
    const where: Prisma.DoctorPrescriptionWhereInput = {
      organizationId: auth.organizationId,
      doctorId: doctor.doctorId,
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.encounterId ? { encounterId: query.encounterId } : {}),
      ...(query.status ? { status: query.status as Prisma.EnumPrescriptionStatusFilter } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.doctorPrescription.count({ where }),
      prisma.doctorPrescription.findMany({
        where,
        include: { items: { orderBy: { displayOrder: 'asc' } } },
        orderBy: [{ prescriptionDate: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { prescriptions: rows.map((r) => this.format(r)), pagination: buildPagination(query.page, query.limit, total) };
  }

  public async signPrescription(
    auth: AdminAuthorizationContext,
    prescriptionId: string,
    input: { expectedVersion: number; confirmDoctorReviewed: boolean },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PRESCRIPTION_SIGN', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);

    if (!input.confirmDoctorReviewed) {
      throw ApiError.validation([
        { field: 'confirmDoctorReviewed', message: 'Explicit doctor review confirmation is required before signing' },
      ]);
    }

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "doctor_prescriptions"
        WHERE "id" = ${prescriptionId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      const existing = await tx.doctorPrescription.findUnique({
        where: { id: prescriptionId },
        include: { items: { orderBy: { displayOrder: 'asc' } } },
      });
      if (!existing) throw ApiError.notFound('Prescription not found', 'PRESCRIPTION_NOT_FOUND');
      if (existing.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Only the authoring doctor may sign this prescription', 'DOCTOR_FORBIDDEN');
      }
      if (existing.status !== 'DRAFT') {
        throw ApiError.conflict(`Prescription cannot be signed from status ${existing.status}`, 'PRESCRIPTION_ALREADY_SIGNED');
      }
      if (existing.version !== input.expectedVersion) {
        throw ApiError.conflict('Prescription version mismatch. Refresh and retry.', 'OPTIMISTIC_LOCK_CONFLICT');
      }
      if (existing.items.length === 0) {
        throw ApiError.validation([{ field: 'items', message: 'Cannot sign an empty prescription' }]);
      }

      const signed = await tx.doctorPrescription.update({
        where: { id: prescriptionId },
        data: {
          status: 'SIGNED',
          reviewedByDoctor: true,
          signedAt: new Date(),
          signedBy: auth.userId,
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
        include: { items: { orderBy: { displayOrder: 'asc' } } },
      });

      await tx.doctorPrescriptionVersion.create({
        data: {
          prescriptionId,
          version: signed.version,
          status: 'SIGNED',
          snapshot: this.format(signed) as unknown as Prisma.InputJsonValue,
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_PRESCRIPTION_SIGNED',
          entityType: 'DoctorPrescription',
          entityId: prescriptionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { prescriptionNumber: signed.prescriptionNumber, version: signed.version },
        },
        tx,
      );

      await doctorEventsService.publish(
        {
          organizationId: auth.organizationId,
          eventType: 'DOCTOR_PRESCRIPTION_FINALIZED',
          entityType: 'DoctorPrescription',
          entityId: prescriptionId,
          eventKey: `PRESCRIPTION_SIGNED:${prescriptionId}`,
          payload: { prescriptionId, prescriptionNumber: signed.prescriptionNumber, doctorId: doctor.doctorId },
        },
        tx,
      );

      return this.format(signed);
    });
  }

  public async amendPrescription(
    auth: AdminAuthorizationContext,
    prescriptionId: string,
    input: {
      expectedVersion: number;
      amendmentReason: string;
      generalAdvice?: string;
      items?: PrescriptionItemInput[];
    },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PRESCRIPTION_SIGN', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "doctor_prescriptions" WHERE "id" = ${prescriptionId}::uuid FOR UPDATE`;
      const existing = await tx.doctorPrescription.findFirst({
        where: { id: prescriptionId, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Prescription not found', 'PRESCRIPTION_NOT_FOUND');
      if (existing.doctorId !== doctor.doctorId) {
        throw ApiError.forbidden('Only the authoring doctor may amend this prescription', 'DOCTOR_FORBIDDEN');
      }
      if (existing.status !== 'SIGNED' && existing.status !== 'AMENDED') {
        throw ApiError.conflict('Only signed prescriptions may be amended', 'PRESCRIPTION_NOT_SIGNED');
      }
      if (existing.version !== input.expectedVersion) {
        throw ApiError.conflict('Prescription version mismatch', 'OPTIMISTIC_LOCK_CONFLICT');
      }

      if (input.items) {
        await tx.doctorPrescriptionItem.deleteMany({ where: { prescriptionId } });
        await tx.doctorPrescriptionItem.createMany({
          data: input.items.map((it, idx) => ({
            prescriptionId,
            medicineId: it.medicineId ?? null,
            medicineNameSnapshot: it.medicineNameSnapshot.trim(),
            medicineCategory: it.medicineCategory ?? null,
            formulation: it.formulation ?? null,
            potency: it.potency ?? null,
            strength: it.strength ?? null,
            dosage: it.dosage ?? null,
            dosageUnit: it.dosageUnit ?? null,
            frequency: it.frequency ?? null,
            route: it.route ?? null,
            duration: it.duration ?? null,
            quantity: it.quantity !== undefined ? toDecimal(it.quantity) : null,
            timing: it.timing ?? null,
            foodInstructions: it.foodInstructions ?? null,
            administrationInstructions: it.administrationInstructions ?? null,
            specialInstructions: it.specialInstructions ?? null,
            displayOrder: it.displayOrder ?? idx,
          })),
        });
      }

      const amended = await tx.doctorPrescription.update({
        where: { id: prescriptionId },
        data: {
          status: 'AMENDED',
          amendmentReason: input.amendmentReason.trim(),
          ...(input.generalAdvice !== undefined ? { generalAdvice: input.generalAdvice } : {}),
          updatedBy: auth.userId,
          version: { increment: 1 },
        },
        include: { items: { orderBy: { displayOrder: 'asc' } } },
      });

      await tx.doctorPrescriptionVersion.create({
        data: {
          prescriptionId,
          version: amended.version,
          status: 'AMENDED',
          snapshot: this.format(amended) as unknown as Prisma.InputJsonValue,
          reason: input.amendmentReason.trim(),
          actorId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_PRESCRIPTION_AMENDED',
          entityType: 'DoctorPrescription',
          entityId: prescriptionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { version: amended.version },
        },
        tx,
      );

      return this.format(amended);
    });
  }

  public async cancelPrescription(
    auth: AdminAuthorizationContext,
    prescriptionId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_PRESCRIPTION_SIGN', 'WRITE');
    const doctor = await doctorAccessService.requireActiveDoctor(auth);
    const existing = await prisma.doctorPrescription.findFirst({
      where: { id: prescriptionId, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Prescription not found', 'PRESCRIPTION_NOT_FOUND');
    if (existing.doctorId !== doctor.doctorId) {
      throw ApiError.forbidden('Only the authoring doctor may cancel this prescription', 'DOCTOR_FORBIDDEN');
    }

    const cancelled = await prisma.doctorPrescription.update({
      where: { id: prescriptionId },
      data: {
        status: 'CANCELLED',
        cancellationReason: reason.trim(),
        updatedBy: auth.userId,
        version: { increment: 1 },
      },
      include: { items: { orderBy: { displayOrder: 'asc' } } },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_PRESCRIPTION_CANCELLED',
      entityType: 'DoctorPrescription',
      entityId: prescriptionId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return this.format(cancelled);
  }

  public async renderPdf(
    auth: AdminAuthorizationContext,
    prescriptionId: string,
    meta: RequestAuditMeta,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const rx = await prisma.doctorPrescription.findFirst({
      where: { id: prescriptionId, organizationId: auth.organizationId },
      include: {
        organization: true,
        branch: true,
        doctor: { include: { employee: { include: { user: { select: { fullName: true } } } } } },
        items: { orderBy: { displayOrder: 'asc' } },
      },
    });
    if (!rx) throw ApiError.notFound('Prescription not found', 'PRESCRIPTION_NOT_FOUND');

    const selfDoc = await doctorAccessService.resolveActiveDoctorForUser(auth.userId, auth.organizationId);
    if (!auth.isSuperAdmin && (!selfDoc || selfDoc.doctorId !== rx.doctorId)) {
      throw ApiError.forbidden('Unauthorized prescription PDF access', 'DOCTOR_FORBIDDEN');
    }

    let sigBuf: Buffer | null = null;
    let stampBuf: Buffer | null = null;
    if (rx.status !== 'DRAFT' && rx.doctor.signatureAssetId) {
      const sigDoc = await prisma.doctorProfessionalDocument.findFirst({
        where: { id: rx.doctor.signatureAssetId, organizationId: auth.organizationId },
      });
      if (sigDoc) sigBuf = await readDecryptedPrivateFile(sigDoc.storageKey).catch(() => null);
    }
    if (rx.status !== 'DRAFT' && rx.doctor.stampAssetId) {
      const stDoc = await prisma.doctorProfessionalDocument.findFirst({
        where: { id: rx.doctor.stampAssetId, organizationId: auth.organizationId },
      });
      if (stDoc) stampBuf = await readDecryptedPrivateFile(stDoc.storageKey).catch(() => null);
    }

    const buffer = await generatePrescriptionPdf({
      organizationName: rx.organization.name,
      organizationAddress: rx.organization.address,
      branchName: rx.branch.branchName,
      branchAddress: rx.branch.branchAddress,
      branchPhone: rx.branch.branchMobile,
      branchEmail: rx.branch.branchEmail,
      doctorName: rx.doctor.professionalDisplayName,
      doctorQualifications: rx.doctor.qualificationSummary,
      doctorRegistration:
        rx.doctor.registrationCouncil && rx.doctor.registrationNumber
          ? `${rx.doctor.registrationCouncil} — ${rx.doctor.registrationNumber}`
          : rx.doctor.registrationNumber,
      patientName: rx.patientNameSnap ?? 'Authorized Patient',
      patientUhid: rx.patientUhidSnap ?? 'N/A',
      patientAge: rx.patientAgeSnap,
      patientGender: rx.patientGenderSnap,
      prescriptionNumber: rx.prescriptionNumber,
      prescriptionDate: formatDateOnly(rx.prescriptionDate),
      diagnosis: rx.diagnosisReference,
      items: rx.items,
      generalAdvice: rx.generalAdvice,
      dietAdvice: rx.dietAdvice,
      lifestyleAdvice: rx.lifestyleAdvice,
      precautions: rx.precautions,
      followUpDate: rx.followUpDate ? formatDateOnly(rx.followUpDate) : null,
      status: rx.status,
      verificationCode: rx.verificationCode,
      signatureBuffer: sigBuf,
      stampBuffer: stampBuf,
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'DOCTOR_PRESCRIPTION_PDF_GENERATED',
      entityType: 'DoctorPrescription',
      entityId: prescriptionId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { buffer, fileName: `${rx.prescriptionNumber}.pdf` };
  }

  private format<T extends { prescriptionDate: Date; followUpDate: Date | null }>(rx: T) {
    return {
      ...rx,
      prescriptionDate: formatDateOnly(rx.prescriptionDate),
      followUpDate: rx.followUpDate ? formatDateOnly(rx.followUpDate) : null,
    };
  }
}

export const prescriptionsService = new PrescriptionsService();
