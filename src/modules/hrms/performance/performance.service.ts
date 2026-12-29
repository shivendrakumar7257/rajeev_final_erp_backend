import {
  type PerformanceCycleStatus,
  type PerformanceCycleType,
  type PerformanceReviewStatus,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { isPrismaUniqueError, parseIsoDateOnly } from '../hrms.constants.js';
import { d, dAdd, dDiv, dMul, dSum, roundMoney } from '../payroll/payroll-decimal.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import {
  buildPaginationMeta,
  requirePhase13Scope,
} from '../phase13/phase13.helpers.js';

export class PerformanceService {
  // Cycles
  public async createCycle(
    auth: AdminAuthorizationContext,
    input: {
      cycleCode: string;
      name: string;
      cycleType: PerformanceCycleType;
      startDate: string;
      endDate: string;
      selfReviewDue?: string;
      managerReviewDue?: string;
      hrReviewDue?: string;
      description?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'WRITE');
    if (input.endDate < input.startDate) {
      throw ApiError.validation([{ field: 'endDate', message: 'endDate cannot be before startDate' }]);
    }

    try {
      const cycle = await prisma.performanceCycle.create({
        data: {
          organizationId: auth.organizationId,
          cycleCode: input.cycleCode.toUpperCase(),
          name: input.name,
          cycleType: input.cycleType,
          startDate: parseIsoDateOnly(input.startDate),
          endDate: parseIsoDateOnly(input.endDate),
          selfReviewDue: input.selfReviewDue ? parseIsoDateOnly(input.selfReviewDue) : null,
          managerReviewDue: input.managerReviewDue ? parseIsoDateOnly(input.managerReviewDue) : null,
          hrReviewDue: input.hrReviewDue ? parseIsoDateOnly(input.hrReviewDue) : null,
          description: input.description ?? null,
          status: 'ACTIVE',
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PERFORMANCE_CYCLE_CREATED',
        entityType: 'PerformanceCycle',
        entityId: cycle.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { cycleCode: cycle.cycleCode },
      });
      return cycle;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict('Performance cycle code already exists', 'DUPLICATE_CYCLE_CODE');
      }
      throw err;
    }
  }

