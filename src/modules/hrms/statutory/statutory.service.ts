import type { Prisma, StatutorySchemeType, TaxDeclarationStatus, TaxRegimeType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import {
  computeContentSha256,
  computeStatutoryFingerprint,
  encryptPhase12Document,
  encryptStatutoryIdentifier,
  isValidEsicFormat,
  isValidPanFormat,
  isValidUanFormat,
  maskEsicNumber,
  maskPan,
  maskTan,
  maskUan,
} from '../../../utils/statutory-security.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { formatDateOnly, getTodayIsoDateUtc, isPrismaUniqueError, parseIsoDateOnly } from '../hrms.constants.js';
import { buildCsvBuffer, buildXlsxBuffer, requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { d, dAdd, dMax, dMul, dSub, formatMoney, ZERO } from '../payroll/payroll-decimal.js';
import { phase12PayrollIntegrationService } from '../phase12/phase12-payroll-integration.service.js';
import { diffWholeMonths, requirePhase12Scope, resolveEmployeePayrollBranch, resolveIndianTaxYear } from '../phase12/phase12.helpers.js';
import {
  calculateEpfContributions,
  calculateEsiContributions,
  calculateFixedSlabContribution,
  calculateGratuityLiability,
  calculateProgressiveAnnualTds,
  calculateStatutoryBonus,
  computeStatutoryWageBase,
} from './statutory-calculator.engine.js';
import { generateAnnualTaxSummaryPdf } from './statutory.pdf.js';

function maskProfile(p: {
  id: string;
  organizationId: string;
  employeeProfileId: string;
  panMasked: string | null;
  uanMasked: string | null;
  esicMasked: string | null;
  jurisdictionStateCode: string | null;
  defaultTaxRegime: TaxRegimeType;
  isExistingEpfMember: boolean;
  isPensionEligible: boolean;
  isEsiContinuedInPeriod: boolean;
  esiContributionPeriodRef: string | null;
  voluntaryPfRate: Prisma.Decimal | null;
  profileRevision: number;
  updatedAt: Date;
}) {
  return {
    id: p.id,
    organizationId: p.organizationId,
    employeeProfileId: p.employeeProfileId,
    panMasked: p.panMasked,
    uanMasked: p.uanMasked,
    esicMasked: p.esicMasked,
    jurisdictionStateCode: p.jurisdictionStateCode,
    defaultTaxRegime: p.defaultTaxRegime,
    isExistingEpfMember: p.isExistingEpfMember,
    isPensionEligible: p.isPensionEligible,
    isEsiContinuedInPeriod: p.isEsiContinuedInPeriod,
    esiContributionPeriodRef: p.esiContributionPeriodRef,
    voluntaryPfRate: p.voluntaryPfRate ? p.voluntaryPfRate.toFixed(4) : null,
    profileRevision: p.profileRevision,
    updatedAt: p.updatedAt.toISOString(),
  };
}

export class StatutoryService {
  // ==========================================================================
  // Schemes & Versioned Statutory Rules
  // ==========================================================================

  public async createScheme(
    auth: AdminAuthorizationContext,
    input: { schemeCode: string; schemeName: string; schemeType: StatutorySchemeType; description?: string | null; isMandatory: boolean },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_CONFIGURATION', 'WRITE');
    const code = input.schemeCode.trim().toUpperCase();
    try {
      const created = await prisma.statutoryScheme.create({
        data: {
          organizationId: auth.organizationId,
          schemeCode: code,
          schemeName: input.schemeName.trim(),
          schemeType: input.schemeType,
          description: input.description ?? null,
          isMandatory: input.isMandatory,
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'STATUTORY_SCHEME_CREATED',
        entityType: 'StatutoryScheme',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { schemeCode: code, schemeType: input.schemeType },
      });
      return created;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(`Statutory scheme "${code}" already exists`, 'DUPLICATE_STATUTORY_SCHEME');
      }
      throw err;
    }
  }

  public async listSchemes(auth: AdminAuthorizationContext) {
    await requirePhase12Scope(auth, ['HR_STATUTORY_CONFIGURATION', 'HR_STATUTORY_VERIFICATION', 'HR_STATUTORY_CALCULATION', 'HR_STATUTORY_REPORTS'], 'READ');
    return prisma.statutoryScheme.findMany({
      where: { organizationId: auth.organizationId },
      include: { _count: { select: { rules: true } } },
      orderBy: { schemeCode: 'asc' },
    });
  }

  public async getSchemeById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_STATUTORY_CONFIGURATION', 'HR_STATUTORY_VERIFICATION', 'HR_STATUTORY_CALCULATION'], 'READ');
    const row = await prisma.statutoryScheme.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { rules: { orderBy: { versionNumber: 'desc' }, include: { rateSlabs: true, wageBaseRules: true } } },
    });
    if (!row) throw ApiError.notFound('Statutory scheme not found', 'STATUTORY_SCHEME_NOT_FOUND');
    return row;
  }

  public async createRule(
    auth: AdminAuthorizationContext,
    input: {
      schemeId: string;
      jurisdiction: string;
      stateCode?: string | null;
      taxYear?: string | null;
      taxRegime?: TaxRegimeType | null;
      effectiveFrom: string;
      effectiveTo?: string | null;
      wageCeiling?: string | null;
      employeeRate?: string | null;
      employerRate?: string | null;
      epsAllocationRate?: string | null;
      epsWageCeiling?: string | null;
      edliRate?: string | null;
      adminChargeRate?: string | null;
      minContribution?: string | null;
      maxContribution?: string | null;
      standardDeduction?: string | null;
      rebateIncomeLimit?: string | null;
      rebateMaxAmount?: string | null;
      cessRate?: string | null;
      frequency: 'MONTHLY' | 'HALF_YEARLY' | 'ANNUAL' | 'EVENT_BASED';
      specialDeductionMonth?: number | null;
      dueDayOfMonth?: number | null;
      roundingRule: string;
      roundingScale: number;
      sourceTitle?: string | null;
      officialSourceUrl?: string | null;
      notificationRef?: string | null;
      verificationState: 'UNVERIFIED' | 'VERIFIED' | 'SYNTHETIC_TEST_ONLY';
      isSyntheticTestRule: boolean;
      rateSlabs: Array<{
        slabOrder: number;
        minAmount: string;
        maxAmount?: string | null;
        ratePercentage?: string | null;
        employeeFixedAmount?: string | null;
        employerFixedAmount?: string | null;
        description?: string | null;
      }>;
      wageBaseRules: Array<{
        componentCode: string;
        treatment: 'INCLUDED' | 'EXCLUDED' | 'LIMITED_EXCLUSION' | 'CONDITIONAL_INCLUSION' | 'EMPLOYER_ONLY' | 'TAXABLE_BENEFIT' | 'NON_CASH_BENEFIT';
        exclusionLimit?: string | null;
        exclusionPercent?: string | null;
        notes?: string | null;
      }>;
      surchargeSlabsJson: Array<{ minIncome: string; maxIncome?: string | null; ratePercentage: string }>;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_CONFIGURATION', 'WRITE');
    const scheme = await prisma.statutoryScheme.findFirst({ where: { id: input.schemeId, organizationId: auth.organizationId } });
    if (!scheme) throw ApiError.notFound('Statutory scheme not found', 'STATUTORY_SCHEME_NOT_FOUND');
    if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
      throw ApiError.validation([{ field: 'effectiveTo', message: 'effectiveTo must be >= effectiveFrom' }]);
    }

    return prisma.$transaction(async (tx) => {
      const latest = await tx.statutoryRuleVersion.findFirst({
        where: { schemeId: input.schemeId },
        orderBy: { versionNumber: 'desc' },
      });
      const versionNumber = (latest?.versionNumber ?? 0) + 1;
      const rule = await tx.statutoryRuleVersion.create({
        data: {
          organizationId: auth.organizationId,
          schemeId: input.schemeId,
          versionNumber,
          jurisdiction: input.jurisdiction,
          stateCode: input.stateCode ? input.stateCode.toUpperCase() : null,
          taxYear: input.taxYear ?? null,
          taxRegime: input.taxRegime ?? null,
          effectiveFrom: parseIsoDateOnly(input.effectiveFrom),
          effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null,
          wageCeiling: input.wageCeiling ? d(input.wageCeiling) : null,
          employeeRate: input.employeeRate ? d(input.employeeRate) : null,
          employerRate: input.employerRate ? d(input.employerRate) : null,
          epsAllocationRate: input.epsAllocationRate ? d(input.epsAllocationRate) : null,
          epsWageCeiling: input.epsWageCeiling ? d(input.epsWageCeiling) : null,
          edliRate: input.edliRate ? d(input.edliRate) : null,
          adminChargeRate: input.adminChargeRate ? d(input.adminChargeRate) : null,
          minContribution: input.minContribution ? d(input.minContribution) : null,
          maxContribution: input.maxContribution ? d(input.maxContribution) : null,
          standardDeduction: input.standardDeduction ? d(input.standardDeduction) : null,
          rebateIncomeLimit: input.rebateIncomeLimit ? d(input.rebateIncomeLimit) : null,
          rebateMaxAmount: input.rebateMaxAmount ? d(input.rebateMaxAmount) : null,
          cessRate: input.cessRate ? d(input.cessRate) : null,
          frequency: input.frequency,
          specialDeductionMonth: input.specialDeductionMonth ?? null,
          dueDayOfMonth: input.dueDayOfMonth ?? null,
          roundingRule: input.roundingRule,
          roundingScale: input.roundingScale,
          sourceTitle: input.sourceTitle ?? null,
          officialSourceUrl: input.officialSourceUrl ?? null,
          notificationRef: input.notificationRef ?? null,
          verificationState: input.isSyntheticTestRule ? 'SYNTHETIC_TEST_ONLY' : 'UNVERIFIED',
          isSyntheticTestRule: input.isSyntheticTestRule,
          surchargeSlabsJson: input.surchargeSlabsJson,
          status: 'DRAFT',
          createdBy: auth.userId,
          rateSlabs: input.rateSlabs.length
            ? {
                create: input.rateSlabs.map((s) => ({
                  slabOrder: s.slabOrder,
                  minAmount: d(s.minAmount),
                  maxAmount: s.maxAmount ? d(s.maxAmount) : null,
                  ratePercentage: s.ratePercentage ? d(s.ratePercentage) : null,
                  employeeFixedAmount: s.employeeFixedAmount ? d(s.employeeFixedAmount) : null,
                  employerFixedAmount: s.employerFixedAmount ? d(s.employerFixedAmount) : null,
                  description: s.description ?? null,
                })),
              }
            : undefined,
          wageBaseRules: input.wageBaseRules.length
            ? {
                create: input.wageBaseRules.map((w) => ({
                  componentCode: w.componentCode.toUpperCase(),
                  treatment: w.treatment,
                  exclusionLimit: w.exclusionLimit ? d(w.exclusionLimit) : null,
                  exclusionPercent: w.exclusionPercent ? d(w.exclusionPercent) : null,
                  notes: w.notes ?? null,
                })),
              }
            : undefined,
        },
        include: { rateSlabs: true, wageBaseRules: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'STATUTORY_RULE_CREATED',
          entityType: 'StatutoryRuleVersion',
          entityId: rule.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { schemeId: input.schemeId, versionNumber, isSyntheticTestRule: input.isSyntheticTestRule },
        },
        tx,
      );
      return rule;
    });
  }

  public async listRules(auth: AdminAuthorizationContext, schemeId?: string, status?: string) {
    await requirePhase12Scope(auth, ['HR_STATUTORY_CONFIGURATION', 'HR_STATUTORY_VERIFICATION', 'HR_STATUTORY_CALCULATION', 'HR_STATUTORY_REPORTS'], 'READ');
    return prisma.statutoryRuleVersion.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(schemeId ? { schemeId } : {}),
        ...(status ? { status: status as never } : {}),
      },
      include: { scheme: true, rateSlabs: { orderBy: { slabOrder: 'asc' } }, wageBaseRules: true },
      orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
    });
  }

  public async getRuleById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_STATUTORY_CONFIGURATION', 'HR_STATUTORY_VERIFICATION', 'HR_STATUTORY_CALCULATION'], 'READ');
    const rule = await prisma.statutoryRuleVersion.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { scheme: true, rateSlabs: { orderBy: { slabOrder: 'asc' } }, wageBaseRules: true },
    });
    if (!rule) throw ApiError.notFound('Statutory rule version not found', 'STATUTORY_RULE_NOT_FOUND');
    return rule;
  }

  public async updateRule(auth: AdminAuthorizationContext, id: string, input: Record<string, unknown>, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_CONFIGURATION', 'WRITE');
    const rule = await prisma.statutoryRuleVersion.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!rule) throw ApiError.notFound('Statutory rule version not found', 'STATUTORY_RULE_NOT_FOUND');
    if (rule.status === 'PUBLISHED' || rule.status === 'SUPERSEDED') {
      throw ApiError.conflict('Published statutory rules are immutable; create a new version instead', 'RULE_IMMUTABLE');
    }
    const updated = await prisma.statutoryRuleVersion.update({
      where: { id },
      data: {
        ...(typeof input.sourceTitle === 'string' ? { sourceTitle: input.sourceTitle } : {}),
        ...(typeof input.officialSourceUrl === 'string' ? { officialSourceUrl: input.officialSourceUrl } : {}),
        ...(typeof input.notificationRef === 'string' ? { notificationRef: input.notificationRef } : {}),
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'STATUTORY_RULE_UPDATED',
      entityType: 'StatutoryRuleVersion',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { versionNumber: updated.versionNumber },
    });
    return updated;
  }

  public async verifyRule(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_VERIFICATION', 'WRITE');
    const rule = await prisma.statutoryRuleVersion.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!rule) throw ApiError.notFound('Statutory rule not found', 'STATUTORY_RULE_NOT_FOUND');
    if (!rule.isSyntheticTestRule && (!rule.sourceTitle || !rule.officialSourceUrl)) {
      throw ApiError.validation([
        { field: 'officialSourceUrl', message: 'Official sourceTitle and officialSourceUrl are required to verify production statutory rules' },
      ]);
    }
    const updated = await prisma.statutoryRuleVersion.update({
      where: { id },
      data: {
        status: 'VERIFIED',
        verificationState: rule.isSyntheticTestRule ? 'SYNTHETIC_TEST_ONLY' : 'VERIFIED',
        verifiedBy: auth.userId,
        verifiedAt: new Date(),
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'STATUTORY_RULE_VERIFIED',
      entityType: 'StatutoryRuleVersion',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { verificationState: updated.verificationState },
    });
    return updated;
  }

  public async approveRule(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_VERIFICATION', 'WRITE');
    const rule = await prisma.statutoryRuleVersion.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!rule) throw ApiError.notFound('Statutory rule not found', 'STATUTORY_RULE_NOT_FOUND');
    if (rule.status !== 'VERIFIED') {
      throw ApiError.conflict('Only VERIFIED statutory rules can be approved', 'RULE_NOT_VERIFIED');
    }
    if (rule.createdBy === auth.userId) {
      throw ApiError.forbidden('Maker-checker violation: creator cannot self-approve a statutory rule', 'SELF_APPROVAL_FORBIDDEN');
    }
    const updated = await prisma.statutoryRuleVersion.update({
      where: { id },
      data: { status: 'APPROVED', approvedBy: auth.userId, approvedAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'STATUTORY_RULE_APPROVED',
      entityType: 'StatutoryRuleVersion',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { versionNumber: updated.versionNumber },
    });
    return updated;
  }

  public async publishRule(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_CONFIGURATION', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const rule = await tx.statutoryRuleVersion.findFirst({ where: { id, organizationId: auth.organizationId } });
      if (!rule) throw ApiError.notFound('Statutory rule not found', 'STATUTORY_RULE_NOT_FOUND');
      if (rule.status !== 'APPROVED') {
        throw ApiError.conflict('Only APPROVED statutory rules can be published', 'RULE_NOT_APPROVED');
      }
      if (!rule.isSyntheticTestRule && rule.verificationState === 'UNVERIFIED') {
        throw ApiError.conflict('Cannot publish UNVERIFIED production statutory rule', 'UNVERIFIED_STATUTORY_RULE');
      }

      // Reject overlapping effective date ranges for the same scheme + state + taxYear + taxRegime
      const candidates = await tx.statutoryRuleVersion.findMany({
        where: {
          organizationId: auth.organizationId,
          schemeId: rule.schemeId,
          stateCode: rule.stateCode,
          taxYear: rule.taxYear,
          taxRegime: rule.taxRegime,
          status: 'PUBLISHED',
          id: { not: id },
        },
      });
      const rStart = formatDateOnly(rule.effectiveFrom);
      const rEnd = rule.effectiveTo ? formatDateOnly(rule.effectiveTo) : '9999-12-31';
      for (const c of candidates) {
        const cStart = formatDateOnly(c.effectiveFrom);
        const cEnd = c.effectiveTo ? formatDateOnly(c.effectiveTo) : '9999-12-31';
        if (rStart <= cEnd && cStart <= rEnd) {
          throw ApiError.conflict(
            `Effective date range [${rStart}, ${rEnd}] overlaps published rule v${c.versionNumber} [${cStart}, ${cEnd}]`,
            'OVERLAPPING_STATUTORY_RULE',
          );
        }
      }

      const updated = await tx.statutoryRuleVersion.update({
        where: { id },
        data: { status: 'PUBLISHED', publishedBy: auth.userId, publishedAt: new Date() },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'STATUTORY_RULE_PUBLISHED',
          entityType: 'StatutoryRuleVersion',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { schemeId: rule.schemeId, versionNumber: rule.versionNumber },
        },
        tx,
      );
      return updated;
    });
  }

  // ==========================================================================
  // Establishment Registrations
  // ==========================================================================

  public async createRegistration(
    auth: AdminAuthorizationContext,
    input: {
      branchId?: string | null;
      legalName: string;
      jurisdiction: string;
      stateCode: string;
      epfoEstablishmentRef?: string | null;
      esicEmployerRef?: string | null;
      tan?: string | null;
      pan?: string | null;
      ptRegistrationRef?: string | null;
      lwfRegistrationRef?: string | null;
      registrationDate?: string | null;
      coverageStatus: Record<string, unknown>;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_CONFIGURATION', 'WRITE');
    const created = await prisma.establishmentRegistration.create({
      data: {
        organizationId: auth.organizationId,
        branchId: input.branchId ?? null,
        legalName: input.legalName,
        jurisdiction: input.jurisdiction,
        stateCode: input.stateCode.toUpperCase(),
        epfoEstablishmentRef: input.epfoEstablishmentRef ?? null,
        esicEmployerRef: input.esicEmployerRef ?? null,
        tanMasked: input.tan ? maskTan(input.tan) : null,
        tanEncrypted: input.tan ? encryptStatutoryIdentifier(input.tan, 'TAN').ciphertext : null,
        panMasked: input.pan ? maskPan(input.pan) : null,
        panEncrypted: input.pan ? encryptStatutoryIdentifier(input.pan, 'PAN').ciphertext : null,
        ptRegistrationRef: input.ptRegistrationRef ?? null,
        lwfRegistrationRef: input.lwfRegistrationRef ?? null,
        registrationDate: input.registrationDate ? parseIsoDateOnly(input.registrationDate) : null,
        coverageStatus: input.coverageStatus as Prisma.InputJsonValue,
        createdBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ESTABLISHMENT_REGISTRATION_CREATED',
      entityType: 'EstablishmentRegistration',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { stateCode: created.stateCode },
    });
    return { ...created, tanEncrypted: undefined, panEncrypted: undefined };
  }

  public async listRegistrations(auth: AdminAuthorizationContext) {
    await requirePhase12Scope(auth, ['HR_STATUTORY_CONFIGURATION', 'HR_STATUTORY_REPORTS', 'HR_COMPLIANCE_CALENDAR'], 'READ');
    const rows = await prisma.establishmentRegistration.findMany({
      where: { organizationId: auth.organizationId },
      include: { branch: { select: { branchCode: true, branchName: true } } },
      orderBy: { stateCode: 'asc' },
    });
    return rows.map((r) => ({ ...r, tanEncrypted: undefined, panEncrypted: undefined }));
  }

  public async updateRegistration(auth: AdminAuthorizationContext, id: string, input: Record<string, unknown>, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_CONFIGURATION', 'WRITE');
    const existing = await prisma.establishmentRegistration.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw ApiError.notFound('Establishment registration not found', 'REGISTRATION_NOT_FOUND');
    const updated = await prisma.establishmentRegistration.update({
      where: { id },
      data: {
        ...(typeof input.legalName === 'string' ? { legalName: input.legalName } : {}),
        ...(typeof input.epfoEstablishmentRef === 'string' ? { epfoEstablishmentRef: input.epfoEstablishmentRef } : {}),
        ...(typeof input.esicEmployerRef === 'string' ? { esicEmployerRef: input.esicEmployerRef } : {}),
        ...(typeof input.ptRegistrationRef === 'string' ? { ptRegistrationRef: input.ptRegistrationRef } : {}),
        ...(typeof input.lwfRegistrationRef === 'string' ? { lwfRegistrationRef: input.lwfRegistrationRef } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ESTABLISHMENT_REGISTRATION_UPDATED',
      entityType: 'EstablishmentRegistration',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { stateCode: updated.stateCode },
    });
    return { ...updated, tanEncrypted: undefined, panEncrypted: undefined };
  }

  // ==========================================================================
  // Employee Statutory Profile (Encrypted, Masked Only)
  // ==========================================================================

  public async upsertEmployeeProfile(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    input: {
      pan?: string | null;
      uan?: string | null;
      esicNumber?: string | null;
      jurisdictionStateCode?: string | null;
      defaultTaxRegime: TaxRegimeType;
      isExistingEpfMember: boolean;
      isPensionEligible: boolean;
      isEsiContinuedInPeriod: boolean;
      esiContributionPeriodRef?: string | null;
      voluntaryPfRate?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, ['HR_STATUTORY_CONFIGURATION', 'HR_STATUTORY_VERIFICATION'], 'WRITE');
    const emp = await prisma.employeeProfile.findFirst({ where: { id: employeeProfileId, organizationId: auth.organizationId } });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    if (input.pan && !isValidPanFormat(input.pan)) {
      throw ApiError.validation([{ field: 'pan', message: 'Invalid PAN format (expected AAAAA9999A)' }]);
    }
    if (input.uan && !isValidUanFormat(input.uan)) {
      throw ApiError.validation([{ field: 'uan', message: 'Invalid UAN format (expected 12 digits)' }]);
    }
    if (input.esicNumber && !isValidEsicFormat(input.esicNumber)) {
      throw ApiError.validation([{ field: 'esicNumber', message: 'Invalid ESIC insurance number format' }]);
    }

    const existing = await prisma.employeeStatutoryProfile.findUnique({ where: { employeeProfileId } });
    const historyArr = Array.isArray(existing?.historyJson) ? (existing.historyJson as Array<unknown>) : [];
    const newHistory = [
      ...historyArr,
      {
        revision: (existing?.profileRevision ?? 0) + 1,
        updatedBy: auth.userId,
        updatedAt: new Date().toISOString(),
        jurisdictionStateCode: input.jurisdictionStateCode ?? existing?.jurisdictionStateCode ?? null,
        defaultTaxRegime: input.defaultTaxRegime,
      },
    ];

    const data: Prisma.EmployeeStatutoryProfileUncheckedCreateInput = {
      organizationId: auth.organizationId,
      employeeProfileId,
      jurisdictionStateCode: input.jurisdictionStateCode ? input.jurisdictionStateCode.toUpperCase() : null,
      defaultTaxRegime: input.defaultTaxRegime,
      isExistingEpfMember: input.isExistingEpfMember,
      isPensionEligible: input.isPensionEligible,
      isEsiContinuedInPeriod: input.isEsiContinuedInPeriod,
      esiContributionPeriodRef: input.esiContributionPeriodRef ?? null,
      voluntaryPfRate: input.voluntaryPfRate ? d(input.voluntaryPfRate) : null,
      profileRevision: (existing?.profileRevision ?? 0) + 1,
      historyJson: newHistory as Prisma.InputJsonValue,
      updatedBy: auth.userId,
      ...(input.pan
        ? {
            panEncrypted: encryptStatutoryIdentifier(input.pan, 'PAN').ciphertext,
            panFingerprint: computeStatutoryFingerprint(input.pan, 'PAN'),
            panMasked: maskPan(input.pan),
          }
        : {}),
      ...(input.uan
        ? {
            uanEncrypted: encryptStatutoryIdentifier(input.uan, 'UAN').ciphertext,
            uanFingerprint: computeStatutoryFingerprint(input.uan, 'UAN'),
            uanMasked: maskUan(input.uan),
          }
        : {}),
      ...(input.esicNumber
        ? {
            esicEncrypted: encryptStatutoryIdentifier(input.esicNumber, 'ESIC').ciphertext,
            esicFingerprint: computeStatutoryFingerprint(input.esicNumber, 'ESIC'),
            esicMasked: maskEsicNumber(input.esicNumber),
          }
        : {}),
    };

    const profile = await prisma.employeeStatutoryProfile.upsert({
      where: { employeeProfileId },
      create: data,
      update: data,
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_STATUTORY_PROFILE_UPDATED',
      entityType: 'EmployeeStatutoryProfile',
      entityId: profile.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { employeeProfileId, revision: profile.profileRevision },
    });
    return maskProfile(profile);
  }

  public async getEmployeeProfile(auth: AdminAuthorizationContext, employeeProfileId: string, isSelfService: boolean) {
    if (!isSelfService) {
      await requirePhase12Scope(auth, ['HR_STATUTORY_CONFIGURATION', 'HR_STATUTORY_VERIFICATION', 'HR_STATUTORY_CALCULATION', 'HR_STATUTORY_REPORTS'], 'READ');
    }
    const profile = await prisma.employeeStatutoryProfile.findFirst({
      where: {
        organizationId: auth.organizationId,
        ...(isSelfService ? { employeeProfile: { userId: auth.userId } } : { employeeProfileId }),
      },
    });
    if (!profile) return null;
    return maskProfile(profile);
  }

  // ==========================================================================
  // Tax Declarations
  // ==========================================================================

  public async createTaxDeclaration(
    auth: AdminAuthorizationContext,
    input: { taxYear: string; taxRegime: TaxRegimeType; items: Array<{ categoryCode: string; categoryName: string; declaredAmount: string; maxEligibleCap?: string | null }> },
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const totalDeclared = input.items.reduce((s, x) => dAdd(s, x.declaredAmount), ZERO);
    try {
      const created = await prisma.employeeTaxDeclaration.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          taxYear: input.taxYear,
          taxRegime: input.taxRegime,
          totalDeclared,
          status: 'DRAFT',
          items: {
            create: input.items.map((it) => ({
              categoryCode: it.categoryCode.toUpperCase(),
              categoryName: it.categoryName,
              declaredAmount: d(it.declaredAmount),
              maxEligibleCap: it.maxEligibleCap ? d(it.maxEligibleCap) : null,
            })),
          },
        },
        include: { items: true, proofs: true },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'TAX_DECLARATION_CREATED',
        entityType: 'EmployeeTaxDeclaration',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { taxYear: input.taxYear, taxRegime: input.taxRegime },
      });
      return this.serializeDeclaration(created);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(`Tax declaration already exists for ${input.taxYear}`, 'DUPLICATE_TAX_DECLARATION');
      }
      throw err;
    }
  }

  private serializeDeclaration(decl: {
    id: string;
    organizationId: string;
    employeeProfileId: string;
    taxYear: string;
    taxRegime: TaxRegimeType;
    totalDeclared: Prisma.Decimal;
    totalApproved: Prisma.Decimal;
    totalRejected: Prisma.Decimal;
    declarationVersion: number;
    status: TaxDeclarationStatus;
    rejectionReason: string | null;
    changesNote: string | null;
    submittedAt: Date | null;
    reviewedAt: Date | null;
    items: Array<{ id: string; categoryCode: string; categoryName: string; declaredAmount: Prisma.Decimal; approvedAmount: Prisma.Decimal; rejectedAmount: Prisma.Decimal; maxEligibleCap: Prisma.Decimal | null; status: string; reviewerRemarks: string | null }>;
    proofs?: Array<{ id: string; itemId: string | null; originalFileName: string; mimeType: string; fileSize: number; createdAt: Date }>;
  }) {
    return {
      ...decl,
      totalDeclared: formatMoney(decl.totalDeclared),
      totalApproved: formatMoney(decl.totalApproved),
      totalRejected: formatMoney(decl.totalRejected),
      submittedAt: decl.submittedAt ? decl.submittedAt.toISOString() : null,
      reviewedAt: decl.reviewedAt ? decl.reviewedAt.toISOString() : null,
      items: decl.items.map((it) => ({
        ...it,
        declaredAmount: formatMoney(it.declaredAmount),
        approvedAmount: formatMoney(it.approvedAmount),
        rejectedAmount: formatMoney(it.rejectedAmount),
        maxEligibleCap: it.maxEligibleCap ? formatMoney(it.maxEligibleCap) : null,
      })),
    };
  }

  public async listMyTaxDeclarations(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.employeeTaxDeclaration.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { items: true, proofs: true },
      orderBy: { taxYear: 'desc' },
    });
    return rows.map((r) => this.serializeDeclaration(r));
  }

  public async getMyTaxDeclarationById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const row = await prisma.employeeTaxDeclaration.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { items: true, proofs: true },
    });
    if (!row) throw ApiError.notFound('Tax declaration not found', 'TAX_DECLARATION_NOT_FOUND');
    return this.serializeDeclaration(row);
  }

  public async updateMyTaxDeclaration(
    auth: AdminAuthorizationContext,
    id: string,
    input: { taxRegime?: TaxRegimeType; items?: Array<{ categoryCode: string; categoryName: string; declaredAmount: string; maxEligibleCap?: string | null }> },
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const decl = await tx.employeeTaxDeclaration.findFirst({ where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id } });
      if (!decl) throw ApiError.notFound('Tax declaration not found', 'TAX_DECLARATION_NOT_FOUND');
      if (!['DRAFT', 'CHANGES_REQUESTED'].includes(decl.status)) {
        throw ApiError.conflict(`Cannot update declaration in status ${decl.status}`, 'INVALID_STATE_TRANSITION');
      }
      if (input.items) {
        await tx.employeeTaxDeclarationItem.deleteMany({ where: { declarationId: id } });
        await tx.employeeTaxDeclarationItem.createMany({
          data: input.items.map((it) => ({
            declarationId: id,
            categoryCode: it.categoryCode.toUpperCase(),
            categoryName: it.categoryName,
            declaredAmount: d(it.declaredAmount),
            maxEligibleCap: it.maxEligibleCap ? d(it.maxEligibleCap) : null,
          })),
        });
      }
      const items = await tx.employeeTaxDeclarationItem.findMany({ where: { declarationId: id } });
      const totalDeclared = items.reduce((s, x) => dAdd(s, x.declaredAmount), ZERO);
      const updated = await tx.employeeTaxDeclaration.update({
        where: { id },
        data: { ...(input.taxRegime ? { taxRegime: input.taxRegime } : {}), totalDeclared, declarationVersion: { increment: 1 } },
        include: { items: true, proofs: true },
      });
      return this.serializeDeclaration(updated);
    });
  }

  public async submitMyTaxDeclaration(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const decl = await prisma.employeeTaxDeclaration.findFirst({ where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id } });
    if (!decl) throw ApiError.notFound('Tax declaration not found', 'TAX_DECLARATION_NOT_FOUND');
    if (!['DRAFT', 'CHANGES_REQUESTED'].includes(decl.status)) {
      throw ApiError.conflict(`Cannot submit declaration in status ${decl.status}`, 'INVALID_STATE_TRANSITION');
    }
    const updated = await prisma.employeeTaxDeclaration.update({
      where: { id },
      data: { status: 'SUBMITTED', submittedAt: new Date() },
      include: { items: true, proofs: true },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TAX_DECLARATION_SUBMITTED',
      entityType: 'EmployeeTaxDeclaration',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { taxYear: decl.taxYear },
    });
    return this.serializeDeclaration(updated);
  }

  public async uploadTaxProof(auth: AdminAuthorizationContext, declarationId: string, file: Express.Multer.File | undefined, itemId?: string) {
    if (!file) throw ApiError.validation([{ field: 'file', message: 'Proof document is required' }]);
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const decl = await prisma.employeeTaxDeclaration.findFirst({ where: { id: declarationId, organizationId: auth.organizationId, employeeProfileId: emp.id } });
    if (!decl) throw ApiError.notFound('Tax declaration not found', 'TAX_DECLARATION_NOT_FOUND');
    const encrypted = encryptPhase12Document(file.buffer, 'TAX_PROOF');
    const storageKey = `tax-proofs/${emp.id}/${declarationId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.bin`;
    await storageService.putObject({ key: storageKey, body: encrypted, contentType: 'application/octet-stream' });
    return prisma.taxDeclarationProof.create({
      data: {
        declarationId,
        itemId: itemId ?? null,
        originalFileName: file.originalname.slice(0, 180),
        storageKey,
        mimeType: file.mimetype,
        fileSize: file.size,
        contentHash: computeContentSha256(file.buffer),
        isEncrypted: true,
        uploadedBy: auth.userId,
      },
    });
  }

  public async listTaxDeclarations(auth: AdminAuthorizationContext, taxYear?: string, status?: string) {
    await requirePhase12Scope(auth, ['HR_TAX_DECLARATIONS', 'HR_TAX_DOCUMENT_VERIFICATION'], 'READ');
    const rows = await prisma.employeeTaxDeclaration.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(taxYear ? { taxYear } : {}),
        ...(status ? { status: status as TaxDeclarationStatus } : {}),
      },
      include: { items: true, proofs: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.serializeDeclaration(r));
  }

  public async getTaxDeclarationById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_TAX_DECLARATIONS', 'HR_TAX_DOCUMENT_VERIFICATION'], 'READ');
    const row = await prisma.employeeTaxDeclaration.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { items: true, proofs: true },
    });
    if (!row) throw ApiError.notFound('Tax declaration not found', 'TAX_DECLARATION_NOT_FOUND');
    return this.serializeDeclaration(row);
  }

  public async reviewTaxDeclaration(
    auth: AdminAuthorizationContext,
    id: string,
    mode: 'APPROVE' | 'REJECT' | 'CHANGES_REQUESTED',
    input: { remarks?: string | null; reason?: string; itemDecisions?: Array<{ itemId: string; approvedAmount: string; reviewerRemarks?: string | null }> },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_TAX_DOCUMENT_VERIFICATION', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const decl = await tx.employeeTaxDeclaration.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: { items: true, employeeProfile: { select: { userId: true } } },
      });
      if (!decl) throw ApiError.notFound('Tax declaration not found', 'TAX_DECLARATION_NOT_FOUND');
      if (decl.employeeProfile.userId === auth.userId) {
        throw ApiError.forbidden('You cannot verify your own tax declaration', 'SELF_APPROVAL_FORBIDDEN');
      }

      let totalApproved = ZERO;
      let totalRejected = ZERO;
      let nextStatus: TaxDeclarationStatus;

      if (mode === 'APPROVE') {
        const decMap = new Map((input.itemDecisions ?? []).map((x) => [x.itemId, x]));
        for (const it of decl.items) {
          const dec = decMap.get(it.id);
          const approved = dec ? d(dec.approvedAmount) : it.declaredAmount;
          const cap = it.maxEligibleCap;
          const effectiveApproved = cap && approved.gt(cap) ? cap : approved;
          const rejected = dMax(ZERO, dSub(it.declaredAmount, effectiveApproved));
          await tx.employeeTaxDeclarationItem.update({
            where: { id: it.id },
            data: {
              approvedAmount: effectiveApproved,
              rejectedAmount: rejected,
              status: effectiveApproved.isZero() ? 'REJECTED' : rejected.gt(ZERO) ? 'PARTIALLY_APPROVED' : 'APPROVED',
              reviewerRemarks: dec?.reviewerRemarks ?? null,
            },
          });
          totalApproved = dAdd(totalApproved, effectiveApproved);
          totalRejected = dAdd(totalRejected, rejected);
        }
        nextStatus = totalApproved.isZero() ? 'REJECTED' : totalRejected.gt(ZERO) ? 'PARTIALLY_APPROVED' : 'APPROVED';
      } else {
        nextStatus = mode === 'REJECT' ? 'REJECTED' : 'CHANGES_REQUESTED';
        totalRejected = mode === 'REJECT' ? decl.totalDeclared : ZERO;
      }

      const updated = await tx.employeeTaxDeclaration.update({
        where: { id },
        data: {
          status: nextStatus,
          totalApproved,
          totalRejected,
          rejectionReason: mode === 'REJECT' ? (input.reason ?? null) : null,
          changesNote: mode === 'CHANGES_REQUESTED' ? (input.reason ?? null) : null,
          reviewedBy: auth.userId,
          reviewedAt: new Date(),
        },
        include: { items: true, proofs: true },
      });
      await tx.taxDeclarationReview.create({
        data: { declarationId: id, action: nextStatus, actorId: auth.userId, remarks: input.remarks ?? input.reason ?? null },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: nextStatus === 'PARTIALLY_APPROVED' ? 'TAX_DECLARATION_PARTIALLY_APPROVED' : nextStatus === 'REJECTED' ? 'TAX_DECLARATION_REJECTED' : nextStatus === 'CHANGES_REQUESTED' ? 'TAX_DECLARATION_CHANGES_REQUESTED' : 'TAX_DECLARATION_APPROVED',
          entityType: 'EmployeeTaxDeclaration',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { taxYear: decl.taxYear, totalApproved: formatMoney(totalApproved) },
        },
        tx,
      );
      return this.serializeDeclaration(updated);
    });
  }

  // ==========================================================================
  // Statutory Calculation Engine & Payroll Integration
  // ==========================================================================

  public async processCalculation(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      payrollPeriodId?: string | null;
      periodStart: string;
      periodEnd: string;
      allowSyntheticRules: boolean;
      persistExternalInputs: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_STATUTORY_CALCULATION', 'WRITE');
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      include: {
        statutoryProfile: true,
        salaryAssignments: {
          where: { status: 'ACTIVE', effectiveFrom: { lte: parseIsoDateOnly(input.periodEnd) } },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
      },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const taxYear = resolveIndianTaxYear(input.periodStart);
    const periodStartDate = parseIsoDateOnly(input.periodStart);
    const activeAssign = emp.salaryAssignments[0] ?? null;
    const monthlyGross = activeAssign?.monthlyGross ?? ZERO;
    const stateCode = emp.statutoryProfile?.jurisdictionStateCode ?? null;
    const allowSynthetic = input.allowSyntheticRules && !env.IS_PRODUCTION;

    // Resolve published rules valid for this date
    const rules = await prisma.statutoryRuleVersion.findMany({
      where: {
        organizationId: auth.organizationId,
        status: 'PUBLISHED',
        effectiveFrom: { lte: periodStartDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStartDate } }],
        ...(allowSynthetic ? {} : { isSyntheticTestRule: false, verificationState: 'VERIFIED' }),
      },
      include: { scheme: true, rateSlabs: { orderBy: { slabOrder: 'asc' } }, wageBaseRules: true },
      orderBy: { versionNumber: 'desc' },
    });

    const blockingReasons: string[] = [];
    if (!activeAssign) blockingReasons.push('MISSING_ACTIVE_SALARY_ASSIGNMENT');
    if (rules.length === 0) blockingReasons.push('MISSING_VERIFIED_STATUTORY_RULES');

    // Derive component breakdown from snapshot or monthlyGross fallback
    const snap = (activeAssign?.calculationSnapshot ?? null) as { lines?: Array<{ componentCode: string; roundedAmount: string }> } | null;
    const wageComponents = snap?.lines?.map((l) => ({ componentCode: l.componentCode, amount: l.roundedAmount })) ?? [
      { componentCode: 'BASIC', amount: monthlyGross },
    ];

    let totalEmployeeDed = ZERO;
    let totalEmployerCost = ZERO;
    let gratuityEst = ZERO;
    let statutoryBonusEst = ZERO;
    let tdsMonthly = ZERO;
    let tdsExplanation: Record<string, unknown> | null = null;
    const contribRows: Array<{
      ruleVersionId: string;
      schemeType: StatutorySchemeType;
      wageBase: Prisma.Decimal;
      employeeAmount: Prisma.Decimal;
      employerAmount: Prisma.Decimal;
      epsAmount: Prisma.Decimal;
      edliAmount: Prisma.Decimal;
      adminChargesAmount: Prisma.Decimal;
      breakdownJson: Prisma.InputJsonValue;
      externalCode: string;
    }> = [];

    for (const rule of rules) {
      const sType = rule.scheme.schemeType;
      const wageBaseRes = rule.wageBaseRules.length > 0
        ? computeStatutoryWageBase(wageComponents, rule.wageBaseRules)
        : { wageBase: monthlyGross, included: [], excluded: [] };

      if (sType === 'EPF' && rule.employeeRate && rule.employerRate) {
        const epf = calculateEpfContributions({
          rawWageBase: wageBaseRes.wageBase,
          wageCeiling: rule.wageCeiling,
          employeeRate: rule.employeeRate,
          employerRate: rule.employerRate,
          epsAllocationRate: rule.epsAllocationRate,
          epsWageCeiling: rule.epsWageCeiling,
          edliRate: rule.edliRate,
          adminChargeRate: rule.adminChargeRate,
          voluntaryEmployeeRate: emp.statutoryProfile?.voluntaryPfRate,
          isExistingMember: emp.statutoryProfile?.isExistingEpfMember ?? false,
          isPensionEligible: emp.statutoryProfile?.isPensionEligible ?? false,
        });
        totalEmployeeDed = dAdd(totalEmployeeDed, epf.employeeEpf);
        totalEmployerCost = dAdd(totalEmployerCost, epf.totalEmployerCost);
        contribRows.push({
          ruleVersionId: rule.id,
          schemeType: sType,
          wageBase: epf.contributionBase,
          employeeAmount: epf.employeeEpf,
          employerAmount: epf.employerEpf,
          epsAmount: epf.employerEps,
          edliAmount: epf.edliAmount,
          adminChargesAmount: epf.adminChargesAmount,
          breakdownJson: { contributionBase: formatMoney(epf.contributionBase), employeeEpf: formatMoney(epf.employeeEpf), employerEpf: formatMoney(epf.employerEpf), employerEps: formatMoney(epf.employerEps) },
          externalCode: `EPF_${input.periodStart.slice(0, 7)}`,
        });
      } else if (sType === 'ESI' && rule.employeeRate && rule.employerRate) {
        const esi = calculateEsiContributions({
          wageBase: wageBaseRes.wageBase,
          wageCeiling: rule.wageCeiling,
          employeeRate: rule.employeeRate,
          employerRate: rule.employerRate,
          isContinuedInContributionPeriod: emp.statutoryProfile?.isEsiContinuedInPeriod ?? false,
        });
        if (esi.covered) {
          totalEmployeeDed = dAdd(totalEmployeeDed, esi.employeeEsi);
          totalEmployerCost = dAdd(totalEmployerCost, esi.employerEsi);
          contribRows.push({
            ruleVersionId: rule.id,
            schemeType: sType,
            wageBase: esi.wageBase,
            employeeAmount: esi.employeeEsi,
            employerAmount: esi.employerEsi,
            epsAmount: ZERO,
            edliAmount: ZERO,
            adminChargesAmount: ZERO,
            breakdownJson: { covered: true, employeeEsi: formatMoney(esi.employeeEsi), employerEsi: formatMoney(esi.employerEsi) },
            externalCode: `ESI_${input.periodStart.slice(0, 7)}`,
          });
        }
      } else if (sType === 'PROFESSIONAL_TAX' || sType === 'LABOUR_WELFARE_FUND') {
        if (!stateCode) {
          blockingReasons.push(`UNRESOLVED_STATE_JURISDICTION_FOR_${sType}`);
          continue;
        }
        if (rule.stateCode && rule.stateCode !== stateCode) continue;
        const slab = calculateFixedSlabContribution(wageBaseRes.wageBase, rule.rateSlabs);
        if (slab.matched) {
          totalEmployeeDed = dAdd(totalEmployeeDed, slab.employeeAmount);
          totalEmployerCost = dAdd(totalEmployerCost, slab.employerAmount);
          contribRows.push({
            ruleVersionId: rule.id,
            schemeType: sType,
            wageBase: wageBaseRes.wageBase,
            employeeAmount: slab.employeeAmount,
            employerAmount: slab.employerAmount,
            epsAmount: ZERO,
            edliAmount: ZERO,
            adminChargesAmount: ZERO,
            breakdownJson: { stateCode, employeeAmount: formatMoney(slab.employeeAmount), employerAmount: formatMoney(slab.employerAmount) },
            externalCode: `${sType}_${stateCode}_${input.periodStart.slice(0, 7)}`,
          });
        }
      } else if (sType === 'GRATUITY') {
        const years = Math.floor(diffWholeMonths(emp.joiningDate, parseIsoDateOnly(input.periodEnd)) / 12);
        const g = calculateGratuityLiability({
          lastDrawnWageBase: wageBaseRes.wageBase,
          serviceYearsCompleted: years,
          minEligibilityYears: 5,
          ceiling: rule.maxContribution,
        });
        gratuityEst = g.estimatedLiability;
      } else if (sType === 'STATUTORY_BONUS' && rule.employerRate) {
        const b = calculateStatutoryBonus({
          monthlyWage: wageBaseRes.wageBase,
          wageCeiling: rule.wageCeiling,
          bonusRatePercent: rule.employerRate,
          monthsWorked: 12,
        });
        statutoryBonusEst = b.estimatedBonus;
      } else if (sType === 'TDS' && rule.taxYear === taxYear && rule.rateSlabs.length > 0) {
        const approvedDecl = await prisma.employeeTaxDeclaration.findFirst({
          where: { organizationId: auth.organizationId, employeeProfileId: emp.id, taxYear, status: { in: ['APPROVED', 'PARTIALLY_APPROVED', 'LOCKED'] } },
        });
        const prevTax = await prisma.employeePreviousEmployerTaxRecord.findFirst({
          where: { organizationId: auth.organizationId, employeeProfileId: emp.id, taxYear, isVerified: true },
        });
        const tds = calculateProgressiveAnnualTds({
          taxYear,
          taxRegime: rule.taxRegime ?? 'NEW_REGIME',
          projectedAnnualIncome: dMul(monthlyGross, 12),
          previousEmployerIncome: prevTax?.taxableIncome ?? ZERO,
          previousEmployerTds: prevTax?.tdsDeducted ?? ZERO,
          standardDeduction: rule.standardDeduction ?? ZERO,
          approvedDeclarations: approvedDecl?.totalApproved ?? ZERO,
          slabs: rule.rateSlabs.map((s) => ({ minAmount: s.minAmount, maxAmount: s.maxAmount, ratePercentage: s.ratePercentage ?? ZERO })),
          rebateIncomeLimit: rule.rebateIncomeLimit,
          rebateMaxAmount: rule.rebateMaxAmount,
          surchargeSlabs: Array.isArray(rule.surchargeSlabsJson) ? (rule.surchargeSlabsJson as Array<{ minIncome: string; maxIncome?: string | null; ratePercentage: string }>) : [],
          cessRatePercent: rule.cessRate ?? ZERO,
          remainingPayrollMonths: 12,
        });
        tdsMonthly = d(tds.currentPayrollTds);
        tdsExplanation = tds;
        totalEmployeeDed = dAdd(totalEmployeeDed, tdsMonthly);
        contribRows.push({
          ruleVersionId: rule.id,
          schemeType: 'TDS',
          wageBase: dMul(monthlyGross, 12),
          employeeAmount: tdsMonthly,
          employerAmount: ZERO,
          epsAmount: ZERO,
          edliAmount: ZERO,
          adminChargesAmount: ZERO,
          breakdownJson: tds,
          externalCode: `TDS_${input.periodStart.slice(0, 7)}`,
        });
      }
    }

    const saved = await prisma.$transaction(async (tx) => {
      const calc = await tx.statutoryCalculation.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          payrollPeriodId: input.payrollPeriodId ?? null,
          taxYear,
          periodStart: periodStartDate,
          periodEnd: parseIsoDateOnly(input.periodEnd),
          totalEmployeeDed,
          totalEmployerCost,
          gratuityEstimate: gratuityEst,
          statutoryBonusEst,
          tdsMonthlyAmount: tdsMonthly,
          tdsExplanationJson: tdsExplanation ? (tdsExplanation as Prisma.InputJsonValue) : undefined,
          wageBaseSnapshot: { components: wageComponents.map((w) => ({ code: w.componentCode, amount: formatMoney(w.amount) })) },
          blockingReasons,
          hasBlockers: blockingReasons.length > 0,
          isSyntheticPreview: allowSynthetic,
          calculatedBy: auth.userId,
        },
      });

      const branchId = input.persistExternalInputs
        ? await resolveEmployeePayrollBranch(auth.organizationId, emp.id, tx).catch(() => null)
        : null;

      for (const row of contribRows) {
        await tx.statutoryContribution.create({
          data: {
            organizationId: auth.organizationId,
            calculationId: calc.id,
            employeeProfileId: emp.id,
            ruleVersionId: row.ruleVersionId,
            schemeType: row.schemeType,
            wageBase: row.wageBase,
            employeeAmount: row.employeeAmount,
            employerAmount: row.employerAmount,
            epsAmount: row.epsAmount,
            edliAmount: row.edliAmount,
            adminChargesAmount: row.adminChargesAmount,
            breakdownJson: row.breakdownJson,
            externalInputRef: row.externalCode,
          },
        });

        if (input.persistExternalInputs && input.payrollPeriodId && !allowSynthetic) {
          if (row.employeeAmount.gt(ZERO)) {
            await phase12PayrollIntegrationService.upsertExternalInput(tx, {
              organizationId: auth.organizationId,
              employeeProfileId: emp.id,
              payrollPeriodId: input.payrollPeriodId,
              payrollBranchId: branchId,
              category:
                row.schemeType === 'EPF' ? 'EMPLOYEE_EPF' :
                row.schemeType === 'ESI' ? 'EMPLOYEE_ESI' :
                row.schemeType === 'TDS' ? 'TDS' :
                row.schemeType === 'PROFESSIONAL_TAX' ? 'PROFESSIONAL_TAX' : 'LABOUR_WELFARE_EMPLOYEE',
              inputCode: `${row.externalCode}_EMP`,
              inputName: `${row.schemeType} Employee Contribution`,
              affectsNetPay: true,
              isDeduction: true,
              isRequired: true,
              amount: row.employeeAmount,
              status: 'VERIFIED',
              sourceModule: 'PHASE_12_STATUTORY',
              externalRefId: calc.id,
              statutoryRuleVersionId: row.ruleVersionId,
              verifiedBy: auth.userId,
            });
          }
          const totalEmpr = dAdd(dAdd(row.employerAmount, row.epsAmount), dAdd(row.edliAmount, row.adminChargesAmount));
          if (totalEmpr.gt(ZERO)) {
            await phase12PayrollIntegrationService.upsertExternalInput(tx, {
              organizationId: auth.organizationId,
              employeeProfileId: emp.id,
              payrollPeriodId: input.payrollPeriodId,
              payrollBranchId: branchId,
              category:
                row.schemeType === 'EPF' ? 'EMPLOYER_EPF' :
                row.schemeType === 'ESI' ? 'EMPLOYER_ESI' : 'LABOUR_WELFARE_EMPLOYER',
              inputCode: `${row.externalCode}_EMPR`,
              inputName: `${row.schemeType} Employer Contribution`,
              affectsNetPay: false,
              isDeduction: false,
              isRequired: true,
              amount: totalEmpr,
              status: 'VERIFIED',
              sourceModule: 'PHASE_12_STATUTORY',
              externalRefId: calc.id,
              statutoryRuleVersionId: row.ruleVersionId,
              verifiedBy: auth.userId,
            });
          }
        }
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'STATUTORY_CALCULATION_PROCESSED',
          entityType: 'StatutoryCalculation',
          entityId: calc.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: emp.id, taxYear, hasBlockers: calc.hasBlockers },
        },
        tx,
      );

      return calc;
    });

    return {
      ...saved,
      totalEmployeeDed: formatMoney(saved.totalEmployeeDed),
      totalEmployerCost: formatMoney(saved.totalEmployerCost),
      gratuityEstimate: formatMoney(saved.gratuityEstimate),
      statutoryBonusEst: formatMoney(saved.statutoryBonusEst),
      tdsMonthlyAmount: formatMoney(saved.tdsMonthlyAmount),
      contributions: contribRows.map((c) => ({
        schemeType: c.schemeType,
        wageBase: formatMoney(c.wageBase),
        employeeAmount: formatMoney(c.employeeAmount),
        employerAmount: formatMoney(c.employerAmount),
        epsAmount: formatMoney(c.epsAmount),
        edliAmount: formatMoney(c.edliAmount),
        adminChargesAmount: formatMoney(c.adminChargesAmount),
      })),
    };
  }

  public async getCalculationById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_STATUTORY_CALCULATION', 'HR_STATUTORY_REPORTS'], 'READ');
    const row = await prisma.statutoryCalculation.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { contributions: true },
    });
    if (!row) throw ApiError.notFound('Statutory calculation not found', 'CALCULATION_NOT_FOUND');
    return row;
  }

  public async getEmployeeContributions(auth: AdminAuthorizationContext, employeeProfileId: string, isSelfService: boolean) {
    if (!isSelfService) {
      await requirePhase12Scope(auth, ['HR_STATUTORY_CALCULATION', 'HR_STATUTORY_REPORTS'], 'READ');
    }
    const rows = await prisma.statutoryContribution.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(isSelfService ? { employeeProfile: { userId: auth.userId } } : { employeeProfileId }),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      ...r,
      wageBase: formatMoney(r.wageBase),
      employeeAmount: formatMoney(r.employeeAmount),
      employerAmount: formatMoney(r.employerAmount),
      epsAmount: formatMoney(r.epsAmount),
      edliAmount: formatMoney(r.edliAmount),
      adminChargesAmount: formatMoney(r.adminChargesAmount),
    }));
  }

  public async getEmployeeTaxComputation(auth: AdminAuthorizationContext, employeeProfileId: string, isSelfService: boolean) {
    if (!isSelfService) {
      await requirePhase12Scope(auth, ['HR_STATUTORY_CALCULATION', 'HR_STATUTORY_REPORTS'], 'READ');
    }
    const calc = await prisma.statutoryCalculation.findFirst({
      where: {
        organizationId: auth.organizationId,
        ...(isSelfService ? { employeeProfile: { userId: auth.userId } } : { employeeProfileId }),
        tdsExplanationJson: { not: undefined },
      },
      orderBy: { createdAt: 'desc' },
    });
    return calc?.tdsExplanationJson ?? null;
  }

  public async getMyAnnualTaxSummaryPdf(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const org = await prisma.organization.findUnique({ where: { id: auth.organizationId }, select: { name: true } });
    const prof = await prisma.employeeStatutoryProfile.findUnique({ where: { employeeProfileId: emp.id } });
    const calc = await prisma.statutoryCalculation.findFirst({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      orderBy: { createdAt: 'desc' },
    });
    const exp = (calc?.tdsExplanationJson ?? {}) as Record<string, string | Array<{ from: string; to: string; rate: string; taxableSlice: string; tax: string }>>;
    const strField = (val: unknown, fallback: string): string => (typeof val === 'string' ? val : fallback);
    const pdf = await generateAnnualTaxSummaryPdf({
      organizationName: org?.name ?? 'Organization',
      taxYear: calc?.taxYear ?? resolveIndianTaxYear(getTodayIsoDateUtc()),
      taxRegime: strField(exp.taxRegime, prof?.defaultTaxRegime ?? 'NEW_REGIME'),
      employeeName: emp.user.fullName,
      employeeCode: emp.employeeCode,
      maskedPan: prof?.panMasked ?? 'NOT_PROVIDED',
      projectedAnnualIncome: strField(exp.projectedAnnualIncome, '0.00'),
      previousEmployerIncome: strField(exp.previousEmployerIncome, '0.00'),
      standardDeduction: strField(exp.standardDeduction, '0.00'),
      approvedDeclarations: strField(exp.approvedDeclarations, '0.00'),
      taxableIncome: strField(exp.taxableIncome, '0.00'),
      taxBeforeRebate: strField(exp.taxBeforeRebate, '0.00'),
      rebate: strField(exp.rebate, '0.00'),
      surcharge: strField(exp.surcharge, '0.00'),
      cess: strField(exp.cess, '0.00'),
      totalEstimatedTax: strField(exp.totalEstimatedTax, '0.00'),
      alreadyDeductedTax: strField(exp.alreadyDeductedTax, '0.00'),
      remainingLiability: strField(exp.remainingLiability, '0.00'),
      generatedDateIso: getTodayIsoDateUtc(),
      slabBreakdown: Array.isArray(exp.slabBreakdown) ? exp.slabBreakdown : [],
    });
    return { buffer: pdf, filename: `annual-tax-summary-${emp.employeeCode}.pdf` };
  }

  // ==========================================================================
  // Compliance Calendar & Obligations
  // ==========================================================================

  public async getComplianceCalendar(auth: AdminAuthorizationContext) {
    await requirePhase12Scope(auth, ['HR_COMPLIANCE_CALENDAR', 'HR_STATUTORY_REPORTS'], 'READ');
    return prisma.complianceCalendar.findMany({
      where: { organizationId: auth.organizationId },
      include: { obligations: { orderBy: { dueDate: 'asc' } } },
      orderBy: { financialYear: 'desc' },
    });
  }

  public async listObligations(auth: AdminAuthorizationContext) {
    await requirePhase12Scope(auth, ['HR_COMPLIANCE_CALENDAR', 'HR_STATUTORY_REPORTS'], 'READ');
    const today = getTodayIsoDateUtc();
    const rows = await prisma.complianceObligation.findMany({
      where: { organizationId: auth.organizationId },
      include: { scheme: true, payments: true },
      orderBy: { dueDate: 'asc' },
    });
    return rows.map((o) => ({
      ...o,
      dueDate: formatDateOnly(o.dueDate),
      isOverdue: !['COMPLETED', 'FILED', 'PAYMENT_RECORDED', 'NOT_APPLICABLE'].includes(o.status) && formatDateOnly(o.dueDate) < today,
      calculatedLiability: formatMoney(o.calculatedLiability),
      paidAmount: formatMoney(o.paidAmount),
      outstandingAmount: formatMoney(o.outstandingAmount),
    }));
  }

  public async getObligationById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_COMPLIANCE_CALENDAR', 'HR_STATUTORY_REPORTS'], 'READ');
    const o = await prisma.complianceObligation.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { scheme: true, payments: true, documents: true, reminders: true },
    });
    if (!o) throw ApiError.notFound('Compliance obligation not found', 'OBLIGATION_NOT_FOUND');
    return {
      ...o,
      dueDate: formatDateOnly(o.dueDate),
      calculatedLiability: formatMoney(o.calculatedLiability),
      paidAmount: formatMoney(o.paidAmount),
      outstandingAmount: formatMoney(o.outstandingAmount),
    };
  }

  public async recordObligationPayment(
    auth: AdminAuthorizationContext,
    obligationId: string,
    input: { amount: string; paymentDate: string; paymentReference: string; challanReference?: string | null; idempotencyKey: string; remarks?: string | null },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_COMPLIANCE_CALENDAR', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const existing = await tx.complianceObligationPayment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (existing) return existing;

      const obl = await tx.complianceObligation.findFirst({ where: { id: obligationId, organizationId: auth.organizationId } });
      if (!obl) throw ApiError.notFound('Compliance obligation not found', 'OBLIGATION_NOT_FOUND');

      const amt = d(input.amount);
      const pay = await tx.complianceObligationPayment.create({
        data: {
          obligationId,
          amount: amt,
          paymentDate: parseIsoDateOnly(input.paymentDate),
          paymentReference: input.paymentReference,
          challanReference: input.challanReference ?? null,
          remarks: input.remarks ?? null,
          idempotencyKey: input.idempotencyKey,
          recordedBy: auth.userId,
        },
      });
      const newPaid = dAdd(obl.paidAmount, amt);
      const newOut = dMax(ZERO, dSub(obl.calculatedLiability, newPaid));
      // Payment recording is strictly separated from return filing!
      const nextStatus = newOut.isZero()
        ? obl.filingAcknowledgment ? 'COMPLETED' : 'PAYMENT_RECORDED'
        : 'PARTIALLY_PAID';
      await tx.complianceObligation.update({
        where: { id: obligationId },
        data: {
          paidAmount: newPaid,
          outstandingAmount: newOut,
          paymentReference: input.paymentReference,
          challanReference: input.challanReference ?? obl.challanReference,
          status: nextStatus,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'COMPLIANCE_OBLIGATION_PAYMENT_RECORDED',
          entityType: 'ComplianceObligation',
          entityId: obligationId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { amount: formatMoney(amt), status: nextStatus },
        },
        tx,
      );
      return { ...pay, amount: formatMoney(pay.amount), obligationStatus: nextStatus };
    });
  }

  public async recordFilingAcknowledgment(
    auth: AdminAuthorizationContext,
    obligationId: string,
    input: { filingAcknowledgment: string; filingDate: string },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_COMPLIANCE_CALENDAR', 'WRITE');
    const obl = await prisma.complianceObligation.findFirst({ where: { id: obligationId, organizationId: auth.organizationId } });
    if (!obl) throw ApiError.notFound('Compliance obligation not found', 'OBLIGATION_NOT_FOUND');
    // Only mark COMPLETED if liability is fully paid AND filing ack recorded
    const nextStatus = obl.outstandingAmount.isZero() ? 'COMPLETED' : 'FILED';
    const updated = await prisma.complianceObligation.update({
      where: { id: obligationId },
      data: {
        filingAcknowledgment: input.filingAcknowledgment,
        filingDate: parseIsoDateOnly(input.filingDate),
        status: nextStatus,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'COMPLIANCE_OBLIGATION_FILING_RECORDED',
      entityType: 'ComplianceObligation',
      entityId: obligationId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { filingAcknowledgment: input.filingAcknowledgment, status: nextStatus },
    });
    return updated;
  }

  public async reconcileObligation(auth: AdminAuthorizationContext, obligationId: string, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_COMPLIANCE_CALENDAR', 'WRITE');
    const obl = await prisma.complianceObligation.findFirst({
      where: { id: obligationId, organizationId: auth.organizationId },
      include: { payments: true },
    });
    if (!obl) throw ApiError.notFound('Compliance obligation not found', 'OBLIGATION_NOT_FOUND');
    const sumPaid = obl.payments.reduce((s, p) => dAdd(s, p.amount), ZERO);
    const out = dMax(ZERO, dSub(obl.calculatedLiability, sumPaid));
    const balanced = sumPaid.eq(obl.paidAmount) && out.isZero() && Boolean(obl.filingAcknowledgment);
    const updated = await prisma.complianceObligation.update({
      where: { id: obligationId },
      data: { reconciledAt: new Date(), reconciledBy: auth.userId, paidAmount: sumPaid, outstandingAmount: out },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'COMPLIANCE_OBLIGATION_RECONCILED',
      entityType: 'ComplianceObligation',
      entityId: obligationId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { balanced },
    });
    return { obligationId, balanced, paidAmount: formatMoney(sumPaid), outstandingAmount: formatMoney(out), status: updated.status };
  }

  public async getComplianceDashboard(auth: AdminAuthorizationContext) {
    await requirePhase12Scope(auth, ['HR_COMPLIANCE_CALENDAR', 'HR_STATUTORY_REPORTS'], 'READ');
    const today = getTodayIsoDateUtc();
    const obls = await prisma.complianceObligation.findMany({ where: { organizationId: auth.organizationId } });
    const contribs = await prisma.statutoryContribution.findMany({ where: { organizationId: auth.organizationId } });
    let empContrib = ZERO;
    let emprContrib = ZERO;
    let tdsDed = ZERO;
    for (const c of contribs) {
      if (c.schemeType === 'TDS') tdsDed = dAdd(tdsDed, c.employeeAmount);
      else empContrib = dAdd(empContrib, c.employeeAmount);
      emprContrib = dAdd(emprContrib, dAdd(dAdd(c.employerAmount, c.epsAmount), dAdd(c.edliAmount, c.adminChargesAmount)));
    }
    let outstanding = ZERO;
    let overdueCount = 0;
    let upcomingCount = 0;
    for (const o of obls) {
      outstanding = dAdd(outstanding, o.outstandingAmount);
      if (!['COMPLETED', 'FILED', 'PAYMENT_RECORDED', 'NOT_APPLICABLE'].includes(o.status)) {
        if (formatDateOnly(o.dueDate) < today) overdueCount += 1;
        else upcomingCount += 1;
      }
    }
    return {
      employeeContributions: formatMoney(empContrib),
      employerContributions: formatMoney(emprContrib),
      taxDeducted: formatMoney(tdsDed),
      outstandingComplianceLiabilities: formatMoney(outstanding),
      overdueObligations: overdueCount,
      upcomingComplianceDeadlines: upcomingCount,
    };
  }

  public async exportComplianceReport(auth: AdminAuthorizationContext, format: 'csv' | 'xlsx') {
    await requirePhase12Scope(auth, ['HR_STATUTORY_REPORTS', 'HR_FINANCIAL_REPORT_EXPORT'], 'READ');
    const rows = await this.listObligations(auth);
    const cols = [
      { key: 'obligationType' as const, header: 'Obligation Type', width: 22 },
      { key: 'stateCode' as const, header: 'State', width: 10 },
      { key: 'periodKey' as const, header: 'Period', width: 14 },
      { key: 'dueDate' as const, header: 'Due Date', width: 14 },
      { key: 'calculatedLiability' as const, header: 'Liability', width: 16 },
      { key: 'paidAmount' as const, header: 'Paid', width: 16 },
      { key: 'outstandingAmount' as const, header: 'Outstanding', width: 16 },
      { key: 'status' as const, header: 'Status', width: 20 },
    ];
    if (format === 'csv') {
      return {
        buffer: buildCsvBuffer(cols, rows as unknown as Array<Record<string, unknown>>),
        filename: 'compliance-report-internal-working.csv',
        mimeType: 'text/csv; charset=utf-8',
      };
    }
    return {
      buffer: await buildXlsxBuffer('Compliance Calendar (Working)', cols, rows as unknown as Array<Record<string, unknown>>),
      filename: 'compliance-report-internal-working.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
}

export const statutoryService = new StatutoryService();
