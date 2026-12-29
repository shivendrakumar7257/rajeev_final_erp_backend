import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  addMonthsToIsoDate,
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
  readStreamToBuffer,
} from '../hrms.constants.js';
import {
  generateA4PrintableIdCardsPdf,
  generateCr80IdCardPdf,
  type IdCardRenderData,
} from './id-card.pdf.js';

const BRANDING_ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function hashVerificationToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function generateVerificationToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, tokenHash: hashVerificationToken(token) };
}

function maskEmployeeCode(code: string): string {
  if (code.length <= 4) return '****';
  return `${code.slice(0, 4)}***${code.slice(-2)}`;
}

function formatCardNumber(seq: number): string {
  return `IDC-${String(seq).padStart(6, '0')}`;
}

export class IdCardService {
  // ============================================================================
  // ID Card Settings & Branding Assets
  // ============================================================================

  public async getSettings(auth: AdminAuthorizationContext) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_ID_CARD_SETTINGS',
        'READ',
      );
      if (scope.branchIds.length === 0) {
        throw ApiError.forbidden('Explicit HR_ID_CARD_SETTINGS READ permission required', 'FORBIDDEN');
      }
    }
    const settings = await prisma.employeeIdCardSettings.findUnique({
      where: { organizationId: auth.organizationId },
    });
    if (!settings) return null;
    // Never leak internal storage keys in API responses
    return {
      id: settings.id,
      organizationId: settings.organizationId,
      organizationDisplayName: settings.organizationDisplayName,
      hasLogo: Boolean(settings.logoStorageKey),
      hasSignature: Boolean(settings.signatureStorageKey),
      companyAddress: settings.companyAddress,
      officialContactNumber: settings.officialContactNumber,
      officialWebsite: settings.officialWebsite,
      primaryColor: settings.primaryColor,
      secondaryColor: settings.secondaryColor,
      validityMonths: settings.validityMonths,
      frontDisplayFields: settings.frontDisplayFields,
      backDisplayFields: settings.backDisplayFields,
      showBloodGroup: settings.showBloodGroup,
      showEmergencyContact: settings.showEmergencyContact,
      termsAndInstructions: settings.termsAndInstructions,
      autoGenerationEnabled: settings.autoGenerationEnabled,
      publicQrVerificationEnabled: settings.publicQrVerificationEnabled,
      publicShowEmployeeName: settings.publicShowEmployeeName,
      publicShowMaskedCode: settings.publicShowMaskedCode,
      publicShowDesignation: settings.publicShowDesignation,
      templateVersion: settings.templateVersion,
      updatedAt: settings.updatedAt.toISOString(),
    };
  }

  public async upsertSettings(
    auth: AdminAuthorizationContext,
    input: {
      organizationDisplayName: string;
      companyAddress: string;
      officialContactNumber: string;
      officialWebsite?: string | null;
      primaryColor: string;
      secondaryColor: string;
      validityMonths: number;
      frontDisplayFields: string[];
      backDisplayFields: string[];
      showBloodGroup: boolean;
      showEmergencyContact: boolean;
      termsAndInstructions?: string | null;
      autoGenerationEnabled: boolean;
      publicQrVerificationEnabled: boolean;
      publicShowEmployeeName: boolean;
      publicShowMaskedCode: boolean;
      publicShowDesignation: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_ID_CARD_SETTINGS',
        'WRITE',
      );
      if (scope.branchIds.length === 0) {
        throw ApiError.forbidden('Explicit HR_ID_CARD_SETTINGS WRITE permission required', 'FORBIDDEN');
      }
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeIdCardSettings.findUnique({
        where: { organizationId: auth.organizationId },
      });

      const saved = await tx.employeeIdCardSettings.upsert({
        where: { organizationId: auth.organizationId },
        create: {
          organizationId: auth.organizationId,
          ...input,
          officialWebsite: input.officialWebsite ?? null,
          termsAndInstructions: input.termsAndInstructions ?? null,
          templateVersion: 1,
          updatedBy: auth.userId,
        },
        update: {
          ...input,
          officialWebsite: input.officialWebsite ?? null,
          termsAndInstructions: input.termsAndInstructions ?? null,
          templateVersion: (existing?.templateVersion ?? 0) + 1,
          updatedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ID_CARD_SETTINGS_UPDATED',
          entityType: 'EmployeeIdCardSettings',
          entityId: saved.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            templateVersion: saved.templateVersion,
            autoGenerationEnabled: saved.autoGenerationEnabled,
            publicQrVerificationEnabled: saved.publicQrVerificationEnabled,
          },
        },
        tx,
      );
    });

    return this.getSettings(auth);
  }

  public async uploadBrandingAsset(
    auth: AdminAuthorizationContext,
    assetType: 'logo' | 'signature',
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_ID_CARD_SETTINGS',
        'WRITE',
      );
      if (scope.branchIds.length === 0) {
        throw ApiError.forbidden('Explicit HR_ID_CARD_SETTINGS WRITE permission required', 'FORBIDDEN');
      }
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    if (!file) {
      throw ApiError.validation([{ field: 'file', message: `${assetType} image file is required` }]);
    }

    const buffer = await fsp.readFile(file.path);
    const detected = await fileTypeFromBuffer(buffer);
    if (!detected || !BRANDING_ALLOWED_MIMES.has(detected.mime)) {
      throw ApiError.validation(
        [{ field: 'file', message: `${assetType} must be a valid PNG, JPEG, or WEBP image` }],
        'Invalid image signature',
        'INVALID_FILE_SIGNATURE',
      );
    }

    let pngBuffer: Buffer;
    try {
      pngBuffer = await sharp(buffer, { limitInputPixels: 20_000_000, failOn: 'error' })
        .resize(assetType === 'logo' ? 400 : 500, assetType === 'logo' ? 400 : 180, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .png()
        .toBuffer();
    } catch {
      throw ApiError.validation(
        [{ field: 'file', message: 'Image file is corrupted or unreadable' }],
        'Corrupted image',
        'CORRUPT_IMAGE',
      );
    }

    const existing = await prisma.employeeIdCardSettings.findUnique({
      where: { organizationId: auth.organizationId },
    });
    if (!existing) {
      throw ApiError.conflict(
        'Configure ID card settings first before uploading branding assets',
        'ID_CARD_SETTINGS_NOT_CONFIGURED',
      );
    }

    const storageKey = `organizations/${auth.organizationId}/id-card-branding/${assetType}-${crypto.randomUUID()}.png`;
    await storageService.putObject({
      key: storageKey,
      body: pngBuffer,
      contentType: 'image/png',
      cacheControl: 'private, no-store',
    });

    await prisma.$transaction(async (tx) => {
      await tx.employeeIdCardSettings.update({
        where: { id: existing.id },
        data:
          assetType === 'logo'
            ? { logoStorageKey: storageKey, logoMimeType: 'image/png', updatedBy: auth.userId }
            : {
                signatureStorageKey: storageKey,
                signatureMimeType: 'image/png',
                updatedBy: auth.userId,
              },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ID_CARD_SETTINGS_UPDATED',
          entityType: 'EmployeeIdCardSettings',
          entityId: existing.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { assetType, uploaded: true },
        },
        tx,
      );
    });

    return { uploaded: true, assetType, mimeType: 'image/png', size: pngBuffer.byteLength };
  }

  // ============================================================================
  // Prerequisite Checking & Automatic Generation Hook
  // ============================================================================

  public async checkCardPrerequisites(organizationId: string, employeeProfileId: string) {
    const settings = await prisma.employeeIdCardSettings.findUnique({
      where: { organizationId },
    });
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId },
      include: {
        user: { select: { fullName: true, isActive: true } },
        emergencyContacts: {
          where: { deletedAt: null },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          take: 1,
        },
      },
    });
    const primary = await hrmsAccessService.getPrimaryBranchDepartmentDesignation(
      organizationId,
      employeeProfileId,
    );

    const missing: string[] = [];
    if (!settings) missing.push('idCardSettings');
    if (!emp) missing.push('employeeProfile');
    if (emp && !emp.user.isActive) missing.push('activeEmployeeStatus');
    if (emp && !emp.profilePhotoKey) missing.push('profilePhoto');
    if (!primary.designationName) missing.push('designation');
    if (!primary.branchId) missing.push('primaryBranch');

    return {
      ready: missing.length === 0,
      missing,
      settings,
      emp,
      primary,
    };
  }

  public async tryAutoGenerateIdCard(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    meta: RequestAuditMeta,
  ): Promise<{ status: 'GENERATED' | 'PENDING' | 'DISABLED'; missing?: string[]; cardId?: string }> {
    const check = await this.checkCardPrerequisites(auth.organizationId, employeeProfileId);
    if (!check.settings || !check.settings.autoGenerationEnabled) {
      return { status: 'DISABLED' };
    }
    if (!check.ready) {
      return { status: 'PENDING', missing: check.missing };
    }
    const existingActive = await prisma.employeeIdCard.findFirst({
      where: { organizationId: auth.organizationId, employeeProfileId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (existingActive) {
      return { status: 'GENERATED', cardId: existingActive.id };
    }
    try {
      const card = await this.generateCard(auth, employeeProfileId, meta, { skipScopeCheck: true });
      return { status: 'GENERATED', cardId: card.id };
    } catch {
      return { status: 'PENDING', missing: ['generationFailed'] };
    }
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

  private async nextCardNumber(organizationId: string, tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "id_card_number_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "id_card_number_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    return formatCardNumber(rows[0]?.last_value ?? 1);
  }

  private mapCardDto(card: {
    id: string;
    organizationId: string;
    employeeProfileId: string;
    cardNumber: string;
    versionNumber: number;
    issuedAt: Date;
    validFrom: Date;
    validUntil: Date;
    status: string;
    templateVersion: number;
    snapshotData: unknown;
    revokedAt: Date | null;
    revocationReason: string | null;
    replacedByCardId: string | null;
    createdAt: Date;
  }) {
    const todayIso = getTodayIsoDateUtc();
    const validUntilIso = formatDateOnly(card.validUntil);
    return {
      id: card.id,
      employeeProfileId: card.employeeProfileId,
      cardNumber: card.cardNumber,
      versionNumber: card.versionNumber,
      status: card.status,
      isExpired: validUntilIso < todayIso,
      issuedAt: card.issuedAt.toISOString(),
      validFrom: formatDateOnly(card.validFrom),
      validUntil: validUntilIso,
      templateVersion: card.templateVersion,
      snapshotData: card.snapshotData,
      revokedAt: card.revokedAt?.toISOString() ?? null,
      revocationReason: card.revocationReason,
      replacedByCardId: card.replacedByCardId,
      downloadUrl: `/api/v1/hrms/id-cards/${card.id}/download`,
      createdAt: card.createdAt.toISOString(),
    };
  }

  // ============================================================================
  // Issuance, Regeneration, Revocation, Mark Lost & Replacement
  // ============================================================================

  public async generateCard(
    auth: AdminAuthorizationContext,
    employeeId: string,
    meta: RequestAuditMeta,
    options: { skipScopeCheck?: boolean; replaceExistingCardId?: string; newReason?: string; replaceStatus?: 'REVOKED' | 'LOST' | 'REPLACED' } = {},
  ) {
    if (!options.skipScopeCheck) {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_ID_CARDS',
        'WRITE',
      );
    }

    const prereq = await this.checkCardPrerequisites(auth.organizationId, employeeId);
    if (!prereq.settings) {
      throw ApiError.conflict(
        'ID card settings must be configured before generating ID cards',
        'ID_CARD_SETTINGS_NOT_CONFIGURED',
      );
    }
    if (!prereq.emp || !prereq.emp.user.isActive) {
      throw ApiError.conflict('Cannot issue ID card for inactive or missing employee', 'EMPLOYEE_INACTIVE');
    }
    if (!prereq.ready) {
      throw ApiError.validation(
        prereq.missing.map((m) => ({ field: m, message: `Missing required ID card field: ${m}` })),
        'Employee profile is missing prerequisites for ID card generation',
        'ID_CARD_PREREQUISITES_MISSING',
      );
    }

    const settings = prereq.settings;
    const emp = prereq.emp;
    const primary = prereq.primary;
    const emergency = emp.emergencyContacts[0];

    const todayIso = getTodayIsoDateUtc();
    const validUntilIso = addMonthsToIsoDate(todayIso, settings.validityMonths);
    const { token, tokenHash } = generateVerificationToken();
    const baseUrl = env.ID_CARD_VERIFICATION_BASE_URL.replace(/\/+$/, '');
    const verificationUrl = `${baseUrl}/${token}`;

    const [logoBuffer, signatureBuffer, employeePhotoBuffer] = await Promise.all([
      this.loadOptionalStorageBuffer(settings.logoStorageKey),
      this.loadOptionalStorageBuffer(settings.signatureStorageKey),
      this.loadOptionalStorageBuffer(emp.profilePhotoKey),
    ]);

    const cardId = crypto.randomUUID();
    let pdfStorageKey: string | null = null;
    let allocatedCardNumber = '';

    // Pre-generate PDF only once we know cardNumber inside tx? Allocate sequence safely via tx first, then generate PDF outside long lock or update key cleanly!
    let createdCard: Awaited<ReturnType<typeof prisma.employeeIdCard.create>>;
    const snapshotData = {
      organizationDisplayName: settings.organizationDisplayName,
      companyAddress: settings.companyAddress,
      officialContactNumber: settings.officialContactNumber,
      officialWebsite: settings.officialWebsite,
      fullName: emp.user.fullName,
      employeeCode: emp.employeeCode,
      designation: primary.designationName ?? emp.designation,
      departmentName: primary.departmentName,
      branchName: primary.branchName ?? 'Head Office',
      showBloodGroup: settings.showBloodGroup,
      bloodGroup: settings.showBloodGroup ? emp.bloodGroup : null,
      showEmergencyContact: settings.showEmergencyContact,
      emergencyContactName: settings.showEmergencyContact
        ? (emergency?.fullName ?? emp.emergencyContactName ?? null)
        : null,
      emergencyContactMobile: settings.showEmergencyContact
        ? (emergency?.mobile ?? emp.emergencyContactMobile ?? null)
        : null,
      validFrom: todayIso,
      validUntil: validUntilIso,
      issuedAt: todayIso,
    };

    try {
      createdCard = await prisma.$transaction(async (tx) => {
        // Row-lock employee to serialize concurrent issuance
        await tx.$queryRaw`
          SELECT "id" FROM "employee_profiles"
          WHERE "id" = ${employeeId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
          FOR UPDATE
        `;

        const activeCard = await tx.employeeIdCard.findFirst({
          where: { organizationId: auth.organizationId, employeeProfileId: employeeId, status: 'ACTIVE' },
        });

        if (activeCard && !options.replaceExistingCardId) {
          throw ApiError.conflict(
            'Employee already has an active ID card. Use revoke, mark-lost, or replace instead.',
            'ACTIVE_ID_CARD_EXISTS',
          );
        }

        const lastCard = await tx.employeeIdCard.findFirst({
          where: { employeeProfileId: employeeId },
          orderBy: [{ versionNumber: 'desc' }],
          select: { versionNumber: true },
        });
        const versionNumber = (lastCard?.versionNumber ?? 0) + 1;
        allocatedCardNumber = await this.nextCardNumber(auth.organizationId, tx);

        if (options.replaceExistingCardId && activeCard) {
          await tx.employeeIdCard.update({
            where: { id: activeCard.id },
            data: {
              status: options.replaceStatus ?? 'REPLACED',
              revokedAt: new Date(),
              revokedBy: auth.userId,
              revocationReason: options.newReason ?? 'Replaced with new card',
            },
          });
        }

        const created = await tx.employeeIdCard.create({
          data: {
            id: cardId,
            organizationId: auth.organizationId,
            employeeProfileId: employeeId,
            cardNumber: allocatedCardNumber,
            versionNumber,
            verificationTokenHash: tokenHash,
            validFrom: parseIsoDateOnly(todayIso),
            validUntil: parseIsoDateOnly(validUntilIso),
            status: 'ACTIVE',
            templateVersion: settings.templateVersion,
            snapshotData,
            generatedBy: auth.userId,
          },
        });

        if (options.replaceExistingCardId && activeCard) {
          await tx.employeeIdCard.update({
            where: { id: activeCard.id },
            data: { replacedByCardId: created.id },
          });
        }

        return created;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Concurrent ID card issuance conflict: employee already has an active ID card',
          'ACTIVE_ID_CARD_EXISTS',
        );
      }
      throw err;
    }

    // Generate PDF & persist privately (if PDF fails, clean up draft card record so no broken ACTIVE card stays!)
    try {
      const renderData: IdCardRenderData = {
        organizationDisplayName: settings.organizationDisplayName,
        companyAddress: settings.companyAddress,
        officialContactNumber: settings.officialContactNumber,
        officialWebsite: settings.officialWebsite,
        primaryColor: settings.primaryColor,
        secondaryColor: settings.secondaryColor,
        termsAndInstructions: settings.termsAndInstructions,
        showBloodGroup: settings.showBloodGroup,
        showEmergencyContact: settings.showEmergencyContact,
        logoBuffer,
        signatureBuffer,
        employeePhotoBuffer,
        fullName: snapshotData.fullName,
        employeeCode: snapshotData.employeeCode,
        cardNumber: allocatedCardNumber,
        designation: snapshotData.designation,
        departmentName: snapshotData.departmentName,
        branchName: snapshotData.branchName,
        bloodGroup: snapshotData.bloodGroup,
        emergencyContactName: snapshotData.emergencyContactName,
        emergencyContactMobile: snapshotData.emergencyContactMobile,
        issuedDateIso: todayIso,
        validFromIso: todayIso,
        validUntilIso,
        verificationUrl,
      };
      const pdfBuffer = await generateCr80IdCardPdf(renderData);
      pdfStorageKey = `employees/${employeeId}/id-cards/${cardId}.pdf`;
      await storageService.putObject({
        key: pdfStorageKey,
        body: pdfBuffer,
        contentType: 'application/pdf',
        cacheControl: 'private, no-store',
      });

      createdCard = await prisma.employeeIdCard.update({
        where: { id: cardId },
        data: { pdfStorageKey },
      });

      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: options.replaceExistingCardId ? 'ID_CARD_REPLACED' : 'ID_CARD_GENERATED',
        entityType: 'EmployeeIdCard',
        entityId: cardId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          employeeProfileId: employeeId,
          cardNumber: allocatedCardNumber,
          versionNumber: createdCard.versionNumber,
          validUntil: validUntilIso,
          // NEVER log raw verification token!
        },
      });

      return this.mapCardDto(createdCard);
    } catch (err) {
      if (pdfStorageKey) {
        await storageService.deleteManyBestEffort([pdfStorageKey], 'id-card-pdf-rollback');
      }
      // Roll back the failed new card row and restore previous card if this was a replacement
      await prisma.$transaction(async (tx) => {
        if (options.replaceExistingCardId) {
          await tx.employeeIdCard.updateMany({
            where: { id: options.replaceExistingCardId, replacedByCardId: cardId },
            data: { status: 'ACTIVE', revokedAt: null, revokedBy: null, revocationReason: null, replacedByCardId: null },
          });
        }
        await tx.employeeIdCard.deleteMany({ where: { id: cardId } });
      });
      throw err;
    }
  }

  public async listEmployeeCards(auth: AdminAuthorizationContext, employeeId: string) {
    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      employeeId,
      'HR_EMPLOYEE_ID_CARDS',
      'READ',
    );
    const cards = await prisma.employeeIdCard.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: employeeId },
      orderBy: [{ versionNumber: 'desc' }],
    });
    return { idCards: cards.map((c) => this.mapCardDto(c)) };
  }

  public async getCardById(auth: AdminAuthorizationContext, cardId: string) {
    const card = await prisma.employeeIdCard.findFirst({
      where: { id: cardId, organizationId: auth.organizationId },
    });
    if (!card) throw ApiError.notFound('ID card not found', 'ID_CARD_NOT_FOUND');

    const own = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (own?.id !== card.employeeProfileId) {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        card.employeeProfileId,
        'HR_EMPLOYEE_ID_CARDS',
        'READ',
      );
    }
    return this.mapCardDto(card);
  }

  public async getMyActiveCard(auth: AdminAuthorizationContext) {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
    const card = await prisma.employeeIdCard.findFirst({
      where: { organizationId: auth.organizationId, employeeProfileId: own.id, status: 'ACTIVE' },
      orderBy: [{ versionNumber: 'desc' }],
    });
    return card ? this.mapCardDto(card) : null;
  }

  public async downloadCard(
    auth: AdminAuthorizationContext,
    cardId: string | null,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    let card;
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      card = await prisma.employeeIdCard.findFirst({
        where: { organizationId: auth.organizationId, employeeProfileId: own.id, status: 'ACTIVE' },
        orderBy: [{ versionNumber: 'desc' }],
      });
    } else {
      card = await prisma.employeeIdCard.findFirst({
        where: { id: cardId!, organizationId: auth.organizationId },
      });
    }
    if (!card || !card.pdfStorageKey) {
      throw ApiError.notFound('ID card PDF not found', 'ID_CARD_NOT_FOUND');
    }

    if (mode === 'HR') {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        card.employeeProfileId,
        'HR_EMPLOYEE_ID_CARDS',
        'READ',
      );
    }

    const obj = await storageService.getObjectStream(card.pdfStorageKey);
    const buffer = await readStreamToBuffer(obj.stream);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ID_CARD_DOWNLOADED',
      entityType: 'EmployeeIdCard',
      entityId: card.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { employeeProfileId: card.employeeProfileId, cardNumber: card.cardNumber, mode },
    });

    return { buffer, fileName: `${card.cardNumber}.pdf` };
  }

  public async transitionCardStatus(
    auth: AdminAuthorizationContext,
    cardId: string,
    targetStatus: 'REVOKED' | 'LOST',
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const card = await prisma.employeeIdCard.findFirst({
      where: { id: cardId, organizationId: auth.organizationId },
    });
    if (!card) throw ApiError.notFound('ID card not found', 'ID_CARD_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      card.employeeProfileId,
      'HR_EMPLOYEE_ID_CARDS',
      'WRITE',
    );

    if (card.status !== 'ACTIVE') {
      throw ApiError.conflict(`Only ACTIVE cards can be marked as ${targetStatus}`, 'INVALID_CARD_STATE');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.employeeIdCard.update({
        where: { id: cardId },
        data: {
          status: targetStatus,
          revokedAt: new Date(),
          revokedBy: auth.userId,
          revocationReason: reason,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: targetStatus === 'LOST' ? 'ID_CARD_MARKED_LOST' : 'ID_CARD_REVOKED',
          entityType: 'EmployeeIdCard',
          entityId: cardId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: card.employeeProfileId, cardNumber: card.cardNumber },
        },
        tx,
      );
      return next;
    });

    return this.mapCardDto(updated);
  }

  public async replaceCard(
    auth: AdminAuthorizationContext,
    cardId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const card = await prisma.employeeIdCard.findFirst({
      where: { id: cardId, organizationId: auth.organizationId },
    });
    if (!card) throw ApiError.notFound('ID card not found', 'ID_CARD_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      card.employeeProfileId,
      'HR_EMPLOYEE_ID_CARDS',
      'WRITE',
    );

    return this.generateCard(auth, card.employeeProfileId, meta, {
      replaceExistingCardId: card.id,
      replaceStatus: 'REPLACED',
      newReason: reason,
    });
  }

  public async regenerateCard(
    auth: AdminAuthorizationContext,
    cardId: string,
    meta: RequestAuditMeta,
  ) {
    const result = await this.replaceCard(auth, cardId, 'Controlled regeneration', meta);
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ID_CARD_REGENERATED',
      entityType: 'EmployeeIdCard',
      entityId: result.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { previousCardId: cardId, cardNumber: result.cardNumber },
    });
    return result;
  }

  // ============================================================================
  // Bulk ID Card Generation
  // ============================================================================

  public async createBulkGenerationJob(
    auth: AdminAuthorizationContext,
    input: { employeeIds: string[]; layout: 'CARD' | 'A4'; regenerateExisting: boolean },
    meta: RequestAuditMeta,
  ) {
    const uniqueIds = Array.from(new Set(input.employeeIds));
    // Validate permission for EVERY employee BEFORE processing any card!
    for (const empId of uniqueIds) {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        empId,
        'HR_EMPLOYEE_ID_CARDS',
        'WRITE',
      );
    }

    const settings = await prisma.employeeIdCardSettings.findUnique({
      where: { organizationId: auth.organizationId },
    });
    if (!settings) {
      throw ApiError.conflict(
        'ID card settings must be configured before bulk generation',
        'ID_CARD_SETTINGS_NOT_CONFIGURED',
      );
    }

    const [logoBuffer, signatureBuffer] = await Promise.all([
      this.loadOptionalStorageBuffer(settings.logoStorageKey),
      this.loadOptionalStorageBuffer(settings.signatureStorageKey),
    ]);

    const results: Array<{
      employeeId: string;
      status: 'SUCCESS' | 'FAILED' | 'SKIPPED';
      cardId?: string;
      cardNumber?: string;
      reason?: string;
    }> = [];
    const renderCards: IdCardRenderData[] = [];

    for (const empId of uniqueIds) {
      try {
        const existingActive = await prisma.employeeIdCard.findFirst({
          where: { organizationId: auth.organizationId, employeeProfileId: empId, status: 'ACTIVE' },
        });
        let cardDto;
        if (existingActive && !input.regenerateExisting) {
          cardDto = this.mapCardDto(existingActive);
        } else if (existingActive && input.regenerateExisting) {
          cardDto = await this.replaceCard(auth, existingActive.id, 'Bulk regeneration', meta);
        } else {
          cardDto = await this.generateCard(auth, empId, meta);
        }
        results.push({
          employeeId: empId,
          status: 'SUCCESS',
          cardId: cardDto.id,
          cardNumber: cardDto.cardNumber,
        });

        const emp = await prisma.employeeProfile.findUnique({
          where: { id: empId },
          select: { profilePhotoKey: true },
        });
        const snap = cardDto.snapshotData as Record<string, string | boolean | null>;
        const { token } = generateVerificationToken(); // For bulk sheet preview ONLY — individual card retains its own issued PDF/QR
        renderCards.push({
          organizationDisplayName: String(snap.organizationDisplayName ?? settings.organizationDisplayName),
          companyAddress: String(snap.companyAddress ?? settings.companyAddress),
          officialContactNumber: String(snap.officialContactNumber ?? settings.officialContactNumber),
          officialWebsite: settings.officialWebsite,
          primaryColor: settings.primaryColor,
          secondaryColor: settings.secondaryColor,
          termsAndInstructions: settings.termsAndInstructions,
          showBloodGroup: Boolean(snap.showBloodGroup),
          showEmergencyContact: Boolean(snap.showEmergencyContact),
          logoBuffer,
          signatureBuffer,
          employeePhotoBuffer: await this.loadOptionalStorageBuffer(emp?.profilePhotoKey),
          fullName: String(snap.fullName ?? ''),
          employeeCode: String(snap.employeeCode ?? ''),
          cardNumber: cardDto.cardNumber,
          designation: String(snap.designation ?? ''),
          departmentName: snap.departmentName ? String(snap.departmentName) : null,
          branchName: String(snap.branchName ?? ''),
          bloodGroup: snap.bloodGroup ? String(snap.bloodGroup) : null,
          emergencyContactName: snap.emergencyContactName ? String(snap.emergencyContactName) : null,
          emergencyContactMobile: snap.emergencyContactMobile ? String(snap.emergencyContactMobile) : null,
          issuedDateIso: String(snap.issuedAt ?? getTodayIsoDateUtc()),
          validFromIso: cardDto.validFrom,
          validUntilIso: cardDto.validUntil,
          verificationUrl: `${env.ID_CARD_VERIFICATION_BASE_URL.replace(/\/+$/, '')}/${token}`,
        });
      } catch (err) {
        results.push({
          employeeId: empId,
          status: 'FAILED',
          reason: err instanceof ApiError ? err.code : 'CARD_GENERATION_FAILED',
        });
      }
    }

    const processedCount = results.filter((r) => r.status === 'SUCCESS').length;
    const failedCount = results.filter((r) => r.status === 'FAILED').length;
    let pdfStorageKey: string | null = null;
    if (renderCards.length > 0) {
      const bulkPdf = await generateA4PrintableIdCardsPdf(
        renderCards,
        `Bulk Employee ID Cards (${renderCards.length})`,
      );
      pdfStorageKey = `organizations/${auth.organizationId}/id-card-bulk/${crypto.randomUUID()}.pdf`;
      await storageService.putObject({
        key: pdfStorageKey,
        body: bulkPdf,
        contentType: 'application/pdf',
        cacheControl: 'private, no-store',
      });
    }

    const status =
      failedCount === 0
        ? 'COMPLETED'
        : processedCount === 0
          ? 'FAILED'
          : 'PARTIAL_FAILURE';

    const job = await prisma.idCardBulkJob.create({
      data: {
        organizationId: auth.organizationId,
        requestedBy: auth.userId,
        status,
        layout: input.layout,
        totalRequested: uniqueIds.length,
        processedCount,
        failedCount,
        pendingCount: 0,
        pdfStorageKey,
        results,
        completedAt: new Date(),
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ID_CARD_BULK_JOB_CREATED',
      entityType: 'IdCardBulkJob',
      entityId: job.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { totalRequested: uniqueIds.length, processedCount, failedCount, status },
    });

    return {
      id: job.id,
      status: job.status,
      layout: job.layout,
      totalRequested: job.totalRequested,
      processedCount: job.processedCount,
      failedCount: job.failedCount,
      pendingCount: job.pendingCount,
      results: job.results,
      downloadUrl: job.pdfStorageKey ? `/api/v1/hrms/id-cards/bulk-jobs/${job.id}/download` : null,
      createdAt: job.createdAt.toISOString(),
      completedAt: job.completedAt?.toISOString() ?? null,
    };
  }

  public async getBulkJob(auth: AdminAuthorizationContext, jobId: string) {
    const job = await prisma.idCardBulkJob.findFirst({
      where: { id: jobId, organizationId: auth.organizationId },
    });
    if (!job) throw ApiError.notFound('Bulk ID card job not found', 'BULK_JOB_NOT_FOUND');
    if (!auth.isSuperAdmin && job.requestedBy !== auth.userId) {
      throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    }
    return {
      id: job.id,
      status: job.status,
      layout: job.layout,
      totalRequested: job.totalRequested,
      processedCount: job.processedCount,
      failedCount: job.failedCount,
      pendingCount: job.pendingCount,
      results: job.results,
      downloadUrl: job.pdfStorageKey ? `/api/v1/hrms/id-cards/bulk-jobs/${job.id}/download` : null,
      createdAt: job.createdAt.toISOString(),
      completedAt: job.completedAt?.toISOString() ?? null,
    };
  }

  public async downloadBulkJobPdf(auth: AdminAuthorizationContext, jobId: string) {
    const job = await prisma.idCardBulkJob.findFirst({
      where: { id: jobId, organizationId: auth.organizationId },
    });
    if (!job || !job.pdfStorageKey) {
      throw ApiError.notFound('Bulk ID card PDF not found', 'BULK_JOB_NOT_FOUND');
    }
    if (!auth.isSuperAdmin && job.requestedBy !== auth.userId) {
      throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    }
    const obj = await storageService.getObjectStream(job.pdfStorageKey);
    const buffer = await readStreamToBuffer(obj.stream);
    return { buffer, fileName: `bulk-id-cards-${job.id.slice(0, 8)}.pdf` };
  }

  // ============================================================================
  // Public QR Code Verification (Zero PII leakage, token digest lookup)
  // ============================================================================

  public async verifyPublicCardToken(rawToken: string) {
    if (!env.ID_CARD_PUBLIC_VERIFICATION_ENABLED) {
      throw ApiError.forbidden(
        'Public ID card verification is disabled',
        'PUBLIC_VERIFICATION_DISABLED',
      );
    }

    const tokenHash = hashVerificationToken(rawToken);
    const card = await prisma.employeeIdCard.findUnique({
      where: { verificationTokenHash: tokenHash },
      include: {
        employeeProfile: {
          select: {
            employeeCode: true,
            designation: true,
            user: { select: { fullName: true, isActive: true } },
          },
        },
        organization: {
          select: {
            id: true,
            name: true,
            employeeIdCardSettings: true,
          },
        },
      },
    });

    if (!card) {
      return { valid: false, reason: 'CARD_NOT_FOUND' };
    }

    const settings = card.organization.employeeIdCardSettings;
    if (settings && !settings.publicQrVerificationEnabled) {
      throw ApiError.forbidden(
        'Public ID card verification is disabled for this organization',
        'PUBLIC_VERIFICATION_DISABLED',
      );
    }

    const todayIso = getTodayIsoDateUtc();
    const validUntilIso = formatDateOnly(card.validUntil);

    if (card.status === 'REVOKED') return { valid: false, reason: 'CARD_REVOKED' };
    if (card.status === 'LOST') return { valid: false, reason: 'CARD_MARKED_LOST' };
    if (card.status === 'REPLACED') return { valid: false, reason: 'CARD_REPLACED' };
    if (card.status !== 'ACTIVE') return { valid: false, reason: 'CARD_INACTIVE' };
    if (validUntilIso < todayIso) return { valid: false, reason: 'CARD_EXPIRED' };
    if (!card.employeeProfile.user.isActive) return { valid: false, reason: 'EMPLOYEE_INACTIVE' };

    const snap = card.snapshotData as Record<string, string | null>;
    return {
      valid: true,
      organizationDisplayName: settings?.organizationDisplayName ?? card.organization.name,
      ...(settings?.publicShowEmployeeName !== false
        ? { employeeDisplayName: String(snap.fullName ?? card.employeeProfile.user.fullName) }
        : {}),
      ...(settings?.publicShowMaskedCode !== false
        ? { maskedEmployeeCode: maskEmployeeCode(card.employeeProfile.employeeCode) }
        : {}),
      ...(settings?.publicShowDesignation !== false
        ? { designation: String(snap.designation ?? card.employeeProfile.designation) }
        : {}),
      validUntil: validUntilIso,
    };
  }
}

export const idCardService = new IdCardService();
