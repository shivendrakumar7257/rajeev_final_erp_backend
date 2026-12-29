import type { Prisma, LeaveLedgerTxnType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { addDaysToIsoDate, formatDateOnly, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { dec, decAdd, decMax, decMin, decSub, runWithJobLock } from '../phase10/phase10.helpers.js';

export function computeLeaveYearKey(
  asOfDateIso: string,
  yearType: 'CALENDAR_YEAR' | 'FINANCIAL_YEAR' | 'CUSTOM',
  startMonth = 1,
  startDay = 1,
): { leaveYearKey: string; startIso: string; endIso: string; nextLeaveYearKey: string } {
  const [yStr, mStr, dStr] = asOfDateIso.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);

  if (yearType === 'CALENDAR_YEAR' || (startMonth === 1 && startDay === 1 && yearType !== 'FINANCIAL_YEAR')) {
    return {
      leaveYearKey: `${y}`,
      startIso: `${y}-01-01`,
      endIso: `${y}-12-31`,
      nextLeaveYearKey: `${y + 1}`,
    };
  }

  const sm = yearType === 'FINANCIAL_YEAR' ? 4 : startMonth;
  const sd = yearType === 'FINANCIAL_YEAR' ? 1 : startDay;
  const startYear = m > sm || (m === sm && d >= sd) ? y : y - 1;
  const endYear = startYear + 1;
  const startIso = `${startYear}-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`;
  const nextStartIso = `${endYear}-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`;
  const endIso = addDaysToIsoDate(nextStartIso, -1);

  return {
    leaveYearKey: `FY${startYear}-${String(endYear).slice(-2)}`,
    startIso,
    endIso,
    nextLeaveYearKey: `FY${endYear}-${String(endYear + 1).slice(-2)}`,
  };
}

/**
 * Append-only, PostgreSQL transaction-safe Leave Balance Ledger Service.
 * NEVER uses JS floating-point arithmetic for authoritative balances.
 * NEVER edits or deletes historical LeaveLedgerEntry rows (also enforced by DB trigger).
 */
export class LeaveLedgerService {
  public async getOrCreateAccountTx(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      employeeProfileId: string;
      leaveTypeId: string;
      leaveYearKey: string;
      balanceUnit?: 'DAYS' | 'HOURS';
    },
  ) {
    const existing = await tx.leaveBalanceAccount.findUnique({
      where: {
        employeeProfileId_leaveTypeId_leaveYearKey: {
          employeeProfileId: params.employeeProfileId,
          leaveTypeId: params.leaveTypeId,
          leaveYearKey: params.leaveYearKey,
        },
      },
    });
    if (existing) return existing;

    return tx.leaveBalanceAccount.create({
      data: {
        organizationId: params.organizationId,
        employeeProfileId: params.employeeProfileId,
        leaveTypeId: params.leaveTypeId,
        leaveYearKey: params.leaveYearKey,
        balanceUnit: params.balanceUnit ?? 'DAYS',
      },
    });
  }

  public async lockAccountTx(tx: PrismaDbClient, accountId: string) {
    await tx.$queryRaw`
      SELECT "id" FROM "leave_balance_accounts" WHERE "id" = ${accountId}::uuid FOR UPDATE
    `;
    return tx.leaveBalanceAccount.findUniqueOrThrow({ where: { id: accountId } });
  }

  private computeAvailable(acc: {
    allocatedUnits: Prisma.Decimal;
    carriedForwardUnits: Prisma.Decimal;
    adjustedUnits: Prisma.Decimal;
    usedUnits: Prisma.Decimal;
    reservedUnits: Prisma.Decimal;
    expiredUnits: Prisma.Decimal;
  }): Prisma.Decimal {
    return decSub(
      decSub(
        decSub(
          decAdd(decAdd(acc.allocatedUnits, acc.carriedForwardUnits), acc.adjustedUnits),
          acc.usedUnits,
        ),
        acc.reservedUnits,
      ),
      acc.expiredUnits,
    );
  }

  public async postCreditTx(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      employeeProfileId: string;
      leaveTypeId: string;
      leaveYearKey: string;
      balanceUnit?: 'DAYS' | 'HOURS';
      transactionType: LeaveLedgerTxnType;
      units: Prisma.Decimal | string | number;
      seconds?: number;
      idempotencyKey?: string;
      sourceEntityType?: string;
      sourceEntityId?: string;
      policyVersionId?: string;
      actorUserId?: string | null;
      reason: string;
      effectiveFromIso?: string;
      expiresOnIso?: string | null;
      isCarryForward?: boolean;
      maxBalance?: Prisma.Decimal | null;
      metadata?: Record<string, unknown>;
    },
  ): Promise<{ skippedDuplicate: boolean; account: Awaited<ReturnType<LeaveLedgerService['lockAccountTx']>>; ledgerEntryId: string | null }> {
    if (params.idempotencyKey) {
      const dup = await tx.leaveLedgerEntry.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: params.organizationId,
            idempotencyKey: params.idempotencyKey,
          },
        },
      });
      if (dup) {
        const acc = await this.getOrCreateAccountTx(tx, params);
        return { skippedDuplicate: true, account: acc, ledgerEntryId: dup.id };
      }
    }

    const baseAcc = await this.getOrCreateAccountTx(tx, params);
    const acc = await this.lockAccountTx(tx, baseAcc.id);

    let unitsToCredit = dec(params.units);
    if (unitsToCredit.lte(0)) {
      throw ApiError.validation([{ field: 'units', message: 'Credit units must be positive' }]);
    }

    if (params.maxBalance !== undefined && params.maxBalance !== null) {
      const currentTotal = this.computeAvailable(acc);
      const room = decMax(0, decSub(params.maxBalance, currentTotal));
      unitsToCredit = decMin(unitsToCredit, room);
      if (unitsToCredit.lte(0)) {
        return { skippedDuplicate: false, account: acc, ledgerEntryId: null };
      }
    }

    const newAllocated =
      params.transactionType === 'CARRY_FORWARD'
        ? acc.allocatedUnits
        : params.transactionType === 'MANUAL_CREDIT' || params.transactionType === 'ADJUSTMENT'
          ? acc.allocatedUnits
          : decAdd(acc.allocatedUnits, unitsToCredit);
    const newCarriedForward =
      params.transactionType === 'CARRY_FORWARD'
        ? decAdd(acc.carriedForwardUnits, unitsToCredit)
        : acc.carriedForwardUnits;
    const newAdjusted =
      params.transactionType === 'MANUAL_CREDIT' || params.transactionType === 'ADJUSTMENT'
        ? decAdd(acc.adjustedUnits, unitsToCredit)
        : acc.adjustedUnits;

    const newAvailable = this.computeAvailable({
      allocatedUnits: newAllocated,
      carriedForwardUnits: newCarriedForward,
      adjustedUnits: newAdjusted,
      usedUnits: acc.usedUnits,
      reservedUnits: acc.reservedUnits,
      expiredUnits: acc.expiredUnits,
    });

    const secs = params.seconds ?? 0;
    const updatedAcc = await tx.leaveBalanceAccount.update({
      where: { id: acc.id },
      data: {
        allocatedUnits: newAllocated,
        carriedForwardUnits: newCarriedForward,
        adjustedUnits: newAdjusted,
        availableUnits: newAvailable,
        allocatedSeconds: acc.allocatedSeconds + secs,
        availableSeconds: acc.availableSeconds + secs,
      },
    });

    const ledger = await tx.leaveLedgerEntry.create({
      data: {
        organizationId: params.organizationId,
        accountId: acc.id,
        employeeProfileId: params.employeeProfileId,
        leaveTypeId: params.leaveTypeId,
        transactionType: params.transactionType,
        units: unitsToCredit,
        seconds: secs,
        balanceAfterUnits: newAvailable,
        idempotencyKey: params.idempotencyKey ?? null,
        sourceEntityType: params.sourceEntityType ?? null,
        sourceEntityId: params.sourceEntityId ?? null,
        policyVersionId: params.policyVersionId ?? null,
        actorUserId: params.actorUserId ?? null,
        reason: params.reason,
        metadata: (params.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });

    await tx.leaveCreditLot.create({
      data: {
        organizationId: params.organizationId,
        accountId: acc.id,
        employeeProfileId: params.employeeProfileId,
        sourceType: params.transactionType,
        originalUnits: unitsToCredit,
        remainingUnits: unitsToCredit,
        effectiveFrom: parseIsoDateOnly(params.effectiveFromIso ?? getTodayIsoDateUtc()),
        expiresOn: params.expiresOnIso ? parseIsoDateOnly(params.expiresOnIso) : null,
        isCarryForward: Boolean(params.isCarryForward),
        status: 'ACTIVE',
        sourceLedgerId: ledger.id,
      },
    });

    return { skippedDuplicate: false, account: updatedAcc, ledgerEntryId: ledger.id };
  }

  public async postManualDebitTx(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      employeeProfileId: string;
      leaveTypeId: string;
      leaveYearKey: string;
      units: Prisma.Decimal | string | number;
      actorUserId: string;
      reason: string;
      idempotencyKey?: string;
      allowNegative?: boolean;
      maxNegativeBalance?: Prisma.Decimal;
    },
  ) {
    if (params.idempotencyKey) {
      const dup = await tx.leaveLedgerEntry.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: params.organizationId,
            idempotencyKey: params.idempotencyKey,
          },
        },
      });
      if (dup) return dup;
    }

    const baseAcc = await this.getOrCreateAccountTx(tx, params);
    const acc = await this.lockAccountTx(tx, baseAcc.id);
    const debitUnits = dec(params.units);
    if (debitUnits.lte(0)) {
      throw ApiError.validation([{ field: 'units', message: 'Debit units must be positive' }]);
    }

    const projected = decSub(acc.availableUnits, debitUnits);
    const floor = params.allowNegative ? dec(params.maxNegativeBalance ?? 0).neg() : dec(0);
    if (projected.lt(floor)) {
      throw ApiError.conflict(
        `Insufficient leave balance. Available: ${acc.availableUnits.toString()}, Requested debit: ${debitUnits.toString()}`,
        'INSUFFICIENT_LEAVE_BALANCE',
      );
    }

    const newAdjusted = decSub(acc.adjustedUnits, debitUnits);
    await tx.leaveBalanceAccount.update({
      where: { id: acc.id },
      data: {
        adjustedUnits: newAdjusted,
        availableUnits: projected,
      },
    });

    return tx.leaveLedgerEntry.create({
      data: {
        organizationId: params.organizationId,
        accountId: acc.id,
        employeeProfileId: params.employeeProfileId,
        leaveTypeId: params.leaveTypeId,
        transactionType: 'MANUAL_DEBIT',
        units: debitUnits.neg(),
        balanceAfterUnits: projected,
        idempotencyKey: params.idempotencyKey ?? null,
        actorUserId: params.actorUserId,
        reason: params.reason,
      },
    });
  }

  /**
   * Reserves balance atomically when a pending leave or encashment request is submitted.
   * Uses row lock (`FOR UPDATE`) to prevent concurrent overspending!
   */
  public async reserveUnitsTx(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      employeeProfileId: string;
      leaveTypeId: string;
      leaveYearKey: string;
      sourceEntityType: string;
      sourceEntityId: string;
      units: Prisma.Decimal | string | number;
      seconds?: number;
      negativeBalanceAllowed?: boolean;
      maxNegativeBalance?: Prisma.Decimal | string | number;
    },
  ) {
    // Prevent duplicate reservation for the same request
    const existingRes = await tx.leaveReservation.findUnique({
      where: {
        sourceEntityType_sourceEntityId: {
          sourceEntityType: params.sourceEntityType,
          sourceEntityId: params.sourceEntityId,
        },
      },
    });
    if (existingRes && existingRes.status === 'RESERVED') {
      throw ApiError.conflict('Balance is already reserved for this request', 'DUPLICATE_RESERVATION');
    }

    const baseAcc = await this.getOrCreateAccountTx(tx, params);
    const acc = await this.lockAccountTx(tx, baseAcc.id);
    const reserveUnits = dec(params.units);
    const reserveSeconds = params.seconds ?? 0;

    const projected = decSub(acc.availableUnits, reserveUnits);
    const floor = params.negativeBalanceAllowed ? dec(params.maxNegativeBalance ?? 0).neg() : dec(0);
    if (projected.lt(floor)) {
      throw ApiError.conflict(
        `Insufficient leave balance. Available: ${acc.availableUnits.toString()}, Requested: ${reserveUnits.toString()}`,
        'INSUFFICIENT_LEAVE_BALANCE',
      );
    }

    const updatedAcc = await tx.leaveBalanceAccount.update({
      where: { id: acc.id },
      data: {
        reservedUnits: decAdd(acc.reservedUnits, reserveUnits),
        availableUnits: projected,
        reservedSeconds: acc.reservedSeconds + reserveSeconds,
        availableSeconds: acc.availableSeconds - reserveSeconds,
      },
    });

    const reservation = existingRes
      ? await tx.leaveReservation.update({
          where: { id: existingRes.id },
          data: { reservedUnits: reserveUnits, reservedSeconds: reserveSeconds, status: 'RESERVED' },
        })
      : await tx.leaveReservation.create({
          data: {
            organizationId: params.organizationId,
            accountId: acc.id,
            sourceEntityType: params.sourceEntityType,
            sourceEntityId: params.sourceEntityId,
            reservedUnits: reserveUnits,
            reservedSeconds: reserveSeconds,
            status: 'RESERVED',
          },
        });

    return { reservation, account: updatedAcc };
  }

  public async releaseReservationTx(
    tx: PrismaDbClient,
    sourceEntityType: string,
    sourceEntityId: string,
  ): Promise<void> {
    const res = await tx.leaveReservation.findUnique({
      where: { sourceEntityType_sourceEntityId: { sourceEntityType, sourceEntityId } },
    });
    if (!res || res.status !== 'RESERVED') return;

    const acc = await this.lockAccountTx(tx, res.accountId);
    const newReserved = decMax(0, decSub(acc.reservedUnits, res.reservedUnits));
    const newAvailable = this.computeAvailable({
      allocatedUnits: acc.allocatedUnits,
      carriedForwardUnits: acc.carriedForwardUnits,
      adjustedUnits: acc.adjustedUnits,
      usedUnits: acc.usedUnits,
      reservedUnits: newReserved,
      expiredUnits: acc.expiredUnits,
    });

    await tx.leaveBalanceAccount.update({
      where: { id: acc.id },
      data: {
        reservedUnits: newReserved,
        availableUnits: newAvailable,
        reservedSeconds: Math.max(0, acc.reservedSeconds - res.reservedSeconds),
        availableSeconds: acc.availableSeconds + res.reservedSeconds,
      },
    });

    await tx.leaveReservation.update({
      where: { id: res.id },
      data: { status: 'RELEASED' },
    });
  }

  /**
   * Atomically converts a RESERVED balance into an approved LEAVE_DEBIT ledger entry,
   * consuming earliest-expiry-first active LeaveCreditLots.
   */
  public async consumeReservationTx(
    tx: PrismaDbClient,
    params: {
      sourceEntityType: string;
      sourceEntityId: string;
      transactionType: LeaveLedgerTxnType;
      actorUserId?: string | null;
      policyVersionId?: string | null;
      reason: string;
      asOfDateIso?: string;
    },
  ): Promise<void> {
    const res = await tx.leaveReservation.findUnique({
      where: {
        sourceEntityType_sourceEntityId: {
          sourceEntityType: params.sourceEntityType,
          sourceEntityId: params.sourceEntityId,
        },
      },
    });
    if (!res) return;
    if (res.status === 'CONSUMED') return; // idempotent
    if (res.status !== 'RESERVED') {
      throw ApiError.conflict(`Cannot consume reservation in status ${res.status}`, 'INVALID_RESERVATION_STATE');
    }

    const acc = await this.lockAccountTx(tx, res.accountId);
    const newReserved = decMax(0, decSub(acc.reservedUnits, res.reservedUnits));
    const newUsed = decAdd(acc.usedUnits, res.reservedUnits);
    const newAvailable = this.computeAvailable({
      allocatedUnits: acc.allocatedUnits,
      carriedForwardUnits: acc.carriedForwardUnits,
      adjustedUnits: acc.adjustedUnits,
      usedUnits: newUsed,
      reservedUnits: newReserved,
      expiredUnits: acc.expiredUnits,
    });

    await tx.leaveBalanceAccount.update({
      where: { id: acc.id },
      data: {
        reservedUnits: newReserved,
        usedUnits: newUsed,
        availableUnits: newAvailable,
        reservedSeconds: Math.max(0, acc.reservedSeconds - res.reservedSeconds),
        usedSeconds: acc.usedSeconds + res.reservedSeconds,
      },
    });

    await tx.leaveReservation.update({
      where: { id: res.id },
      data: { status: 'CONSUMED' },
    });

    await tx.leaveLedgerEntry.create({
      data: {
        organizationId: acc.organizationId,
        accountId: acc.id,
        employeeProfileId: acc.employeeProfileId,
        leaveTypeId: acc.leaveTypeId,
        transactionType: params.transactionType,
        units: res.reservedUnits.neg(),
        seconds: -res.reservedSeconds,
        balanceAfterUnits: newAvailable,
        idempotencyKey: `consume:${params.sourceEntityType}:${params.sourceEntityId}`,
        sourceEntityType: params.sourceEntityType,
        sourceEntityId: params.sourceEntityId,
        policyVersionId: params.policyVersionId ?? null,
        actorUserId: params.actorUserId ?? null,
        reason: params.reason,
      },
    });

    // Allocate from earliest-expiry-first active credit lots
    if (params.sourceEntityType === 'LeaveRequest') {
      const asOf = parseIsoDateOnly(params.asOfDateIso ?? getTodayIsoDateUtc());
      const lots = await tx.leaveCreditLot.findMany({
        where: {
          accountId: acc.id,
          status: 'ACTIVE',
          OR: [{ expiresOn: null }, { expiresOn: { gte: asOf } }],
        },
        orderBy: [{ expiresOn: 'asc' }, { createdAt: 'asc' }],
      });
      let rem = dec(res.reservedUnits);
      for (const lot of lots) {
        if (rem.lte(0)) break;
        const take = decMin(lot.remainingUnits, rem);
        if (take.lte(0)) continue;
        const newLotRem = decSub(lot.remainingUnits, take);
        await tx.leaveCreditLot.update({
          where: { id: lot.id },
          data: {
            remainingUnits: newLotRem,
            status: newLotRem.eq(0) ? 'DEPLETED' : 'ACTIVE',
          },
        });
        await tx.leaveSettlementAllocation.create({
          data: {
            leaveRequestId: params.sourceEntityId,
            creditLotId: lot.id,
            units: take,
          },
        });
        rem = decSub(rem, take);
      }
    }
  }

  /**
   * Restores leave balance after approved full/partial cancellation.
   * Does NOT resurrect expired credit lots!
   */
  public async reverseLeaveUnitsTx(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      employeeProfileId: string;
      leaveTypeId: string;
      leaveYearKey: string;
      leaveRequestId: string;
      unitsToRestore: Prisma.Decimal | string | number;
      actorUserId?: string | null;
      reason: string;
      idempotencyKey?: string;
    },
  ): Promise<Prisma.Decimal> {
    const baseAcc = await this.getOrCreateAccountTx(tx, params);
    const acc = await this.lockAccountTx(tx, baseAcc.id);
    const restoreReq = dec(params.unitsToRestore);
    if (restoreReq.lte(0)) return dec(0);

    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const allocations = await tx.leaveSettlementAllocation.findMany({
      where: { leaveRequestId: params.leaveRequestId },
      include: { creditLot: true },
      orderBy: { createdAt: 'desc' },
    });

    let remaining = restoreReq;
    let actuallyRestored = dec(0);

    if (allocations.length > 0) {
      for (const alloc of allocations) {
        if (remaining.lte(0)) break;
        const refundable = decSub(alloc.units, alloc.restoredUnits);
        if (refundable.lte(0)) continue;
        const take = decMin(refundable, remaining);
        const lotExpired =
          alloc.creditLot.status === 'EXPIRED' ||
          (alloc.creditLot.expiresOn && alloc.creditLot.expiresOn.getTime() < today.getTime());

        if (!lotExpired) {
          await tx.leaveCreditLot.update({
            where: { id: alloc.creditLotId },
            data: {
              remainingUnits: decAdd(alloc.creditLot.remainingUnits, take),
              status: 'ACTIVE',
            },
          });
          await tx.leaveSettlementAllocation.update({
            where: { id: alloc.id },
            data: { restoredUnits: decAdd(alloc.restoredUnits, take) },
          });
          actuallyRestored = decAdd(actuallyRestored, take);
        }
        remaining = decSub(remaining, take);
      }
      // If negative balance / unallocated portion existed, restore directly
      if (remaining.gt(0)) {
        actuallyRestored = decAdd(actuallyRestored, remaining);
      }
    } else {
      actuallyRestored = restoreReq;
    }

    const newUsed = decMax(0, decSub(acc.usedUnits, actuallyRestored));
    const newAvailable = this.computeAvailable({
      allocatedUnits: acc.allocatedUnits,
      carriedForwardUnits: acc.carriedForwardUnits,
      adjustedUnits: acc.adjustedUnits,
      usedUnits: newUsed,
      reservedUnits: acc.reservedUnits,
      expiredUnits: acc.expiredUnits,
    });

    await tx.leaveBalanceAccount.update({
      where: { id: acc.id },
      data: { usedUnits: newUsed, availableUnits: newAvailable },
    });

    await tx.leaveLedgerEntry.create({
      data: {
        organizationId: params.organizationId,
        accountId: acc.id,
        employeeProfileId: params.employeeProfileId,
        leaveTypeId: params.leaveTypeId,
        transactionType: 'LEAVE_REVERSAL',
        units: actuallyRestored,
        balanceAfterUnits: newAvailable,
        idempotencyKey: params.idempotencyKey ?? null,
        sourceEntityType: 'LeaveRequest',
        sourceEntityId: params.leaveRequestId,
        actorUserId: params.actorUserId ?? null,
        reason: params.reason,
      },
    });

    return actuallyRestored;
  }

  // ==========================================================================
  // Scheduled Idempotent Jobs: Accruals, Year Close & Expiry
  // ==========================================================================

  public async processAccruals(options: {
    organizationId?: string;
    periodKey: string; // e.g. "2026-12" for monthly or "2026" for annual
    asOfDateIso?: string;
    dryRun?: boolean;
    workerId?: string;
  }) {
    const asOfIso = options.asOfDateIso ?? getTodayIsoDateUtc();
    const asOfDate = parseIsoDateOnly(asOfIso);
    const workerId = options.workerId ?? `leave-accrual:${process.pid}:${Math.random().toString(36).slice(2, 6)}`;

    return runWithJobLock('hrms_leave_accruals', workerId, 10 * 60 * 1000, async () => {
      const policies = await prisma.leavePolicy.findMany({
        where: {
          ...(options.organizationId ? { organizationId: options.organizationId } : {}),
          isActive: true,
          versions: {
            some: {
              status: 'PUBLISHED',
              effectiveFrom: { lte: asOfDate },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
            },
          },
        },
        include: {
          leaveType: true,
          versions: {
            where: {
              status: 'PUBLISHED',
              effectiveFrom: { lte: asOfDate },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
            },
            orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
            take: 1,
          },
        },
      });

      let credited = 0;
      let skipped = 0;
      const errors: string[] = [];

      for (const policy of policies) {
        const pv = policy.versions[0];
        if (!pv || pv.accrualFrequency === 'NONE') continue;

        const employees = await prisma.employeeProfile.findMany({
          where: { organizationId: policy.organizationId, user: { isActive: true } },
          include: { departmentAssignments: { where: { effectiveTo: null }, take: 5 } },
        });

        for (const emp of employees) {
          try {
            // Check probation
            if (!pv.probationEligible && emp.employmentType === 'PROBATION') {
              skipped += 1;
              continue;
            }
            // Check branch/dept/desig/employment type eligibility
            if (pv.eligibleBranchIds.length > 0 && !emp.departmentAssignments.some((d) => pv.eligibleBranchIds.includes(d.branchId))) {
              skipped += 1;
              continue;
            }
            if (pv.eligibleDepartmentIds.length > 0 && !emp.departmentAssignments.some((d) => pv.eligibleDepartmentIds.includes(d.departmentId))) {
              skipped += 1;
              continue;
            }
            if (pv.eligibleDesignationIds.length > 0 && !emp.departmentAssignments.some((d) => pv.eligibleDesignationIds.includes(d.designationId))) {
              skipped += 1;
              continue;
            }
            if (pv.eligibleEmploymentTypes.length > 0 && (!emp.employmentType || !pv.eligibleEmploymentTypes.includes(emp.employmentType))) {
              skipped += 1;
              continue;
            }

            const ly = computeLeaveYearKey(asOfIso, pv.leaveYearType, pv.leaveYearStartMonth, pv.leaveYearStartDay);
            let creditUnits = pv.accrualFrequency === 'MONTHLY' ? dec(pv.monthlyAccrual) : dec(pv.annualAllocation);

            // Joining-date proration (Decimal math!)
            if (pv.joiningDateProration) {
              const joiningIso = formatDateOnly(emp.joiningDate);
              if (joiningIso > ly.startIso && joiningIso <= ly.endIso && pv.accrualFrequency === 'ANNUAL') {
                const jMonth = Number(joiningIso.split('-')[1]);
                const remainingMonths = Math.max(1, 13 - jMonth);
                creditUnits = dec(pv.annualAllocation).mul(remainingMonths).div(12).toDecimalPlaces(2);
              }
            }

            if (creditUnits.lte(0)) {
              skipped += 1;
              continue;
            }

            if (options.dryRun) {
              credited += 1;
              continue;
            }

            const idempKey = `accrual:${policy.id}:${emp.id}:${options.periodKey}`;
            const txType: LeaveLedgerTxnType =
              pv.accrualFrequency === 'MONTHLY' ? 'MONTHLY_ACCRUAL' : 'ANNUAL_ALLOCATION';

            const res = await prisma.$transaction(async (tx) => {
              return this.postCreditTx(tx, {
                organizationId: policy.organizationId,
                employeeProfileId: emp.id,
                leaveTypeId: policy.leaveTypeId,
                leaveYearKey: ly.leaveYearKey,
                balanceUnit: policy.leaveType.balanceUnit,
                transactionType: txType,
                units: creditUnits,
                idempotencyKey: idempKey,
                policyVersionId: pv.id,
                reason: `${txType} for period ${options.periodKey}`,
                effectiveFromIso: asOfIso,
                maxBalance: pv.maxBalance,
              });
            });

            if (res.skippedDuplicate) skipped += 1;
            else credited += 1;
          } catch (err) {
            errors.push(`${emp.id}:${err instanceof Error ? err.message : 'error'}`);
          }
        }
      }

      return { periodKey: options.periodKey, dryRun: Boolean(options.dryRun), credited, skipped, errors };
    });
  }

  public async expireCredits(options: { organizationId?: string; asOfDateIso?: string; dryRun?: boolean; workerId?: string }) {
    const asOfIso = options.asOfDateIso ?? getTodayIsoDateUtc();
    const asOfDate = parseIsoDateOnly(asOfIso);
    const workerId = options.workerId ?? `leave-expire:${process.pid}:${Math.random().toString(36).slice(2, 6)}`;

    return runWithJobLock('hrms_leave_expire_credits', workerId, 10 * 60 * 1000, async () => {
      const lots = await prisma.leaveCreditLot.findMany({
        where: {
          ...(options.organizationId ? { organizationId: options.organizationId } : {}),
          status: 'ACTIVE',
          expiresOn: { lt: asOfDate },
          remainingUnits: { gt: 0 },
        },
      });

      let expiredLots = 0;
      let expiredUnitsTotal = dec(0);

      for (const lot of lots) {
        if (options.dryRun) {
          expiredLots += 1;
          expiredUnitsTotal = decAdd(expiredUnitsTotal, lot.remainingUnits);
          continue;
        }
        await prisma.$transaction(async (tx) => {
          const acc = await this.lockAccountTx(tx, lot.accountId);
          const unitsToExpire = dec(lot.remainingUnits);
          const newExpired = decAdd(acc.expiredUnits, unitsToExpire);
          const newAvail = this.computeAvailable({
            allocatedUnits: acc.allocatedUnits,
            carriedForwardUnits: acc.carriedForwardUnits,
            adjustedUnits: acc.adjustedUnits,
            usedUnits: acc.usedUnits,
            reservedUnits: acc.reservedUnits,
            expiredUnits: newExpired,
          });
          await tx.leaveBalanceAccount.update({
            where: { id: acc.id },
            data: { expiredUnits: newExpired, availableUnits: newAvail },
          });
          await tx.leaveCreditLot.update({
            where: { id: lot.id },
            data: { status: 'EXPIRED', remainingUnits: dec(0) },
          });
          await tx.leaveLedgerEntry.create({
            data: {
              organizationId: acc.organizationId,
              accountId: acc.id,
              employeeProfileId: acc.employeeProfileId,
              leaveTypeId: acc.leaveTypeId,
              transactionType: lot.isCarryForward ? 'CARRY_FORWARD_EXPIRY' : 'LEAVE_EXPIRY',
              units: unitsToExpire.neg(),
              balanceAfterUnits: newAvail,
              idempotencyKey: `expire-lot:${lot.id}`,
              sourceEntityType: 'LeaveCreditLot',
              sourceEntityId: lot.id,
              reason: `Expired credit lot on ${asOfIso}`,
            },
          });
          await auditService.record(
            {
              organizationId: acc.organizationId,
              actorId: null,
              action: 'LEAVE_CREDIT_EXPIRED',
              entityType: 'LeaveCreditLot',
              entityId: lot.id,
              metadata: { unitsExpired: unitsToExpire.toString(), isCarryForward: lot.isCarryForward },
            },
            tx,
          );
        });
        expiredLots += 1;
        expiredUnitsTotal = decAdd(expiredUnitsTotal, lot.remainingUnits);
      }

      return { asOfDate: asOfIso, dryRun: Boolean(options.dryRun), expiredLots, expiredUnitsTotal: expiredUnitsTotal.toString() };
    });
  }

  public async processYearClose(options: {
    organizationId: string;
    closingYearKey: string;
    nextYearKey: string;
    actorUserId?: string | null;
    dryRun?: boolean;
    workerId?: string;
  }) {
    const workerId = options.workerId ?? `leave-year-close:${process.pid}:${Math.random().toString(36).slice(2, 6)}`;
    return runWithJobLock('hrms_leave_year_close', workerId, 10 * 60 * 1000, async () => {
      const accounts = await prisma.leaveBalanceAccount.findMany({
        where: {
          organizationId: options.organizationId,
          leaveYearKey: options.closingYearKey,
          isClosed: false,
        },
        include: { leaveType: true },
      });

      let carriedTotal = dec(0);
      let expiredTotal = dec(0);
      let processedEmployees = 0;

      for (const acc of accounts) {
        const policy = await prisma.leavePolicy.findFirst({
          where: { organizationId: options.organizationId, leaveTypeId: acc.leaveTypeId, isActive: true },
          include: {
            versions: {
              where: { status: 'PUBLISHED' },
              orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
              take: 1,
            },
          },
        });
        const pv = policy?.versions[0];
        const remaining = decMax(0, acc.availableUnits);
        let toCarry = dec(0);
        if (pv?.carryForwardAllowed && remaining.gt(0)) {
          toCarry = pv.maxCarryForward ? decMin(remaining, pv.maxCarryForward) : remaining;
        }
        const toExpire = decMax(0, decSub(remaining, toCarry));

        if (options.dryRun) {
          carriedTotal = decAdd(carriedTotal, toCarry);
          expiredTotal = decAdd(expiredTotal, toExpire);
          processedEmployees += 1;
          continue;
        }

        await prisma.$transaction(async (tx) => {
          const lockedAcc = await this.lockAccountTx(tx, acc.id);
          if (lockedAcc.isClosed) return;

          if (toCarry.gt(0)) {
            const expiryIso = pv?.carryForwardExpiryDays
              ? addDaysToIsoDate(getTodayIsoDateUtc(), pv.carryForwardExpiryDays)
              : null;
            await this.postCreditTx(tx, {
              organizationId: acc.organizationId,
              employeeProfileId: acc.employeeProfileId,
              leaveTypeId: acc.leaveTypeId,
              leaveYearKey: options.nextYearKey,
              balanceUnit: acc.balanceUnit,
              transactionType: 'CARRY_FORWARD',
              units: toCarry,
              idempotencyKey: `cf:${acc.id}:${options.nextYearKey}`,
              policyVersionId: pv?.id,
              actorUserId: options.actorUserId ?? null,
              reason: `Carry forward from ${options.closingYearKey}`,
              isCarryForward: true,
              expiresOnIso: expiryIso,
            });
          }

          await tx.leaveBalanceAccount.update({
            where: { id: lockedAcc.id },
            data: {
              expiredUnits: decAdd(lockedAcc.expiredUnits, toExpire),
              availableUnits: dec(0),
              isClosed: true,
              closedAt: new Date(),
            },
          });

          if (toExpire.gt(0)) {
            await tx.leaveLedgerEntry.create({
              data: {
                organizationId: acc.organizationId,
                accountId: acc.id,
                employeeProfileId: acc.employeeProfileId,
                leaveTypeId: acc.leaveTypeId,
                transactionType: 'LEAVE_EXPIRY',
                units: toExpire.neg(),
                balanceAfterUnits: dec(0),
                idempotencyKey: `yc-expire:${acc.id}`,
                actorUserId: options.actorUserId ?? null,
                reason: `Year close expiry for ${options.closingYearKey}`,
              },
            });
          }
        });

        carriedTotal = decAdd(carriedTotal, toCarry);
        expiredTotal = decAdd(expiredTotal, toExpire);
        processedEmployees += 1;
      }

      if (!options.dryRun) {
        await prisma.leaveYearClosure.upsert({
          where: {
            organizationId_leaveYearKey: {
              organizationId: options.organizationId,
              leaveYearKey: options.closingYearKey,
            },
          },
          create: {
            organizationId: options.organizationId,
            leaveYearKey: options.closingYearKey,
            nextLeaveYearKey: options.nextYearKey,
            processedEmployees,
            carriedForwardTotal: carriedTotal,
            expiredTotal,
            closedBy: options.actorUserId ?? null,
          },
          update: {
            processedEmployees,
            carriedForwardTotal: carriedTotal,
            expiredTotal,
          },
        });
      }

      return {
        closingYearKey: options.closingYearKey,
        nextYearKey: options.nextYearKey,
        dryRun: Boolean(options.dryRun),
        processedEmployees,
        carriedForwardTotal: carriedTotal.toString(),
        expiredTotal: expiredTotal.toString(),
      };
    });
  }
}

export const leaveLedgerService = new LeaveLedgerService();
