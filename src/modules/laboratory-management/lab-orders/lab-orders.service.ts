import type { LabBookingSource, LabOrderStatus, LabPriority } from '@prisma/client';
import { type Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { billingInvoicesService } from '../../billing-management/billing-invoices.service.js';
import { labAccessService } from '../lab-access/lab-access.service.js';
import { labCatalogueService } from '../lab-catalogue/lab-catalogue.service.js';
import { labNotificationsService } from '../lab-notifications/lab-notifications.service.js';
import {
  ALLOWED_LAB_ORDER_TRANSITIONS,
  buildPagination,
  formatMoney,
  isPrismaUniqueError,
  money,
  nextLabOrderNumber,
} from '../lab.constants.js';

export class LabOrdersService {
  private assertTransition(from: LabOrderStatus, to: LabOrderStatus): void {
    if (from === to) return;
    if (!ALLOWED_LAB_ORDER_TRANSITIONS[from]?.has(to)) {
      throw ApiError.conflict(
        `Invalid laboratory order status transition from ${from} to ${to}`,
        'INVALID_LAB_ORDER_TRANSITION',
      );
    }
  }

  public async createOrder(
    auth: AdminAuthorizationContext,
    input: {
      branchId: string;
      patientId: string;
      doctorId?: string;
      investigationRequestId?: string;
      appointmentId?: string;
      externalPartnerId?: string;
      externalOrderRef?: string;
      bookingSource?: LabBookingSource;
      priority?: LabPriority;
      expectedReportDate?: string;
      operationalRemarks?: string;
      testIds?: string[];
      packageIds?: string[];
      autoGenerateInvoice?: boolean;
      idempotencyKey?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await labAccessService.assertCapability(auth, 'LAB_ORDER_CREATE', 'WRITE', input.branchId);
    const cfg = await labAccessService.requireConfiguration(auth.organizationId);

    if (input.bookingSource === 'WALK_IN' && !cfg.allowWalkInOrders) {
      throw ApiError.badRequest('Walk-in laboratory orders are disabled', 'LAB_WALK_IN_DISABLED');
    }

    if (input.idempotencyKey) {
      const existing = await prisma.labOrder.findUnique({
        where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey: input.idempotencyKey } },
        include: { items: true, statusHistory: true },
      });
      if (existing) return this.formatOrder(existing);
    }

    if (input.investigationRequestId) {
      const existingByInv = await prisma.labOrder.findUnique({
        where: {
          organizationId_investigationRequestId: {
            organizationId: auth.organizationId,
            investigationRequestId: input.investigationRequestId,
          },
        },
        include: { items: true, statusHistory: true },
      });
      if (existingByInv) return this.formatOrder(existingByInv);
    }

    const [patient, branch] = await Promise.all([
      prisma.patient.findFirst({ where: { id: input.patientId, organizationId: auth.organizationId } }),
      prisma.branch.findFirst({ where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null } }),
    ]);
    if (!patient) throw ApiError.notFound('Patient not found', 'PATIENT_NOT_FOUND');
    if (!branch) throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');

    if (input.externalPartnerId) {
      const partner = await prisma.labExternalPartner.findFirst({
        where: { id: input.externalPartnerId, organizationId: auth.organizationId, status: 'ACTIVE' },
      });
      if (!partner) throw ApiError.notFound('Active external lab partner not found', 'LAB_PARTNER_NOT_FOUND');
    }

    // Resolve authoritative backend prices (never trust frontend-provided prices!)
    // Also prevent duplicate charging of tests already covered by an included package.
    const includedByPackage = new Set<string>();
    const itemsToCreate: Array<{
      testId: string | null;
      packageId: string | null;
      itemType: 'TEST' | 'PACKAGE';
      itemCodeSnapshot: string;
      itemNameSnapshot: string;
      unitPriceSnapshot: Prisma.Decimal;
      discountSnapshot: Prisma.Decimal;
      taxSnapshot: Prisma.Decimal;
      lineTotalSnapshot: Prisma.Decimal;
      isExternal: boolean;
      externalPartnerId: string | null;
      externalOrderRef: string | null;
    }> = [];

    let subtotal = money(0);

    for (const pkgId of new Set(input.packageIds ?? [])) {
      const pkg = await prisma.labPackage.findFirst({
        where: { id: pkgId, organizationId: auth.organizationId, status: 'ACTIVE' },
        include: { items: true },
      });
      if (!pkg) throw ApiError.notFound(`Lab package ${pkgId} not found`, 'LAB_PACKAGE_NOT_FOUND');
      pkg.items.forEach((it) => includedByPackage.add(it.testId));
      const price = money(pkg.packagePrice);
      subtotal = subtotal.add(price);
      itemsToCreate.push({
        testId: null,
        packageId: pkg.id,
        itemType: 'PACKAGE',
        itemCodeSnapshot: pkg.packageCode,
        itemNameSnapshot: pkg.packageName,
        unitPriceSnapshot: price,
        discountSnapshot: money(0),
        taxSnapshot: money(0),
        lineTotalSnapshot: price,
        isExternal: Boolean(input.externalPartnerId),
        externalPartnerId: input.externalPartnerId ?? null,
        externalOrderRef: input.externalOrderRef ?? null,
      });
    }

    for (const testId of new Set(input.testIds ?? [])) {
      if (includedByPackage.has(testId)) continue; // Avoid double-charging test included in package
      const test = await prisma.labTest.findFirst({
        where: { id: testId, organizationId: auth.organizationId, status: 'ACTIVE' },
      });
      if (!test) throw ApiError.notFound(`Lab test ${testId} not found`, 'LAB_TEST_NOT_FOUND');
      const resolved = await labCatalogueService.resolveTestPrice(auth.organizationId, testId, input.branchId);
      const price = money(resolved.price);
      subtotal = subtotal.add(price);
      itemsToCreate.push({
        testId: test.id,
        packageId: null,
        itemType: 'TEST',
        itemCodeSnapshot: test.testCode,
        itemNameSnapshot: test.testName,
        unitPriceSnapshot: price,
        discountSnapshot: money(0),
        taxSnapshot: money(0),
        lineTotalSnapshot: price,
        isExternal: test.serviceType === 'EXTERNAL' || Boolean(input.externalPartnerId),
        externalPartnerId: input.externalPartnerId ?? null,
        externalOrderRef: input.externalOrderRef ?? null,
      });
    }

    if (itemsToCreate.length === 0) {
      throw ApiError.badRequest('At least one laboratory test or package is required', 'LAB_ORDER_EMPTY');
    }

    const initialStatus: LabOrderStatus = input.autoGenerateInvoice ? 'PENDING_PAYMENT' : 'REGISTERED';

    let createdOrder;
    try {
      createdOrder = await prisma.$transaction(async (tx) => {
        const orderNumber = await nextLabOrderNumber(tx, auth.organizationId, cfg.orderPrefix, cfg.defaultTimezone);
        const order = await tx.labOrder.create({
          data: {
            organizationId: auth.organizationId,
            branchId: input.branchId,
            orderNumber,
            patientId: input.patientId,
            doctorId: input.doctorId ?? null,
            investigationRequestId: input.investigationRequestId ?? null,
            appointmentId: input.appointmentId ?? null,
            externalPartnerId: input.externalPartnerId ?? null,
            externalOrderRef: input.externalOrderRef?.trim() ?? null,
            bookingSource: input.bookingSource ?? (input.investigationRequestId ? 'DOCTOR_REFERRAL' : 'WALK_IN'),
            priority: input.priority ?? 'ROUTINE',
            expectedReportDate: input.expectedReportDate ? new Date(input.expectedReportDate) : null,
            operationalRemarks: input.operationalRemarks?.trim() ?? null,
            currency: cfg.currency,
            subtotal,
            discountTotal: money(0),
            taxTotal: money(0),
            grandTotal: subtotal,
            status: initialStatus,
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: auth.userId,
            items: { createMany: { data: itemsToCreate } },
            statusHistory: {
              create: {
                fromStatus: null,
                toStatus: initialStatus,
                reason: 'Laboratory order created',
                changedBy: auth.userId,
              },
            },
          },
          include: { items: true, statusHistory: true },
        });

        // Update linked doctor investigation items status if present
        if (input.investigationRequestId) {
          await tx.doctorInvestigationItem.updateMany({
            where: { requestId: input.investigationRequestId },
            data: { labStatus: 'ORDERED' },
          });
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'LAB_ORDER_CREATED',
            entityType: 'LabOrder',
            entityId: order.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { orderNumber, itemCount: itemsToCreate.length, grandTotal: formatMoney(subtotal) },
          },
          tx,
        );
        return order;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Duplicate laboratory order (idempotency or investigation request already ordered)', 'LAB_ORDER_DUPLICATE');
      }
      throw err;
    }

    // Optional Phase 20 Billing invoice creation (never creates duplicate payment gateway)
    if (input.autoGenerateInvoice) {
      const invoice = await billingInvoicesService.createInvoice(
        auth,
        auth.organizationId,
        {
          branchId: input.branchId,
          patientId: input.patientId,
          appointmentId: input.appointmentId,
          doctorId: input.doctorId,
          items: itemsToCreate.map((it) => ({
            serviceType: it.itemType === 'PACKAGE' ? 'LAB_PACKAGE' : 'LAB_TEST',
            serviceRefId: (it.packageId ?? it.testId) ?? undefined,
            description: `${it.itemCodeSnapshot} - ${it.itemNameSnapshot}`,
            quantity: 1,
            unitPrice: formatMoney(it.unitPriceSnapshot),
          })),
          autoIssue: true,
          idempotencyKey: `LAB_ORDER:${createdOrder.id}`,
          notes: `Laboratory Order ${createdOrder.orderNumber}`,
        },
        meta,
      );
      createdOrder = await prisma.labOrder.update({
        where: { id: createdOrder.id },
        data: { invoiceId: invoice.id },
        include: { items: true, statusHistory: true },
      });
    }

    await labNotificationsService.notifyPatientEvent({
      organizationId: auth.organizationId,
      branchId: input.branchId,
      patientId: input.patientId,
      entityType: 'LabOrder',
      entityId: createdOrder.id,
      eventType: 'LAB_ORDER_REGISTERED',
      referenceNumber: createdOrder.orderNumber,
    });

    return this.formatOrder(createdOrder);
  }

  public async transitionStatus(
    auth: AdminAuthorizationContext,
    orderId: string,
    toStatus: LabOrderStatus,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.labOrder.findFirst({
      where: { id: orderId, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Laboratory order not found', 'LAB_ORDER_NOT_FOUND');

    const cap = toStatus === 'CANCELLED' ? 'LAB_ORDER_CANCEL' : 'LAB_STATUS_UPDATE';
    await labAccessService.assertCapability(auth, cap, 'WRITE', existing.branchId);
    this.assertTransition(existing.status, toStatus);

    const updated = await prisma.$transaction(async (tx) => {
      const ord = await tx.labOrder.update({
        where: { id: orderId },
        data: {
          status: toStatus,
          ...(toStatus === 'CANCELLED' && reason ? { cancellationReason: reason.trim() } : {}),
          version: { increment: 1 },
          updatedBy: auth.userId,
        },
        include: { items: true, statusHistory: { orderBy: { changedAt: 'desc' } } },
      });

      await tx.labOrderStatusHistory.create({
        data: {
          orderId,
          fromStatus: existing.status,
          toStatus,
          reason: reason?.trim() ?? null,
          changedBy: auth.userId,
        },
      });

      if (existing.investigationRequestId) {
        await tx.doctorInvestigationItem.updateMany({
          where: { requestId: existing.investigationRequestId },
          data: { labStatus: toStatus },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: toStatus === 'CANCELLED' ? 'LAB_ORDER_CANCELLED' : 'LAB_ORDER_STATUS_CHANGED',
          entityType: 'LabOrder',
          entityId: orderId,
          requestId: meta.requestId,
          metadata: { fromStatus: existing.status, toStatus, reason },
        },
        tx,
      );

      return ord;
    });

    if (toStatus === 'CANCELLED') {
      await labNotificationsService.notifyPatientEvent({
        organizationId: auth.organizationId,
        branchId: existing.branchId,
        patientId: existing.patientId,
        entityType: 'LabOrder',
        entityId: existing.id,
        eventType: 'LAB_ORDER_CANCELLED',
        referenceNumber: existing.orderNumber,
      });
    }

    return this.formatOrder(updated);
  }

  public async listOrders(
    auth: AdminAuthorizationContext,
    q: { branchId?: string; patientId?: string; doctorId?: string; status?: LabOrderStatus; page: number; limit: number },
  ) {
    await labAccessService.assertCapability(auth, 'LAB_ORDER_READ', 'READ', q.branchId);
    const accessibleBranches = await labAccessService.getAccessibleBranchIds(auth);
    const branchFilter = q.branchId
      ? { branchId: q.branchId }
      : accessibleBranches !== null
        ? { branchId: { in: accessibleBranches } }
        : {};

    const where = {
      organizationId: auth.organizationId,
      ...branchFilter,
      ...(q.patientId ? { patientId: q.patientId } : {}),
      ...(q.doctorId ? { doctorId: q.doctorId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };

    const [total, items] = await Promise.all([
      prisma.labOrder.count({ where }),
      prisma.labOrder.findMany({
        where,
        include: {
          patient: { select: { id: true, uhid: true, displayName: true } },
          doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
          branch: { select: { id: true, branchCode: true, branchName: true } },
          items: true,
          reports: { where: { isCurrent: true }, select: { id: true, reportNumber: true, status: true, versionNumber: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
    ]);

    return { items: items.map((o) => this.formatOrder(o)), pagination: buildPagination(q.page, q.limit, total) };
  }

  public async getOrderById(auth: AdminAuthorizationContext, orderId: string) {
    const order = await prisma.labOrder.findFirst({
      where: { id: orderId, organizationId: auth.organizationId },
      include: {
        patient: { select: { id: true, uhid: true, displayName: true } },
        doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
        branch: { select: { id: true, branchCode: true, branchName: true } },
        invoice: { select: { id: true, invoiceNumber: true, status: true, grandTotal: true, paidAmountProjection: true, outstandingBalance: true } },
        externalPartner: { select: { id: true, partnerCode: true, laboratoryName: true } },
        items: true,
        statusHistory: { orderBy: { changedAt: 'asc' } },
        reports: { orderBy: [{ reportNumber: 'asc' }, { versionNumber: 'desc' }] },
      },
    });
    if (!order) throw ApiError.notFound('Laboratory order not found', 'LAB_ORDER_NOT_FOUND');
    await labAccessService.assertCapability(auth, 'LAB_ORDER_READ', 'READ', order.branchId);
    return this.formatOrder(order);
  }

  public formatOrder<T extends { subtotal: Prisma.Decimal; discountTotal: Prisma.Decimal; taxTotal: Prisma.Decimal; grandTotal: Prisma.Decimal }>(order: T) {
    return {
      ...order,
      subtotal: formatMoney(order.subtotal),
      discountTotal: formatMoney(order.discountTotal),
      taxTotal: formatMoney(order.taxTotal),
      grandTotal: formatMoney(order.grandTotal),
    };
  }
}

export const labOrdersService = new LabOrdersService();
