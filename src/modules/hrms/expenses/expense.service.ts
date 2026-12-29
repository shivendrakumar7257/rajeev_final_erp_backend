import type { ExpenseClaimStatus, ExpenseReimbursementMethod, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import {
  computeContentSha256,
  decryptPhase12Document,
  encryptPhase12Document,
} from '../../../utils/statutory-security.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import {
  diffDaysBetweenIsoDates,
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
  readStreamToBuffer,
} from '../hrms.constants.js';
import { buildCsvBuffer, buildXlsxBuffer, requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { d, dAdd, dMax, dSub, formatMoney, ZERO } from '../payroll/payroll-decimal.js';
import { phase12NotificationService } from '../phase12/phase12-notification.service.js';
import { phase12PayrollIntegrationService } from '../phase12/phase12-payroll-integration.service.js';
import {
  nextExpenseClaimCode,
  requirePhase12Scope,
  resolveEmployeePayrollBranch,
} from '../phase12/phase12.helpers.js';

function buildDuplicateKey(employeeProfileId: string, vendorName?: string | null, invoiceNumber?: string | null): string | null {
  const inv = invoiceNumber?.trim().toUpperCase();
  if (!inv) return null;
  const vendor = (vendorName ?? '').trim().toUpperCase();
  return `${employeeProfileId}:${vendor}:${inv}`;
}

function serializeClaim(c: {
  id: string;
  organizationId: string;
  employeeProfileId: string;
  branchId: string;
  claimNumber: string;
  title: string;
  description: string | null;
  requestedAmount: Prisma.Decimal;
  approvedAmount: Prisma.Decimal;
  rejectedAmount: Prisma.Decimal;
  reimbursedAmount: Prisma.Decimal;
  outstandingAmount: Prisma.Decimal;
  currency: string;
  reimbursementMethod: ExpenseReimbursementMethod;
  containsSensitive: boolean;
  duplicateFlag: boolean;
  duplicateNotes: string | null;
  claimVersion: number;
  status: ExpenseClaimStatus;
  submittedAt: Date | null;
  approvedAt: Date | null;
  rejectionReason: string | null;
  changesNote: string | null;
  createdAt: Date;
  updatedAt: Date;
  employeeProfile?: { employeeCode: string; user: { fullName: string } };
  branch?: { branchCode: string; branchName: string };
  items?: Array<{
    id: string;
    categoryId: string;
    expenseDate: Date;
    amount: Prisma.Decimal;
    approvedAmount: Prisma.Decimal;
    rejectedAmount: Prisma.Decimal;
    vendorName: string | null;
    invoiceNumber: string | null;
    paymentMethod: string;
    businessPurpose: string;
    gstAmount: Prisma.Decimal | null;
    gstin: string | null;
    status: string;
    rejectionReason: string | null;
    category?: { categoryCode: string; categoryName: string; isSensitiveMedical: boolean; isTaxable: boolean };
  }>;
  attachments?: Array<{
    id: string;
    itemId: string | null;
    originalFileName: string;
    mimeType: string;
    fileSize: number;
    isSensitive: boolean;
    createdAt: Date;
  }>;
}) {
  return {
    id: c.id,
    organizationId: c.organizationId,
    employeeProfileId: c.employeeProfileId,
    ...(c.employeeProfile
      ? { employeeCode: c.employeeProfile.employeeCode, employeeName: c.employeeProfile.user.fullName }
      : {}),
    branchId: c.branchId,
    branch: c.branch ?? null,
    claimNumber: c.claimNumber,
    title: c.title,
    description: c.description,
    requestedAmount: formatMoney(c.requestedAmount),
    approvedAmount: formatMoney(c.approvedAmount),
    rejectedAmount: formatMoney(c.rejectedAmount),
    reimbursedAmount: formatMoney(c.reimbursedAmount),
    outstandingAmount: formatMoney(c.outstandingAmount),
    currency: c.currency,
    reimbursementMethod: c.reimbursementMethod,
    containsSensitive: c.containsSensitive,
    duplicateFlag: c.duplicateFlag,
    duplicateNotes: c.duplicateNotes,
    claimVersion: c.claimVersion,
    status: c.status,
    submittedAt: c.submittedAt ? c.submittedAt.toISOString() : null,
    approvedAt: c.approvedAt ? c.approvedAt.toISOString() : null,
    rejectionReason: c.rejectionReason,
    changesNote: c.changesNote,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    ...(c.items
      ? {
          items: c.items.map((it) => ({
            ...it,
            expenseDate: formatDateOnly(it.expenseDate),
            amount: formatMoney(it.amount),
            approvedAmount: formatMoney(it.approvedAmount),
            rejectedAmount: formatMoney(it.rejectedAmount),
            gstAmount: it.gstAmount ? formatMoney(it.gstAmount) : null,
            // Redact medical businessPurpose in general listings if sensitive
            businessPurpose: it.category?.isSensitiveMedical ? '[SENSITIVE MEDICAL EXPENSE]' : it.businessPurpose,
          })),
        }
      : {}),
    ...(c.attachments
      ? {
          attachments: c.attachments.map((a) => ({
            id: a.id,
            itemId: a.itemId,
            originalFileName: a.originalFileName,
            mimeType: a.mimeType,
            fileSize: a.fileSize,
            isSensitive: a.isSensitive,
            createdAt: a.createdAt.toISOString(),
          })),
        }
      : {}),
  };
}

export class ExpenseService {
  // ==========================================================================
  // Expense Categories
  // ==========================================================================

  public async createCategory(
    auth: AdminAuthorizationContext,
    input: {
      categoryCode?: string;
      categoryName: string;
      description?: string | null;
      applicableBranchIds: string[];
      requiresReceipt: boolean;
      requiresInvoiceNumber: boolean;
      requiresVendorName: boolean;
      isSensitiveMedical: boolean;
      isTaxable: boolean;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_EXPENSE_CATEGORY', 'WRITE');
    const code = (
      input.categoryCode ??
      input.categoryName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30)
    ).toUpperCase();
    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.expenseCategory.create({
          data: {
            organizationId: auth.organizationId,
            categoryCode: code,
            categoryName: input.categoryName.trim(),
            description: input.description ?? null,
            applicableBranchIds: input.applicableBranchIds,
            requiresReceipt: input.requiresReceipt,
            requiresInvoiceNumber: input.requiresInvoiceNumber,
            requiresVendorName: input.requiresVendorName,
            isSensitiveMedical: input.isSensitiveMedical,
            isTaxable: input.isTaxable,
            createdBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EXPENSE_CATEGORY_CREATED',
            entityType: 'ExpenseCategory',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { categoryCode: code },
          },
          tx,
        );
        return created;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(`Expense category code "${code}" already exists`, 'DUPLICATE_EXPENSE_CATEGORY');
      }
      throw err;
    }
  }

  public async listCategories(auth: AdminAuthorizationContext, includeInactive = false) {
    await requirePhase12Scope(auth, ['HR_EXPENSE_CATEGORY', 'HR_EXPENSE_POLICY', 'HR_EXPENSE_MANAGEMENT'], 'READ');
    return prisma.expenseCategory.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: { categoryName: 'asc' },
    });
  }

  public async getCategoryById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_EXPENSE_CATEGORY', 'HR_EXPENSE_POLICY', 'HR_EXPENSE_MANAGEMENT'], 'READ');
    const row = await prisma.expenseCategory.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!row) throw ApiError.notFound('Expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
    return row;
  }

  public async updateCategory(
    auth: AdminAuthorizationContext,
    id: string,
    input: Partial<{
      categoryName: string;
      description: string | null;
      applicableBranchIds: string[];
      requiresReceipt: boolean;
      requiresInvoiceNumber: boolean;
      requiresVendorName: boolean;
      isSensitiveMedical: boolean;
      isTaxable: boolean;
    }>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_EXPENSE_CATEGORY', 'WRITE');
    const row = await prisma.expenseCategory.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!row) throw ApiError.notFound('Expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
    const updated = await prisma.expenseCategory.update({ where: { id }, data: { ...input, updatedBy: auth.userId } });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EXPENSE_CATEGORY_UPDATED',
      entityType: 'ExpenseCategory',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { categoryCode: updated.categoryCode },
    });
    return updated;
  }

  public async setCategoryStatus(auth: AdminAuthorizationContext, id: string, isActive: boolean, meta: RequestAuditMeta) {
    await requirePhase12Scope(auth, 'HR_EXPENSE_CATEGORY', 'WRITE');
    const row = await prisma.expenseCategory.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!row) throw ApiError.notFound('Expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
    const updated = await prisma.expenseCategory.update({ where: { id }, data: { isActive, updatedBy: auth.userId } });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EXPENSE_CATEGORY_STATUS_CHANGED',
      entityType: 'ExpenseCategory',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { isActive },
    });
    return updated;
  }

  // ==========================================================================
  // Expense Policies (Versioned)
  // ==========================================================================

  public async createPolicy(
    auth: AdminAuthorizationContext,
    input: {
      categoryId: string;
      policyCode?: string;
      policyName: string;
      description?: string | null;
      initialVersion?: {
        eligibleBranchIds: string[];
        eligibleDepartmentIds: string[];
        eligibleDesignationIds: string[];
        eligibleEmploymentTypes: string[];
        maxClaimAmount?: string | null;
        dailyLimit?: string | null;
        monthlyLimit?: string | null;
        annualLimit?: string | null;
        receiptThreshold: string;
        submissionDeadlineDays: number;
        maxAttachmentCount: number;
        allowedPaymentMethods: string[];
        reimbursementMethod: ExpenseReimbursementMethod;
        allowLateSubmission: boolean;
        allowExceptionApproval: boolean;
        approvalWorkflowId?: string | null;
        effectiveFrom: string;
        effectiveTo?: string | null;
      };
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_EXPENSE_POLICY', 'WRITE');
    const cat = await prisma.expenseCategory.findFirst({ where: { id: input.categoryId, organizationId: auth.organizationId, deletedAt: null } });
    if (!cat) throw ApiError.notFound('Expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
    const code = (input.policyCode ?? `EP_${input.policyName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 24)}`).toUpperCase();
    return prisma.$transaction(async (tx) => {
      const policy = await tx.expensePolicy.create({
        data: {
          organizationId: auth.organizationId,
          categoryId: input.categoryId,
          policyCode: code,
          policyName: input.policyName.trim(),
          description: input.description ?? null,
          createdBy: auth.userId,
        },
      });
      let version = null;
      if (input.initialVersion) {
        const iv = input.initialVersion;
        version = await tx.expensePolicyVersion.create({
          data: {
            policyId: policy.id,
            versionNumber: 1,
            status: 'DRAFT',
            eligibleBranchIds: iv.eligibleBranchIds,
            eligibleDepartmentIds: iv.eligibleDepartmentIds,
            eligibleDesignationIds: iv.eligibleDesignationIds,
            eligibleEmploymentTypes: iv.eligibleEmploymentTypes,
            maxClaimAmount: iv.maxClaimAmount ? d(iv.maxClaimAmount) : null,
            dailyLimit: iv.dailyLimit ? d(iv.dailyLimit) : null,
            monthlyLimit: iv.monthlyLimit ? d(iv.monthlyLimit) : null,
            annualLimit: iv.annualLimit ? d(iv.annualLimit) : null,
            receiptThreshold: d(iv.receiptThreshold),
            submissionDeadlineDays: iv.submissionDeadlineDays,
            maxAttachmentCount: iv.maxAttachmentCount,
            allowedPaymentMethods: iv.allowedPaymentMethods,
            reimbursementMethod: iv.reimbursementMethod,
            allowLateSubmission: iv.allowLateSubmission,
            allowExceptionApproval: iv.allowExceptionApproval,
            approvalWorkflowId: iv.approvalWorkflowId ?? null,
            effectiveFrom: parseIsoDateOnly(iv.effectiveFrom),
            effectiveTo: iv.effectiveTo ? parseIsoDateOnly(iv.effectiveTo) : null,
            createdBy: auth.userId,
          },
        });
      }
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EXPENSE_POLICY_CREATED',
          entityType: 'ExpensePolicy',
          entityId: policy.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyCode: code },
        },
        tx,
      );
      return { ...policy, versions: version ? [version] : [] };
    });
  }

  public async listPolicies(auth: AdminAuthorizationContext) {
    await requirePhase12Scope(auth, ['HR_EXPENSE_POLICY', 'HR_EXPENSE_MANAGEMENT'], 'READ');
    return prisma.expensePolicy.findMany({
      where: { organizationId: auth.organizationId },
      include: { category: true, versions: { orderBy: { versionNumber: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getPolicyById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase12Scope(auth, ['HR_EXPENSE_POLICY', 'HR_EXPENSE_MANAGEMENT'], 'READ');
    const row = await prisma.expensePolicy.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { category: true, versions: { orderBy: { versionNumber: 'desc' } } },
    });
    if (!row) throw ApiError.notFound('Expense policy not found', 'EXPENSE_POLICY_NOT_FOUND');
    return row;
  }

  public async updatePolicy(
    auth: AdminAuthorizationContext,
    id: string,
    input: { policyName?: string; description?: string | null; isActive?: boolean },
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_EXPENSE_POLICY', 'WRITE');
    const row = await prisma.expensePolicy.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!row) throw ApiError.notFound('Expense policy not found', 'EXPENSE_POLICY_NOT_FOUND');
    const updated = await prisma.expensePolicy.update({ where: { id }, data: { ...input, updatedBy: auth.userId } });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EXPENSE_POLICY_UPDATED',
      entityType: 'ExpensePolicy',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { policyCode: updated.policyCode },
    });
    return updated;
  }

  public async createPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    iv: NonNullable<Parameters<ExpenseService['createPolicy']>[1]['initialVersion']>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_EXPENSE_POLICY', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const pol = await tx.expensePolicy.findFirst({
        where: { id: policyId, organizationId: auth.organizationId },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!pol) throw ApiError.notFound('Expense policy not found', 'EXPENSE_POLICY_NOT_FOUND');
      const nextVer = (pol.versions[0]?.versionNumber ?? 0) + 1;
      const version = await tx.expensePolicyVersion.create({
        data: {
          policyId,
          versionNumber: nextVer,
          status: 'DRAFT',
          eligibleBranchIds: iv.eligibleBranchIds,
          eligibleDepartmentIds: iv.eligibleDepartmentIds,
          eligibleDesignationIds: iv.eligibleDesignationIds,
          eligibleEmploymentTypes: iv.eligibleEmploymentTypes,
          maxClaimAmount: iv.maxClaimAmount ? d(iv.maxClaimAmount) : null,
          dailyLimit: iv.dailyLimit ? d(iv.dailyLimit) : null,
          monthlyLimit: iv.monthlyLimit ? d(iv.monthlyLimit) : null,
          annualLimit: iv.annualLimit ? d(iv.annualLimit) : null,
          receiptThreshold: d(iv.receiptThreshold),
          submissionDeadlineDays: iv.submissionDeadlineDays,
          maxAttachmentCount: iv.maxAttachmentCount,
          allowedPaymentMethods: iv.allowedPaymentMethods,
          reimbursementMethod: iv.reimbursementMethod,
          allowLateSubmission: iv.allowLateSubmission,
          allowExceptionApproval: iv.allowExceptionApproval,
          approvalWorkflowId: iv.approvalWorkflowId ?? null,
          effectiveFrom: parseIsoDateOnly(iv.effectiveFrom),
          effectiveTo: iv.effectiveTo ? parseIsoDateOnly(iv.effectiveTo) : null,
          createdBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EXPENSE_POLICY_VERSION_CREATED',
          entityType: 'ExpensePolicyVersion',
          entityId: version.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyId, versionNumber: nextVer },
        },
        tx,
      );
      return version;
    });
  }

  public async publishPolicyVersion(
    auth: AdminAuthorizationContext,
    policyId: string,
    versionId: string,
    meta: RequestAuditMeta,
  ) {
    await requirePhase12Scope(auth, 'HR_EXPENSE_POLICY', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const version = await tx.expensePolicyVersion.findFirst({
        where: { id: versionId, policyId, policy: { organizationId: auth.organizationId } },
      });
      if (!version) throw ApiError.notFound('Expense policy version not found', 'POLICY_VERSION_NOT_FOUND');
      const todayIso = getTodayIsoDateUtc();
      const targetStatus = formatDateOnly(version.effectiveFrom) > todayIso ? 'SCHEDULED' : 'PUBLISHED';
      const updated = await tx.expensePolicyVersion.update({
        where: { id: versionId },
        data: { status: targetStatus, publishedBy: auth.userId, publishedAt: new Date() },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EXPENSE_POLICY_PUBLISHED',
          entityType: 'ExpensePolicyVersion',
          entityId: versionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { policyId, versionNumber: version.versionNumber, status: targetStatus },
        },
        tx,
      );
      return updated;
    });
  }

  // ==========================================================================
  // Employee Self-Service Claims
  // ==========================================================================

  public async listMyCategories(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const branchId = emp.departmentAssignments[0]?.branchId ?? null;
    const cats = await prisma.expenseCategory.findMany({
      where: { organizationId: auth.organizationId, isActive: true, deletedAt: null },
      orderBy: { categoryName: 'asc' },
    });
    return cats.filter((c) => {
      const list = Array.isArray(c.applicableBranchIds) ? (c.applicableBranchIds as string[]) : [];
      return list.length === 0 || (branchId !== null && list.includes(branchId));
    });
  }

  public async createClaim(
    auth: AdminAuthorizationContext,
    input: {
      title: string;
      description?: string | null;
      reimbursementMethod: ExpenseReimbursementMethod;
      idempotencyKey?: string;
      items: Array<{
        categoryId: string;
        expenseDate: string;
        amount: string;
        vendorName?: string | null;
        invoiceNumber?: string | null;
        paymentMethod: string;
        businessPurpose: string;
        gstAmount?: string | null;
        gstin?: string | null;
        employeeRemarks?: string | null;
      }>;
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const branchId = await resolveEmployeePayrollBranch(auth.organizationId, emp.id);
    const todayIso = getTodayIsoDateUtc();

    if (input.idempotencyKey) {
      const existing = await prisma.expenseClaim.findUnique({
        where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey: input.idempotencyKey } },
        include: { items: { include: { category: true } }, attachments: true },
      });
      if (existing) return serializeClaim(existing);
    }

    // Validate items strictly on backend; calculate total solely on backend
    let requestedTotal = ZERO;
    let containsSensitive = false;
    let duplicateFlag = false;
    const duplicateNotes: string[] = [];

    const validatedItems: Array<{
      categoryId: string;
      expenseDate: string;
      amount: string;
      vendorName?: string | null;
      invoiceNumber?: string | null;
      paymentMethod: string;
      businessPurpose: string;
      gstAmount?: string | null;
      gstin?: string | null;
      employeeRemarks?: string | null;
      amt: Prisma.Decimal;
      dupKey: string | null;
    }> = [];
    for (const item of input.items) {
      if (item.expenseDate > todayIso) {
        throw ApiError.validation([{ field: 'expenseDate', message: `Future expense date (${item.expenseDate}) is not allowed` }]);
      }
      const amt = d(item.amount);
      if (amt.lte(ZERO)) {
        throw ApiError.validation([{ field: 'amount', message: 'Expense amount must be strictly positive' }]);
      }
      const cat = await prisma.expenseCategory.findFirst({
        where: { id: item.categoryId, organizationId: auth.organizationId, isActive: true, deletedAt: null },
      });
      if (!cat) throw ApiError.notFound('Active expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
      if (cat.isSensitiveMedical) containsSensitive = true;
      if (cat.requiresInvoiceNumber && !item.invoiceNumber?.trim()) {
        throw ApiError.validation([{ field: 'invoiceNumber', message: `Category "${cat.categoryName}" requires an invoice number` }]);
      }
      if (cat.requiresVendorName && !item.vendorName?.trim()) {
        throw ApiError.validation([{ field: 'vendorName', message: `Category "${cat.categoryName}" requires a vendor name` }]);
      }

      const dupKey = buildDuplicateKey(emp.id, item.vendorName, item.invoiceNumber);
      if (dupKey) {
        const dupMatch = await prisma.expenseClaimItem.findFirst({
          where: {
            duplicateKey: dupKey,
            claim: {
              organizationId: auth.organizationId,
              status: { notIn: ['WITHDRAWN', 'REJECTED', 'CANCELLED'] },
            },
          },
        });
        if (dupMatch) {
          throw ApiError.conflict(
            `Duplicate invoice detected for vendor "${item.vendorName ?? ''}" and invoice "${item.invoiceNumber ?? ''}"`,
            'DUPLICATE_EXPENSE_INVOICE',
          );
        }
      }

      // Soft check: identical amount & date without invoice -> flag for review (do NOT block legitimate duplicates!)
      const softMatch = await prisma.expenseClaimItem.findFirst({
        where: {
          expenseDate: parseIsoDateOnly(item.expenseDate),
          amount: amt,
          claim: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            status: { notIn: ['WITHDRAWN', 'REJECTED', 'CANCELLED'] },
          },
        },
      });
      if (softMatch) {
        duplicateFlag = true;
        duplicateNotes.push(`Same amount (${formatMoney(amt)}) on ${item.expenseDate} exists in another claim`);
      }

      requestedTotal = dAdd(requestedTotal, amt);
      validatedItems.push({ ...item, amt, dupKey });
    }

    const claim = await prisma.$transaction(async (tx) => {
      const claimNumber = await nextExpenseClaimCode(tx, auth.organizationId);
      const created = await tx.expenseClaim.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          branchId,
          claimNumber,
          title: input.title,
          description: input.description ?? null,
          requestedAmount: requestedTotal,
          outstandingAmount: ZERO,
          reimbursementMethod: input.reimbursementMethod,
          containsSensitive,
          duplicateFlag,
          duplicateNotes: duplicateNotes.length > 0 ? duplicateNotes.join('; ') : null,
          idempotencyKey: input.idempotencyKey ?? null,
          status: 'DRAFT',
          items: {
            create: validatedItems.map((it) => ({
              categoryId: it.categoryId,
              expenseDate: parseIsoDateOnly(it.expenseDate),
              amount: it.amt,
              vendorName: it.vendorName ?? null,
              invoiceNumber: it.invoiceNumber ?? null,
              paymentMethod: it.paymentMethod,
              businessPurpose: it.businessPurpose,
              gstAmount: it.gstAmount ? d(it.gstAmount) : null,
              gstin: it.gstin ?? null,
              employeeRemarks: it.employeeRemarks ?? null,
              duplicateKey: it.dupKey,
            })),
          },
        },
        include: { items: { include: { category: true } }, attachments: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EXPENSE_CLAIM_CREATED',
          entityType: 'ExpenseClaim',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { claimNumber, requestedAmount: formatMoney(requestedTotal) },
        },
        tx,
      );
      return created;
    });

    return serializeClaim(claim);
  }

  public async listMyClaims(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.expenseClaim.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { items: { include: { category: true } }, attachments: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(serializeClaim);
  }

  public async getMyClaimById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const row = await prisma.expenseClaim.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { items: { include: { category: true } }, attachments: true, payments: true },
    });
    if (!row) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
    return {
      ...serializeClaim(row),
      payments: row.payments.map((p) => ({
        ...p,
        amount: formatMoney(p.amount),
        paymentDate: formatDateOnly(p.paymentDate),
      })),
    };
  }

  public async updateMyClaim(
    auth: AdminAuthorizationContext,
    id: string,
    input: { title?: string; description?: string | null; reimbursementMethod?: ExpenseReimbursementMethod },
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const claim = await prisma.expenseClaim.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
    if (!['DRAFT', 'CHANGES_REQUESTED'].includes(claim.status)) {
      throw ApiError.conflict(`Cannot edit claim in status ${claim.status}`, 'INVALID_STATE_TRANSITION');
    }
    const updated = await prisma.expenseClaim.update({
      where: { id },
      data: { ...input, claimVersion: { increment: 1 } },
      include: { items: { include: { category: true } }, attachments: true },
    });
    return serializeClaim(updated);
  }

  public async addItemToClaim(
    auth: AdminAuthorizationContext,
    claimId: string,
    item: {
      categoryId: string;
      expenseDate: string;
      amount: string;
      vendorName?: string | null;
      invoiceNumber?: string | null;
      paymentMethod: string;
      businessPurpose: string;
      gstAmount?: string | null;
      gstin?: string | null;
      employeeRemarks?: string | null;
    },
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    if (item.expenseDate > getTodayIsoDateUtc()) {
      throw ApiError.validation([{ field: 'expenseDate', message: 'Future expense dates are not allowed' }]);
    }
    return prisma.$transaction(async (tx) => {
      const claim = await tx.expenseClaim.findFirst({
        where: { id: claimId, organizationId: auth.organizationId, employeeProfileId: emp.id },
      });
      if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
      if (!['DRAFT', 'CHANGES_REQUESTED'].includes(claim.status)) {
        throw ApiError.conflict(`Cannot modify items in status ${claim.status}`, 'INVALID_STATE_TRANSITION');
      }
      const dupKey = buildDuplicateKey(emp.id, item.vendorName, item.invoiceNumber);
      const amt = d(item.amount);
      await tx.expenseClaimItem.create({
        data: {
          claimId,
          categoryId: item.categoryId,
          expenseDate: parseIsoDateOnly(item.expenseDate),
          amount: amt,
          vendorName: item.vendorName ?? null,
          invoiceNumber: item.invoiceNumber ?? null,
          paymentMethod: item.paymentMethod,
          businessPurpose: item.businessPurpose,
          gstAmount: item.gstAmount ? d(item.gstAmount) : null,
          gstin: item.gstin ?? null,
          employeeRemarks: item.employeeRemarks ?? null,
          duplicateKey: dupKey,
        },
      });
      const allItems = await tx.expenseClaimItem.findMany({ where: { claimId } });
      const newTotal = allItems.reduce((s, x) => dAdd(s, x.amount), ZERO);
      const updated = await tx.expenseClaim.update({
        where: { id: claimId },
        data: { requestedAmount: newTotal, claimVersion: { increment: 1 } },
        include: { items: { include: { category: true } }, attachments: true },
      });
      return serializeClaim(updated);
    });
  }

  public async updateItemInClaim(
    auth: AdminAuthorizationContext,
    claimId: string,
    itemId: string,
    input: Partial<{ expenseDate: string; amount: string; vendorName: string | null; invoiceNumber: string | null; businessPurpose: string }>,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const claim = await tx.expenseClaim.findFirst({
        where: { id: claimId, organizationId: auth.organizationId, employeeProfileId: emp.id },
      });
      if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
      if (!['DRAFT', 'CHANGES_REQUESTED'].includes(claim.status)) {
        throw ApiError.conflict(`Cannot modify items in status ${claim.status}`, 'INVALID_STATE_TRANSITION');
      }
      await tx.expenseClaimItem.update({
        where: { id: itemId },
        data: {
          ...(input.expenseDate ? { expenseDate: parseIsoDateOnly(input.expenseDate) } : {}),
          ...(input.amount ? { amount: d(input.amount) } : {}),
          ...(input.vendorName !== undefined ? { vendorName: input.vendorName } : {}),
          ...(input.invoiceNumber !== undefined ? { invoiceNumber: input.invoiceNumber } : {}),
          ...(input.businessPurpose ? { businessPurpose: input.businessPurpose } : {}),
        },
      });
      const allItems = await tx.expenseClaimItem.findMany({ where: { claimId } });
      const newTotal = allItems.reduce((s, x) => dAdd(s, x.amount), ZERO);
      const updated = await tx.expenseClaim.update({
        where: { id: claimId },
        data: { requestedAmount: newTotal, claimVersion: { increment: 1 } },
        include: { items: { include: { category: true } }, attachments: true },
      });
      return serializeClaim(updated);
    });
  }

  public async deleteItemFromClaim(auth: AdminAuthorizationContext, claimId: string, itemId: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const claim = await tx.expenseClaim.findFirst({
        where: { id: claimId, organizationId: auth.organizationId, employeeProfileId: emp.id },
      });
      if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
      if (!['DRAFT', 'CHANGES_REQUESTED'].includes(claim.status)) {
        throw ApiError.conflict(`Cannot delete items in status ${claim.status}`, 'INVALID_STATE_TRANSITION');
      }
      await tx.expenseClaimItem.delete({ where: { id: itemId } });
      const allItems = await tx.expenseClaimItem.findMany({ where: { claimId } });
      const newTotal = allItems.reduce((s, x) => dAdd(s, x.amount), ZERO);
      const updated = await tx.expenseClaim.update({
        where: { id: claimId },
        data: { requestedAmount: newTotal, claimVersion: { increment: 1 } },
        include: { items: { include: { category: true } }, attachments: true },
      });
      return serializeClaim(updated);
    });
  }

  public async uploadAttachment(
    auth: AdminAuthorizationContext,
    claimId: string,
    file: Express.Multer.File | undefined,
    itemId?: string,
  ) {
    if (!file) throw ApiError.validation([{ field: 'file', message: 'Receipt file is required' }]);
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const claim = await prisma.expenseClaim.findFirst({
      where: { id: claimId, organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { attachments: true },
    });
    if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
    if (claim.attachments.length >= env.HRMS_EXPENSE_MAX_ATTACHMENTS) {
      throw ApiError.validation([{ field: 'file', message: `Maximum ${env.HRMS_EXPENSE_MAX_ATTACHMENTS} attachments allowed per claim` }]);
    }

    const contentHash = computeContentSha256(file.buffer);
    const dupAtt = await prisma.expenseAttachment.findFirst({
      where: {
        contentHash,
        claim: {
          organizationId: auth.organizationId,
          status: { notIn: ['WITHDRAWN', 'REJECTED', 'CANCELLED'] },
        },
      },
    });
    if (dupAtt) {
      throw ApiError.conflict('Duplicate receipt document detected across claims', 'DUPLICATE_EXPENSE_RECEIPT');
    }

    const encrypted = encryptPhase12Document(file.buffer, 'EXPENSE_RECEIPT');
    const storageKey = `expenses/${emp.id}/${claim.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.bin`;
    await storageService.putObject({ key: storageKey, body: encrypted, contentType: 'application/octet-stream' });

    try {
      return await prisma.expenseAttachment.create({
        data: {
          claimId,
          itemId: itemId ?? null,
          originalFileName: file.originalname.slice(0, 180),
          storageKey,
          mimeType: file.mimetype,
          fileSize: file.size,
          contentHash,
          isEncrypted: true,
          isSensitive: claim.containsSensitive,
          uploadedBy: auth.userId,
        },
      });
    } catch (err) {
      await storageService.deleteObject(storageKey).catch(() => undefined);
      throw err;
    }
  }

  public async submitClaim(auth: AdminAuthorizationContext, claimId: string, isResubmit: boolean, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const todayIso = getTodayIsoDateUtc();

    const submitted = await prisma.$transaction(async (tx) => {
      // Lock employee profile row for concurrency-safe budget limit validation!
      await tx.$queryRaw`SELECT "id" FROM "employee_profiles" WHERE "id" = ${emp.id}::uuid FOR UPDATE`;

      const claim = await tx.expenseClaim.findFirst({
        where: { id: claimId, organizationId: auth.organizationId, employeeProfileId: emp.id },
        include: { items: { include: { category: true } }, attachments: true },
      });
      if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
      const allowedFrom = isResubmit ? ['CHANGES_REQUESTED', 'DRAFT'] : ['DRAFT'];
      if (!allowedFrom.includes(claim.status)) {
        throw ApiError.conflict(`Cannot submit claim in status ${claim.status}`, 'INVALID_STATE_TRANSITION');
      }
      if (claim.items.length === 0) {
        throw ApiError.validation([{ field: 'items', message: 'At least one expense item is required' }]);
      }

      // Enforce category receipt requirements & policy daily/monthly/annual limits with budget reservations
      for (const item of claim.items) {
        const polVer = await tx.expensePolicyVersion.findFirst({
          where: {
            policy: { organizationId: auth.organizationId, categoryId: item.categoryId, isActive: true },
            status: 'PUBLISHED',
            effectiveFrom: { lte: item.expenseDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: item.expenseDate } }],
          },
          orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
        });

        const itemDateIso = formatDateOnly(item.expenseDate);
        if (polVer) {
          const daysOld = diffDaysBetweenIsoDates(itemDateIso, todayIso);
          if (!polVer.allowLateSubmission && daysOld > polVer.submissionDeadlineDays) {
            throw ApiError.validation([
              { field: 'expenseDate', message: `Expense exceeds ${polVer.submissionDeadlineDays}-day submission deadline` },
            ]);
          }
          if (item.category.requiresReceipt && item.amount.gt(polVer.receiptThreshold) && claim.attachments.length === 0) {
            throw ApiError.validation([{ field: 'attachments', message: `Receipt is required for "${item.category.categoryName}"` }]);
          }
          if (polVer.maxClaimAmount && item.amount.gt(polVer.maxClaimAmount)) {
            throw ApiError.validation([{ field: 'amount', message: `Exceeds max claim amount (${formatMoney(polVer.maxClaimAmount)})` }]);
          }

          // Check and reserve DAILY, MONTHLY, ANNUAL budgets atomically
          const scopes: Array<{ scope: 'DAILY' | 'MONTHLY' | 'ANNUAL'; limit: Prisma.Decimal | null; periodKey: string }> = [
            { scope: 'DAILY', limit: polVer.dailyLimit, periodKey: itemDateIso },
            { scope: 'MONTHLY', limit: polVer.monthlyLimit, periodKey: itemDateIso.slice(0, 7) },
            { scope: 'ANNUAL', limit: polVer.annualLimit, periodKey: itemDateIso.slice(0, 4) },
          ];
          for (const sc of scopes) {
            if (!sc.limit) continue;
            const activeRes = await tx.expenseBudgetReservation.findMany({
              where: {
                employeeProfileId: emp.id,
                policyVersionId: polVer.id,
                limitScope: sc.scope,
                periodKey: sc.periodKey,
                status: { in: ['RESERVED', 'PARTIALLY_RELEASED', 'CONSUMED'] },
              },
            });
            const used = activeRes.reduce((s, r) => dAdd(s, dSub(r.reservedAmount, r.releasedAmount)), ZERO);
            if (dAdd(used, item.amount).gt(sc.limit)) {
              throw ApiError.conflict(
                `${sc.scope} expense budget exceeded (${formatMoney(used)} + ${formatMoney(item.amount)} > ${formatMoney(sc.limit)})`,
                'EXPENSE_BUDGET_EXCEEDED',
              );
            }
            await tx.expenseBudgetReservation.create({
              data: {
                organizationId: auth.organizationId,
                employeeProfileId: emp.id,
                policyVersionId: polVer.id,
                claimId: claim.id,
                periodKey: sc.periodKey,
                limitScope: sc.scope,
                reservedAmount: item.amount,
                status: 'RESERVED',
              },
            });
          }
        } else if (item.category.requiresReceipt && claim.attachments.length === 0) {
          throw ApiError.validation([{ field: 'attachments', message: `Receipt is required for "${item.category.categoryName}"` }]);
        }
      }

      const updated = await tx.expenseClaim.update({
        where: { id: claimId },
        data: { status: 'SUBMITTED', submittedAt: new Date() },
        include: { items: { include: { category: true } }, attachments: true },
      });

      await tx.expenseApproval.create({
        data: { claimId, claimVersion: updated.claimVersion, action: 'SUBMITTED', actorId: auth.userId },
      });
      await tx.expenseLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          claimId,
          entryType: 'CLAIM_SUBMITTED',
          amount: updated.requestedAmount,
          balanceAfter: ZERO,
          referenceType: 'ExpenseClaim',
          referenceId: claimId,
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isResubmit ? 'EXPENSE_CLAIM_RESUBMITTED' : 'EXPENSE_CLAIM_SUBMITTED',
          entityType: 'ExpenseClaim',
          entityId: claimId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { claimNumber: updated.claimNumber },
        },
        tx,
      );
      return updated;
    });

    await phase12NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: auth.userId,
      eventType: 'EXPENSE_SUBMITTED',
      title: 'Expense Claim Submitted',
      message: `Your expense claim (${submitted.claimNumber}) has been submitted for approval.`,
      entityType: 'ExpenseClaim',
      entityId: submitted.id,
      referenceCode: submitted.claimNumber,
      idempotencyKey: `exp-submitted:${submitted.id}:v${submitted.claimVersion}`,
    });

    return serializeClaim(submitted);
  }

  public async withdrawClaim(auth: AdminAuthorizationContext, claimId: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const claim = await tx.expenseClaim.findFirst({
        where: { id: claimId, organizationId: auth.organizationId, employeeProfileId: emp.id },
      });
      if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
      if (!['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED'].includes(claim.status)) {
        throw ApiError.conflict(`Cannot withdraw claim in status ${claim.status}`, 'INVALID_STATE_TRANSITION');
      }
      // Release all active budget reservations!
      const reservations = await tx.expenseBudgetReservation.findMany({
        where: { claimId, status: { in: ['RESERVED', 'PARTIALLY_RELEASED'] } },
      });
      for (const r of reservations) {
        await tx.expenseBudgetReservation.update({
          where: { id: r.id },
          data: { releasedAmount: r.reservedAmount, status: 'RELEASED' },
        });
      }
      const updated = await tx.expenseClaim.update({
        where: { id: claimId },
        data: { status: 'WITHDRAWN' },
      });
      await tx.expenseApproval.create({
        data: { claimId, claimVersion: updated.claimVersion, action: 'WITHDRAWN', actorId: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EXPENSE_CLAIM_WITHDRAWN',
          entityType: 'ExpenseClaim',
          entityId: claimId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { claimNumber: claim.claimNumber },
        },
        tx,
      );
      return serializeClaim(updated);
    });
  }

  public async listMyReimbursements(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const payments = await prisma.expensePayment.findMany({
      where: { organizationId: auth.organizationId, claim: { employeeProfileId: emp.id } },
      include: { claim: { select: { claimNumber: true, title: true } } },
      orderBy: { paymentDate: 'desc' },
    });
    return payments.map((p) => ({
      ...p,
      amount: formatMoney(p.amount),
      paymentDate: formatDateOnly(p.paymentDate),
    }));
  }

  // ==========================================================================
  // HR Expense Management & Reimbursement Processing
  // ==========================================================================

  public async listClaims(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; branchId?: string; employeeId?: string; status?: string },
  ) {
    const scope = await requirePhase12Scope(
      auth,
      ['HR_EXPENSE_MANAGEMENT', 'HR_EXPENSE_APPROVAL', 'HR_REIMBURSEMENT_PAYMENT'],
      'READ',
      query.branchId,
    );
    const where: Prisma.ExpenseClaimWhereInput = {
      organizationId: auth.organizationId,
      ...(query.employeeId ? { employeeProfileId: query.employeeId } : {}),
      ...(query.status ? { status: query.status as ExpenseClaimStatus } : {}),
      ...(query.branchId
        ? { branchId: query.branchId }
        : !scope.isSuperAdmin
          ? { branchId: { in: scope.branchIds } }
          : {}),
    };
    const [total, items] = await Promise.all([
      prisma.expenseClaim.count({ where }),
      prisma.expenseClaim.findMany({
        where,
        include: {
          employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
          branch: { select: { branchCode: true, branchName: true } },
          items: { include: { category: true } },
          attachments: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { total, page: query.page, limit: query.limit, items: items.map(serializeClaim) };
  }

  public async getClaimById(auth: AdminAuthorizationContext, id: string) {
    const claim = await prisma.expenseClaim.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        branch: { select: { branchCode: true, branchName: true } },
        items: { include: { category: true } },
        attachments: true,
        payments: true,
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
    await requirePhase12Scope(auth, ['HR_EXPENSE_MANAGEMENT', 'HR_EXPENSE_APPROVAL', 'HR_REIMBURSEMENT_PAYMENT'], 'READ', claim.branchId);
    return {
      ...serializeClaim(claim),
      payments: claim.payments.map((p) => ({
        ...p,
        amount: formatMoney(p.amount),
        paymentDate: formatDateOnly(p.paymentDate),
      })),
      approvals: claim.approvals,
    };
  }

  public async approveClaim(
    auth: AdminAuthorizationContext,
    claimId: string,
    input: {
      remarks?: string | null;
      itemDecisions?: Array<{ itemId: string; approvedAmount: string; rejectionReason?: string | null }>;
    },
    meta: RequestAuditMeta,
  ) {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "expense_claims" WHERE "id" = ${claimId}::uuid FOR UPDATE`;

      const claim = await tx.expenseClaim.findFirst({
        where: { id: claimId, organizationId: auth.organizationId },
        include: { employeeProfile: { select: { userId: true } }, items: true },
      });
      if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_EXPENSE_APPROVAL', 'WRITE', claim.branchId);

      if (claim.employeeProfile.userId === auth.userId) {
        throw ApiError.forbidden('You cannot approve your own expense claim', 'SELF_APPROVAL_FORBIDDEN');
      }
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(claim.status)) {
        throw ApiError.conflict(`Cannot approve claim in status ${claim.status}`, 'INVALID_STATE_TRANSITION');
      }

      const decMap = new Map((input.itemDecisions ?? []).map((i) => [i.itemId, i]));
      let totalApproved = ZERO;
      let totalRejected = ZERO;

      for (const item of claim.items) {
        const decision = decMap.get(item.id);
        const approvedAmt = decision ? d(decision.approvedAmount) : item.amount;
        if (approvedAmt.lt(ZERO) || approvedAmt.gt(item.amount)) {
          throw ApiError.validation([{ field: 'approvedAmount', message: 'Approved amount must be between 0 and requested item amount' }]);
        }
        const rejectedAmt = dSub(item.amount, approvedAmt);
        if (rejectedAmt.gt(ZERO) && !decision?.rejectionReason?.trim()) {
          throw ApiError.validation([{ field: 'rejectionReason', message: 'Rejection reason is required for reduced or rejected items' }]);
        }
        const itemStatus = approvedAmt.isZero()
          ? 'REJECTED'
          : rejectedAmt.gt(ZERO)
            ? 'PARTIALLY_APPROVED'
            : 'APPROVED';
        await tx.expenseClaimItem.update({
          where: { id: item.id },
          data: {
            approvedAmount: approvedAmt,
            rejectedAmount: rejectedAmt,
            status: itemStatus,
            rejectionReason: decision?.rejectionReason ?? null,
          },
        });
        totalApproved = dAdd(totalApproved, approvedAmt);
        totalRejected = dAdd(totalRejected, rejectedAmt);
      }

      // Release unused reserved budget proportionally if partial approval occurred
      if (totalRejected.gt(ZERO)) {
        const reservations = await tx.expenseBudgetReservation.findMany({
          where: { claimId, status: 'RESERVED' },
        });
        let remainingToRelease = totalRejected;
        for (const r of reservations) {
          if (remainingToRelease.lte(ZERO)) break;
          const rel = remainingToRelease.gte(r.reservedAmount) ? r.reservedAmount : remainingToRelease;
          await tx.expenseBudgetReservation.update({
            where: { id: r.id },
            data: {
              releasedAmount: rel,
              status: rel.eq(r.reservedAmount) ? 'RELEASED' : 'PARTIALLY_RELEASED',
            },
          });
          remainingToRelease = dSub(remainingToRelease, rel);
        }
      }

      const nextStatus: ExpenseClaimStatus = totalApproved.isZero()
        ? 'REJECTED'
        : totalRejected.gt(ZERO)
          ? 'PARTIALLY_APPROVED'
          : 'APPROVED';

      const updated = await tx.expenseClaim.update({
        where: { id: claimId },
        data: {
          approvedAmount: totalApproved,
          rejectedAmount: totalRejected,
          outstandingAmount: totalApproved,
          status: nextStatus,
          approvedBy: auth.userId,
          approvedAt: new Date(),
        },
        include: { items: { include: { category: true } }, attachments: true },
      });
      await tx.expenseApproval.create({
        data: {
          claimId,
          claimVersion: updated.claimVersion,
          action: nextStatus,
          actorId: auth.userId,
          remarks: input.remarks ?? null,
        },
      });
      await tx.expenseLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          claimId,
          entryType: nextStatus === 'REJECTED' ? 'CLAIM_REJECTED' : 'CLAIM_APPROVED',
          amount: totalApproved,
          balanceAfter: totalApproved,
          referenceType: 'ExpenseClaim',
          referenceId: claimId,
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: nextStatus === 'PARTIALLY_APPROVED' ? 'EXPENSE_CLAIM_PARTIALLY_APPROVED' : nextStatus === 'REJECTED' ? 'EXPENSE_CLAIM_REJECTED' : 'EXPENSE_CLAIM_APPROVED',
          entityType: 'ExpenseClaim',
          entityId: claimId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { claimNumber: updated.claimNumber, approvedAmount: formatMoney(totalApproved), rejectedAmount: formatMoney(totalRejected) },
        },
        tx,
      );
      return { updated, employeeUserId: claim.employeeProfile.userId };
    });

    await phase12NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: result.employeeUserId,
      eventType: `EXPENSE_${result.updated.status}`,
      title: `Expense Claim ${result.updated.status.replace(/_/g, ' ')}`,
      message: `Your expense claim (${result.updated.claimNumber}) has been updated to ${result.updated.status}.`,
      entityType: 'ExpenseClaim',
      entityId: claimId,
      referenceCode: result.updated.claimNumber,
      idempotencyKey: `exp-${result.updated.status}:${claimId}`,
    });

    return serializeClaim(result.updated);
  }

  public async rejectOrRequestChanges(
    auth: AdminAuthorizationContext,
    claimId: string,
    mode: 'REJECT' | 'CHANGES_REQUESTED',
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const res = await prisma.$transaction(async (tx) => {
      const claim = await tx.expenseClaim.findFirst({
        where: { id: claimId, organizationId: auth.organizationId },
        include: { employeeProfile: { select: { userId: true } } },
      });
      if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_EXPENSE_APPROVAL', 'WRITE', claim.branchId);
      if (claim.employeeProfile.userId === auth.userId) {
        throw ApiError.forbidden('Self-approval or self-rejection is not permitted', 'SELF_APPROVAL_FORBIDDEN');
      }
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(claim.status)) {
        throw ApiError.conflict(`Invalid state transition from ${claim.status}`, 'INVALID_STATE_TRANSITION');
      }

      // Release reserved budget on rejection / changes requested
      const reservations = await tx.expenseBudgetReservation.findMany({
        where: { claimId, status: { in: ['RESERVED', 'PARTIALLY_RELEASED'] } },
      });
      for (const r of reservations) {
        await tx.expenseBudgetReservation.update({
          where: { id: r.id },
          data: { releasedAmount: r.reservedAmount, status: 'RELEASED' },
        });
      }

      const nextStatus: ExpenseClaimStatus = mode === 'REJECT' ? 'REJECTED' : 'CHANGES_REQUESTED';
      const updated = await tx.expenseClaim.update({
        where: { id: claimId },
        data: {
          status: nextStatus,
          ...(mode === 'REJECT' ? { rejectionReason: reason, rejectedAmount: claim.requestedAmount } : { changesNote: reason }),
        },
      });
      await tx.expenseApproval.create({
        data: { claimId, claimVersion: updated.claimVersion, action: nextStatus, actorId: auth.userId, remarks: reason },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: mode === 'REJECT' ? 'EXPENSE_CLAIM_REJECTED' : 'EXPENSE_CLAIM_CHANGES_REQUESTED',
          entityType: 'ExpenseClaim',
          entityId: claimId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { claimNumber: claim.claimNumber },
        },
        tx,
      );
      return { updated, employeeUserId: claim.employeeProfile.userId };
    });

    await phase12NotificationService.notifyPostCommit({
      organizationId: auth.organizationId,
      recipientUserId: res.employeeUserId,
      eventType: `EXPENSE_${mode}`,
      title: mode === 'REJECT' ? 'Expense Claim Rejected' : 'Changes Requested on Expense Claim',
      message: `Please review your expense claim (${res.updated.claimNumber}) in the portal.`,
      entityType: 'ExpenseClaim',
      entityId: claimId,
      referenceCode: res.updated.claimNumber,
      idempotencyKey: `exp-${mode}:${claimId}:v${res.updated.claimVersion}`,
    });

    return serializeClaim(res.updated);
  }

  public async downloadAttachment(
    auth: AdminAuthorizationContext,
    claimId: string,
    attachmentId: string,
    meta: RequestAuditMeta,
  ) {
    const att = await prisma.expenseAttachment.findFirst({
      where: { id: attachmentId, claimId, claim: { organizationId: auth.organizationId } },
      include: { claim: true },
    });
    if (!att) throw ApiError.notFound('Attachment not found', 'ATTACHMENT_NOT_FOUND');

    // Sensitive medical receipts require dedicated HR_EXPENSE_DOCUMENTS permission
    const requiredCaps = att.isSensitive
      ? ['HR_EXPENSE_DOCUMENTS' as const]
      : ['HR_EXPENSE_DOCUMENTS' as const, 'HR_EXPENSE_APPROVAL' as const, 'HR_EXPENSE_MANAGEMENT' as const];
    await requirePhase12Scope(auth, requiredCaps, 'READ', att.claim.branchId);

    const streamRes = await storageService.getObjectStream(att.storageKey);
    const encBuf = await readStreamToBuffer(streamRes.stream);
    const buffer = att.isEncrypted ? decryptPhase12Document(encBuf, 'EXPENSE_RECEIPT') : encBuf;

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EXPENSE_ATTACHMENT_VIEWED',
      entityType: 'ExpenseAttachment',
      entityId: attachmentId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { claimId, isSensitive: att.isSensitive },
    });

    return { buffer, mimeType: att.mimeType, filename: att.originalFileName };
  }

  public async getClaimHistory(auth: AdminAuthorizationContext, claimId: string) {
    const claim = await prisma.expenseClaim.findFirst({ where: { id: claimId, organizationId: auth.organizationId } });
    if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
    await requirePhase12Scope(auth, ['HR_EXPENSE_MANAGEMENT', 'HR_EXPENSE_APPROVAL'], 'READ', claim.branchId);
    const approvals = await prisma.expenseApproval.findMany({ where: { claimId }, orderBy: { createdAt: 'asc' } });
    const ledger = await prisma.expenseLedgerEntry.findMany({ where: { claimId }, orderBy: { createdAt: 'asc' } });
    return {
      approvals,
      ledger: ledger.map((l) => ({
        ...l,
        amount: formatMoney(l.amount),
        balanceAfter: formatMoney(l.balanceAfter),
      })),
    };
  }

  public async recordReimbursement(
    auth: AdminAuthorizationContext,
    claimId: string,
    input: {
      method: ExpenseReimbursementMethod;
      amount: string;
      paymentDate: string;
      paymentMode: string;
      transactionReference?: string | null;
      payrollPeriodId?: string | null;
      idempotencyKey: string;
      remarks?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "expense_claims" WHERE "id" = ${claimId}::uuid FOR UPDATE`;

      const existingIdemp = await tx.expensePayment.findUnique({
        where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey: input.idempotencyKey } },
      });
      if (existingIdemp) {
        return {
          payment: { ...existingIdemp, amount: formatMoney(existingIdemp.amount), paymentDate: formatDateOnly(existingIdemp.paymentDate) },
          idempotentReplay: true,
          employeeUserId: null as string | null,
        };
      }

      const claim = await tx.expenseClaim.findFirst({
        where: { id: claimId, organizationId: auth.organizationId },
        include: { employeeProfile: { select: { userId: true } }, items: { include: { category: true } } },
      });
      if (!claim) throw ApiError.notFound('Expense claim not found', 'EXPENSE_CLAIM_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_REIMBURSEMENT_PAYMENT', 'WRITE', claim.branchId);

      if (!['APPROVED', 'PARTIALLY_APPROVED', 'PAYMENT_PENDING', 'PARTIALLY_REIMBURSED'].includes(claim.status)) {
        throw ApiError.conflict(`Cannot reimburse claim in status ${claim.status}`, 'INVALID_STATE_TRANSITION');
      }

      const amt = d(input.amount);
      if (amt.gt(claim.outstandingAmount)) {
        throw ApiError.conflict(
          `Reimbursement amount (${formatMoney(amt)}) exceeds outstanding (${formatMoney(claim.outstandingAmount)})`,
          'DUPLICATE_OR_EXCESS_REIMBURSEMENT',
        );
      }

      // If THROUGH_PAYROLL, integrate cleanly into payroll_external_inputs
      if (input.method === 'THROUGH_PAYROLL') {
        if (!input.payrollPeriodId) {
          throw ApiError.validation([{ field: 'payrollPeriodId', message: 'payrollPeriodId is required for THROUGH_PAYROLL reimbursement' }]);
        }
        const inputCode = `REIMB_${claim.claimNumber}_${input.idempotencyKey.slice(0, 12).toUpperCase()}`;
        await phase12PayrollIntegrationService.upsertExternalInput(tx, {
          organizationId: auth.organizationId,
          employeeProfileId: claim.employeeProfileId,
          payrollPeriodId: input.payrollPeriodId,
          payrollBranchId: claim.branchId,
          category: 'REIMBURSEMENT',
          inputCode,
          inputName: `Expense Reimbursement ${claim.claimNumber}`,
          affectsNetPay: true,
          isDeduction: false,
          isRequired: false,
          amount: amt,
          status: 'VERIFIED',
          sourceModule: 'PHASE_12_EXPENSES',
          externalRefId: `${claim.id}:${input.idempotencyKey}`,
          reservationStatus: 'RESERVED_FOR_PAYROLL',
          verifiedBy: auth.userId,
        });
      }

      const payment = await tx.expensePayment.create({
        data: {
          organizationId: auth.organizationId,
          claimId,
          method: input.method,
          amount: amt,
          paymentDate: parseIsoDateOnly(input.paymentDate),
          paymentMode: input.paymentMode,
          transactionReference: input.transactionReference ?? null,
          payrollPeriodId: input.payrollPeriodId ?? null,
          idempotencyKey: input.idempotencyKey,
          remarks: input.remarks ?? null,
          recordedBy: auth.userId,
        },
      });

      const newReimb = dAdd(claim.reimbursedAmount, amt);
      const newOut = dMax(ZERO, dSub(claim.approvedAmount, newReimb));
      const nextStatus: ExpenseClaimStatus = newOut.isZero() ? 'REIMBURSED' : 'PARTIALLY_REIMBURSED';

      await tx.expenseClaim.update({
        where: { id: claimId },
        data: {
          reimbursedAmount: newReimb,
          outstandingAmount: newOut,
          status: nextStatus,
        },
      });
      await tx.expenseLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          claimId,
          entryType: input.method === 'THROUGH_PAYROLL' ? 'REIMBURSEMENT_PAYROLL' : 'REIMBURSEMENT_SEPARATE',
          amount: amt,
          balanceAfter: newOut,
          referenceType: 'ExpensePayment',
          referenceId: payment.id,
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'REIMBURSEMENT_RECORDED',
          entityType: 'ExpensePayment',
          entityId: payment.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { claimNumber: claim.claimNumber, method: input.method, amount: formatMoney(amt) },
        },
        tx,
      );

      return {
        payment: {
          ...payment,
          amount: formatMoney(payment.amount),
          paymentDate: formatDateOnly(payment.paymentDate),
          outstandingAmountAfter: formatMoney(newOut),
          claimStatus: nextStatus,
        },
        idempotentReplay: false,
        employeeUserId: claim.employeeProfile.userId,
      };
    });

    if (result.employeeUserId && !result.idempotentReplay) {
      await phase12NotificationService.notifyPostCommit({
        organizationId: auth.organizationId,
        recipientUserId: result.employeeUserId,
        eventType: 'REIMBURSEMENT_RECORDED',
        title: 'Expense Reimbursement Recorded',
        message: 'A reimbursement has been recorded for your approved expense claim.',
        entityType: 'ExpenseClaim',
        entityId: claimId,
        idempotencyKey: `reimb-recorded:${result.payment.id}`,
      });
    }

    return result.payment;
  }

  public async reverseReimbursement(auth: AdminAuthorizationContext, paymentId: string, reason: string, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      const payment = await tx.expensePayment.findFirst({
        where: { id: paymentId, organizationId: auth.organizationId },
        include: { claim: true },
      });
      if (!payment) throw ApiError.notFound('Reimbursement payment not found', 'PAYMENT_NOT_FOUND');
      await requirePhase12Scope(auth, 'HR_REIMBURSEMENT_PAYMENT', 'WRITE', payment.claim.branchId);
      if (payment.isReversed) {
        throw ApiError.conflict('Reimbursement has already been reversed', 'DOUBLE_REVERSAL_FORBIDDEN');
      }

      await tx.expensePayment.update({
        where: { id: paymentId },
        data: { isReversed: true, reversalReason: reason, reversedBy: auth.userId, reversedAt: new Date() },
      });

      const newReimb = dMax(ZERO, dSub(payment.claim.reimbursedAmount, payment.amount));
      const newOut = dSub(payment.claim.approvedAmount, newReimb);
      await tx.expenseClaim.update({
        where: { id: payment.claimId },
        data: {
          reimbursedAmount: newReimb,
          outstandingAmount: newOut,
          status: newReimb.isZero() ? 'APPROVED' : 'PARTIALLY_REIMBURSED',
        },
      });
      await tx.expenseLedgerEntry.create({
        data: {
          organizationId: auth.organizationId,
          claimId: payment.claimId,
          entryType: 'REIMBURSEMENT_REVERSED',
          amount: payment.amount,
          balanceAfter: newOut,
          referenceType: 'ExpensePayment',
          referenceId: paymentId,
          notes: reason,
          actorId: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'REIMBURSEMENT_REVERSED',
          entityType: 'ExpensePayment',
          entityId: paymentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { claimId: payment.claimId, reason },
        },
        tx,
      );
      return {
        paymentId,
        isReversed: true,
        outstandingAmountAfter: formatMoney(newOut),
      };
    });
  }

  public async getDashboard(auth: AdminAuthorizationContext, branchId?: string) {
    const scope = await requirePhase12Scope(
      auth,
      ['HR_EXPENSE_MANAGEMENT', 'HR_EXPENSE_APPROVAL', 'HR_REIMBURSEMENT_PAYMENT'],
      'READ',
      branchId,
    );
    const claims = await prisma.expenseClaim.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(branchId ? { branchId } : !scope.isSuperAdmin ? { branchId: { in: scope.branchIds } } : {}),
      },
    });
    let pendingClaims = 0;
    let totalApproved = ZERO;
    let totalReimbursed = ZERO;
    let totalOutstanding = ZERO;
    for (const c of claims) {
      if (['SUBMITTED', 'UNDER_REVIEW'].includes(c.status)) pendingClaims += 1;
      totalApproved = dAdd(totalApproved, c.approvedAmount);
      totalReimbursed = dAdd(totalReimbursed, c.reimbursedAmount);
      totalOutstanding = dAdd(totalOutstanding, c.outstandingAmount);
    }
    return {
      totalClaims: claims.length,
      pendingExpenseClaims: pendingClaims,
      approvedReimbursement: formatMoney(totalApproved),
      reimbursedTotal: formatMoney(totalReimbursed),
      outstandingReimbursement: formatMoney(totalOutstanding),
    };
  }

  public async exportReport(auth: AdminAuthorizationContext, format: 'csv' | 'xlsx', branchId?: string) {
    const list = await this.listClaims(auth, { page: 1, limit: env.HRMS_FINANCIAL_EXPORT_MAX_ROWS, branchId });
    const cols = [
      { key: 'claimNumber' as const, header: 'Claim Number', width: 16 },
      { key: 'employeeCode' as const, header: 'Employee Code', width: 16 },
      { key: 'employeeName' as const, header: 'Employee Name', width: 24 },
      { key: 'requestedAmount' as const, header: 'Requested', width: 14 },
      { key: 'approvedAmount' as const, header: 'Approved', width: 14 },
      { key: 'reimbursedAmount' as const, header: 'Reimbursed', width: 14 },
      { key: 'outstandingAmount' as const, header: 'Outstanding', width: 14 },
      { key: 'status' as const, header: 'Status', width: 20 },
    ];
    if (format === 'csv') {
      return {
        buffer: buildCsvBuffer(cols, list.items as unknown as Array<Record<string, unknown>>),
        filename: 'expense-reimbursements.csv',
        mimeType: 'text/csv; charset=utf-8',
      };
    }
    return {
      buffer: await buildXlsxBuffer('Expense Reimbursements', cols, list.items as unknown as Array<Record<string, unknown>>),
      filename: 'expense-reimbursements.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
}

export const expenseService = new ExpenseService();
