import { Prisma } from '@prisma/client';
import type { DiscountType, DoctorConsultationMode } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { consultationFeesService } from '../doctor-management/consultation-fees/consultation-fees.service.js';
import { billingAccessService } from './billing-access.service.js';
import {
  buildPagination,
  formatDateOnly,
  formatMoney,
  getTodayIsoDateInTimezone,
  isPrismaUniqueError,
  money,
  nextBillingNumber,
  parseIsoDateOnly,
  toDecimal,
} from './billing.constants.js';

export class BillingInvoicesService {
  /**
   * Backend-authoritative fee preview reusing Phase 16 consultation fee resolution
   * + approved configurable tax rules (never trusts frontend amounts).
   */
  public async previewFee(
    organizationId: string,
    input: {
      doctorId: string;
      branchId: string;
      consultationTypeId: string;
      consultationMode: DoctorConsultationMode;
      patientId?: string;
      asOfDate?: string;
      discountAmount?: string | number;
      additionalCharges?: string | number;
    },
  ) {
    const fee = await consultationFeesService.resolveApplicableFee(organizationId, {
      doctorId: input.doctorId,
      branchId: input.branchId,
      consultationTypeId: input.consultationTypeId,
      consultationMode: input.consultationMode,
      patientId: input.patientId,
      asOfDate: input.asOfDate,
    });

    const baseFee = money(fee.payableFee);
    const additional = money(input.additionalCharges ?? 0);
    const discount = Prisma.Decimal.min(baseFee, money(input.discountAmount ?? 0));
    const taxable = Prisma.Decimal.max(toDecimal(0), baseFee.sub(discount).add(additional));

    // Resolve active configured tax rule for CONSULTATION (defaults to 0% if none configured / exempt)
    const asOf = parseIsoDateOnly(input.asOfDate ?? getTodayIsoDateInTimezone());
    const taxRule = await prisma.billingTaxRule.findFirst({
      where: {
        organizationId,
        serviceType: { in: ['CONSULTATION', 'ALL'] },
        isActive: true,
        isExempt: false,
        effectiveFrom: { lte: asOf },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });

    const taxRate = taxRule ? taxRule.ratePercent : toDecimal(0);
    const taxAmount = taxable.mul(taxRate).div(100).toDecimalPlaces(2);
    const finalAmount = taxable.add(taxAmount).toDecimalPlaces(2);
    const advanceRequired = Prisma.Decimal.min(finalAmount, money(fee.advanceRequired));

    const snapshot = await prisma.billingChargeSnapshot.create({
      data: {
        organizationId,
        branchId: input.branchId,
        doctorId: input.doctorId,
        patientId: input.patientId ?? null,
        consultationTypeId: input.consultationTypeId,
        consultationMode: input.consultationMode,
        feeVersionId: fee.feeId,
        baseFee: money(fee.baseConsultationFee),
        followUpStatus: fee.followUpEligibility.status,
        discountAmount: discount,
        additionalCharges: additional,
        taxRatePercent: taxRate,
        taxAmount,
        finalAmount,
        advanceRequired,
        currency: fee.currency,
      },
    });

    return {
      snapshotId: snapshot.id,
      currency: fee.currency,
      baseConsultationFee: formatMoney(fee.baseConsultationFee),
      followUpEligibility: fee.followUpEligibility,
      discountAmount: formatMoney(discount),
      additionalCharges: formatMoney(additional),
      taxRatePercent: formatMoney(taxRate),
      taxAmount: formatMoney(taxAmount),
      finalAmount: formatMoney(finalAmount),
      advanceRequired: formatMoney(advanceRequired),
      remainingAfterAdvance: formatMoney(finalAmount.sub(advanceRequired)),
    };
  }

  public async createInvoice(
    auth: AdminAuthorizationContext | null,
    organizationId: string,
    input: {
      branchId: string;
      patientId: string;
      appointmentId?: string;
      doctorId?: string;
      items?: Array<{
        serviceType?: string;
        serviceRefId?: string;
        description: string;
        quantity?: number;
        unitPrice: string | number;
        discountAmount?: string | number;
        taxRatePercent?: string | number;
      }>;
      autoIssue?: boolean;
      idempotencyKey?: string;
      notes?: string;
    },
    meta: RequestAuditMeta,
  ) {
    if (auth) {
      await billingAccessService.assertCapability(auth, 'BILLING_INVOICE_CREATE', 'WRITE', input.branchId);
    }
    const config = await billingAccessService.requireConfiguration(organizationId);

    if (input.idempotencyKey) {
      const existing = await prisma.billingInvoice.findUnique({
        where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: input.idempotencyKey } },
        include: { items: true },
      });
      if (existing) return this.formatInvoice(existing);
    }