  public async listCycles(auth: AdminAuthorizationContext, status?: PerformanceCycleStatus) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'READ');
    return prisma.performanceCycle.findMany({
      where: { organizationId: auth.organizationId, ...(status ? { status } : {}) },
      orderBy: { startDate: 'desc' },
    });
  }

  public async getCycleById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'READ');
    const cycle = await prisma.performanceCycle.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { _count: { select: { reviews: true, goals: true } } },
    });
    if (!cycle) throw ApiError.notFound('Performance cycle not found', 'CYCLE_NOT_FOUND');
    return cycle;
  }

  public async updateCycle(
    auth: AdminAuthorizationContext,
    id: string,
    input: Partial<{
      name: string;
      status: PerformanceCycleStatus;
      selfReviewDue: string;
      managerReviewDue: string;
      hrReviewDue: string;
      description: string;
    }>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'WRITE');
    const existing = await prisma.performanceCycle.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Performance cycle not found', 'CYCLE_NOT_FOUND');

    const updated = await prisma.performanceCycle.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.selfReviewDue !== undefined
          ? { selfReviewDue: parseIsoDateOnly(input.selfReviewDue) }
          : {}),
        ...(input.managerReviewDue !== undefined
          ? { managerReviewDue: parseIsoDateOnly(input.managerReviewDue) }
          : {}),
        ...(input.hrReviewDue !== undefined
          ? { hrReviewDue: parseIsoDateOnly(input.hrReviewDue) }
          : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        updatedBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PERFORMANCE_CYCLE_UPDATED',
      entityType: 'PerformanceCycle',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { status: updated.status },
    });
    return updated;
  }

  // Templates
  public async createTemplate(
    auth: AdminAuthorizationContext,
    input: {
      templateCode: string;
      name: string;
      departmentId?: string;
      designationId?: string;
      description?: string;
      criteria: Array<{
        title: string;
        description?: string;
        weight: number;
        minScore?: number;
        maxScore?: number;
      }>;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'WRITE');
    const totalWeight = dSum(input.criteria.map((c) => c.weight));
    if (!totalWeight.equals(d(100))) {
      throw ApiError.validation([
        { field: 'criteria', message: `Total criteria weights must equal 100 (got ${totalWeight.toString()})` },
      ]);
    }
    for (const c of input.criteria) {
      if ((c.minScore ?? 0) >= (c.maxScore ?? 10)) {
        throw ApiError.validation([
          { field: 'criteria', message: `minScore must be less than maxScore for "${c.title}"` },
        ]);
      }
    }

    const template = await prisma.performanceTemplate.create({
      data: {
        organizationId: auth.organizationId,
        templateCode: input.templateCode.toUpperCase(),
        name: input.name,
        departmentId: input.departmentId ?? null,
        designationId: input.designationId ?? null,
        description: input.description ?? null,
        totalWeight,
        createdBy: auth.userId,
        criteria: {
          create: input.criteria.map((c, idx) => ({
            title: c.title,
            description: c.description ?? null,
            weight: d(c.weight),
            minScore: d(c.minScore ?? 0),
            maxScore: d(c.maxScore ?? 10),
            sortOrder: idx,
          })),
        },
      },
      include: { criteria: { orderBy: { sortOrder: 'asc' } } },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PERFORMANCE_TEMPLATE_CREATED',
      entityType: 'PerformanceTemplate',
      entityId: template.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { templateCode: template.templateCode },
    });
    return template;
  }

  public async listTemplates(auth: AdminAuthorizationContext) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'READ');
    return prisma.performanceTemplate.findMany({
      where: { organizationId: auth.organizationId, isActive: true },
      include: { criteria: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Goals & KPIs
  public async createEmployeeGoal(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    input: {
      cycleId: string;
      title: string;
      description?: string;
      kpis: Array<{
        title: string;
        description?: string;
        targetValue: number | string;
        measurementUnit: string;
        weight: number;
        minScore?: number;
        maxScore?: number;
      }>;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'WRITE');
    const [emp, cycle] = await Promise.all([
      prisma.employeeProfile.findFirst({ where: { id: employeeProfileId, organizationId: auth.organizationId } }),
      prisma.performanceCycle.findFirst({ where: { id: input.cycleId, organizationId: auth.organizationId } }),
    ]);
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    if (!cycle) throw ApiError.notFound('Performance cycle not found', 'CYCLE_NOT_FOUND');

    const totalWeight = dSum(input.kpis.map((k) => k.weight));
    if (totalWeight.gt(d(100))) {
      throw ApiError.validation([
        { field: 'kpis', message: `Goal KPI weights cannot exceed 100 (got ${totalWeight.toString()})` },
      ]);
    }

    const goal = await prisma.employeeGoal.create({
      data: {
        organizationId: auth.organizationId,
        cycleId: input.cycleId,
        employeeProfileId,
        title: input.title,
        description: input.description ?? null,
        createdBy: auth.userId,
        kpis: {
          create: input.kpis.map((k) => ({
            title: k.title,
            description: k.description ?? null,
            targetValue: d(k.targetValue),
            measurementUnit: k.measurementUnit,
            weight: d(k.weight),
            minScore: d(k.minScore ?? 0),
            maxScore: d(k.maxScore ?? 10),
          })),
        },
      },
      include: { kpis: true },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_GOAL_CREATED',
      entityType: 'EmployeeGoal',
      entityId: goal.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { employeeProfileId, cycleId: input.cycleId },
    });
    return goal;
  }

  public async getEmployeeGoals(auth: AdminAuthorizationContext, employeeProfileId: string, cycleId?: string) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'READ');
    return prisma.employeeGoal.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId,
        ...(cycleId ? { cycleId } : {}),
      },
      include: { kpis: true, cycle: { select: { id: true, name: true, cycleCode: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getMyGoals(auth: AdminAuthorizationContext, cycleId?: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.employeeGoal.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: emp.id,
        ...(cycleId ? { cycleId } : {}),
      },
      include: { kpis: true, cycle: { select: { id: true, name: true, cycleCode: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Weighted Score Calculation (exact Decimal math, normalized 0–100)
  private computeWeightedScore(
    responses: Array<{ weight: number; score: number; minScore?: number; maxScore: number; label: string }>,
  ): Prisma.Decimal {
    if (responses.length === 0) return d(0);
    let weightedSum = d(0);
    let weightTotal = d(0);
    for (const r of responses) {
      const min = r.minScore ?? 0;
      if (r.score < min || r.score > r.maxScore) {
        throw ApiError.validation([
          { field: 'responses', message: `Score for "${r.label}" must be between ${min} and ${r.maxScore}` },
        ]);
      }
      if (r.maxScore <= 0) {
        throw ApiError.validation([{ field: 'responses', message: `Invalid maxScore for "${r.label}"` }]);
      }
      const normalized = dMul(dDiv(d(r.score), d(r.maxScore)), d(100));
      weightedSum = dAdd(weightedSum, dMul(normalized, d(r.weight)));
      weightTotal = dAdd(weightTotal, d(r.weight));
    }
    if (weightTotal.isZero()) return d(0);
    return roundMoney(dDiv(weightedSum, weightTotal), 'HALF_UP', 2);
  }

  // Reviews
  public async createReview(
    auth: AdminAuthorizationContext,
    input: {
      cycleId: string;
      templateId?: string;
      employeeProfileId: string;
      reviewerId?: string;
      hrReviewerId?: string;
    },
    meta: RequestAuditMeta,
  ) {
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
    const branchId = emp.departmentAssignments[0]?.branchId;
    if (!branchId) throw ApiError.badRequest('Employee has no active branch assignment', 'BRANCH_REQUIRED');

    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'WRITE', branchId);

    try {
      const review = await prisma.performanceReview.create({
        data: {
          organizationId: auth.organizationId,
          cycleId: input.cycleId,
          templateId: input.templateId ?? null,
          employeeProfileId: emp.id,
          branchId,
          departmentId: emp.departmentAssignments[0]?.departmentId ?? null,
          reviewerId: input.reviewerId ?? emp.reportingManagerId,
          hrReviewerId: input.hrReviewerId ?? null,
          status: 'DRAFT',
          createdBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PERFORMANCE_REVIEW_CREATED',
        entityType: 'PerformanceReview',
        entityId: review.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { employeeProfileId: emp.id, cycleId: input.cycleId },
      });
      return review;
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A performance review already exists for this employee in this cycle',
          'DUPLICATE_PERFORMANCE_REVIEW',
        );
      }
      throw err;
    }
  }

  public async listReviews(
    auth: AdminAuthorizationContext,
    query: { cycleId?: string; status?: PerformanceReviewStatus; branchId?: string; page: number; limit: number },
  ) {
    const scope = await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'READ', query.branchId);
    const where: Prisma.PerformanceReviewWhereInput = {
      organizationId: auth.organizationId,
      ...(query.cycleId ? { cycleId: query.cycleId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(!scope.isOrgWide
        ? { branchId: { in: scope.allowedBranchIds } }
        : query.branchId
          ? { branchId: query.branchId }
          : {}),
    };
    const [items, total] = await Promise.all([
      prisma.performanceReview.findMany({
        where,
        include: { cycle: { select: { name: true, cycleCode: true } }, rating: true },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.performanceReview.count({ where }),
    ]);
    return { items, pagination: buildPaginationMeta(query.page, query.limit, total) };
  }

  public async getReviewById(auth: AdminAuthorizationContext, id: string) {
    const review = await prisma.performanceReview.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        cycle: true,
        template: { include: { criteria: { orderBy: { sortOrder: 'asc' } } } },
        responses: true,
        rating: true,
        recommendations: true,
      },
    });
    if (!review) throw ApiError.notFound('Performance review not found', 'REVIEW_NOT_FOUND');
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'READ', review.branchId);
    return review;
  }

  public async getMyPerformance(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.performanceReview.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { cycle: true, responses: true, rating: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async submitSelfReview(
    auth: AdminAuthorizationContext,
    reviewId: string,
    input: {
      responses: Array<{
        criteriaId?: string;
        kpiId?: string;
        label: string;
        weight: number;
        score: number;
        maxScore: number;
        remarks?: string;
      }>;
      comments?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const review = await prisma.performanceReview.findFirst({
      where: { id: reviewId, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!review) throw ApiError.notFound('Performance review not found', 'REVIEW_NOT_FOUND');
    if (review.status === 'FINALIZED' || review.status === 'ACKNOWLEDGED') {
      throw ApiError.conflict('Finalized review is immutable', 'REVIEW_IMMUTABLE');
    }

    const selfScore = this.computeWeightedScore(input.responses);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.performanceReviewResponse.deleteMany({ where: { reviewId, stage: 'SELF' } });
      await tx.performanceReviewResponse.createMany({
        data: input.responses.map((r) => ({
          reviewId,
          stage: 'SELF',
          criteriaId: r.criteriaId ?? null,
          kpiId: r.kpiId ?? null,
          label: r.label,
          weight: d(r.weight),
          score: d(r.score),
          maxScore: d(r.maxScore),
          remarks: r.remarks ?? null,
          submittedBy: auth.userId,
        })),
      });
      const u = await tx.performanceReview.update({
        where: { id: reviewId },
        data: {
          selfScore,
          selfComments: input.comments ?? null,
          status: 'SELF_REVIEW_SUBMITTED',
        },
        include: { responses: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PERFORMANCE_SELF_REVIEW_SUBMITTED',
          entityType: 'PerformanceReview',
          entityId: reviewId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { selfScore: selfScore.toString() },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async submitManagerReview(
    auth: AdminAuthorizationContext,
    reviewId: string,
    input: {
      responses: Array<{
        criteriaId?: string;
        kpiId?: string;
        label: string;
        weight: number;
        score: number;
        maxScore: number;
        remarks?: string;
      }>;
      comments?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const review = await prisma.performanceReview.findFirst({
      where: { id: reviewId, organizationId: auth.organizationId },
    });
    if (!review) throw ApiError.notFound('Performance review not found', 'REVIEW_NOT_FOUND');
    if (review.status === 'FINALIZED' || review.status === 'ACKNOWLEDGED') {
      throw ApiError.conflict('Finalized review is immutable', 'REVIEW_IMMUTABLE');
    }

    const callerEmp = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (callerEmp && callerEmp.id === review.employeeProfileId) {
      throw ApiError.forbidden('Cannot perform manager review on your own appraisal', 'SELF_APPROVAL_DENIED');
    }
    const isAssignedManager = Boolean(callerEmp && review.reviewerId === callerEmp.id);
    if (!isAssignedManager) {
      await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'WRITE', review.branchId);
    }

    const managerScore = this.computeWeightedScore(input.responses);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.performanceReviewResponse.deleteMany({ where: { reviewId, stage: 'MANAGER' } });
      await tx.performanceReviewResponse.createMany({
        data: input.responses.map((r) => ({
          reviewId,
          stage: 'MANAGER',
          criteriaId: r.criteriaId ?? null,
          kpiId: r.kpiId ?? null,
          label: r.label,
          weight: d(r.weight),
          score: d(r.score),
          maxScore: d(r.maxScore),
          remarks: r.remarks ?? null,
          submittedBy: auth.userId,
        })),
      });
      const u = await tx.performanceReview.update({
        where: { id: reviewId },
        data: {
          managerScore,
          managerComments: input.comments ?? null,
          status: 'MANAGER_REVIEW_SUBMITTED',
        },
        include: { responses: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PERFORMANCE_MANAGER_REVIEW_SUBMITTED',
          entityType: 'PerformanceReview',
          entityId: reviewId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { managerScore: managerScore.toString() },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async submitHrReview(
    auth: AdminAuthorizationContext,
    reviewId: string,
    input: {
      hrScore: number;
      comments?: string;
      recommendation?: {
        recommendationType: 'PROMOTION' | 'INCREMENT' | 'INCENTIVE' | 'TRAINING' | 'PIP' | 'NONE';
        details: string;
        recommendedAmount?: string;
        recommendedPct?: number;
      };
    },
    meta: RequestAuditMeta,
  ) {
    const review = await prisma.performanceReview.findFirst({
      where: { id: reviewId, organizationId: auth.organizationId },
    });
    if (!review) throw ApiError.notFound('Performance review not found', 'REVIEW_NOT_FOUND');
    if (review.status === 'FINALIZED' || review.status === 'ACKNOWLEDGED') {
      throw ApiError.conflict('Finalized review is immutable', 'REVIEW_IMMUTABLE');
    }
    await requirePhase13Scope(auth, ['HR_APPRAISAL'], 'WRITE', review.branchId);

    const callerEmp = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (callerEmp && callerEmp.id === review.employeeProfileId) {
      throw ApiError.forbidden('Cannot perform HR review on your own appraisal', 'SELF_APPROVAL_DENIED');
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (input.recommendation) {
        await tx.appraisalRecommendation.create({
          data: {
            reviewId,
            recommendationType: input.recommendation.recommendationType,
            details: input.recommendation.details,
            recommendedAmount: input.recommendation.recommendedAmount
              ? d(input.recommendation.recommendedAmount)
              : null,
            recommendedPct:
              input.recommendation.recommendedPct !== undefined
                ? d(input.recommendation.recommendedPct)
                : null,
            recommendedBy: auth.userId,
          },
        });
      }
      const u = await tx.performanceReview.update({
        where: { id: reviewId },
        data: {
          hrScore: d(input.hrScore),
          hrComments: input.comments ?? null,
          hrReviewerId: auth.userId,
          status: 'HR_REVIEW_SUBMITTED',
        },
        include: { recommendations: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PERFORMANCE_HR_REVIEW_SUBMITTED',
          entityType: 'PerformanceReview',
          entityId: reviewId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { hrScore: String(input.hrScore) },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async finalizeReview(
    auth: AdminAuthorizationContext,
    reviewId: string,
    input: {
      finalScore: number;
      ratingCode: string;
      ratingLabel: string;
    },
    meta: RequestAuditMeta,
  ) {
    const review = await prisma.performanceReview.findFirst({
      where: { id: reviewId, organizationId: auth.organizationId },
    });
    if (!review) throw ApiError.notFound('Performance review not found', 'REVIEW_NOT_FOUND');
    if (review.status === 'FINALIZED' || review.status === 'ACKNOWLEDGED') {
      throw ApiError.conflict('Performance review is already finalized', 'REVIEW_IMMUTABLE');
    }
    await requirePhase13Scope(auth, ['HR_APPRAISAL'], 'WRITE', review.branchId);

    const callerEmp = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!auth.isSuperAdmin && callerEmp && callerEmp.id === review.employeeProfileId) {
      throw ApiError.forbidden('Cannot finalize own performance review', 'SELF_APPROVAL_DENIED');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.performanceRating.upsert({
        where: { reviewId },
        update: {
          ratingCode: input.ratingCode,
          ratingLabel: input.ratingLabel,
          weightedScore: d(input.finalScore),
          assignedBy: auth.userId,
          assignedAt: new Date(),
        },
        create: {
          reviewId,
          ratingCode: input.ratingCode,
          ratingLabel: input.ratingLabel,
          weightedScore: d(input.finalScore),
          assignedBy: auth.userId,
        },
      });
      const u = await tx.performanceReview.update({
        where: { id: reviewId },
        data: {
          finalScore: d(input.finalScore),
          status: 'FINALIZED',
          finalizedBy: auth.userId,
          finalizedAt: new Date(),
        },
        include: { rating: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PERFORMANCE_REVIEW_FINALIZED',
          entityType: 'PerformanceReview',
          entityId: reviewId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { finalScore: String(input.finalScore), ratingCode: input.ratingCode },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async acknowledgeMyReview(
    auth: AdminAuthorizationContext,
    reviewId: string,
    note: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const review = await prisma.performanceReview.findFirst({
      where: { id: reviewId, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!review) throw ApiError.notFound('Performance review not found', 'REVIEW_NOT_FOUND');
    if (review.status !== 'FINALIZED') {
      throw ApiError.conflict('Only FINALIZED reviews can be acknowledged', 'INVALID_REVIEW_STATUS');
    }

    const updated = await prisma.performanceReview.update({
      where: { id: reviewId },
      data: {
        status: 'ACKNOWLEDGED',
        acknowledgedAt: new Date(),
        acknowledgeNote: note ?? null,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PERFORMANCE_REVIEW_ACKNOWLEDGED',
      entityType: 'PerformanceReview',
      entityId: reviewId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return updated;
  }

  // PIPs
  public async createPip(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      reviewId?: string;
      managerId: string;
      title: string;
      objectives: string;
      startDate: string;
      endDate: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'WRITE');
    if (input.endDate <= input.startDate) {
      throw ApiError.validation([{ field: 'endDate', message: 'endDate must be after startDate' }]);
    }
    const pip = await prisma.performanceImprovementPlan.create({
      data: {
        organizationId: auth.organizationId,
        employeeProfileId: input.employeeProfileId,
        reviewId: input.reviewId ?? null,
        managerId: input.managerId,
        title: input.title,
        objectives: input.objectives,
        startDate: parseIsoDateOnly(input.startDate),
        endDate: parseIsoDateOnly(input.endDate),
        status: 'ACTIVE',
        createdBy: auth.userId,
      },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'PIP_CREATED',
      entityType: 'PerformanceImprovementPlan',
      entityId: pip.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { employeeProfileId: input.employeeProfileId },
    });
    return pip;
  }

  public async listPips(auth: AdminAuthorizationContext, employeeProfileId?: string) {
    await requirePhase13Scope(auth, ['HR_PERFORMANCE', 'HR_APPRAISAL'], 'READ');
    return prisma.performanceImprovementPlan.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(employeeProfileId ? { employeeProfileId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}

export const performanceService = new PerformanceService();
