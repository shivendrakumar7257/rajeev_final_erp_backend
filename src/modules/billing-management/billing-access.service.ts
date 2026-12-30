import type { BillingCapability, ReceptionCapability } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { auditService } from '../audit/audit.service.js';
import { receptionAccessService } from '../receptionist-management/reception-access.service.js';
import { DEFAULT_BILLING_CURRENCY, DEFAULT_BILLING_TIMEZONE, money, UUID_REGEX } from './billing.constants.js';

/**
 * Receptionist fallback ONLY allows operational front-desk capabilities —
 * NEVER refund approval, discount approval, voiding invoices, or cash adjustments!
 */
const RECEPTION_BILLING_FALLBACK: Partial<Record<BillingCapability, ReceptionCapability>> = {
  BILLING_FEE_PREVIEW: 'RECEPTION_FEE_VIEW',
  BILLING_INVOICE_READ: 'RECEPTION_PAYMENT_HISTORY_READ',
  BILLING_PAYMENT_COLLECT: 'RECEPTION_PAYMENT_COLLECT',
  BILLING_PAYMENT_READ: 'RECEPTION_PAYMENT_HISTORY_READ',
  BILLING_RECEIPT_PRINT: 'RECEPTION_RECEIPT_PRINT',
  BILLING_DISCOUNT_REQUEST: 'RECEPTION_DISCOUNT_REQUEST',
  BILLING_REFUND_REQUEST: 'RECEPTION_REFUND_REQUEST',
};

