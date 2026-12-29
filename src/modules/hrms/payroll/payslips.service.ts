import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { emailService } from '../../../services/email/email.service.js';
import { buildPayslipPublishedEmail } from '../../../services/email/templates/hrms-phase11.template.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import {
  decryptFinancialDocument,
  encryptFinancialDocument,
  maskBankAccountNumber,
} from '../../../utils/bank-security.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { formatDateOnly, getTodayIsoDateUtc, readStreamToBuffer } from '../hrms.constants.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { d, dDiv, formatMoney, SECONDS_PER_HOUR } from './payroll-decimal.js';
import { generatePayslipPdf, type PayslipRenderData } from './payslip.pdf.js';
import { buildZipArchive } from './zip.utils.js';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function serializePayslip(p: {
  id: string;
  organizationId: string;
  employeeProfileId: string;
  payrollRunId: string;
  payrollRunEmployeeId: string;
  payslipNumber: string;
  versionNumber: number;
  periodStart: Date;
  periodEnd: Date;
  fileSize: number;
  currency: string;
  netPay: Prisma.Decimal;
  status: string;
  reissueReason: string | null;
  revocationReason: string | null;
  previousPayslipId: string | null;
  generatedAt: Date;
  publishedAt: Date | null;
  revokedAt: Date | null;
  employeeProfile?: { employeeCode: string; user?: { fullName: string } };
}) {
  return {
    id: p.id,
    organizationId: p.organizationId,
    employeeProfileId: p.employeeProfileId,
    ...(p.employeeProfile
      ? {
          employeeCode: p.employeeProfile.employeeCode,
          employeeName: p.employeeProfile.user?.fullName ?? null,
        }
      : {}),
    payrollRunId: p.payrollRunId,
    payrollRunEmployeeId: p.payrollRunEmployeeId,
    payslipNumber: p.payslipNumber,
    versionNumber: p.versionNumber,
    periodStart: formatDateOnly(p.periodStart),
    periodEnd: formatDateOnly(p.periodEnd),
    fileSize: p.fileSize,
    currency: p.currency,
    netPay: formatMoney(p.netPay),
    status: p.status,
    reissueReason: p.reissueReason,
    revocationReason: p.revocationReason,
    previousPayslipId: p.previousPayslipId,
    generatedAt: p.generatedAt.toISOString(),
    publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
    revokedAt: p.revokedAt ? p.revokedAt.toISOString() : null,
  };
}

export class PayslipsService {
  private async nextPayslipNumber(
    tx: Prisma.TransactionClient,
    organizationId: string,
    year: number,
    month: number,
  ): Promise<string> {
    const periodKey = `${year}-${String(month).padStart(2, '0')}`;
    const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "payslip_number_counters" ("organization_id", "period_key", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, ${periodKey}, 1, NOW())
      ON CONFLICT ("organization_id", "period_key") DO UPDATE
      SET "last_value" = "payslip_number_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const seq = rows[0]?.last_value ?? 1;
    return `PS-${periodKey}-${String(seq).padStart(4, '0')}`;
  }