    return prisma.$transaction(async (tx) => {
      const patient = await tx.patient.findFirst({
        where: { id: input.patientId, organizationId },
        select: { id: true, displayName: true, uhid: true },
      });
      if (!patient) throw ApiError.notFound('Patient not found', 'PATIENT_NOT_FOUND');

      let lineItems = input.items ?? [];
      let doctorId = input.doctorId ?? null;
      let advanceRequired = toDecimal(0);

      // If linked to an appointment and no explicit items provided, resolve authoritatively from Appointment snapshot
      if (input.appointmentId) {
        const appt = await tx.appointment.findFirst({
          where: { id: input.appointmentId, organizationId },
        });
        if (!appt) throw ApiError.notFound('Appointment not found', 'APPOINTMENT_NOT_FOUND');
        doctorId = doctorId ?? appt.doctorId;
        advanceRequired = appt.advanceRequiredSnapshot;
        if (lineItems.length === 0) {
          lineItems = [
            {
              serviceType: 'CONSULTATION',
              serviceRefId: appt.id,
              description: `Doctor Consultation (${appt.consultationMode}) - ${appt.appointmentNumber}`,
              quantity: 1,
              unitPrice: appt.feeSnapshot.toFixed(2),
              discountAmount: appt.discountSnapshot.toFixed(2),
              taxRatePercent: 0,
            },
          ];
        }
      }

      if (lineItems.length === 0) {
        throw ApiError.validation([{ field: 'items', message: 'At least one invoice item is required' }]);
      }

      let subtotal = toDecimal(0);
      let discountTotal = toDecimal(0);
      let taxTotal = toDecimal(0);
      let grandTotal = toDecimal(0);

      const preparedItems = lineItems.map((it) => {
        const qty = toDecimal(it.quantity ?? 1);
        const unit = money(it.unitPrice);
        if (qty.lte(0) || unit.lt(0)) {
          throw ApiError.validation([{ field: 'items', message: 'Quantity must be > 0 and unitPrice >= 0' }]);
        }
        const rawSub = qty.mul(unit).toDecimalPlaces(2);
        const disc = Prisma.Decimal.min(rawSub, money(it.discountAmount ?? 0));
        const taxable = rawSub.sub(disc);
        const taxRate = money(it.taxRatePercent ?? 0);
        const taxAmt = taxable.mul(taxRate).div(100).toDecimalPlaces(2);
        const lineTotal = taxable.add(taxAmt).toDecimalPlaces(2);

        subtotal = subtotal.add(rawSub);
        discountTotal = discountTotal.add(disc);
        taxTotal = taxTotal.add(taxAmt);
        grandTotal = grandTotal.add(lineTotal);

        return {
          serviceType: it.serviceType ?? 'CONSULTATION',
          serviceRefId: it.serviceRefId ?? null,
          description: it.description.trim(),
          quantity: qty,
          unitPrice: unit,
          discountAmount: disc,
          taxRatePercent: taxRate,
          taxAmount: taxAmt,
          lineTotal,
        };
      });

      const invoiceNumber = await nextBillingNumber(
        tx,
        organizationId,
        'INVOICE',
        config.invoicePrefix,
        config.defaultTimezone,
      );
      const shouldIssue = input.autoIssue ?? config.autoIssueOnBooking;
      const now = new Date();
      const status = shouldIssue ? (grandTotal.eq(0) ? 'PAID' : 'ISSUED') : 'DRAFT';

      try {
        const inv = await tx.billingInvoice.create({
          data: {
            organizationId,
            branchId: input.branchId,
            invoiceNumber,
            patientId: patient.id,
            patientNameSnapshot: patient.displayName,
            patientUhidSnapshot: patient.uhid,
            appointmentId: input.appointmentId ?? null,
            doctorId,
            invoiceDate: parseIsoDateOnly(getTodayIsoDateInTimezone(config.defaultTimezone)),
            subtotal,
            discountTotal,
            taxTotal,
            grandTotal,
            paidAmountProjection: toDecimal(0),
            refundedAmountProjection: toDecimal(0),
            outstandingBalance: grandTotal,
            advanceRequired,
            currency: config.currency,
            status,
            issuedBy: shouldIssue ? auth?.userId ?? null : null,
            issuedAt: shouldIssue ? now : null,
            notes: input.notes?.trim() ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: auth?.userId ?? patient.id,
            items: { create: preparedItems },
          },
          include: { items: true },
        });

        await auditService.record(
          {
            organizationId,
            actorId: auth?.userId ?? null,
            action: 'BILLING_INVOICE_CREATED',
            entityType: 'BillingInvoice',
            entityId: inv.id,
            requestId: meta.requestId,
            metadata: { invoiceNumber, grandTotal: formatMoney(grandTotal), status },
          },
          tx,
        );
        return this.formatInvoice(inv);
      } catch (err) {
        if (isPrismaUniqueError(err) && input.idempotencyKey) {
          const dup = await tx.billingInvoice.findUnique({
            where: { organizationId_idempotencyKey: { organizationId, idempotencyKey: input.idempotencyKey } },
            include: { items: true },
          });
          if (dup) return this.formatInvoice(dup);
        }
        throw err;
      }
    });
  }

  public async issueInvoice(auth: AdminAuthorizationContext, invoiceId: string, meta: RequestAuditMeta) {
    const pre = await prisma.billingInvoice.findFirst({ where: { id: invoiceId, organizationId: auth.organizationId } });
    if (!pre) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    await billingAccessService.assertCapability(auth, 'BILLING_INVOICE_ISSUE', 'WRITE', pre.branchId);
    if (pre.status !== 'DRAFT') {
      throw ApiError.conflict(`Only DRAFT invoices can be issued (current: ${pre.status})`, 'INVALID_INVOICE_STATUS');
    }
    const updated = await prisma.billingInvoice.update({
      where: { id: invoiceId },
      data: {
        status: pre.grandTotal.eq(0) ? 'PAID' : 'ISSUED',
        issuedBy: auth.userId,
        issuedAt: new Date(),
        version: { increment: 1 },
      },
      include: { items: true },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BILLING_INVOICE_ISSUED',
      entityType: 'BillingInvoice',
      entityId: invoiceId,
      requestId: meta.requestId,
    });
    return this.formatInvoice(updated);
  }

  public async voidInvoice(
    auth: AdminAuthorizationContext,
    invoiceId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.billingInvoice.findFirst({ where: { id: invoiceId, organizationId: auth.organizationId } });
    if (!pre) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    await billingAccessService.assertCapability(auth, 'BILLING_INVOICE_VOID', 'WRITE', pre.branchId);
    if (pre.paidAmountProjection.gt(0)) {
      throw ApiError.conflict(
        'Cannot void an invoice that has verified payments. Issue a refund or credit note instead.',
        'INVOICE_HAS_PAYMENTS',
      );
    }
    const updated = await prisma.billingInvoice.update({
      where: { id: invoiceId },
      data: {
        status: 'VOID',
        voidReason: reason.trim(),
        voidedBy: auth.userId,
        voidedAt: new Date(),
        outstandingBalance: toDecimal(0),
        version: { increment: 1 },
      },
      include: { items: true },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BILLING_INVOICE_VOIDED',
      entityType: 'BillingInvoice',
      entityId: invoiceId,
      requestId: meta.requestId,
      metadata: { reason },
    });
    return this.formatInvoice(updated);
  }

  public async requestDiscount(
    auth: AdminAuthorizationContext,
    input: { invoiceId: string; discountType: DiscountType; requestedValue: string | number; reason: string },
    meta: RequestAuditMeta,
  ) {
    const inv = await prisma.billingInvoice.findFirst({
      where: { id: input.invoiceId, organizationId: auth.organizationId },
    });
    if (!inv) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    await billingAccessService.assertCapability(auth, 'BILLING_DISCOUNT_REQUEST', 'WRITE', inv.branchId);

    const val = money(input.requestedValue);
    let calc: Prisma.Decimal;
    if (input.discountType === 'PERCENTAGE') {
      if (val.lt(0) || val.gt(100)) {
        throw ApiError.validation([{ field: 'requestedValue', message: 'Percentage must be between 0 and 100' }]);
      }
      calc = inv.subtotal.mul(val).div(100).toDecimalPlaces(2);
    } else if (input.discountType === 'WAIVER' || input.discountType === 'FREE_FOLLOW_UP') {
      calc = inv.subtotal;
    } else {
      if (val.gt(inv.subtotal)) {
        throw ApiError.validation([{ field: 'requestedValue', message: 'Discount cannot exceed invoice subtotal' }]);
      }
      calc = val;
    }

    const disc = await prisma.billingDiscount.create({
      data: {
        organizationId: auth.organizationId,
        invoiceId: inv.id,
        discountType: input.discountType,
        requestedValue: val,
        calculatedAmount: calc,
        reason: input.reason.trim(),
        status: 'PENDING',
        requestedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BILLING_DISCOUNT_REQUESTED',
      entityType: 'BillingDiscount',
      entityId: disc.id,
      requestId: meta.requestId,
      metadata: { invoiceId: inv.id, calculatedAmount: formatMoney(calc) },
    });
    return disc;
  }

  public async approveDiscount(
    auth: AdminAuthorizationContext,
    discountId: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const disc = await tx.billingDiscount.findFirst({
        where: { id: discountId, organizationId: auth.organizationId },
        include: { invoice: true },
      });
      if (!disc) throw ApiError.notFound('Discount request not found', 'DISCOUNT_NOT_FOUND');
      await billingAccessService.assertCapability(auth, 'BILLING_DISCOUNT_APPROVE', 'WRITE', disc.invoice.branchId, tx);

      // Strict separation of duties: requester CANNOT approve their own discount!
      if (!auth.isSuperAdmin && disc.requestedBy === auth.userId) {
        throw ApiError.forbidden('Requester cannot approve their own discount', 'SELF_APPROVAL_FORBIDDEN');
      }
      if (disc.status !== 'PENDING') {
        throw ApiError.conflict(`Discount is already ${disc.status}`, 'DISCOUNT_ALREADY_PROCESSED');
      }

      const inv = disc.invoice;
      const newDiscountTotal = inv.discountTotal.add(disc.calculatedAmount);
      const cappedDiscount = Prisma.Decimal.min(inv.subtotal, newDiscountTotal);
      const newGrandTotal = Prisma.Decimal.max(toDecimal(0), inv.subtotal.sub(cappedDiscount).add(inv.taxTotal));
      const newOutstanding = Prisma.Decimal.max(toDecimal(0), newGrandTotal.sub(inv.paidAmountProjection));

      await tx.billingDiscount.update({
        where: { id: disc.id },
        data: { status: 'APPLIED', approvedBy: auth.userId, approvedAt: new Date() },
      });
      const updatedInv = await tx.billingInvoice.update({
        where: { id: inv.id },
        data: {
          discountTotal: cappedDiscount,
          grandTotal: newGrandTotal,
          outstandingBalance: newOutstanding,
          status: newOutstanding.eq(0) && inv.paidAmountProjection.gt(0) ? 'PAID' : inv.status,
          version: { increment: 1 },
        },
        include: { items: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BILLING_DISCOUNT_APPROVED',
          entityType: 'BillingDiscount',
          entityId: discountId,
          requestId: meta.requestId,
          metadata: { newGrandTotal: formatMoney(newGrandTotal) },
        },
        tx,
      );
      return this.formatInvoice(updatedInv);
    });
  }

  public async listInvoices(
    auth: AdminAuthorizationContext,
    query: { branchId?: string; patientId?: string; status?: string; page: number; limit: number },
  ) {
    await billingAccessService.assertCapability(auth, 'BILLING_INVOICE_READ', 'READ', query.branchId);
    const where: Prisma.BillingInvoiceWhereInput = {
      organizationId: auth.organizationId,
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.status ? { status: query.status as never } : {}),
    };
    const [total, rows] = await Promise.all([
      prisma.billingInvoice.count({ where }),
      prisma.billingInvoice.findMany({
        where,
        include: { items: true, receipts: { select: { id: true, receiptNumber: true, amount: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return {
      items: rows.map((r) => this.formatInvoice(r)),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  public formatInvoice<
    T extends {
      invoiceDate: Date;
      subtotal: Prisma.Decimal;
      discountTotal: Prisma.Decimal;
      additionalCharges: Prisma.Decimal;
      taxTotal: Prisma.Decimal;
      grandTotal: Prisma.Decimal;
      paidAmountProjection: Prisma.Decimal;
      refundedAmountProjection: Prisma.Decimal;
      outstandingBalance: Prisma.Decimal;
      advanceRequired: Prisma.Decimal;
    },
  >(inv: T) {
    return {
      ...inv,
      invoiceDate: formatDateOnly(inv.invoiceDate),
      subtotal: formatMoney(inv.subtotal),
      discountTotal: formatMoney(inv.discountTotal),
      additionalCharges: formatMoney(inv.additionalCharges),
      taxTotal: formatMoney(inv.taxTotal),
      grandTotal: formatMoney(inv.grandTotal),
      paidAmountProjection: formatMoney(inv.paidAmountProjection),
      refundedAmountProjection: formatMoney(inv.refundedAmountProjection),
      outstandingBalance: formatMoney(inv.outstandingBalance),
      advanceRequired: formatMoney(inv.advanceRequired),
    };
  }
}

export const billingInvoicesService = new BillingInvoicesService();
