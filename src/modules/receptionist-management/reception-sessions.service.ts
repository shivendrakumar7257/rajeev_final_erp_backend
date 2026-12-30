import { type Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { auditService } from '../audit/audit.service.js';
import { receptionAccessService } from './reception-access.service.js';
import {
  formatDateOnly,
  formatMoney,
  getTodayIsoDateInTimezone,
  moneyDecimal,
  parseIsoDateOnly,
} from './reception.constants.js';

export class ReceptionSessionsService {
  /**
   * Open an operational counter session (distinct from HRMS attendance).
   * Prevents duplicate active sessions per counter / receptionist according to config.
   */
  public async openSession(
    auth: AdminAuthorizationContext,
    input: {
      counterId: string;
      receptionistId?: string;
      openingCash: string | number;
      openingNotes?: string;
      hrmsAttendanceRefId?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const config = await receptionAccessService.requireConfiguration(auth.organizationId);
    const openingCash = moneyDecimal(input.openingCash);
    if (openingCash.lt(0)) {
      throw ApiError.validation([{ field: 'openingCash', message: 'Opening cash cannot be negative' }]);
    }

    return prisma.$transaction(async (tx) => {
      // Lock counter row to prevent race opening duplicate sessions
      const lockedCounter = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "reception_counters"
        WHERE "id" = ${input.counterId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (lockedCounter.length === 0) {
        throw ApiError.notFound('Reception counter not found', 'COUNTER_NOT_FOUND');
      }

      const counter = await tx.receptionCounter.findUniqueOrThrow({ where: { id: input.counterId } });
      if (counter.status !== 'ACTIVE' || counter.archivedAt) {
        throw ApiError.conflict('Reception counter is not active', 'COUNTER_NOT_ACTIVE');
      }

      await receptionAccessService.assertCapability(auth, 'RECEPTION_SHIFT_OPEN', 'WRITE', counter.branchId, tx);

      let receptionistId = input.receptionistId;
      if (!receptionistId) {
        const self = await receptionAccessService.resolveActiveReceptionistForUser(
          auth.userId,
          auth.organizationId,
          tx,
        );
        if (!self) {
          throw ApiError.conflict(
            'No active receptionist profile linked to the current employee.',
            'RECEPTIONIST_PROFILE_REQUIRED',
          );
        }
        receptionistId = self.receptionistId;
      }

      const rec = await tx.receptionistProfile.findFirst({
        where: { id: receptionistId, organizationId: auth.organizationId, status: 'ACTIVE', archivedAt: null },
        include: {
          counterAssignments: { where: { counterId: counter.id, status: 'ACTIVE' } },
          branchAssignments: { where: { branchId: counter.branchId, status: 'ACTIVE' } },
        },
      });
      if (!rec) throw ApiError.notFound('Active receptionist profile not found', 'RECEPTIONIST_NOT_FOUND');

      // Non-super-admins must be explicitly assigned to this counter
      if (!auth.isSuperAdmin && rec.counterAssignments.length === 0) {
        throw ApiError.forbidden(
          'Receptionist is not assigned to this counter.',
          'COUNTER_ASSIGNMENT_REQUIRED',
        );
      }

      if (!config.allowMultipleSessionsPerCounter) {
        const activeOnCounter = await tx.receptionCounterSession.findFirst({
          where: {
            organizationId: auth.organizationId,
            counterId: counter.id,
            status: { in: ['OPEN', 'CLOSING'] },
          },
          select: { id: true },
        });
        if (activeOnCounter) {
          throw ApiError.conflict(
            'An active session is already open on this counter.',
            'COUNTER_SESSION_ALREADY_OPEN',
          );
        }
      }

      if (!config.allowMultipleSessionsPerReception) {
        const activeForRec = await tx.receptionCounterSession.findFirst({
          where: {
            organizationId: auth.organizationId,
            receptionistId: rec.id,
            status: { in: ['OPEN', 'CLOSING'] },
          },
          select: { id: true },
        });
        if (activeForRec) {
          throw ApiError.conflict(
            'Receptionist already has an active open counter session.',
            'RECEPTIONIST_SESSION_ALREADY_OPEN',
          );
        }
      }

      const businessDateIso = getTodayIsoDateInTimezone(config.defaultTimezone);
      const session = await tx.receptionCounterSession.create({
        data: {
          organizationId: auth.organizationId,
          branchId: counter.branchId,
          counterId: counter.id,
          receptionistId: rec.id,
          businessDate: parseIsoDateOnly(businessDateIso),
          timezone: config.defaultTimezone,
          status: 'OPEN',
          openingCash,
          expectedClosingCash: openingCash,
          openedBy: auth.userId,
          openingNotes: input.openingNotes?.trim() ?? null,
          hrmsAttendanceRefId: input.hrmsAttendanceRefId ?? null,
        },
        include: {
          counter: { select: { id: true, counterCode: true, counterName: true } },
          branch: { select: { id: true, branchCode: true, branchName: true } },
          receptionist: { select: { id: true, receptionistCode: true } },
        },
      });

      await tx.cashCounterTransaction.create({
        data: {
          organizationId: auth.organizationId,
          sessionId: session.id,
          transactionType: 'OPENING',
          referenceType: 'ReceptionCounterSession',
          referenceId: session.id,
          amount: openingCash,
          direction: 'IN',
          remarks: 'Opening cash float declaration',
          recordedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'RECEPTION_SESSION_OPENED',
          entityType: 'ReceptionCounterSession',
          entityId: session.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { counterId: counter.id, openingCash: formatMoney(openingCash) },
        },
        tx,
      );

      return this.formatSession(session);
    });
  }

  /**
   * Recompute authoritative expected drawer cash strictly from physical cash ledger entries.
   * Digital/UPI/Card/Online/Bank totals are tracked SEPARATELY and never mixed into physical drawer cash.
   */
  public async recordCashOrDigitalMovement(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      sessionId: string;
      mode: 'CASH' | 'UPI' | 'CARD' | 'RAZORPAY' | 'NET_BANKING' | 'BANK_TRANSFER' | 'OTHER_APPROVED_MODE';
      kind: 'RECEIPT' | 'REFUND' | 'ADJUSTMENT';
      amount: Prisma.Decimal;
      referenceType: string;
      referenceId: string;
      recordedBy: string;
      remarks?: string;
    },
  ): Promise<void> {
    await tx.$queryRaw`
      SELECT "id" FROM "reception_counter_sessions"
      WHERE "id" = ${params.sessionId}::uuid AND "organization_id" = ${params.organizationId}::uuid
      FOR UPDATE
    `;
    const session = await tx.receptionCounterSession.findUniqueOrThrow({ where: { id: params.sessionId } });
    if (session.status !== 'OPEN') {
      throw ApiError.conflict('Counter session is not open for transactions', 'SESSION_NOT_OPEN');
    }

    const amt = params.amount.toDecimalPlaces(2);
    let cashCollected = session.cashCollected;
    let cashRefunded = session.cashRefunded;
    let cashAdjustments = session.cashAdjustments;
    let upiCollected = session.upiCollected;
    let cardCollected = session.cardCollected;
    let onlineCollected = session.onlineCollected;
    let bankTransferCollected = session.bankTransferCollected;
    let nonCashRefunded = session.nonCashRefunded;

    if (params.mode === 'CASH') {
      if (params.kind === 'RECEIPT') {
        cashCollected = cashCollected.add(amt);
        await tx.cashCounterTransaction.create({
          data: {
            organizationId: params.organizationId,
            sessionId: session.id,
            transactionType: 'CASH_RECEIPT',
            referenceType: params.referenceType,
            referenceId: params.referenceId,
            amount: amt,
            direction: 'IN',
            remarks: params.remarks ?? null,
            recordedBy: params.recordedBy,
          },
        });
      } else if (params.kind === 'REFUND') {
        cashRefunded = cashRefunded.add(amt);
        await tx.cashCounterTransaction.create({
          data: {
            organizationId: params.organizationId,
            sessionId: session.id,
            transactionType: 'CASH_REFUND',
            referenceType: params.referenceType,
            referenceId: params.referenceId,
            amount: amt,
            direction: 'OUT',
            remarks: params.remarks ?? null,
            recordedBy: params.recordedBy,
          },
        });
      } else {
        cashAdjustments = cashAdjustments.add(amt);
        await tx.cashCounterTransaction.create({
          data: {
            organizationId: params.organizationId,
            sessionId: session.id,
            transactionType: 'ADJUSTMENT',
            referenceType: params.referenceType,
            referenceId: params.referenceId,
            amount: amt.abs(),
            direction: amt.gte(0) ? 'IN' : 'OUT',
            remarks: params.remarks ?? null,
            recordedBy: params.recordedBy,
          },
        });
      }
    } else if (params.kind === 'REFUND') {
      nonCashRefunded = nonCashRefunded.add(amt);
    } else if (params.mode === 'UPI') {
      upiCollected = upiCollected.add(amt);
    } else if (params.mode === 'CARD') {
      cardCollected = cardCollected.add(amt);
    } else if (params.mode === 'RAZORPAY' || params.mode === 'NET_BANKING') {
      onlineCollected = onlineCollected.add(amt);
    } else {
      bankTransferCollected = bankTransferCollected.add(amt);
    }

    const expectedClosingCash = session.openingCash
      .add(cashCollected)
      .sub(cashRefunded)
      .add(cashAdjustments)
      .toDecimalPlaces(2);

    await tx.receptionCounterSession.update({
      where: { id: session.id },
      data: {
        cashCollected,
        cashRefunded,
        cashAdjustments,
        upiCollected,
        cardCollected,
        onlineCollected,
        bankTransferCollected,
        nonCashRefunded,
        expectedClosingCash,
        version: { increment: 1 },
      },
    });
  }

  public async closeSession(
    auth: AdminAuthorizationContext,
    sessionId: string,
    input: {
      actualClosingCash: string | number;
      discrepancyReason?: string;
      closingNotes?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const config = await receptionAccessService.requireConfiguration(auth.organizationId);
    const actualClosingCash = moneyDecimal(input.actualClosingCash);
    if (actualClosingCash.lt(0)) {
      throw ApiError.validation([{ field: 'actualClosingCash', message: 'Actual closing cash cannot be negative' }]);
    }

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "reception_counter_sessions"
        WHERE "id" = ${sessionId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      const session = await tx.receptionCounterSession.findFirst({
        where: { id: sessionId, organizationId: auth.organizationId },
      });
      if (!session) throw ApiError.notFound('Counter session not found', 'SESSION_NOT_FOUND');

      await receptionAccessService.assertCapability(auth, 'RECEPTION_SHIFT_CLOSE', 'WRITE', session.branchId, tx);

      if (session.status !== 'OPEN' && session.status !== 'CLOSING') {
        throw ApiError.conflict(`Session is already ${session.status}`, 'SESSION_ALREADY_CLOSED');
      }

      const expected = session.openingCash
        .add(session.cashCollected)
        .sub(session.cashRefunded)
        .add(session.cashAdjustments)
        .toDecimalPlaces(2);
      const discrepancy = actualClosingCash.sub(expected).toDecimalPlaces(2);
      const absDisc = discrepancy.abs();
      const requiresReview =
        config.requireSupervisorOnDiscrepancy && absDisc.gt(config.cashDiscrepancyThreshold);

      if (requiresReview && (!input.discrepancyReason || input.discrepancyReason.trim().length < 5)) {
        throw ApiError.validation([
          {
            field: 'discrepancyReason',
            message: `Cash discrepancy of INR ${discrepancy.toFixed(2)} exceeds threshold (${config.cashDiscrepancyThreshold.toFixed(2)}). Reason is required.`,
          },
        ]);
      }

      const nextStatus = requiresReview ? 'DISCREPANCY_REVIEW' : 'CLOSED';
      const now = new Date();
      const updated = await tx.receptionCounterSession.update({
        where: { id: sessionId },
        data: {
          status: nextStatus,
          expectedClosingCash: expected,
          actualClosingCash,
          cashDiscrepancy: discrepancy,
          discrepancyReason: input.discrepancyReason?.trim() ?? null,
          closingNotes: input.closingNotes?.trim() ?? null,
          closedBy: auth.userId,
          closedAt: now,
          version: { increment: 1 },
        },
        include: {
          counter: { select: { id: true, counterCode: true, counterName: true } },
          branch: { select: { id: true, branchCode: true, branchName: true } },
          receptionist: { select: { id: true, receptionistCode: true } },
        },
      });

      await tx.cashCounterTransaction.create({
        data: {
          organizationId: auth.organizationId,
          sessionId,
          transactionType: 'CLOSING',
          referenceType: 'ReceptionCounterSession',
          referenceId: sessionId,
          amount: actualClosingCash,
          direction: 'OUT',
          remarks: `Closing physical cash declaration (expected ${expected.toFixed(2)}, diff ${discrepancy.toFixed(2)})`,
          recordedBy: auth.userId,
        },
      });

      if (requiresReview) {
        await tx.receptionDiscrepancy.create({
          data: {
            organizationId: auth.organizationId,
            sessionId,
            expectedAmount: expected,
            actualAmount: actualClosingCash,
            discrepancyAmount: discrepancy,
            reason: input.discrepancyReason!.trim(),
            status: 'OPEN',
            reportedBy: auth.userId,
          },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'RECEPTION_SESSION_CLOSED',
          entityType: 'ReceptionCounterSession',
          entityId: sessionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            expectedClosingCash: formatMoney(expected),
            actualClosingCash: formatMoney(actualClosingCash),
            cashDiscrepancy: formatMoney(discrepancy),
            status: nextStatus,
          },
        },
        tx,
      );

      return this.formatSession(updated);
    });
  }

  public async reviewDiscrepancy(
    auth: AdminAuthorizationContext,
    discrepancyId: string,
    input: { status: 'APPROVED' | 'RESOLVED' | 'ESCALATED'; resolutionNotes: string },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      await receptionAccessService.assertCapability(auth, 'RECEPTION_DISCREPANCY_REVIEW', 'WRITE');
    }

    return prisma.$transaction(async (tx) => {
      const disc = await tx.receptionDiscrepancy.findFirst({
        where: { id: discrepancyId, organizationId: auth.organizationId },
        include: { session: true },
      });
      if (!disc) throw ApiError.notFound('Discrepancy record not found', 'DISCREPANCY_NOT_FOUND');

      if (!auth.isSuperAdmin && disc.reportedBy === auth.userId) {
        throw ApiError.forbidden(
          'Reporter cannot approve or resolve their own cash discrepancy',
          'SELF_REVIEW_FORBIDDEN',
        );
      }

      const updated = await tx.receptionDiscrepancy.update({
        where: { id: discrepancyId },
        data: {
          status: input.status,
          reviewedBy: auth.userId,
          reviewedAt: new Date(),
          resolutionNotes: input.resolutionNotes.trim(),
        },
      });

      if (input.status === 'APPROVED' || input.status === 'RESOLVED') {
        await tx.receptionCounterSession.update({
          where: { id: disc.sessionId },
          data: {
            status: 'RECONCILED',
            reviewedBy: auth.userId,
            reviewedAt: new Date(),
            reviewNotes: input.resolutionNotes.trim(),
            version: { increment: 1 },
          },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'RECEPTION_DISCREPANCY_REVIEWED',
          entityType: 'ReceptionDiscrepancy',
          entityId: discrepancyId,
          requestId: meta.requestId,
          metadata: { status: input.status },
        },
        tx,
      );
      return updated;
    });
  }

  public async createHandover(
    auth: AdminAuthorizationContext,
    sessionId: string,
    input: {
      toReceptionistId?: string;
      cashHandedOver?: string | number;
      pendingSummary?: string;
      items?: Array<{ itemType: string; referenceId?: string; description: string }>;
    },
    meta: RequestAuditMeta,
  ) {
    const session = await prisma.receptionCounterSession.findFirst({
      where: { id: sessionId, organizationId: auth.organizationId },
    });
    if (!session) throw ApiError.notFound('Counter session not found', 'SESSION_NOT_FOUND');
    await receptionAccessService.assertCapability(auth, 'RECEPTION_HANDOVER', 'WRITE', session.branchId);

    const handover = await prisma.receptionHandover.create({
      data: {
        organizationId: auth.organizationId,
        sessionId,
        fromReceptionistId: session.receptionistId,
        toReceptionistId: input.toReceptionistId ?? null,
        cashHandedOver: moneyDecimal(input.cashHandedOver ?? session.actualClosingCash ?? session.expectedClosingCash),
        pendingSummary: input.pendingSummary?.trim() ?? null,
        status: 'PENDING',
        createdBy: auth.userId,
        ...(input.items && input.items.length > 0
          ? {
              items: {
                create: input.items.map((it) => ({
                  itemType: it.itemType,
                  referenceId: it.referenceId ?? null,
                  description: it.description.trim(),
                  status: 'PENDING',
                })),
              },
            }
          : {}),
      },
      include: { items: true },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RECEPTION_HANDOVER_CREATED',
      entityType: 'ReceptionHandover',
      entityId: handover.id,
      requestId: meta.requestId,
      metadata: { sessionId, itemCount: handover.items.length },
    });
    return handover;
  }

  public async acknowledgeHandover(
    auth: AdminAuthorizationContext,
    handoverId: string,
    input: { status: 'ACKNOWLEDGED' | 'DISPUTED'; note?: string },
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.receptionHandover.findFirst({
      where: { id: handoverId, organizationId: auth.organizationId },
      include: { session: true },
    });
    if (!existing) throw ApiError.notFound('Handover record not found', 'HANDOVER_NOT_FOUND');
    await receptionAccessService.assertCapability(auth, 'RECEPTION_HANDOVER', 'WRITE', existing.session.branchId);

    const updated = await prisma.receptionHandover.update({
      where: { id: handoverId },
      data: {
        status: input.status,
        acknowledgedBy: auth.userId,
        acknowledgedAt: new Date(),
        acknowledgmentNote: input.note?.trim() ?? null,
      },
      include: { items: true },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'RECEPTION_HANDOVER_ACKNOWLEDGED',
      entityType: 'ReceptionHandover',
      entityId: handoverId,
      requestId: meta.requestId,
      metadata: { status: input.status },
    });
    return updated;
  }

  public async getSessionSummary(auth: AdminAuthorizationContext, sessionId: string) {
    const session = await prisma.receptionCounterSession.findFirst({
      where: { id: sessionId, organizationId: auth.organizationId },
      include: {
        counter: { select: { id: true, counterCode: true, counterName: true } },
        branch: { select: { id: true, branchCode: true, branchName: true } },
        receptionist: {
          select: {
            id: true,
            receptionistCode: true,
            employee: { select: { user: { select: { fullName: true } } } },
          },
        },
        discrepancies: true,
        handovers: { include: { items: true } },
        cashTransactions: { orderBy: { recordedAt: 'asc' } },
      },
    });
    if (!session) throw ApiError.notFound('Counter session not found', 'SESSION_NOT_FOUND');
    await receptionAccessService.assertCapability(auth, 'RECEPTION_DASHBOARD_READ', 'READ', session.branchId);

    const totalDigital = session.upiCollected
      .add(session.cardCollected)
      .add(session.onlineCollected)
      .add(session.bankTransferCollected)
      .toDecimalPlaces(2);

    return {
      ...this.formatSession(session),
      totals: {
        openingCash: formatMoney(session.openingCash),
        cashCollected: formatMoney(session.cashCollected),
        cashRefunded: formatMoney(session.cashRefunded),
        cashAdjustments: formatMoney(session.cashAdjustments),
        expectedClosingCash: formatMoney(session.expectedClosingCash),
        actualClosingCash: session.actualClosingCash !== null ? formatMoney(session.actualClosingCash) : null,
        cashDiscrepancy: session.cashDiscrepancy !== null ? formatMoney(session.cashDiscrepancy) : null,
        digitalSummary: {
          upiCollected: formatMoney(session.upiCollected),
          cardCollected: formatMoney(session.cardCollected),
          onlineCollected: formatMoney(session.onlineCollected),
          bankTransferCollected: formatMoney(session.bankTransferCollected),
          totalDigitalCollected: formatMoney(totalDigital),
          nonCashRefunded: formatMoney(session.nonCashRefunded),
        },
      },
      discrepancies: session.discrepancies,
      handovers: session.handovers,
      cashTransactions: session.cashTransactions,
    };
  }

  private formatSession<
    T extends {
      businessDate: Date;
      openingCash: Prisma.Decimal;
      cashCollected: Prisma.Decimal;
      cashRefunded: Prisma.Decimal;
      cashAdjustments: Prisma.Decimal;
      upiCollected: Prisma.Decimal;
      cardCollected: Prisma.Decimal;
      onlineCollected: Prisma.Decimal;
      bankTransferCollected: Prisma.Decimal;
      nonCashRefunded: Prisma.Decimal;
      expectedClosingCash: Prisma.Decimal;
      actualClosingCash: Prisma.Decimal | null;
      cashDiscrepancy: Prisma.Decimal | null;
    },
  >(s: T) {
    return {
      ...s,
      businessDate: formatDateOnly(s.businessDate),
      openingCash: formatMoney(s.openingCash),
      cashCollected: formatMoney(s.cashCollected),
      cashRefunded: formatMoney(s.cashRefunded),
      cashAdjustments: formatMoney(s.cashAdjustments),
      upiCollected: formatMoney(s.upiCollected),
      cardCollected: formatMoney(s.cardCollected),
      onlineCollected: formatMoney(s.onlineCollected),
      bankTransferCollected: formatMoney(s.bankTransferCollected),
      nonCashRefunded: formatMoney(s.nonCashRefunded),
      expectedClosingCash: formatMoney(s.expectedClosingCash),
      actualClosingCash: s.actualClosingCash !== null ? formatMoney(s.actualClosingCash) : null,
      cashDiscrepancy: s.cashDiscrepancy !== null ? formatMoney(s.cashDiscrepancy) : null,
    };
  }
}

export const receptionSessionsService = new ReceptionSessionsService();