  private async requireCap(
    auth: AdminAuthorizationContext,
    cap: 'HR_PAYSLIP_GENERATION' | 'HR_PAYSLIP_MANAGEMENT',
    action: 'READ' | 'WRITE',
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return;
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, cap, action);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit ${cap} ${action} permission required`, 'FORBIDDEN');
    }
  }

  private async loadBranding(organizationId: string) {
    const [org, idSettings] = await Promise.all([
      prisma.organization.findUnique({ where: { id: organizationId } }),
      prisma.employeeIdCardSettings.findUnique({ where: { organizationId } }),
    ]);

    let logoBuffer: Buffer | null = null;
    let signatureBuffer: Buffer | null = null;
    if (idSettings?.logoStorageKey) {
      try {
        const obj = await storageService.getObjectStream(idSettings.logoStorageKey);
        logoBuffer = await readStreamToBuffer(obj.stream);
      } catch {
        logoBuffer = null;
      }
    }
    if (idSettings?.signatureStorageKey) {
      try {
        const obj = await storageService.getObjectStream(idSettings.signatureStorageKey);
        signatureBuffer = await readStreamToBuffer(obj.stream);
      } catch {
        signatureBuffer = null;
      }
    }

    return {
      organizationName: idSettings?.organizationDisplayName ?? org?.name ?? 'Organization',
      organizationLegalName: org?.legalName ?? org?.name ?? null,
      organizationAddress: idSettings?.companyAddress ?? `${org?.address ?? ''}, ${org?.city ?? ''}`,
      officialContactNumber: idSettings?.officialContactNumber ?? org?.phone ?? '',
      officialEmail: org?.email ?? null,
      primaryColor: idSettings?.primaryColor ?? '#0F4C81',
      logoBuffer,
      signatureBuffer,
    };
  }

  private async buildRenderData(
    payrollRunEmployeeId: string,
    payslipNumber: string,
    isDraft: boolean,
  ): Promise<{
    data: PayslipRenderData;
    runEmp: {
      id: string;
      organizationId: string;
      employeeProfileId: string;
      payrollRunId: string;
      currency: string;
      netPay: Prisma.Decimal;
      inputSnapshotId: string;
      periodStart: Date;
      periodEnd: Date;
      year: number;
      month: number;
      runStatus: string;
    };
  }> {
    const row = await prisma.payrollRunEmployee.findUnique({
      where: { id: payrollRunEmployeeId },
      include: {
        payrollRun: { include: { payrollPeriod: true } },
        employeeProfile: {
          include: {
            user: { select: { fullName: true, email: true } },
            departmentAssignments: {
              where: { effectiveTo: null },
              orderBy: [{ isPrimary: 'desc' }],
              take: 1,
              include: {
                department: { select: { departmentName: true } },
                designation: { select: { designationName: true } },
              },
            },
          },
        },
        payrollBranch: { select: { branchName: true } },
        components: { orderBy: { displayOrder: 'asc' } },
        inputSnapshot: true,
      },
    });
    if (!row || !row.inputSnapshot) {
      throw ApiError.notFound('Calculated payroll employee snapshot not found', 'PAYROLL_SNAPSHOT_NOT_FOUND');
    }

    const branding = await this.loadBranding(row.organizationId);
    const bankSnap = row.inputSnapshot.bankAccountRefJson as
      | { bankName?: string; maskedAccountNumber?: string; ifscCode?: string }
      | null;

    let maskedBank = bankSnap?.maskedAccountNumber ?? null;
    let bankName = bankSnap?.bankName ?? null;
    let ifscCode = bankSnap?.ifscCode ?? null;

    if (!maskedBank && row.bankAccountId) {
      const bank = await prisma.employeeBankAccount.findUnique({
        where: { id: row.bankAccountId },
        select: { bankName: true, accountNumberLastFour: true, ifscCode: true },
      });
      if (bank) {
        maskedBank = maskBankAccountNumber(bank.accountNumberLastFour);
        bankName = bank.bankName;
        ifscCode = bank.ifscCode;
      }
    }

    const earnings = row.components
      .filter((c) => c.componentType === 'EARNING' && c.affectsNetPay)
      .map((c) => ({
        label: c.componentName,
        code: c.componentCode,
        amount: formatMoney(c.roundedAmount),
      }));

    const deductions = row.components
      .filter((c) => c.componentType === 'DEDUCTION' && c.affectsNetPay)
      .map((c) => ({
        label: c.componentName,
        code: c.componentCode,
        amount: formatMoney(c.roundedAmount),
      }));

    const p = row.payrollRun.payrollPeriod;
    const monthName = MONTH_NAMES[p.month - 1] ?? `Month ${p.month}`;
    const dept = row.employeeProfile.departmentAssignments[0];
    const otHours = dDiv(row.approvedOvertimeSeconds, SECONDS_PER_HOUR).toFixed(2);

    const data: PayslipRenderData = {
      ...branding,
      payslipNumber,
      monthLabel: `${monthName} ${p.year}`,
      isDraft,
      employeeName: row.employeeProfile.user.fullName,
      employeeCode: row.employeeProfile.employeeCode,
      department: dept?.department?.departmentName ?? null,
      designation: dept?.designation?.designationName ?? row.employeeProfile.designation,
      payrollBranch: row.payrollBranch.branchName,
      joiningDate: formatDateOnly(row.employeeProfile.joiningDate),
      employmentType: row.employeeProfile.employmentType,
      paymentMode: row.paymentMode,
      maskedBankAccount: maskedBank,
      bankName,
      ifscCode,
      attendance: {
        calendarDays: row.calendarDays,
        eligibleDays: row.eligibleDays.toFixed(1),
        scheduledDays: row.scheduledDays.toFixed(1),
        presentUnits: row.presentUnits.toFixed(1),
        paidLeaves: row.paidLeaveUnits.toFixed(1),
        unpaidLeaves: row.unpaidLeaveUnits.toFixed(1),
        paidHolidays: row.paidHolidayUnits.toFixed(1),
        weeklyOffs: row.weeklyOffUnits.toFixed(1),
        overtimeHours: otHours,
      },
      earnings,
      deductions,
      grossEarnings: formatMoney(row.grossEarnings),
      additionalEarnings: formatMoney(row.variableEarnings),
      totalEarnings: formatMoney(row.totalEarnings),
      totalDeductions: formatMoney(row.totalDeductions),
      netPay: formatMoney(row.netPay),
      currency: row.currency,
      paymentStatus: isDraft ? 'DRAFT' : row.paymentStatus,
      generatedDateIso: getTodayIsoDateUtc(),
      payrollQueryContact: branding.officialEmail ?? branding.officialContactNumber,
    };

    return {
      data,
      runEmp: {
        id: row.id,
        organizationId: row.organizationId,
        employeeProfileId: row.employeeProfileId,
        payrollRunId: row.payrollRunId,
        currency: row.currency,
        netPay: row.netPay,
        inputSnapshotId: row.inputSnapshot.id,
        periodStart: p.periodStart,
        periodEnd: p.periodEnd,
        year: p.year,
        month: p.month,
        runStatus: row.payrollRun.status,
      },
    };
  }

  public async previewForEmployee(auth: AdminAuthorizationContext, payrollRunEmployeeId: string) {
    await this.requireCap(auth, 'HR_PAYSLIP_GENERATION', 'READ');
    const row = await prisma.payrollRunEmployee.findFirst({
      where: { id: payrollRunEmployeeId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!row) throw ApiError.notFound('Payroll employee record not found', 'PAYROLL_EMPLOYEE_NOT_FOUND');

    const { data } = await this.buildRenderData(payrollRunEmployeeId, 'DRAFT-PREVIEW', true);
    const pdf = await generatePayslipPdf(data);
    return { pdf, filename: `payslip-preview-${data.employeeCode}.pdf` };
  }

  public async generateForEmployee(
    auth: AdminAuthorizationContext,
    payrollRunEmployeeId: string,
    options: { publishImmediately?: boolean; reissueReason?: string; previousPayslipId?: string },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYSLIP_GENERATION', 'WRITE');

    const checkRow = await prisma.payrollRunEmployee.findFirst({
      where: { id: payrollRunEmployeeId, organizationId: auth.organizationId },
      include: { payrollRun: { include: { payrollPeriod: true } } },
    });
    if (!checkRow) throw ApiError.notFound('Payroll employee record not found', 'PAYROLL_EMPLOYEE_NOT_FOUND');

    if (!['LOCKED', 'PARTIALLY_PAID', 'PAID'].includes(checkRow.payrollRun.status)) {
      throw ApiError.conflict(
        `Official payslips can only be generated from LOCKED payroll runs (current status: ${checkRow.payrollRun.status})`,
        'PAYROLL_NOT_LOCKED',
      );
    }

    // Idempotent return if an active payslip already exists and this is not a reissue
    if (!options.reissueReason) {
      const existing = await prisma.payslip.findFirst({
        where: { payrollRunEmployeeId, status: { in: ['GENERATED', 'PUBLISHED'] } },
      });
      if (existing) {
        return { ...serializePayslip(existing), idempotentExisting: true };
      }
    }

    const tempNumber = `PS-${checkRow.payrollRun.payrollPeriod.year}-${String(checkRow.payrollRun.payrollPeriod.month).padStart(2, '0')}-TEMP`;
    const { runEmp } = await this.buildRenderData(payrollRunEmployeeId, tempNumber, false);

    return prisma.$transaction(async (tx) => {
      const payslipNumber = await this.nextPayslipNumber(tx, auth.organizationId, runEmp.year, runEmp.month);
      const { data: finalData } = await this.buildRenderData(payrollRunEmployeeId, payslipNumber, false);
      const pdfBuffer = await generatePayslipPdf(finalData);

      const latestVer = await tx.payslip.findFirst({
        where: { payrollRunEmployeeId },
        orderBy: { versionNumber: 'desc' },
        select: { versionNumber: true, id: true },
      });
      const versionNumber = (latestVer?.versionNumber ?? 0) + 1;

      if (options.reissueReason && latestVer) {
        await tx.payslip.updateMany({
          where: { payrollRunEmployeeId, status: { in: ['GENERATED', 'PUBLISHED'] } },
          data: { status: 'SUPERSEDED' },
        });
      }

      const storageKey = `payroll/${checkRow.payrollRun.payrollPeriodId}/${runEmp.employeeProfileId}/payslips/${payslipNumber}.pdf`;
      const encrypted = encryptFinancialDocument(pdfBuffer, 'PAYSLIP');
      await storageService.putObject({
        key: storageKey,
        body: encrypted,
        contentType: 'application/octet-stream',
      });

      const created = await tx.payslip.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: runEmp.employeeProfileId,
          payrollRunId: runEmp.payrollRunId,
          payrollRunEmployeeId: runEmp.id,
          payslipNumber,
          versionNumber,
          periodStart: runEmp.periodStart,
          periodEnd: runEmp.periodEnd,
          pdfStorageKey: storageKey,
          fileSize: pdfBuffer.length,
          isEncrypted: true,
          calculationSnapshotId: runEmp.inputSnapshotId,
          currency: runEmp.currency,
          netPay: runEmp.netPay,
          status: options.publishImmediately ? 'PUBLISHED' : 'GENERATED',
          reissueReason: options.reissueReason ?? null,
          previousPayslipId: options.previousPayslipId ?? latestVer?.id ?? null,
          generatedBy: auth.userId,
          generatedAt: new Date(),
          ...(options.publishImmediately ? { publishedBy: auth.userId, publishedAt: new Date() } : {}),
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: options.reissueReason ? 'PAYSLIP_REISSUED' : 'PAYSLIP_GENERATED',
          entityType: 'Payslip',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            payslipNumber,
            versionNumber,
            employeeProfileId: runEmp.employeeProfileId,
            published: Boolean(options.publishImmediately),
          },
        },
        tx,
      );

      return { ...serializePayslip(created), idempotentExisting: false };
    });
  }

  public async bulkGenerateForRun(
    auth: AdminAuthorizationContext,
    payrollRunId: string,
    options: { employeeProfileIds?: string[]; publishImmediately?: boolean },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYSLIP_GENERATION', 'WRITE');
    const emps = await prisma.payrollRunEmployee.findMany({
      where: {
        payrollRunId,
        organizationId: auth.organizationId,
        ...(options.employeeProfileIds?.length ? { employeeProfileId: { in: options.employeeProfileIds } } : {}),
      },
      select: { id: true, employeeProfileId: true },
    });
    if (emps.length === 0) throw ApiError.notFound('No payroll employees found for run', 'PAYROLL_RUN_NOT_FOUND');

    const results = [];
    for (const e of emps) {
      try {
        const slip = await this.generateForEmployee(
          auth,
          e.id,
          { publishImmediately: options.publishImmediately },
          meta,
        );
        results.push({ payrollRunEmployeeId: e.id, success: true, payslipId: slip.id, payslipNumber: slip.payslipNumber });
      } catch (err) {
        results.push({
          payrollRunEmployeeId: e.id,
          success: false,
          error: err instanceof Error ? err.message : 'Generation failed',
        });
      }
    }
    return {
      total: emps.length,
      successCount: results.filter((r) => r.success).length,
      failureCount: results.filter((r) => !r.success).length,
      results,
    };
  }

  public async publishPayslip(auth: AdminAuthorizationContext, payslipId: string, meta: RequestAuditMeta) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'WRITE');
    const slip = await prisma.payslip.findFirst({
      where: { id: payslipId, organizationId: auth.organizationId },
    });
    if (!slip) throw ApiError.notFound('Payslip not found', 'PAYSLIP_NOT_FOUND');
    if (slip.status === 'PUBLISHED') return serializePayslip(slip);
    if (slip.status !== 'GENERATED') {
      throw ApiError.conflict(`Cannot publish payslip in status ${slip.status}`, 'INVALID_STATE_TRANSITION');
    }

    const updated = await prisma.payslip.update({
      where: { id: payslipId },
      data: { status: 'PUBLISHED', publishedBy: auth.userId, publishedAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYSLIP_PUBLISHED',
      entityType: 'Payslip',
      entityId: payslipId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { payslipNumber: slip.payslipNumber },
    });

    // Post-commit idempotent email notification (no salary amount, no PDF attachment!)
    void this.sendPublicationNotification(payslipId, auth.organizationId, false).catch(() => undefined);

    return serializePayslip(updated);
  }

  public async publishAllForRun(auth: AdminAuthorizationContext, payrollRunId: string, meta: RequestAuditMeta) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'WRITE');
    const slips = await prisma.payslip.findMany({
      where: { payrollRunId, organizationId: auth.organizationId, status: 'GENERATED' },
      select: { id: true },
    });
    const published = [];
    for (const s of slips) {
      published.push(await this.publishPayslip(auth, s.id, meta));
    }
    return { publishedCount: published.length, payslips: published };
  }

  public async sendPublicationNotification(
    payslipId: string,
    organizationId: string,
    forceResend = false,
  ): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
    const slip = await prisma.payslip.findFirst({
      where: { id: payslipId, organizationId },
      include: {
        organization: { select: { name: true } },
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true, email: true } } } },
        payrollRun: { include: { payrollPeriod: true } },
      },
    });
    if (!slip) throw ApiError.notFound('Payslip not found', 'PAYSLIP_NOT_FOUND');

    const idempotencyKey = forceResend
      ? `PAYSLIP_RESEND:${slip.id}:${crypto.randomUUID().slice(0, 8)}`
      : `PAYSLIP_PUB:${slip.id}`;

    const existing = await prisma.payslipNotificationLog.findUnique({ where: { idempotencyKey } });
    if (existing && existing.status === 'SENT') {
      return { sent: false, skipped: true };
    }

    const logRow =
      existing ??
      (await prisma.payslipNotificationLog.create({
        data: {
          payslipId: slip.id,
          idempotencyKey,
          recipientEmail: slip.employeeProfile.user.email,
          status: 'PENDING',
        },
      }));

    const p = slip.payrollRun.payrollPeriod;
    const monthName = MONTH_NAMES[p.month - 1] ?? `Month ${p.month}`;
    const tpl = buildPayslipPublishedEmail({
      employeeName: slip.employeeProfile.user.fullName,
      employeeCode: slip.employeeProfile.employeeCode,
      monthName,
      year: p.year,
      organizationName: slip.organization.name,
      portalUrl: env.ERP_LOGIN_URL,
    });

    const res = await emailService.sendEmail({
      to: slip.employeeProfile.user.email,
      subject: tpl.subject,
      text: tpl.text,
      html: tpl.html,
    });

    await prisma.payslipNotificationLog.update({
      where: { id: logRow.id },
      data: {
        attempts: { increment: 1 },
        status: res.accepted ? 'SENT' : 'FAILED',
        sanitizedError: res.sanitizedFailureReason ?? null,
        sentAt: res.accepted ? new Date() : null,
      },
    });

    return { sent: res.accepted, error: res.sanitizedFailureReason ?? undefined };
  }

  public async reissuePayslip(
    auth: AdminAuthorizationContext,
    payslipId: string,
    input: { reason: string; publishImmediately?: boolean },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'WRITE');
    const prev = await prisma.payslip.findFirst({
      where: { id: payslipId, organizationId: auth.organizationId },
    });
    if (!prev) throw ApiError.notFound('Payslip not found', 'PAYSLIP_NOT_FOUND');
    return this.generateForEmployee(
      auth,
      prev.payrollRunEmployeeId,
      {
        reissueReason: input.reason,
        previousPayslipId: prev.id,
        publishImmediately: input.publishImmediately,
      },
      meta,
    );
  }

  public async revokePayslip(
    auth: AdminAuthorizationContext,
    payslipId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'WRITE');
    const prev = await prisma.payslip.findFirst({
      where: { id: payslipId, organizationId: auth.organizationId },
    });
    if (!prev) throw ApiError.notFound('Payslip not found', 'PAYSLIP_NOT_FOUND');
    if (prev.status === 'REVOKED') return serializePayslip(prev);

    const updated = await prisma.payslip.update({
      where: { id: payslipId },
      data: { status: 'REVOKED', revocationReason: reason, revokedBy: auth.userId, revokedAt: new Date() },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYSLIP_REVOKED',
      entityType: 'Payslip',
      entityId: payslipId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { payslipNumber: prev.payslipNumber },
    });
    return serializePayslip(updated);
  }

  public async listForRun(auth: AdminAuthorizationContext, payrollRunId: string) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'READ');
    const rows = await prisma.payslip.findMany({
      where: { payrollRunId, organizationId: auth.organizationId },
      include: { employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } } },
      orderBy: [{ payslipNumber: 'asc' }, { versionNumber: 'desc' }],
    });
    return rows.map(serializePayslip);
  }

  public async listAll(auth: AdminAuthorizationContext, query: { page: number; limit: number; employeeId?: string; status?: string }) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'READ');
    const where: Prisma.PayslipWhereInput = {
      organizationId: auth.organizationId,
      ...(query.employeeId ? { employeeProfileId: query.employeeId } : {}),
      ...(query.status ? { status: query.status as never } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.payslip.count({ where }),
      prisma.payslip.findMany({
        where,
        include: { employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { items: items.map(serializePayslip), pagination: { page: query.page, limit: query.limit, total } };
  }

  public async getById(auth: AdminAuthorizationContext, id: string) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'READ');
    const p = await prisma.payslip.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } } },
    });
    if (!p) throw ApiError.notFound('Payslip not found', 'PAYSLIP_NOT_FOUND');
    return serializePayslip(p);
  }

  public async downloadById(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'READ');
    const p = await prisma.payslip.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!p) throw ApiError.notFound('Payslip not found', 'PAYSLIP_NOT_FOUND');

    const obj = await storageService.getObjectStream(p.pdfStorageKey);
    const stored = await readStreamToBuffer(obj.stream);
    const buffer = p.isEncrypted ? decryptFinancialDocument(stored, 'PAYSLIP') : stored;

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYSLIP_DOWNLOADED',
      entityType: 'Payslip',
      entityId: p.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { payslipNumber: p.payslipNumber, selfService: false },
    });

    return { buffer, filename: `${p.payslipNumber}.pdf` };
  }

  public async bulkDownloadZip(auth: AdminAuthorizationContext, payrollRunId: string, meta: RequestAuditMeta) {
    await this.requireCap(auth, 'HR_PAYSLIP_MANAGEMENT', 'READ');
    const slips = await prisma.payslip.findMany({
      where: {
        payrollRunId,
        organizationId: auth.organizationId,
        status: { in: ['GENERATED', 'PUBLISHED'] },
      },
      include: { employeeProfile: { select: { employeeCode: true } } },
      orderBy: { payslipNumber: 'asc' },
    });
    if (slips.length === 0) {
      throw ApiError.notFound('No active payslips found for this payroll run', 'PAYSLIPS_NOT_FOUND');
    }

    const entries = [];
    for (const s of slips) {
      const obj = await storageService.getObjectStream(s.pdfStorageKey);
      const stored = await readStreamToBuffer(obj.stream);
      const pdf = s.isEncrypted ? decryptFinancialDocument(stored, 'PAYSLIP') : stored;
      entries.push({ filename: `${s.payslipNumber}_${s.employeeProfile.employeeCode}.pdf`, content: pdf });
    }

    const zip = buildZipArchive(entries);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYSLIP_DOWNLOADED',
      entityType: 'PayrollRun',
      entityId: payrollRunId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { bulkZip: true, count: slips.length },
    });

    return { buffer: zip, filename: `payslips-${payrollRunId.slice(0, 8)}.zip` };
  }

  // Employee Self-Service (PUBLISHED slips ONLY, strictly own employeeProfileId)
  public async listMyPayslips(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.payslip.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id, status: 'PUBLISHED' },
      orderBy: [{ periodEnd: 'desc' }, { versionNumber: 'desc' }],
    });
    return rows.map(serializePayslip);
  }

  public async getMyPayslipById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const p = await prisma.payslip.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id, status: 'PUBLISHED' },
    });
    if (!p) throw ApiError.notFound('Published payslip not found', 'PAYSLIP_NOT_FOUND');
    return serializePayslip(p);
  }

  public async downloadMyPayslip(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const p = await prisma.payslip.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id, status: 'PUBLISHED' },
    });
    if (!p) throw ApiError.notFound('Published payslip not found', 'PAYSLIP_NOT_FOUND');

    const obj = await storageService.getObjectStream(p.pdfStorageKey);
    const stored = await readStreamToBuffer(obj.stream);
    const buffer = p.isEncrypted ? decryptFinancialDocument(stored, 'PAYSLIP') : stored;

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PAYSLIP_DOWNLOADED',
      entityType: 'Payslip',
      entityId: p.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { payslipNumber: p.payslipNumber, selfService: true },
    });

    return { buffer, filename: `${p.payslipNumber}.pdf` };
  }

  public formatMonthLabel(year: number, month: number): string {
    return `${MONTH_NAMES[month - 1] ?? `Month ${month}`} ${year}`;
  }

  public getDecimalHelper() {
    return d;
  }
}

export const payslipsService = new PayslipsService();