export class BillingAccessService {
  public async getConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    if (!UUID_REGEX.test(organizationId)) return null;
    return db.billingConfiguration.findUnique({
      where: { organizationId },
      include: { erpModule: { select: { id: true, moduleName: true } } },
    });
  }

  public async requireConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    const cfg = await this.getConfiguration(organizationId, db);
    if (!cfg) {
      throw ApiError.conflict(
        'Billing module is not configured for this organization. Super Admin must bind an ERP module first.',
        'BILLING_MODULE_NOT_CONFIGURED',
      );
    }
    return cfg;
  }

  public async configureModule(
    auth: AdminAuthorizationContext,
    input: {
      erpModuleId: string;
      invoicePrefix?: string;
      receiptPrefix?: string;
      refundPrefix?: string;
      creditNotePrefix?: string;
      financialYearStartMonth?: number;
      currency?: string;
      organizationLegalName?: string;
      billingAddress?: string;
      gstRegistrationNumber?: string;
      receiptFooter?: string;
      invoiceTerms?: string;
      allowPartialPayments?: boolean;
      allowAdvancePayments?: boolean;
      autoIssueOnBooking?: boolean;
      discountApprovalThreshold?: string | number;
      refundApprovalThreshold?: string | number;
      maxSelfDiscountPercent?: string | number;
      defaultTimezone?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
    return prisma.$transaction(async (tx) => {
      const mod = await tx.erpModule.findFirst({
        where: { id: input.erpModuleId, organizationId: auth.organizationId },
        select: { id: true },
      });
      if (!mod) throw ApiError.notFound('ERP module not found', 'ERP_MODULE_NOT_FOUND');

      const existing = await tx.billingConfiguration.findUnique({ where: { organizationId: auth.organizationId } });
      const data = {
        erpModuleId: input.erpModuleId,
        ...(input.invoicePrefix !== undefined ? { invoicePrefix: input.invoicePrefix.trim().toUpperCase() } : {}),
        ...(input.receiptPrefix !== undefined ? { receiptPrefix: input.receiptPrefix.trim().toUpperCase() } : {}),
        ...(input.refundPrefix !== undefined ? { refundPrefix: input.refundPrefix.trim().toUpperCase() } : {}),
        ...(input.creditNotePrefix !== undefined ? { creditNotePrefix: input.creditNotePrefix.trim().toUpperCase() } : {}),
        ...(input.financialYearStartMonth !== undefined ? { financialYearStartMonth: input.financialYearStartMonth } : {}),
        ...(input.currency !== undefined ? { currency: input.currency.trim().toUpperCase() } : {}),
        ...(input.organizationLegalName !== undefined ? { organizationLegalName: input.organizationLegalName } : {}),
        ...(input.billingAddress !== undefined ? { billingAddress: input.billingAddress } : {}),
        ...(input.gstRegistrationNumber !== undefined ? { gstRegistrationNumber: input.gstRegistrationNumber } : {}),
        ...(input.receiptFooter !== undefined ? { receiptFooter: input.receiptFooter } : {}),
        ...(input.invoiceTerms !== undefined ? { invoiceTerms: input.invoiceTerms } : {}),
        ...(input.allowPartialPayments !== undefined ? { allowPartialPayments: input.allowPartialPayments } : {}),
        ...(input.allowAdvancePayments !== undefined ? { allowAdvancePayments: input.allowAdvancePayments } : {}),
        ...(input.autoIssueOnBooking !== undefined ? { autoIssueOnBooking: input.autoIssueOnBooking } : {}),
        ...(input.discountApprovalThreshold !== undefined
          ? { discountApprovalThreshold: money(input.discountApprovalThreshold) }
          : {}),
        ...(input.refundApprovalThreshold !== undefined
          ? { refundApprovalThreshold: money(input.refundApprovalThreshold) }
          : {}),
        ...(input.maxSelfDiscountPercent !== undefined ? { maxSelfDiscountPercent: money(input.maxSelfDiscountPercent) } : {}),
        ...(input.defaultTimezone !== undefined ? { defaultTimezone: input.defaultTimezone } : {}),
      };

      const cfg = existing
        ? await tx.billingConfiguration.update({
            where: { id: existing.id },
            data: { ...data, version: { increment: 1 }, updatedBy: auth.userId },
          })
        : await tx.billingConfiguration.create({
            data: {
              organizationId: auth.organizationId,
              currency: DEFAULT_BILLING_CURRENCY,
              defaultTimezone: DEFAULT_BILLING_TIMEZONE,
              ...data,
              configuredBy: auth.userId,
            },
          });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: existing ? 'BILLING_CONFIGURATION_UPDATED' : 'BILLING_CONFIGURATION_CREATED',
          entityType: 'BillingConfiguration',
          entityId: cfg.id,
          requestId: meta.requestId,
        },
        tx,
      );
      return cfg;
    });
  }

  public async grantCapability(
    auth: AdminAuthorizationContext,
    input: {
      userId: string;
      branchId?: string | null;
      capability: BillingCapability;
      canRead: boolean;
      canWrite: boolean;
      isDeny?: boolean;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
    const grant = await prisma.billingPermissionGrant.create({
      data: {
        organizationId: auth.organizationId,
        userId: input.userId,
        branchId: input.branchId ?? null,
        capability: input.capability,
        canRead: input.isDeny ? false : input.canRead,
        canWrite: input.isDeny ? false : input.canWrite,
        isDeny: input.isDeny ?? false,
        grantedBy: auth.userId,
        reason: input.reason ?? null,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BILLING_CAPABILITY_GRANTED',
      entityType: 'BillingPermissionGrant',
      entityId: grant.id,
      requestId: meta.requestId,
      metadata: { targetUserId: input.userId, capability: input.capability },
    });
    return grant;
  }

  public async assertCapability(
    auth: AdminAuthorizationContext,
    capability: BillingCapability,
    action: 'READ' | 'WRITE' = 'READ',
    branchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    if (auth.isSuperAdmin) return;

    const grants = await db.billingPermissionGrant.findMany({
      where: {
        organizationId: auth.organizationId,
        userId: auth.userId,
        capability,
        revokedAt: null,
        OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])],
      },
    });
    if (grants.some((g) => g.isDeny)) {
      throw ApiError.forbidden(`Explicitly denied billing capability: ${capability}`, 'BILLING_FORBIDDEN');
    }
    if (grants.some((g) => (action === 'WRITE' ? g.canWrite : g.canRead || g.canWrite))) {
      return;
    }

    const mappedRec = RECEPTION_BILLING_FALLBACK[capability];
    if (mappedRec) {
      const ok = await receptionAccessService.hasCapability(
        auth.userId,
        auth.organizationId,
        mappedRec,
        action,
        branchId,
        db,
      );
      if (ok) return;
    }

    throw ApiError.forbidden(
      `Missing required billing capability: ${capability} (${action})`,
      'BILLING_FORBIDDEN',
    );
  }
}

export const billingAccessService = new BillingAccessService();
