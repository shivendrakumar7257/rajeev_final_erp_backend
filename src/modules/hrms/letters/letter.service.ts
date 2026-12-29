import crypto from 'node:crypto';
import type { EmployeeLetterType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { emailService } from '../../../services/email/email.service.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  formatDateOnly,
  getTodayIsoDateUtc,
  readStreamToBuffer,
} from '../hrms.constants.js';
import {
  generateLetterPdf,
  renderSafeLetterText,
  type ALLOWED_LETTER_PLACEHOLDERS,
} from './letter.pdf.js';

function formatLetterNumber(type: EmployeeLetterType, seq: number): string {
  const prefix = type === 'OFFER_LETTER' ? 'OFR' : 'APT';
  return `${prefix}-${String(seq).padStart(6, '0')}`;
}

function getLetterTypeLabel(type: EmployeeLetterType): string {
  return type === 'OFFER_LETTER' ? 'Offer Letter' : 'Appointment Letter';
}

export class LetterService {
  // ============================================================================
  // Letter Templates
  // ============================================================================

  public async createTemplate(
    auth: AdminAuthorizationContext,
    input: {
      letterType: EmployeeLetterType;
      templateName: string;
      subject: string;
      bodyContent: string;
      isActive: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_LETTER_MANAGEMENT',
        'WRITE',
      );
      if (scope.branchIds.length === 0) {
        throw ApiError.forbidden('Explicit HR_LETTER_MANAGEMENT WRITE permission required', 'FORBIDDEN');
      }
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    return prisma.$transaction(async (tx) => {
      const created = await tx.letterTemplate.create({
        data: {
          organizationId: auth.organizationId,
          ...input,
          versionNumber: 1,
          createdBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LETTER_TEMPLATE_CREATED',
          entityType: 'LetterTemplate',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { letterType: created.letterType, templateName: created.templateName },
        },
        tx,
      );
      return created;
    });
  }

  public async listTemplates(auth: AdminAuthorizationContext) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_LETTER_MANAGEMENT',
        'READ',
      );
      if (scope.branchIds.length === 0) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    }
    const templates = await prisma.letterTemplate.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: [{ createdAt: 'desc' }],
    });
    return { templates };
  }

  public async getTemplateById(auth: AdminAuthorizationContext, id: string) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_LETTER_MANAGEMENT',
        'READ',
      );
      if (scope.branchIds.length === 0) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    }
    const tpl = await prisma.letterTemplate.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!tpl) throw ApiError.notFound('Letter template not found', 'LETTER_TEMPLATE_NOT_FOUND');
    return tpl;
  }

  public async updateTemplate(
    auth: AdminAuthorizationContext,
    id: string,
    input: Record<string, unknown>,
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_LETTER_MANAGEMENT',
        'WRITE',
      );
      if (scope.branchIds.length === 0) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.letterTemplate.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!existing) throw ApiError.notFound('Letter template not found', 'LETTER_TEMPLATE_NOT_FOUND');

      const updated = await tx.letterTemplate.update({
        where: { id },
        data: {
          ...(input.templateName !== undefined ? { templateName: input.templateName as string } : {}),
          ...(input.subject !== undefined ? { subject: input.subject as string } : {}),
          ...(input.bodyContent !== undefined ? { bodyContent: input.bodyContent as string } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive as boolean } : {}),
          versionNumber: { increment: 1 },
          updatedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'LETTER_TEMPLATE_UPDATED',
          entityType: 'LetterTemplate',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { versionNumber: updated.versionNumber },
        },
        tx,
      );
      return updated;
    });
  }

  // ============================================================================
  // Placeholder Resolution, Preview & Authorized Issuance
  // ============================================================================

  private async buildLetterContext(
    organizationId: string,
    employeeId: string,
    templateId: string,
    overrides: {
      probationPeriod?: string;
      noticePeriod?: string;
      authorizedSignatory?: string;
    },
  ) {
    const [org, idSettings, template, emp] = await Promise.all([
      prisma.organization.findUniqueOrThrow({ where: { id: organizationId } }),
      prisma.employeeIdCardSettings.findUnique({ where: { organizationId } }),
      prisma.letterTemplate.findFirst({
        where: { id: templateId, organizationId, isActive: true },
      }),
      prisma.employeeProfile.findFirst({
        where: { id: employeeId, organizationId },
        include: {
          user: { select: { fullName: true, email: true } },
          reportingManager: { select: { user: { select: { fullName: true } } } },
        },
      }),
    ]);

    if (!template) {
      throw ApiError.notFound('Active letter template not found', 'LETTER_TEMPLATE_NOT_FOUND');
    }
    if (!emp) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    const primary = await hrmsAccessService.getPrimaryBranchDepartmentDesignation(
      organizationId,
      employeeId,
    );
    const issueDateIso = getTodayIsoDateUtc();
    const signatoryName = overrides.authorizedSignatory ?? 'HR Department';

    const placeholders: Record<(typeof ALLOWED_LETTER_PLACEHOLDERS)[number], string> = {
      organizationName: idSettings?.organizationDisplayName ?? org.name,
      organizationAddress: idSettings?.companyAddress ?? `${org.address}, ${org.city}, ${org.state} ${org.postalCode}`,
      employeeFullName: emp.user.fullName,
      employeeCode: emp.employeeCode,
      branchName: primary.branchName ?? org.city,
      departmentName: primary.departmentName ?? 'Not Assigned',
      designationName: primary.designationName ?? emp.designation,
      joiningDate: formatDateOnly(emp.joiningDate),
      employmentType: emp.employmentType ?? 'FULL_TIME',
      reportingManager: emp.reportingManager?.user.fullName ?? 'Not Assigned',
      probationPeriod: overrides.probationPeriod ?? 'As per HR policy',
      noticePeriod: overrides.noticePeriod ?? 'As per HR policy',
      issueDate: issueDateIso,
      authorizedSignatory: signatoryName,
    };

    const renderedSubject = renderSafeLetterText(template.subject, placeholders);
    const renderedBody = renderSafeLetterText(template.bodyContent, placeholders);

    return {
      org,
      idSettings,
      template,
      emp,
      issueDateIso,
      signatoryName,
      renderedSubject,
      renderedBody,
      placeholders,
    };
  }

  public async previewLetter(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: {
      templateId: string;
      probationPeriod?: string;
      noticePeriod?: string;
      authorizedSignatory?: string;
    },
  ) {
    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      employeeId,
      'HR_LETTER_MANAGEMENT',
      'READ',
    );
    const ctx = await this.buildLetterContext(
      auth.organizationId,
      employeeId,
      input.templateId,
      input,
    );
    return {
      letterType: ctx.template.letterType,
      templateId: ctx.template.id,
      templateVersion: ctx.template.versionNumber,
      renderedSubject: ctx.renderedSubject,
      renderedBody: ctx.renderedBody,
      issueDate: ctx.issueDateIso,
      note: 'Preview only — no legally significant letter has been issued or stored.',
    };
  }

  private async loadOptionalStorageBuffer(key: string | null | undefined): Promise<Buffer | null> {
    if (!key) return null;
    try {
      const obj = await storageService.getObjectStream(key);
      return await readStreamToBuffer(obj.stream);
    } catch {
      return null;
    }
  }

  public async issueLetter(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: {
      templateId: string;
      probationPeriod?: string;
      noticePeriod?: string;
      authorizedSignatory?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      employeeId,
      'HR_LETTER_MANAGEMENT',
      'WRITE',
    );

    const ctx = await this.buildLetterContext(
      auth.organizationId,
      employeeId,
      input.templateId,
      input,
    );

    const [logoBuffer, signatureBuffer] = await Promise.all([
      this.loadOptionalStorageBuffer(ctx.idSettings?.logoStorageKey),
      this.loadOptionalStorageBuffer(ctx.idSettings?.signatureStorageKey),
    ]);

    const letterId = crypto.randomUUID();
    let pdfStorageKey: string | null = null;

    const { letterNumber } = await prisma.$transaction(async (tx) => {
      const seqRows = await tx.$queryRaw<Array<{ last_value: number }>>`
        INSERT INTO "letter_number_counters" ("organization_id", "last_value", "updated_at")
        VALUES (${auth.organizationId}::uuid, 1, NOW())
        ON CONFLICT ("organization_id") DO UPDATE
        SET "last_value" = "letter_number_counters"."last_value" + 1,
            "updated_at" = NOW()
        RETURNING "last_value"
      `;
      const number = formatLetterNumber(ctx.template.letterType, seqRows[0]?.last_value ?? 1);

      const prevCount = await tx.employeeLetter.count({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          letterType: ctx.template.letterType,
        },
      });

      const created = await tx.employeeLetter.create({
        data: {
          id: letterId,
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          templateId: ctx.template.id,
          templateVersion: ctx.template.versionNumber,
          letterType: ctx.template.letterType,
          status: 'ISSUED',
          versionNumber: prevCount + 1,
          letterNumber: number,
          renderedSubject: ctx.renderedSubject,
          renderedBody: ctx.renderedBody,
          metadata: {
            probationPeriod: ctx.placeholders.probationPeriod,
            noticePeriod: ctx.placeholders.noticePeriod,
            authorizedSignatory: ctx.signatoryName,
          },
          issuedBy: auth.userId,
        },
      });

      return { letter: created, letterNumber: number };
    });

    try {
      const pdfBuffer = await generateLetterPdf({
        organizationName: ctx.placeholders.organizationName,
        organizationAddress: ctx.placeholders.organizationAddress,
        officialContactNumber: ctx.idSettings?.officialContactNumber ?? ctx.org.phone,
        primaryColor: ctx.idSettings?.primaryColor ?? '#0F4C81',
        letterNumber,
        letterTypeLabel: getLetterTypeLabel(ctx.template.letterType),
        issueDateIso: ctx.issueDateIso,
        recipientName: ctx.emp.user.fullName,
        employeeCode: ctx.emp.employeeCode,
        subject: ctx.renderedSubject,
        bodyText: ctx.renderedBody,
        signatoryName: ctx.signatoryName,
        logoBuffer,
        signatureBuffer,
      });

      pdfStorageKey = `employees/${employeeId}/letters/${letterId}.pdf`;
      await storageService.putObject({
        key: pdfStorageKey,
        body: pdfBuffer,
        contentType: 'application/pdf',
        cacheControl: 'private, no-store',
      });

      const saved = await prisma.employeeLetter.update({
        where: { id: letterId },
        data: { pdfStorageKey },
      });

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'EMPLOYEE_LETTER_ISSUED',
        entityType: 'EmployeeLetter',
        entityId: letterId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          employeeProfileId: employeeId,
          letterType: saved.letterType,
          letterNumber: saved.letterNumber,
        },
      });

      await emailService
        .sendLetterIssuedEmail(ctx.emp.user.email, {
          fullName: ctx.emp.user.fullName,
          employeeCode: ctx.emp.employeeCode,
          letterTypeLabel: getLetterTypeLabel(saved.letterType),
          letterNumber: saved.letterNumber,
        })
        .catch(() => undefined);

      return {
        id: saved.id,
        employeeProfileId: saved.employeeProfileId,
        letterType: saved.letterType,
        status: saved.status,
        versionNumber: saved.versionNumber,
        letterNumber: saved.letterNumber,
        renderedSubject: saved.renderedSubject,
        issuedAt: saved.issuedAt.toISOString(),
        downloadUrl: `/api/v1/hrms/letters/${saved.id}/download`,
      };
    } catch (err) {
      if (pdfStorageKey) {
        await storageService.deleteManyBestEffort([pdfStorageKey], 'letter-pdf-rollback');
      }
      await prisma.employeeLetter.deleteMany({ where: { id: letterId } });
      throw err;
    }
  }

  public async listEmployeeLetters(
    auth: AdminAuthorizationContext,
    employeeId: string,
    mode: 'HR' | 'SELF',
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_LETTER_MANAGEMENT',
        'READ',
      );
    }

    const letters = await prisma.employeeLetter.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: employeeId,
        ...(mode === 'SELF' ? { status: 'ISSUED' } : {}),
      },
      orderBy: [{ issuedAt: 'desc' }],
    });

    return {
      letters: letters.map((l) => ({
        id: l.id,
        letterType: l.letterType,
        status: l.status,
        versionNumber: l.versionNumber,
        letterNumber: l.letterNumber,
        renderedSubject: l.renderedSubject,
        issuedAt: l.issuedAt.toISOString(),
        revokedAt: l.revokedAt?.toISOString() ?? null,
        revocationReason: l.revocationReason,
        downloadUrl:
          mode === 'SELF'
            ? `/api/v1/hrms/me/letters/${l.id}/download`
            : `/api/v1/hrms/letters/${l.id}/download`,
      })),
    };
  }

  public async downloadLetter(
    auth: AdminAuthorizationContext,
    letterId: string,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const letter = await prisma.employeeLetter.findFirst({
      where: { id: letterId, organizationId: auth.organizationId },
    });
    if (!letter || !letter.pdfStorageKey) {
      throw ApiError.notFound('Letter not found', 'LETTER_NOT_FOUND');
    }

    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== letter.employeeProfileId) {
        throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
      }
      if (letter.status !== 'ISSUED') {
        throw ApiError.forbidden('Revoked letters are not available for employee download', 'LETTER_REVOKED');
      }
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        letter.employeeProfileId,
        'HR_LETTER_MANAGEMENT',
        'READ',
      );
    }

    const obj = await storageService.getObjectStream(letter.pdfStorageKey);
    const buffer = await readStreamToBuffer(obj.stream);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_LETTER_DOWNLOADED',
      entityType: 'EmployeeLetter',
      entityId: letter.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        employeeProfileId: letter.employeeProfileId,
        letterNumber: letter.letterNumber,
        mode,
      },
    });

    return { buffer, fileName: `${letter.letterNumber}.pdf` };
  }

  public async revokeLetter(
    auth: AdminAuthorizationContext,
    letterId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const letter = await prisma.employeeLetter.findFirst({
      where: { id: letterId, organizationId: auth.organizationId },
    });
    if (!letter) throw ApiError.notFound('Letter not found', 'LETTER_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      letter.employeeProfileId,
      'HR_LETTER_MANAGEMENT',
      'WRITE',
    );
    if (letter.status === 'REVOKED') {
      throw ApiError.conflict('Letter is already revoked', 'LETTER_ALREADY_REVOKED');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.employeeLetter.update({
        where: { id: letterId },
        data: {
          status: 'REVOKED',
          revokedBy: auth.userId,
          revokedAt: new Date(),
          revocationReason: reason,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_LETTER_REVOKED',
          entityType: 'EmployeeLetter',
          entityId: letterId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: letter.employeeProfileId, letterNumber: letter.letterNumber },
        },
        tx,
      );
      return {
        id: updated.id,
        status: updated.status,
        revokedAt: updated.revokedAt?.toISOString() ?? null,
        revocationReason: updated.revocationReason,
      };
    });
  }
}

export const letterService = new LetterService();
