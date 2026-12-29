import { type IncrementType, type TransferType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import {
  formatDateOnly,
  getPreviousIsoDate,
  getTodayIsoDateUtc,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import { d, dAdd, dPctOf, roundMoney } from '../payroll/payroll-decimal.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import {
  generateDocumentCode,
  requirePhase13Scope,
  toInputJson,
} from '../phase13/phase13.helpers.js';
import { generateBrandedLetterPdf } from '../phase13/phase13-pdf.service.js';

export class GrowthService {
  // ---------------------------------------------------------------------------
  // Promotions
  // ---------------------------------------------------------------------------

  public async createPromotion(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      toBranchId: string;
      toDepartmentId: string;
      toDesignationId: string;
      effectiveDate: string;
      reason: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_PROMOTION'], 'WRITE', input.toBranchId);

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      include: {
        departmentAssignments: {
          where: { effectiveTo: null },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          take: 1,
        },
      },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    const current = emp.departmentAssignments[0];
    if (!current) {
      throw ApiError.badRequest('Employee has no active department assignment', 'ASSIGNMENT_REQUIRED');
    }

    const targetDesig = await prisma.designation.findFirst({
      where: {
        id: input.toDesignationId,
        organizationId: auth.organizationId,
        departmentId: input.toDepartmentId,
        deletedAt: null,
      },
    });
    if (!targetDesig) {
      throw ApiError.notFound('Target designation not found in target department', 'DESIGNATION_NOT_FOUND');
    }

    const promotion = await prisma.employeePromotion.create({
      data: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        fromBranchId: current.branchId,
        fromDepartmentId: current.departmentId,
        fromDesignationId: current.designationId,
        fromDesignationName: emp.designation,
        toBranchId: input.toBranchId,
        toDepartmentId: input.toDepartmentId,
        toDesignationId: input.toDesignationId,
        toDesignationName: targetDesig.designationName,
        effectiveDate: parseIsoDateOnly(input.effectiveDate),
        reason: input.reason,
        status: 'PENDING_APPROVAL',
        idCardRegenRequired: true,
        createdBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PROMOTION_CREATED',
      entityType: 'EmployeePromotion',
      entityId: promotion.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { employeeProfileId: emp.id, toDesignation: targetDesig.designationName },
    });
    return promotion;
  }

  public async listPromotions(auth: AdminAuthorizationContext, employeeProfileId?: string) {
    await requirePhase13Scope(auth, ['HR_PROMOTION'], 'READ');
    return prisma.employeePromotion.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(employeeProfileId ? { employeeProfileId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async approvePromotion(
    auth: AdminAuthorizationContext,
    id: string,
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const promo = await prisma.employeePromotion.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!promo) throw ApiError.notFound('Promotion request not found', 'PROMOTION_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_PROMOTION'], 'WRITE', promo.toBranchId);

    if (promo.status !== 'PENDING_APPROVAL') {
      throw ApiError.conflict(`Promotion cannot be approved from status ${promo.status}`, 'INVALID_STATUS');
    }
    if (!auth.isSuperAdmin && promo.createdBy === auth.userId) {
      throw ApiError.forbidden('Maker-checker violation: cannot self-approve promotion', 'SELF_APPROVAL_DENIED');
    }

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: promo.employeeProfileId },
      include: { user: { select: { fullName: true } } },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const letterNumber = generateDocumentCode('PRM');
    const effIso = formatDateOnly(promo.effectiveDate);
    const pdf = await generateBrandedLetterPdf({
      organizationName: promo.organization.name,
      documentTitle: 'PROMOTION LETTER',
      referenceNumber: letterNumber,
      issueDate: getTodayIsoDateUtc(),
      recipientName: emp.user.fullName,
      recipientMeta: [`Employee Code: ${emp.employeeCode}`],
      paragraphs: [
        `Congratulations! We are pleased to inform you that you have been promoted from ${promo.fromDesignationName} to ${promo.toDesignationName}, effective ${effIso}.`,
        promo.reason,
        'Note: Please coordinate with HR for updated ID card issuance if applicable.',
      ],
      keyValues: [
        { label: 'Previous Designation', value: promo.fromDesignationName },
        { label: 'New Designation', value: promo.toDesignationName },
        { label: 'Effective Date', value: effIso },
      ],
    });
    const letterStorageKey = `hrms/growth/promotions/${auth.organizationId}/${letterNumber}.pdf`;
    await storageService.putObject({ key: letterStorageKey, body: pdf, contentType: 'application/pdf' });

    const todayIso = getTodayIsoDateUtc();
    const shouldApplyNow = effIso <= todayIso;

    const updated = await prisma.$transaction(async (tx) => {
      if (shouldApplyNow) {
        // Close previous primary assignment (preserve history!)
        await tx.employeeDepartmentAssignment.updateMany({
          where: { employeeProfileId: emp.id, isPrimary: true, effectiveTo: null },
          data: { effectiveTo: parseIsoDateOnly(getPreviousIsoDate(effIso)) },
        });
        await tx.employeeDepartmentAssignment.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            branchId: promo.toBranchId,
            departmentId: promo.toDepartmentId,
            designationId: promo.toDesignationId,
            isPrimary: true,
            effectiveFrom: promo.effectiveDate,
            assignedBy: auth.userId,
          },
        });
        await tx.employeeProfile.update({
          where: { id: emp.id },
          data: { designation: promo.toDesignationName, updatedBy: auth.userId },
        });
      }

      const u = await tx.employeePromotion.update({
        where: { id },
        data: {
          status: shouldApplyNow ? 'APPLIED' : 'SCHEDULED',
          letterNumber,
          letterStorageKey,
          approvedBy: auth.userId,
          approvedAt: new Date(),
          appliedAt: shouldApplyNow ? new Date() : null,
          decisionRemarks: remarks ?? null,
        },
      });

      await tx.employeeEmploymentHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          eventType: 'PROMOTED',
          effectiveDate: promo.effectiveDate,
          branchId: promo.toBranchId,
          departmentId: promo.toDepartmentId,
          designationId: promo.toDesignationId,
          referenceType: 'EmployeePromotion',
          referenceId: promo.id,
          summary: `Promoted from ${promo.fromDesignationName} to ${promo.toDesignationName}`,
          metadata: toInputJson({ letterNumber, from: promo.fromDesignationName, to: promo.toDesignationName }),
          recordedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PROMOTION_APPROVED',
          entityType: 'EmployeePromotion',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { letterNumber, status: u.status },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async rejectPromotion(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const promo = await prisma.employeePromotion.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!promo) throw ApiError.notFound('Promotion request not found', 'PROMOTION_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_PROMOTION'], 'WRITE', promo.toBranchId);
    if (promo.status !== 'PENDING_APPROVAL') {
      throw ApiError.conflict(`Cannot reject promotion in status ${promo.status}`, 'INVALID_STATUS');
    }

    const updated = await prisma.employeePromotion.update({
      where: { id },
      data: {
        status: 'REJECTED',
        rejectedBy: auth.userId,
        rejectedAt: new Date(),
        decisionRemarks: reason,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PROMOTION_REJECTED',
      entityType: 'EmployeePromotion',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }

  // ---------------------------------------------------------------------------
  // Increments (exact Decimal math, no locked payroll mutation)
  // ---------------------------------------------------------------------------

  public async previewIncrement(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      incrementType: IncrementType;
      incrementValue: string;
      effectiveDate: string;
    },
  ) {
    await requirePhase13Scope(auth, ['HR_INCREMENT'], 'READ');
    const assignment = await prisma.employeeSalaryAssignment.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: input.employeeProfileId,
        status: 'ACTIVE',
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    const prevGross = assignment ? d(assignment.monthlyGross) : d(0);
    const val = d(input.incrementValue);
    const incAmount =
      input.incrementType === 'PERCENTAGE'
        ? roundMoney(dPctOf(prevGross, val), 'HALF_UP', 2)
        : roundMoney(val, 'HALF_UP', 2);
    const newGross = roundMoney(dAdd(prevGross, incAmount), 'HALF_UP', 2);
    const isRetroactive = input.effectiveDate < getTodayIsoDateUtc();

    return {
      employeeProfileId: input.employeeProfileId,
      previousMonthlyGross: prevGross.toFixed(2),
      incrementType: input.incrementType,
      incrementValue: val.toFixed(2),
      incrementMonthlyAmount: incAmount.toFixed(2),
      newMonthlyGross: newGross.toFixed(2),
      newAnnualGross: d(newGross).times(12).toFixed(2),
      effectiveDate: input.effectiveDate,
      isRetroactive,
      arrearsRequirementNote: isRetroactive
        ? 'Retroactive effective date detected. Locked payroll will NOT be mutated; an arrears adjustment will be required.'
        : null,
    };
  }

  public async createIncrement(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      incrementType: IncrementType;
      incrementValue: string;
      effectiveDate: string;
      reason: string;
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      include: {
        departmentAssignments: { where: { effectiveTo: null }, orderBy: { isPrimary: 'desc' }, take: 1 },
      },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    const branchId = emp.departmentAssignments[0]?.branchId;
    if (!branchId) throw ApiError.badRequest('Employee has no active branch assignment', 'BRANCH_REQUIRED');

    await requirePhase13Scope(auth, ['HR_INCREMENT'], 'WRITE', branchId);
    const preview = await this.previewIncrement(auth, input);

    const inc = await prisma.employeeIncrement.create({
      data: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        branchId,
        incrementType: input.incrementType,
        incrementValue: d(input.incrementValue),
        previousMonthlyGross: d(preview.previousMonthlyGross),
        incrementMonthlyAmount: d(preview.incrementMonthlyAmount),
        newMonthlyGross: d(preview.newMonthlyGross),
        effectiveDate: parseIsoDateOnly(input.effectiveDate),
        isRetroactive: preview.isRetroactive,
        arrearsRequired: preview.isRetroactive,
        reason: input.reason,
        status: 'PENDING_APPROVAL',
        createdBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'INCREMENT_CREATED',
      entityType: 'EmployeeIncrement',
      entityId: inc.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        employeeProfileId: emp.id,
        previousMonthlyGross: preview.previousMonthlyGross,
        newMonthlyGross: preview.newMonthlyGross,
      },
    });
    return inc;
  }

  public async listIncrements(auth: AdminAuthorizationContext, employeeProfileId?: string) {
    await requirePhase13Scope(auth, ['HR_INCREMENT'], 'READ');
    return prisma.employeeIncrement.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(employeeProfileId ? { employeeProfileId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async approveIncrement(
    auth: AdminAuthorizationContext,
    id: string,
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const inc = await prisma.employeeIncrement.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!inc) throw ApiError.notFound('Increment request not found', 'INCREMENT_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_INCREMENT'], 'WRITE', inc.branchId);
    if (inc.status !== 'PENDING_APPROVAL') {
      throw ApiError.conflict(`Cannot approve increment in status ${inc.status}`, 'INVALID_STATUS');
    }
    if (!auth.isSuperAdmin && inc.createdBy === auth.userId) {
      throw ApiError.forbidden('Maker-checker violation: cannot self-approve increment', 'SELF_APPROVAL_DENIED');
    }

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: inc.employeeProfileId },
      include: { user: { select: { fullName: true } } },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const letterNumber = generateDocumentCode('INC');
    const effIso = formatDateOnly(inc.effectiveDate);
    const pdf = await generateBrandedLetterPdf({
      organizationName: inc.organization.name,
      documentTitle: 'SALARY INCREMENT LETTER',
      referenceNumber: letterNumber,
      issueDate: getTodayIsoDateUtc(),
      recipientName: emp.user.fullName,
      recipientMeta: [`Employee Code: ${emp.employeeCode}`],
      paragraphs: [
        `In recognition of your contributions, we are pleased to confirm a revision to your compensation effective ${effIso}.`,
        inc.reason,
        inc.isRetroactive
          ? 'Because the effective date precedes the approval date, any retroactive difference will be processed via an authorized arrears adjustment without altering locked payroll.'
          : 'The revised compensation will take effect on the date shown below.',
      ],
      keyValues: [
        { label: 'Previous Monthly Gross', value: `₹ ${inc.previousMonthlyGross.toFixed(2)}` },
        { label: 'Increment Amount', value: `₹ ${inc.incrementMonthlyAmount.toFixed(2)}` },
        { label: 'Revised Monthly Gross', value: `₹ ${inc.newMonthlyGross.toFixed(2)}` },
        { label: 'Effective Date', value: effIso },
      ],
    });
    const letterStorageKey = `hrms/growth/increments/${auth.organizationId}/${letterNumber}.pdf`;
    await storageService.putObject({ key: letterStorageKey, body: pdf, contentType: 'application/pdf' });

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.employeeIncrement.update({
        where: { id },
        data: {
          status: effIso <= getTodayIsoDateUtc() ? 'APPROVED' : 'SCHEDULED',
          letterNumber,
          letterStorageKey,
          approvedBy: auth.userId,
          approvedAt: new Date(),
          decisionRemarks: remarks ?? null,
        },
      });
      await tx.employeeEmploymentHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          eventType: 'INCREMENTED',
          effectiveDate: inc.effectiveDate,
          branchId: inc.branchId,
          referenceType: 'EmployeeIncrement',
          referenceId: inc.id,
          summary: `Salary increment approved (${letterNumber})`,
          metadata: toInputJson({
            previousMonthlyGross: inc.previousMonthlyGross.toFixed(2),
            newMonthlyGross: inc.newMonthlyGross.toFixed(2),
            isRetroactive: inc.isRetroactive,
          }),
          recordedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'INCREMENT_APPROVED',
          entityType: 'EmployeeIncrement',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { letterNumber },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async rejectIncrement(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const inc = await prisma.employeeIncrement.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!inc) throw ApiError.notFound('Increment request not found', 'INCREMENT_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_INCREMENT'], 'WRITE', inc.branchId);
    if (inc.status !== 'PENDING_APPROVAL') {
      throw ApiError.conflict(`Cannot reject increment in status ${inc.status}`, 'INVALID_STATUS');
    }
    const updated = await prisma.employeeIncrement.update({
      where: { id },
      data: { status: 'REJECTED', rejectedBy: auth.userId, rejectedAt: new Date(), decisionRemarks: reason },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'INCREMENT_REJECTED',
      entityType: 'EmployeeIncrement',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }

  // ---------------------------------------------------------------------------
  // Transfers (prevent overlapping active transfers, preserve history)
  // ---------------------------------------------------------------------------

  public async createTransfer(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      transferType: TransferType;
      toBranchId: string;
      toDepartmentId: string;
      toDesignationId: string;
      toManagerId?: string;
      effectiveDate: string;
      endDate?: string;
      reason: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_TRANSFER'], 'WRITE', input.toBranchId);
    if (input.transferType === 'TEMPORARY' && (!input.endDate || input.endDate <= input.effectiveDate)) {
      throw ApiError.validation([
        { field: 'endDate', message: 'Temporary transfers require an endDate after effectiveDate' },
      ]);
    }

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      include: {
        departmentAssignments: { where: { effectiveTo: null }, orderBy: { isPrimary: 'desc' }, take: 1 },
      },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    const current = emp.departmentAssignments[0];
    if (!current) throw ApiError.badRequest('Employee has no active assignment', 'ASSIGNMENT_REQUIRED');

    const [targetBranch, targetDept, targetDesig] = await Promise.all([
      prisma.branch.findFirst({
        where: { id: input.toBranchId, organizationId: auth.organizationId, deletedAt: null },
      }),
      prisma.department.findFirst({
        where: { id: input.toDepartmentId, organizationId: auth.organizationId, deletedAt: null },
      }),
      prisma.designation.findFirst({
        where: {
          id: input.toDesignationId,
          organizationId: auth.organizationId,
          departmentId: input.toDepartmentId,
          deletedAt: null,
        },
      }),
    ]);
    if (!targetBranch) throw ApiError.notFound('Target branch not found', 'BRANCH_NOT_FOUND');
    if (!targetDept) throw ApiError.notFound('Target department not found', 'DEPARTMENT_NOT_FOUND');
    if (!targetDesig) throw ApiError.notFound('Target designation not found', 'DESIGNATION_NOT_FOUND');

    // Prevent overlapping active/pending/scheduled transfers (handles open-ended permanent transfers)
    const effDate = parseIsoDateOnly(input.effectiveDate);
    const endDate = input.endDate ? parseIsoDateOnly(input.endDate) : null;
    const overlap = await prisma.employeeTransfer.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        status: { in: ['PENDING_APPROVAL', 'APPROVED', 'SCHEDULED'] },
        AND: [
          {
            OR: [{ endDate: null }, { endDate: { gte: effDate } }],
          },
          ...(endDate ? [{ effectiveDate: { lte: endDate } }] : []),
        ],
      },
    });
    if (overlap) {
      throw ApiError.conflict(
        'An overlapping pending or scheduled transfer already exists for this employee',
        'OVERLAPPING_TRANSFER',
      );
    }

    const transfer = await prisma.employeeTransfer.create({
      data: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        transferType: input.transferType,
        fromBranchId: current.branchId,
        fromDepartmentId: current.departmentId,
        fromDesignationId: current.designationId,
        fromManagerId: emp.reportingManagerId,
        toBranchId: input.toBranchId,
        toDepartmentId: input.toDepartmentId,
        toDesignationId: input.toDesignationId,
        toManagerId: input.toManagerId ?? emp.reportingManagerId,
        effectiveDate: effDate,
        endDate,
        reason: input.reason,
        status: 'PENDING_APPROVAL',
        idCardRegenRequired: current.branchId !== input.toBranchId,
        createdBy: auth.userId,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRANSFER_CREATED',
      entityType: 'EmployeeTransfer',
      entityId: transfer.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { employeeProfileId: emp.id, toBranchId: input.toBranchId, transferType: input.transferType },
    });
    return transfer;
  }

  public async listTransfers(auth: AdminAuthorizationContext, employeeProfileId?: string) {
    await requirePhase13Scope(auth, ['HR_TRANSFER'], 'READ');
    return prisma.employeeTransfer.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(employeeProfileId ? { employeeProfileId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async approveTransfer(
    auth: AdminAuthorizationContext,
    id: string,
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const trf = await prisma.employeeTransfer.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { organization: { select: { name: true } } },
    });
    if (!trf) throw ApiError.notFound('Transfer request not found', 'TRANSFER_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_TRANSFER'], 'WRITE', trf.toBranchId);
    if (trf.status !== 'PENDING_APPROVAL') {
      throw ApiError.conflict(`Cannot approve transfer in status ${trf.status}`, 'INVALID_STATUS');
    }
    if (!auth.isSuperAdmin && trf.createdBy === auth.userId) {
      throw ApiError.forbidden('Maker-checker violation: cannot self-approve transfer', 'SELF_APPROVAL_DENIED');
    }

    const [emp, toBranch, toDept, toDesig] = await Promise.all([
      prisma.employeeProfile.findFirst({
        where: { id: trf.employeeProfileId },
        include: { user: { select: { fullName: true } } },
      }),
      prisma.branch.findUnique({ where: { id: trf.toBranchId }, select: { branchName: true } }),
      prisma.department.findUnique({ where: { id: trf.toDepartmentId }, select: { departmentName: true } }),
      prisma.designation.findUnique({ where: { id: trf.toDesignationId }, select: { designationName: true } }),
    ]);
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');

    const letterNumber = generateDocumentCode('TRF');
    const effIso = formatDateOnly(trf.effectiveDate);
    const pdf = await generateBrandedLetterPdf({
      organizationName: trf.organization.name,
      documentTitle: 'EMPLOYEE TRANSFER ORDER',
      referenceNumber: letterNumber,
      issueDate: getTodayIsoDateUtc(),
      recipientName: emp.user.fullName,
      recipientMeta: [`Employee Code: ${emp.employeeCode}`],
      paragraphs: [
        `This letter confirms your ${trf.transferType.toLowerCase()} transfer effective ${effIso}.`,
        trf.reason,
        'Note: ERP permissions are NOT automatically expanded upon transfer and will be re-evaluated separately by authorized administrators.',
      ],
      keyValues: [
        { label: 'Target Branch', value: toBranch?.branchName ?? trf.toBranchId },
        { label: 'Target Department', value: toDept?.departmentName ?? trf.toDepartmentId },
        { label: 'Designation', value: toDesig?.designationName ?? emp.designation },
        { label: 'Transfer Type', value: trf.transferType },
        { label: 'Effective Date', value: effIso },
      ],
    });
    const letterStorageKey = `hrms/growth/transfers/${auth.organizationId}/${letterNumber}.pdf`;
    await storageService.putObject({ key: letterStorageKey, body: pdf, contentType: 'application/pdf' });

    const shouldApplyNow = effIso <= getTodayIsoDateUtc();

    const updated = await prisma.$transaction(async (tx) => {
      if (shouldApplyNow) {
        if (trf.transferType === 'PERMANENT') {
          await tx.employeeDepartmentAssignment.updateMany({
            where: { employeeProfileId: emp.id, isPrimary: true, effectiveTo: null },
            data: { effectiveTo: parseIsoDateOnly(getPreviousIsoDate(effIso)) },
          });
        }
        await tx.employeeDepartmentAssignment.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: emp.id,
            branchId: trf.toBranchId,
            departmentId: trf.toDepartmentId,
            designationId: trf.toDesignationId,
            isPrimary: trf.transferType === 'PERMANENT',
            effectiveFrom: trf.effectiveDate,
            effectiveTo: trf.endDate,
            assignedBy: auth.userId,
          },
        });
        if (trf.toManagerId !== undefined && trf.toManagerId !== emp.reportingManagerId) {
          await tx.employeeProfile.update({
            where: { id: emp.id },
            data: { reportingManagerId: trf.toManagerId, updatedBy: auth.userId },
          });
        }
      }

      const u = await tx.employeeTransfer.update({
        where: { id },
        data: {
          status: shouldApplyNow ? 'APPLIED' : 'SCHEDULED',
          letterNumber,
          letterStorageKey,
          approvedBy: auth.userId,
          approvedAt: new Date(),
          appliedAt: shouldApplyNow ? new Date() : null,
          decisionRemarks: remarks ?? null,
        },
      });
      await tx.employeeEmploymentHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          eventType: 'TRANSFERRED',
          effectiveDate: trf.effectiveDate,
          branchId: trf.toBranchId,
          departmentId: trf.toDepartmentId,
          designationId: trf.toDesignationId,
          referenceType: 'EmployeeTransfer',
          referenceId: trf.id,
          summary: `${trf.transferType} transfer to ${toBranch?.branchName ?? 'branch'} (${letterNumber})`,
          metadata: toInputJson({ transferType: trf.transferType, fromBranchId: trf.fromBranchId, toBranchId: trf.toBranchId }),
          recordedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'TRANSFER_APPROVED',
          entityType: 'EmployeeTransfer',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { letterNumber, status: u.status },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async rejectTransfer(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const trf = await prisma.employeeTransfer.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!trf) throw ApiError.notFound('Transfer request not found', 'TRANSFER_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_TRANSFER'], 'WRITE', trf.toBranchId);
    if (trf.status !== 'PENDING_APPROVAL') {
      throw ApiError.conflict(`Cannot reject transfer in status ${trf.status}`, 'INVALID_STATUS');
    }
    const updated = await prisma.employeeTransfer.update({
      where: { id },
      data: { status: 'REJECTED', rejectedBy: auth.userId, rejectedAt: new Date(), decisionRemarks: reason },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRANSFER_REJECTED',
      entityType: 'EmployeeTransfer',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }

  public async cancelTransfer(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const trf = await prisma.employeeTransfer.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!trf) throw ApiError.notFound('Transfer request not found', 'TRANSFER_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_TRANSFER'], 'WRITE', trf.toBranchId);
    if (trf.status === 'APPLIED' || trf.status === 'CANCELLED' || trf.status === 'REJECTED') {
      throw ApiError.conflict(`Cannot cancel transfer in status ${trf.status}`, 'INVALID_STATUS');
    }
    const updated = await prisma.employeeTransfer.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledBy: auth.userId,
        cancelledAt: new Date(),
        decisionRemarks: reason ?? null,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'TRANSFER_CANCELLED',
      entityType: 'EmployeeTransfer',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }

  // Employment History
  public async getEmploymentHistory(auth: AdminAuthorizationContext, employeeProfileId: string) {
    await requirePhase13Scope(auth, ['HR_PROMOTION', 'HR_INCREMENT', 'HR_TRANSFER', 'HR_PROBATION'], 'READ');
    return prisma.employeeEmploymentHistory.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId },
      orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  public async getMyEmploymentHistory(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.employeeEmploymentHistory.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
    });
  }
}

export const growthService = new GrowthService();
