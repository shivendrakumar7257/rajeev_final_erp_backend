import crypto from 'node:crypto';
import type { Prisma, CandidateStage, JobOpeningStatus } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { computeAadhaarFingerprint } from '../../../utils/aadhaar.js';
import { ApiError } from '../../../utils/apiError.js';
import { decryptIdentityDocument, encryptIdentityDocument } from '../../../utils/encryption.js';
import { generateTemporaryPassword, hashPassword } from '../../../utils/password.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { employeeRepository } from '../../employees/employee.repository.js';
import {
  addDaysToIsoDate,
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
  readStreamToBuffer,
} from '../hrms.constants.js';
import { d } from '../payroll/payroll-decimal.js';
import {
  buildPaginationMeta,
  generateDocumentCode,
  generateNextJobCode,
  generateSecureOneTimeToken,
  hashOneTimeToken,
  normalizeEmailKey,
  normalizeMobileKey,
  requirePhase13Scope,
  toInputJson,
} from '../phase13/phase13.helpers.js';
import { generateBrandedLetterPdf } from '../phase13/phase13-pdf.service.js';

export class RecruitmentService {
  // ---------------------------------------------------------------------------
  // Job Openings
  // ---------------------------------------------------------------------------

  public async createJobOpening(
    auth: AdminAuthorizationContext,
    input: {
      title: string;
      departmentId: string;
      designationId: string;
      branchIds?: string[];
      branches?: Array<{ branchId: string; vacancies: number }>;
      vacancies: number;
      employmentType: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'CONSULTANT' | 'INTERN';
      requiredQualifications?: string;
      requiredExperience?: string;
      minSalary?: string;
      maxSalary?: string;
      salaryVisible?: boolean;
      description: string;
      responsibilities?: string;
      requiredSkills?: string[];
      openingDate: string;
      closingDate?: string;
      hiringManagerId?: string;
      hrOwnerId?: string;
      visibility?: 'INTERNAL' | 'PUBLIC';
      websiteSources?: string[];
    },
    meta: RequestAuditMeta,
  ) {
    const branchEntries =
      input.branches && input.branches.length > 0
        ? input.branches
        : (input.branchIds ?? []).map((branchId) => ({ branchId, vacancies: input.vacancies }));

    if (branchEntries.length === 0) {
      throw ApiError.validation([{ field: 'branches', message: 'At least one branch is required' }]);
    }

    for (const b of branchEntries) {
      await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_JOB_OPENINGS'], 'WRITE', b.branchId);
    }

    if (input.minSalary && input.maxSalary && d(input.minSalary).gt(d(input.maxSalary))) {
      throw ApiError.validation([
        { field: 'maxSalary', message: 'maxSalary must be greater than or equal to minSalary' },
      ]);
    }
    if (input.closingDate && input.closingDate < input.openingDate) {
      throw ApiError.validation([
        { field: 'closingDate', message: 'closingDate cannot be before openingDate' },
      ]);
    }

    const [dept, desig] = await Promise.all([
      prisma.department.findFirst({
        where: { id: input.departmentId, organizationId: auth.organizationId, deletedAt: null },
      }),
      prisma.designation.findFirst({
        where: { id: input.designationId, organizationId: auth.organizationId, deletedAt: null },
      }),
    ]);
    if (!dept) throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
    if (!desig) throw ApiError.notFound('Designation not found', 'DESIGNATION_NOT_FOUND');

    const job = await prisma.$transaction(async (tx) => {
      const jobCode = await generateNextJobCode(auth.organizationId, tx);
      const created = await tx.jobOpening.create({
        data: {
          organizationId: auth.organizationId,
          jobCode,
          title: input.title,
          departmentId: input.departmentId,
          designationId: input.designationId,
          vacancies: input.vacancies,
          employmentType: input.employmentType,
          requiredQualifications: input.requiredQualifications ?? null,
          requiredExperience: input.requiredExperience ?? null,
          minSalary: input.minSalary ? d(input.minSalary) : null,
          maxSalary: input.maxSalary ? d(input.maxSalary) : null,
          salaryVisible: Boolean(input.salaryVisible),
          description: input.description,
          responsibilities: input.responsibilities ?? null,
          requiredSkills: toInputJson(input.requiredSkills ?? []),
          openingDate: parseIsoDateOnly(input.openingDate),
          closingDate: input.closingDate ? parseIsoDateOnly(input.closingDate) : null,
          hiringManagerId: input.hiringManagerId ?? null,
          hrOwnerId: input.hrOwnerId ?? auth.userId,
          visibility: input.visibility ?? 'INTERNAL',
          websiteSources: toInputJson(input.websiteSources ?? []),
          status: 'DRAFT',
          createdBy: auth.userId,
          branches: {
            create: branchEntries.map((be) => ({
              organizationId: auth.organizationId,
              branchId: be.branchId,
              vacancies: be.vacancies,
            })),
          },
        },
        include: { branches: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'JOB_OPENING_CREATED',
          entityType: 'JobOpening',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { jobCode, title: created.title, vacancies: created.vacancies },
        },
        tx,
      );
      return created;
    });

    return job;
  }

  public async listJobOpenings(
    auth: AdminAuthorizationContext,
    query: {
      status?: JobOpeningStatus;
      visibility?: 'INTERNAL' | 'PUBLIC';
      departmentId?: string;
      branchId?: string;
      search?: string;
      page: number;
      limit: number;
    },
  ) {
    const scope = await requirePhase13Scope(
      auth,
      ['HR_RECRUITMENT', 'HR_JOB_OPENINGS', 'HR_CANDIDATES', 'HR_INTERVIEWS'],
      'READ',
      query.branchId,
    );

    const where: Prisma.JobOpeningWhereInput = {
      organizationId: auth.organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.visibility ? { visibility: query.visibility } : {}),
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { jobCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(!scope.isOrgWide
        ? { branches: { some: { branchId: { in: scope.allowedBranchIds } } } }
        : query.branchId
          ? { branches: { some: { branchId: query.branchId } } }
          : {}),
    };

    const [items, total] = await Promise.all([
      prisma.jobOpening.findMany({
        where,
        include: { branches: true, _count: { select: { applications: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.jobOpening.count({ where }),
    ]);

    return { items, pagination: buildPaginationMeta(query.page, query.limit, total) };
  }

  public async getJobOpeningById(auth: AdminAuthorizationContext, id: string) {
    const job = await prisma.jobOpening.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { branches: true, _count: { select: { applications: true } } },
    });
    if (!job) throw ApiError.notFound('Job opening not found', 'JOB_OPENING_NOT_FOUND');

    const scope = await requirePhase13Scope(
      auth,
      ['HR_RECRUITMENT', 'HR_JOB_OPENINGS', 'HR_CANDIDATES', 'HR_INTERVIEWS'],
      'READ',
    );
    if (
      !scope.isOrgWide &&
      !job.branches.some((b) => scope.allowedBranchIds.includes(b.branchId))
    ) {
      throw ApiError.forbidden('Not authorized to access this job opening', 'BRANCH_ACCESS_DENIED');
    }
    return job;
  }

  public async updateJobOpening(
    auth: AdminAuthorizationContext,
    id: string,
    input: Partial<{
      title: string;
      vacancies: number;
      requiredQualifications: string;
      requiredExperience: string;
      minSalary: string;
      maxSalary: string;
      salaryVisible: boolean;
      description: string;
      responsibilities: string;
      requiredSkills: string[];
      closingDate: string;
      visibility: 'INTERNAL' | 'PUBLIC';
      websiteSources: string[];
    }>,
    meta: RequestAuditMeta,
  ) {
    const existing = await this.getJobOpeningById(auth, id);
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_JOB_OPENINGS'], 'WRITE');

    if (input.vacancies !== undefined && input.vacancies < existing.filledCount) {
      throw ApiError.conflict(
        'Cannot reduce vacancies below already filled count',
        'VACANCY_BELOW_FILLED',
      );
    }

    const updated = await prisma.jobOpening.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.vacancies !== undefined ? { vacancies: input.vacancies } : {}),
        ...(input.requiredQualifications !== undefined
          ? { requiredQualifications: input.requiredQualifications }
          : {}),
        ...(input.requiredExperience !== undefined
          ? { requiredExperience: input.requiredExperience }
          : {}),
        ...(input.minSalary !== undefined ? { minSalary: d(input.minSalary) } : {}),
        ...(input.maxSalary !== undefined ? { maxSalary: d(input.maxSalary) } : {}),
        ...(input.salaryVisible !== undefined ? { salaryVisible: input.salaryVisible } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.responsibilities !== undefined
          ? { responsibilities: input.responsibilities }
          : {}),
        ...(input.requiredSkills !== undefined
          ? { requiredSkills: toInputJson(input.requiredSkills) }
          : {}),
        ...(input.closingDate !== undefined
          ? { closingDate: parseIsoDateOnly(input.closingDate) }
          : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
        ...(input.websiteSources !== undefined
          ? { websiteSources: toInputJson(input.websiteSources) }
          : {}),
        version: { increment: 1 },
        updatedBy: auth.userId,
      },
      include: { branches: true },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'JOB_OPENING_UPDATED',
      entityType: 'JobOpening',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { jobCode: updated.jobCode },
    });

    return updated;
  }

  public async transitionJobOpening(
    auth: AdminAuthorizationContext,
    id: string,
    action: 'submit' | 'approve' | 'publish' | 'hold' | 'close',
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const job = await this.getJobOpeningById(auth, id);
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_JOB_OPENINGS'], 'WRITE');

    const now = new Date();
    let targetStatus: JobOpeningStatus;
    let auditAction:
      | 'JOB_OPENING_SUBMITTED'
      | 'JOB_OPENING_APPROVED'
      | 'JOB_OPENING_PUBLISHED'
      | 'JOB_OPENING_HELD'
      | 'JOB_OPENING_CLOSED';
    const extra: Prisma.JobOpeningUpdateInput = {};

    if (action === 'submit') {
      if (job.status !== 'DRAFT' && job.status !== 'ON_HOLD') {
        throw ApiError.conflict(`Cannot submit job from status ${job.status}`, 'INVALID_JOB_STATUS');
      }
      targetStatus = 'PENDING_APPROVAL';
      auditAction = 'JOB_OPENING_SUBMITTED';
      extra.submittedAt = now;
    } else if (action === 'approve') {
      if (job.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict('Only PENDING_APPROVAL jobs can be approved', 'INVALID_JOB_STATUS');
      }
      if (!auth.isSuperAdmin && job.createdBy === auth.userId) {
        throw ApiError.forbidden('Maker-checker violation: cannot self-approve job opening', 'SELF_APPROVAL_DENIED');
      }
      targetStatus = 'OPEN';
      auditAction = 'JOB_OPENING_APPROVED';
      extra.approvedBy = auth.userId;
      extra.approvedAt = now;
    } else if (action === 'publish') {
      if (job.status !== 'OPEN' && job.status !== 'ON_HOLD') {
        throw ApiError.conflict('Job must be OPEN or ON_HOLD to publish', 'INVALID_JOB_STATUS');
      }
      targetStatus = 'OPEN';
      auditAction = 'JOB_OPENING_PUBLISHED';
      extra.publishedAt = now;
    } else if (action === 'hold') {
      if (job.status !== 'OPEN') {
        throw ApiError.conflict('Only OPEN jobs can be placed on hold', 'INVALID_JOB_STATUS');
      }
      targetStatus = 'ON_HOLD';
      auditAction = 'JOB_OPENING_HELD';
    } else {
      if (job.status === 'CLOSED' || job.status === 'CANCELLED') {
        throw ApiError.conflict(`Job is already ${job.status}`, 'INVALID_JOB_STATUS');
      }
      targetStatus = 'CLOSED';
      auditAction = 'JOB_OPENING_CLOSED';
      extra.closedAt = now;
    }

    const updated = await prisma.jobOpening.update({
      where: { id },
      data: {
        status: targetStatus,
        statusReason: reason ?? job.statusReason,
        updatedBy: auth.userId,
        ...extra,
      },
      include: { branches: true },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: auditAction,
      entityType: 'JobOpening',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { jobCode: updated.jobCode, from: job.status, to: targetStatus, reason },
    });

    return updated;
  }

  // ---------------------------------------------------------------------------
  // Public Career APIs (Six-website architecture ready)
  // ---------------------------------------------------------------------------

  public async listPublicJobs(query: {
    branchId?: string;
    departmentId?: string;
    websiteSource?: string;
    search?: string;
    page: number;
    limit: number;
  }) {
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const where: Prisma.JobOpeningWhereInput = {
      visibility: 'PUBLIC',
      status: 'OPEN',
      publishedAt: { not: null },
      openingDate: { lte: today },
      OR: [{ closingDate: null }, { closingDate: { gte: today } }],
      ...(query.departmentId ? { departmentId: query.departmentId } : {}),
      ...(query.branchId ? { branches: { some: { branchId: query.branchId } } } : {}),
      ...(query.search
        ? {
            AND: [
              {
                OR: [
                  { title: { contains: query.search, mode: 'insensitive' } },
                  { description: { contains: query.search, mode: 'insensitive' } },
                ],
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.jobOpening.findMany({
        where,
        include: { branches: { select: { branchId: true, vacancies: true } } },
        orderBy: { publishedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.jobOpening.count({ where }),
    ]);

    const filtered = query.websiteSource
      ? rows.filter((r) => {
          const srcs = Array.isArray(r.websiteSources) ? (r.websiteSources as string[]) : [];
          return srcs.length === 0 || srcs.includes(query.websiteSource!);
        })
      : rows;

    const items = filtered.map((r) => ({
      id: r.id,
      jobCode: r.jobCode,
      title: r.title,
      departmentId: r.departmentId,
      designationId: r.designationId,
      employmentType: r.employmentType,
      requiredQualifications: r.requiredQualifications,
      requiredExperience: r.requiredExperience,
      requiredSkills: r.requiredSkills,
      description: r.description,
      responsibilities: r.responsibilities,
      openingDate: formatDateOnly(r.openingDate),
      closingDate: r.closingDate ? formatDateOnly(r.closingDate) : null,
      branches: r.branches,
      // Strictly hide confidential salary ranges unless salaryVisible === true
      ...(r.salaryVisible
        ? { minSalary: r.minSalary?.toString() ?? null, maxSalary: r.maxSalary?.toString() ?? null }
        : {}),
    }));

    return { items, pagination: buildPaginationMeta(query.page, query.limit, total) };
  }

  public async getPublicJobById(id: string) {
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const r = await prisma.jobOpening.findFirst({
      where: {
        id,
        visibility: 'PUBLIC',
        status: 'OPEN',
        publishedAt: { not: null },
        openingDate: { lte: today },
        OR: [{ closingDate: null }, { closingDate: { gte: today } }],
      },
      include: { branches: { select: { branchId: true, vacancies: true } } },
    });
    if (!r) {
      throw ApiError.notFound('Open public job posting not found', 'JOB_NOT_AVAILABLE');
    }
    return {
      id: r.id,
      jobCode: r.jobCode,
      title: r.title,
      departmentId: r.departmentId,
      designationId: r.designationId,
      employmentType: r.employmentType,
      requiredQualifications: r.requiredQualifications,
      requiredExperience: r.requiredExperience,
      requiredSkills: r.requiredSkills,
      description: r.description,
      responsibilities: r.responsibilities,
      openingDate: formatDateOnly(r.openingDate),
      closingDate: r.closingDate ? formatDateOnly(r.closingDate) : null,
      branches: r.branches,
      ...(r.salaryVisible
        ? { minSalary: r.minSalary?.toString() ?? null, maxSalary: r.maxSalary?.toString() ?? null }
        : {}),
    };
  }

  public async applyPublicJob(
    jobId: string,
    input: {
      fullName: string;
      email: string;
      mobile: string;
      currentAddress?: string;
      currentCity?: string;
      educationalQualification?: string;
      totalExperienceYears?: number;
      currentEmployer?: string;
      currentDesignation?: string;
      expectedSalary?: string;
      noticePeriodDays?: number;
      preferredLocation?: string;
      preferredBranchId?: string;
      websiteSource?: string;
      coverNote?: string;
      privacyAcknowledged: boolean;
    },
    file: Express.Multer.File | undefined,
  ) {
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const job = await prisma.jobOpening.findFirst({
      where: {
        id: jobId,
        visibility: 'PUBLIC',
        status: 'OPEN',
        publishedAt: { not: null },
        openingDate: { lte: today },
        OR: [{ closingDate: null }, { closingDate: { gte: today } }],
      },
    });
    if (!job) {
      throw ApiError.badRequest('This job opening is closed, expired, or unavailable', 'JOB_NOT_OPEN');
    }
    if (!input.privacyAcknowledged) {
      throw ApiError.validation([
        { field: 'privacyAcknowledged', message: 'Privacy acknowledgment is required to apply' },
      ]);
    }

    const result = await this.createCandidateApplicationInternal({
      organizationId: job.organizationId,
      jobOpeningId: job.id,
      actorId: null,
      source: 'PUBLIC_CAREER_PAGE',
      input,
      file,
    });

    // Generic submission confirmation — never leak internal candidate IDs or existence of other apps
    return {
      submitted: true,
      referenceCode: result.applicationId.slice(0, 8).toUpperCase(),
      message: 'Your application has been received. Our recruitment team will review it shortly.',
    };
  }

  // ---------------------------------------------------------------------------
  // Candidate Management (HR)
  // ---------------------------------------------------------------------------

  private async createCandidateApplicationInternal(params: {
    organizationId: string;
    jobOpeningId: string;
    actorId: string | null;
    source:
      | 'PUBLIC_CAREER_PAGE'
      | 'INTERNAL_APPLICATION'
      | 'EMPLOYEE_REFERRAL'
      | 'MANUAL_HR_ENTRY'
      | 'RECRUITMENT_AGENCY'
      | 'OTHER';
    input: {
      fullName: string;
      email: string;
      mobile: string;
      currentAddress?: string;
      currentCity?: string;
      educationalQualification?: string;
      totalExperienceYears?: number;
      currentEmployer?: string;
      currentDesignation?: string;
      expectedSalary?: string;
      noticePeriodDays?: number;
      preferredLocation?: string;
      preferredBranchId?: string;
      websiteSource?: string;
      referralEmployeeId?: string;
      referralNotes?: string;
      agencyName?: string;
      coverNote?: string;
      internalNotes?: string;
      privacyAcknowledged?: boolean;
    };
    file?: Express.Multer.File;
  }) {
    const normalizedEmail = normalizeEmailKey(params.input.email);
    const normalizedMobile = normalizeMobileKey(params.input.mobile);

    let resumeStorageKey: string | null = null;
    if (params.file) {
      const encrypted = encryptIdentityDocument(params.file.buffer);
      const storageKey = `hrms/recruitment/resumes/${params.organizationId}/${crypto.randomUUID()}.enc`;
      await storageService.putObject({ key: storageKey, body: encrypted, contentType: 'application/octet-stream' });
      resumeStorageKey = storageKey;
    }

    try {
      const created = await prisma.$transaction(async (tx) => {
        // Cross-job candidate reuse via normalized email within org
        let candidate = await tx.candidateProfile.findUnique({
          where: {
            organizationId_normalizedEmail: {
              organizationId: params.organizationId,
              normalizedEmail,
            },
          },
        });

        if (!candidate) {
          candidate = await tx.candidateProfile.create({
            data: {
              organizationId: params.organizationId,
              fullName: params.input.fullName,
              email: params.input.email.trim(),
              normalizedEmail,
              mobile: params.input.mobile.trim(),
              normalizedMobile,
              currentAddress: params.input.currentAddress ?? null,
              currentCity: params.input.currentCity ?? null,
              educationalQualification: params.input.educationalQualification ?? null,
              totalExperienceYears:
                params.input.totalExperienceYears !== undefined
                  ? d(params.input.totalExperienceYears)
                  : null,
              currentEmployer: params.input.currentEmployer ?? null,
              currentDesignation: params.input.currentDesignation ?? null,
              expectedSalary: params.input.expectedSalary ? d(params.input.expectedSalary) : null,
              noticePeriodDays: params.input.noticePeriodDays ?? null,
              preferredLocation: params.input.preferredLocation ?? null,
              privacyAcknowledged: Boolean(params.input.privacyAcknowledged),
              privacyAcknowledgedAt: params.input.privacyAcknowledged ? new Date() : null,
              createdBy: params.actorId,
            },
          });
        }

        const existingApp = await tx.jobApplication.findUnique({
          where: {
            jobOpeningId_candidateId: {
              jobOpeningId: params.jobOpeningId,
              candidateId: candidate.id,
            },
          },
        });
        if (existingApp) {
          throw ApiError.conflict(
            'Candidate has already applied for this job opening',
            'DUPLICATE_APPLICATION',
          );
        }

        let resumeDocId: string | null = null;
        if (resumeStorageKey && params.file) {
          const doc = await tx.candidateDocument.create({
            data: {
              organizationId: params.organizationId,
              candidateId: candidate.id,
              documentType: 'RESUME',
              originalFileName: params.file.originalname,
              storageKey: resumeStorageKey,
              mimeType: params.file.mimetype,
              fileSize: params.file.size,
              isEncrypted: true,
              uploadedBy: params.actorId,
            },
          });
          resumeDocId = doc.id;
        }

        const application = await tx.jobApplication.create({
          data: {
            organizationId: params.organizationId,
            jobOpeningId: params.jobOpeningId,
            candidateId: candidate.id,
            preferredBranchId: params.input.preferredBranchId ?? null,
            source: params.source,
            websiteSource: params.input.websiteSource ?? null,
            referralEmployeeId: params.input.referralEmployeeId ?? null,
            referralNotes: params.input.referralNotes ?? null,
            agencyName: params.input.agencyName ?? null,
            stage: 'APPLIED',
            coverNote: params.input.coverNote ?? null,
            internalNotes: params.input.internalNotes ?? null,
            resumeDocumentId: resumeDocId,
            createdBy: params.actorId,
            stageHistory: {
              create: {
                organizationId: params.organizationId,
                fromStage: null,
                toStage: 'APPLIED',
                remarks: 'Application submitted',
                changedBy: params.actorId,
              },
            },
          },
          include: { candidate: true, jobOpening: { select: { id: true, jobCode: true, title: true } } },
        });

        return { application, candidate, applicationId: application.id };
      });
      return created;
    } catch (err) {
      if (resumeStorageKey) {
        await storageService.deleteObject(resumeStorageKey).catch(() => {});
      }
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Candidate has already applied for this job opening',
          'DUPLICATE_APPLICATION',
        );
      }
      throw err;
    }
  }

  public async createCandidate(
    auth: AdminAuthorizationContext,
    input: {
      jobOpeningId: string;
      fullName: string;
      email: string;
      mobile: string;
      currentAddress?: string;
      currentCity?: string;
      educationalQualification?: string;
      totalExperienceYears?: number;
      currentEmployer?: string;
      currentDesignation?: string;
      expectedSalary?: string;
      noticePeriodDays?: number;
      preferredLocation?: string;
      preferredBranchId?: string;
      source?:
        | 'PUBLIC_CAREER_PAGE'
        | 'INTERNAL_APPLICATION'
        | 'EMPLOYEE_REFERRAL'
        | 'MANUAL_HR_ENTRY'
        | 'RECRUITMENT_AGENCY'
        | 'OTHER';
      websiteSource?: string;
      referralEmployeeId?: string;
      referralNotes?: string;
      agencyName?: string;
      coverNote?: string;
      internalNotes?: string;
      privacyAcknowledged?: boolean;
    },
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_CANDIDATES'], 'WRITE');
    const job = await prisma.jobOpening.findFirst({
      where: { id: input.jobOpeningId, organizationId: auth.organizationId },
    });
    if (!job) throw ApiError.notFound('Job opening not found', 'JOB_OPENING_NOT_FOUND');

    const res = await this.createCandidateApplicationInternal({
      organizationId: auth.organizationId,
      jobOpeningId: input.jobOpeningId,
      actorId: auth.userId,
      source: input.source ?? 'MANUAL_HR_ENTRY',
      input,
      file,
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'CANDIDATE_CREATED',
      entityType: 'JobApplication',
      entityId: res.application.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { jobOpeningId: input.jobOpeningId, candidateId: res.candidate.id },
    });

    return res.application;
  }

  public async listCandidates(
    auth: AdminAuthorizationContext,
    query: {
      jobOpeningId?: string;
      stage?: CandidateStage;
      source?:
        | 'PUBLIC_CAREER_PAGE'
        | 'INTERNAL_APPLICATION'
        | 'EMPLOYEE_REFERRAL'
        | 'MANUAL_HR_ENTRY'
        | 'RECRUITMENT_AGENCY'
        | 'OTHER';
      search?: string;
      page: number;
      limit: number;
    },
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_CANDIDATES', 'HR_INTERVIEWS'], 'READ');
    const where: Prisma.JobApplicationWhereInput = {
      organizationId: auth.organizationId,
      ...(query.jobOpeningId ? { jobOpeningId: query.jobOpeningId } : {}),
      ...(query.stage ? { stage: query.stage } : {}),
      ...(query.source ? { source: query.source } : {}),
      ...(query.search
        ? {
            candidate: {
              OR: [
                { fullName: { contains: query.search, mode: 'insensitive' } },
                { normalizedEmail: { contains: query.search.toLowerCase() } },
              ],
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.jobApplication.findMany({
        where,
        include: {
          candidate: true,
          jobOpening: { select: { id: true, jobCode: true, title: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.jobApplication.count({ where }),
    ]);

    return { items, pagination: buildPaginationMeta(query.page, query.limit, total) };
  }

  public async getCandidateById(auth: AdminAuthorizationContext, id: string) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_CANDIDATES', 'HR_INTERVIEWS'], 'READ');
    const app = await prisma.jobApplication.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        candidate: { include: { documents: true } },
        jobOpening: { include: { branches: true } },
        stageHistory: { orderBy: { createdAt: 'desc' } },
        interviews: { include: { panelMembers: true, feedbacks: true }, orderBy: { roundNumber: 'asc' } },
        offers: { orderBy: { revisionNumber: 'desc' } },
        conversion: true,
      },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');
    return app;
  }

  public async updateCandidate(
    auth: AdminAuthorizationContext,
    id: string,
    input: Partial<{
      fullName: string;
      mobile: string;
      currentAddress: string;
      currentCity: string;
      educationalQualification: string;
      totalExperienceYears: number;
      currentEmployer: string;
      currentDesignation: string;
      expectedSalary: string;
      noticePeriodDays: number;
      preferredLocation: string;
      internalNotes: string;
    }>,
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_CANDIDATES'], 'WRITE');
    const app = await prisma.jobApplication.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');

    const updated = await prisma.$transaction(async (tx) => {
      if (input.internalNotes !== undefined) {
        await tx.jobApplication.update({
          where: { id },
          data: { internalNotes: input.internalNotes, updatedBy: auth.userId },
        });
      }
      await tx.candidateProfile.update({
        where: { id: app.candidateId },
        data: {
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.mobile !== undefined
            ? { mobile: input.mobile, normalizedMobile: normalizeMobileKey(input.mobile) }
            : {}),
          ...(input.currentAddress !== undefined ? { currentAddress: input.currentAddress } : {}),
          ...(input.currentCity !== undefined ? { currentCity: input.currentCity } : {}),
          ...(input.educationalQualification !== undefined
            ? { educationalQualification: input.educationalQualification }
            : {}),
          ...(input.totalExperienceYears !== undefined
            ? { totalExperienceYears: d(input.totalExperienceYears) }
            : {}),
          ...(input.currentEmployer !== undefined ? { currentEmployer: input.currentEmployer } : {}),
          ...(input.currentDesignation !== undefined
            ? { currentDesignation: input.currentDesignation }
            : {}),
          ...(input.expectedSalary !== undefined
            ? { expectedSalary: d(input.expectedSalary) }
            : {}),
          ...(input.noticePeriodDays !== undefined ? { noticePeriodDays: input.noticePeriodDays } : {}),
          ...(input.preferredLocation !== undefined
            ? { preferredLocation: input.preferredLocation }
            : {}),
          updatedBy: auth.userId,
        },
      });
      return tx.jobApplication.findUnique({ where: { id }, include: { candidate: true } });
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'CANDIDATE_UPDATED',
      entityType: 'JobApplication',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {},
    });
    return updated;
  }

  public async changeCandidateStage(
    auth: AdminAuthorizationContext,
    id: string,
    stage: CandidateStage,
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_CANDIDATES'], 'WRITE');
    const app = await prisma.jobApplication.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.jobApplication.update({
        where: { id },
        data: { stage, updatedBy: auth.userId },
      });
      await tx.candidateStageHistory.create({
        data: {
          organizationId: auth.organizationId,
          applicationId: id,
          fromStage: app.stage,
          toStage: stage,
          remarks: remarks ?? null,
          changedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'CANDIDATE_STAGE_CHANGED',
          entityType: 'JobApplication',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { fromStage: app.stage, toStage: stage },
        },
        tx,
      );
      return u;
    });
    return updated;
  }

  public async getCandidateHistory(auth: AdminAuthorizationContext, id: string) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_CANDIDATES'], 'READ');
    const app = await prisma.jobApplication.findFirst({
      where: { id, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');
    return prisma.candidateStageHistory.findMany({
      where: { applicationId: id, organizationId: auth.organizationId },
      orderBy: { createdAt: 'asc' },
    });
  }

  public async uploadCandidateDocument(
    auth: AdminAuthorizationContext,
    id: string,
    documentType: string,
    file: Express.Multer.File,
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_CANDIDATE_DOCUMENTS'], 'WRITE');
    const app = await prisma.jobApplication.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');

    const encrypted = encryptIdentityDocument(file.buffer);
    const storageKey = `hrms/recruitment/docs/${auth.organizationId}/${crypto.randomUUID()}.enc`;
    await storageService.putObject({ key: storageKey, body: encrypted, contentType: 'application/octet-stream' });

    const doc = await prisma.$transaction(async (tx) => {
      const created = await tx.candidateDocument.create({
        data: {
          organizationId: auth.organizationId,
          candidateId: app.candidateId,
          applicationId: app.id,
          documentType: documentType || 'OTHER',
          originalFileName: file.originalname,
          storageKey,
          mimeType: file.mimetype,
          fileSize: file.size,
          isEncrypted: true,
          uploadedBy: auth.userId,
        },
      });
      if (documentType === 'RESUME') {
        await tx.jobApplication.update({
          where: { id: app.id },
          data: { resumeDocumentId: created.id },
        });
      }
      return created;
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'CANDIDATE_DOCUMENT_UPLOADED',
      entityType: 'CandidateDocument',
      entityId: doc.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { applicationId: id, documentType: doc.documentType },
    });
    return doc;
  }

  public async downloadCandidateResume(
    auth: AdminAuthorizationContext,
    id: string,
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_CANDIDATE_DOCUMENTS'], 'READ');
    const app = await prisma.jobApplication.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');
    if (!app.resumeDocumentId) {
      throw ApiError.notFound('No resume uploaded for this application', 'RESUME_NOT_FOUND');
    }
    const doc = await prisma.candidateDocument.findFirst({
      where: { id: app.resumeDocumentId, organizationId: auth.organizationId },
    });
    if (!doc) throw ApiError.notFound('Resume file record not found', 'RESUME_NOT_FOUND');

    const obj = await storageService.getObjectStream(doc.storageKey);
    const raw = await readStreamToBuffer(obj.stream);
    const buffer = doc.isEncrypted ? decryptIdentityDocument(raw) : raw;

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'CANDIDATE_RESUME_VIEWED',
      entityType: 'CandidateDocument',
      entityId: doc.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { applicationId: id },
    });
    return { buffer, mimeType: doc.mimeType, filename: doc.originalFileName };
  }

  // ---------------------------------------------------------------------------
  // Interviews
  // ---------------------------------------------------------------------------

  private async assertNoInterviewerOverlap(
    organizationId: string,
    interviewerIds: string[],
    startAt: Date,
    endAt: Date,
    excludeInterviewId?: string,
  ) {
    if (interviewerIds.length === 0) return;
    const conflict = await prisma.interviewPanelMember.findFirst({
      where: {
        organizationId,
        interviewerId: { in: interviewerIds },
        interview: {
          status: { in: ['SCHEDULED', 'RESCHEDULED'] },
          ...(excludeInterviewId ? { id: { not: excludeInterviewId } } : {}),
          scheduledStartAt: { lt: endAt },
          scheduledEndAt: { gt: startAt },
        },
      },
      include: { interview: { select: { id: true, scheduledStartAt: true, scheduledEndAt: true } } },
    });
    if (conflict) {
      throw ApiError.conflict(
        'One or more interview panel members have an overlapping scheduled interview',
        'INTERVIEWER_SCHEDULE_CONFLICT',
      );
    }
  }

  public async scheduleInterview(
    auth: AdminAuthorizationContext,
    input: {
      applicationId: string;
      roundNumber?: number;
      roundName: string;
      interviewType: 'HR' | 'TECHNICAL' | 'FINAL' | 'CUSTOM';
      mode: 'ONLINE' | 'OFFLINE' | 'PHONE';
      meetingUrl?: string;
      location?: string;
      branchId?: string;
      scheduledStartAt: string;
      scheduledEndAt: string;
      panelMembers: Array<{ interviewerId: string; roleLabel?: string }>;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_INTERVIEWS'], 'WRITE');
    const app = await prisma.jobApplication.findFirst({
      where: { id: input.applicationId, organizationId: auth.organizationId },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');

    const startAt = new Date(input.scheduledStartAt);
    const endAt = new Date(input.scheduledEndAt);
    if (endAt <= startAt) {
      throw ApiError.validation([
        { field: 'scheduledEndAt', message: 'scheduledEndAt must be after scheduledStartAt' },
      ]);
    }

    const panelIds = Array.from(new Set(input.panelMembers.map((p) => p.interviewerId)));
    await this.assertNoInterviewerOverlap(auth.organizationId, panelIds, startAt, endAt);

    const interview = await prisma.$transaction(async (tx) => {
      const created = await tx.interview.create({
        data: {
          organizationId: auth.organizationId,
          applicationId: app.id,
          roundNumber: input.roundNumber ?? 1,
          roundName: input.roundName,
          interviewType: input.interviewType,
          mode: input.mode,
          meetingUrl: input.meetingUrl ?? null,
          location: input.location ?? null,
          branchId: input.branchId ?? null,
          scheduledStartAt: startAt,
          scheduledEndAt: endAt,
          status: 'SCHEDULED',
          attendanceStatus: 'PENDING',
          createdBy: auth.userId,
          panelMembers: {
            create: input.panelMembers.map((p) => ({
              organizationId: auth.organizationId,
              interviewerId: p.interviewerId,
              roleLabel: p.roleLabel ?? null,
            })),
          },
        },
        include: { panelMembers: true },
      });

      if (['APPLIED', 'SCREENING', 'SHORTLISTED'].includes(app.stage)) {
        await tx.jobApplication.update({
          where: { id: app.id },
          data: { stage: 'INTERVIEW_SCHEDULED', updatedBy: auth.userId },
        });
        await tx.candidateStageHistory.create({
          data: {
            organizationId: auth.organizationId,
            applicationId: app.id,
            fromStage: app.stage,
            toStage: 'INTERVIEW_SCHEDULED',
            remarks: `Interview scheduled: ${input.roundName}`,
            changedBy: auth.userId,
          },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'INTERVIEW_SCHEDULED',
          entityType: 'Interview',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { applicationId: app.id, roundName: created.roundName },
        },
        tx,
      );
      return created;
    });

    return interview;
  }

  public async listInterviews(
    auth: AdminAuthorizationContext,
    query: { applicationId?: string; status?: 'SCHEDULED' | 'RESCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW'; page: number; limit: number },
  ) {
    const canReadAll = await requirePhase13Scope(
      auth,
      ['HR_RECRUITMENT', 'HR_INTERVIEWS'],
      'READ',
    )
      .then(() => true)
      .catch(() => false);

    const where: Prisma.InterviewWhereInput = {
      organizationId: auth.organizationId,
      ...(query.applicationId ? { applicationId: query.applicationId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(!canReadAll ? { panelMembers: { some: { interviewerId: auth.userId } } } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.interview.findMany({
        where,
        include: {
          panelMembers: true,
          application: {
            select: {
              id: true,
              stage: true,
              candidate: { select: { id: true, fullName: true } },
              jobOpening: { select: { id: true, jobCode: true, title: true } },
            },
          },
        },
        orderBy: { scheduledStartAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.interview.count({ where }),
    ]);

    return { items, pagination: buildPaginationMeta(query.page, query.limit, total) };
  }

  public async getInterviewById(auth: AdminAuthorizationContext, id: string) {
    const interview = await prisma.interview.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { panelMembers: true, feedbacks: true },
    });
    if (!interview) throw ApiError.notFound('Interview not found', 'INTERVIEW_NOT_FOUND');

    const isPanel = interview.panelMembers.some((m) => m.interviewerId === auth.userId);
    if (!isPanel) {
      await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_INTERVIEWS'], 'READ');
    }
    return interview;
  }

  public async rescheduleInterview(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      scheduledStartAt: string;
      scheduledEndAt: string;
      meetingUrl?: string;
      location?: string;
      reason?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_INTERVIEWS'], 'WRITE');
    const existing = await prisma.interview.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { panelMembers: true },
    });
    if (!existing) throw ApiError.notFound('Interview not found', 'INTERVIEW_NOT_FOUND');
    if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') {
      throw ApiError.conflict(`Cannot reschedule interview in status ${existing.status}`, 'INVALID_INTERVIEW_STATUS');
    }

    const startAt = new Date(input.scheduledStartAt);
    const endAt = new Date(input.scheduledEndAt);
    if (endAt <= startAt) {
      throw ApiError.validation([
        { field: 'scheduledEndAt', message: 'scheduledEndAt must be after scheduledStartAt' },
      ]);
    }

    await this.assertNoInterviewerOverlap(
      auth.organizationId,
      existing.panelMembers.map((p) => p.interviewerId),
      startAt,
      endAt,
      id,
    );

    const updated = await prisma.interview.update({
      where: { id },
      data: {
        scheduledStartAt: startAt,
        scheduledEndAt: endAt,
        meetingUrl: input.meetingUrl ?? existing.meetingUrl,
        location: input.location ?? existing.location,
        status: 'RESCHEDULED',
        attendanceStatus: 'RESCHEDULED',
        updatedBy: auth.userId,
      },
      include: { panelMembers: true },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'INTERVIEW_RESCHEDULED',
      entityType: 'Interview',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason: input.reason },
    });
    return updated;
  }

  public async cancelInterview(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_INTERVIEWS'], 'WRITE');
    const existing = await prisma.interview.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!existing) throw ApiError.notFound('Interview not found', 'INTERVIEW_NOT_FOUND');

    const updated = await prisma.interview.update({
      where: { id },
      data: { status: 'CANCELLED', cancelReason: reason, updatedBy: auth.userId },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'INTERVIEW_CANCELLED',
      entityType: 'Interview',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }

  public async submitInterviewFeedback(
    auth: AdminAuthorizationContext,
    id: string,
    input: {
      criteriaScores?: Record<string, number>;
      overallRating?: number;
      recommendation: 'STRONG_HIRE' | 'HIRE' | 'HOLD' | 'NO_HIRE' | 'STRONG_NO_HIRE';
      strengths?: string;
      concerns?: string;
      remarks?: string;
      attendanceStatus?: 'ATTENDED' | 'ABSENT' | 'RESCHEDULED';
    },
    meta: RequestAuditMeta,
  ) {
    const interview = await prisma.interview.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { panelMembers: true },
    });
    if (!interview) throw ApiError.notFound('Interview not found', 'INTERVIEW_NOT_FOUND');

    const isPanel = interview.panelMembers.some((p) => p.interviewerId === auth.userId);
    if (!isPanel && !auth.isSuperAdmin) {
      throw ApiError.forbidden(
        'Only assigned interview panel members can submit feedback for this interview',
        'NOT_INTERVIEW_PANEL_MEMBER',
      );
    }

    const feedback = await prisma.$transaction(async (tx) => {
      const fb = await tx.interviewFeedback.upsert({
        where: {
          interviewId_interviewerId: { interviewId: id, interviewerId: auth.userId },
        },
        update: {
          criteriaScores: toInputJson(input.criteriaScores ?? {}),
          overallRating: input.overallRating !== undefined ? d(input.overallRating) : null,
          recommendation: input.recommendation,
          strengths: input.strengths ?? null,
          concerns: input.concerns ?? null,
          remarks: input.remarks ?? null,
          submittedAt: new Date(),
        },
        create: {
          organizationId: auth.organizationId,
          interviewId: id,
          interviewerId: auth.userId,
          criteriaScores: toInputJson(input.criteriaScores ?? {}),
          overallRating: input.overallRating !== undefined ? d(input.overallRating) : null,
          recommendation: input.recommendation,
          strengths: input.strengths ?? null,
          concerns: input.concerns ?? null,
          remarks: input.remarks ?? null,
        },
      });

      await tx.interview.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          attendanceStatus: input.attendanceStatus ?? 'ATTENDED',
          updatedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'INTERVIEW_FEEDBACK_SUBMITTED',
          entityType: 'InterviewFeedback',
          entityId: fb.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { interviewId: id, recommendation: fb.recommendation },
        },
        tx,
      );
      return fb;
    });

    return feedback;
  }

  public async getInterviewFeedback(auth: AdminAuthorizationContext, id: string) {
    const interview = await prisma.interview.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { panelMembers: true },
    });
    if (!interview) throw ApiError.notFound('Interview not found', 'INTERVIEW_NOT_FOUND');

    const canViewAll = await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_INTERVIEWS'], 'READ')
      .then(() => true)
      .catch(() => false);
    if (canViewAll) {
      return prisma.interviewFeedback.findMany({ where: { interviewId: id } });
    }
    const isPanel = interview.panelMembers.some((p) => p.interviewerId === auth.userId);
    if (!isPanel) {
      throw ApiError.forbidden('Not authorized to view feedback for this interview', 'FORBIDDEN');
    }
    // Panel members can only view their own submitted feedback
    return prisma.interviewFeedback.findMany({
      where: { interviewId: id, interviewerId: auth.userId },
    });
  }

  // ---------------------------------------------------------------------------
  // Offers & Secure Acceptance
  // ---------------------------------------------------------------------------

  public async createOffer(
    auth: AdminAuthorizationContext,
    applicationId: string,
    input: {
      offeredDesignation: string;
      offeredBranchId: string;
      offeredDepartmentId: string;
      offeredAnnualCtc: string;
      salaryBreakdown?: Record<string, string | number>;
      proposedJoiningDate: string;
      validUntil: string;
      termsNotes?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_OFFER_MANAGEMENT'], 'WRITE');
    const app = await prisma.jobApplication.findFirst({
      where: { id: applicationId, organizationId: auth.organizationId },
      include: { jobOpening: true },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');
    if (app.jobOpening.filledCount >= app.jobOpening.vacancies) {
      throw ApiError.conflict(
        'Approved vacancy count has already been filled for this job opening',
        'VACANCY_LIMIT_REACHED',
      );
    }

    const offerCount = await prisma.recruitmentOffer.count({ where: { applicationId } });
    const offerNumber = generateDocumentCode('OFR');

    const offer = await prisma.$transaction(async (tx) => {
      const created = await tx.recruitmentOffer.create({
        data: {
          organizationId: auth.organizationId,
          applicationId,
          offerNumber,
          revisionNumber: offerCount + 1,
          offeredDesignation: input.offeredDesignation,
          offeredBranchId: input.offeredBranchId,
          offeredDepartmentId: input.offeredDepartmentId,
          offeredAnnualCtc: d(input.offeredAnnualCtc),
          salaryBreakdown: toInputJson(input.salaryBreakdown ?? {}),
          proposedJoiningDate: parseIsoDateOnly(input.proposedJoiningDate),
          validUntil: new Date(input.validUntil),
          status: 'PENDING_APPROVAL',
          termsNotes: input.termsNotes ?? null,
          createdBy: auth.userId,
        },
      });
      await tx.jobApplication.update({
        where: { id: applicationId },
        data: { stage: 'OFFER_PENDING', updatedBy: auth.userId },
      });
      await tx.candidateStageHistory.create({
        data: {
          organizationId: auth.organizationId,
          applicationId,
          fromStage: app.stage,
          toStage: 'OFFER_PENDING',
          remarks: `Offer draft created (${offerNumber})`,
          changedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OFFER_CREATED',
          entityType: 'RecruitmentOffer',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { applicationId, offerNumber },
        },
        tx,
      );
      return created;
    });

    return offer;
  }

  public async approveOffer(auth: AdminAuthorizationContext, offerId: string, meta: RequestAuditMeta) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_OFFER_MANAGEMENT'], 'WRITE');
    const offer = await prisma.recruitmentOffer.findFirst({
      where: { id: offerId, organizationId: auth.organizationId },
    });
    if (!offer) throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
    if (offer.status !== 'PENDING_APPROVAL' && offer.status !== 'DRAFT') {
      throw ApiError.conflict(`Offer cannot be approved from status ${offer.status}`, 'INVALID_OFFER_STATUS');
    }
    if (!auth.isSuperAdmin && offer.createdBy === auth.userId) {
      throw ApiError.forbidden('Maker-checker violation: cannot self-approve offer', 'SELF_APPROVAL_DENIED');
    }

    const updated = await prisma.recruitmentOffer.update({
      where: { id: offerId },
      data: { status: 'APPROVED', approvedBy: auth.userId, approvedAt: new Date() },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'OFFER_APPROVED',
      entityType: 'RecruitmentOffer',
      entityId: offerId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { offerNumber: offer.offerNumber },
    });
    return updated;
  }

  public async issueOffer(auth: AdminAuthorizationContext, offerId: string, meta: RequestAuditMeta) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_OFFER_MANAGEMENT'], 'WRITE');
    const offer = await prisma.recruitmentOffer.findFirst({
      where: { id: offerId, organizationId: auth.organizationId },
      include: {
        application: { include: { candidate: true, jobOpening: true } },
        organization: { select: { name: true } },
      },
    });
    if (!offer) throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
    if (offer.status !== 'APPROVED') {
      throw ApiError.conflict('Offer must be APPROVED before issuing', 'INVALID_OFFER_STATUS');
    }

    const pdf = await generateBrandedLetterPdf({
      organizationName: offer.organization.name,
      documentTitle: 'OFFER OF EMPLOYMENT',
      referenceNumber: offer.offerNumber,
      issueDate: getTodayIsoDateUtc(),
      recipientName: offer.application.candidate.fullName,
      recipientMeta: [offer.application.candidate.email, offer.application.candidate.mobile],
      paragraphs: [
        `We are pleased to offer you the position of ${offer.offeredDesignation} with ${offer.organization.name}.`,
        `This offer is valid until ${offer.validUntil.toISOString().slice(0, 10)}. Please review the summary below and confirm your acceptance using the secure link provided.`,
        offer.termsNotes ?? 'Standard employment terms and verification checks apply.',
      ],
      keyValues: [
        { label: 'Offer Reference', value: offer.offerNumber },
        { label: 'Position Offered', value: offer.offeredDesignation },
        { label: 'Annual CTC', value: `₹ ${offer.offeredAnnualCtc.toFixed(2)}` },
        { label: 'Proposed Joining Date', value: formatDateOnly(offer.proposedJoiningDate) },
        { label: 'Offer Valid Until', value: offer.validUntil.toISOString().slice(0, 10) },
      ],
    });

    const letterStorageKey = `hrms/recruitment/offers/${auth.organizationId}/${offer.offerNumber}.pdf`;
    await storageService.putObject({ key: letterStorageKey, body: pdf, contentType: 'application/pdf' });

    const { rawToken, tokenHash } = generateSecureOneTimeToken();

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.recruitmentOffer.update({
        where: { id: offerId },
        data: {
          status: 'ISSUED',
          letterStorageKey,
          responseTokenHash: tokenHash,
          issuedBy: auth.userId,
          issuedAt: new Date(),
        },
      });
      await tx.jobApplication.update({
        where: { id: offer.applicationId },
        data: { stage: 'OFFER_ISSUED', updatedBy: auth.userId },
      });
      await tx.candidateStageHistory.create({
        data: {
          organizationId: auth.organizationId,
          applicationId: offer.applicationId,
          fromStage: offer.application.stage,
          toStage: 'OFFER_ISSUED',
          remarks: `Offer issued (${offer.offerNumber})`,
          changedBy: auth.userId,
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'OFFER_ISSUED',
          entityType: 'RecruitmentOffer',
          entityId: offerId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { offerNumber: offer.offerNumber },
        },
        tx,
      );
      return u;
    });

    return { ...updated, responseToken: rawToken };
  }

  public async withdrawOffer(
    auth: AdminAuthorizationContext,
    offerId: string,
    reason: string | undefined,
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_OFFER_MANAGEMENT'], 'WRITE');
    const offer = await prisma.recruitmentOffer.findFirst({
      where: { id: offerId, organizationId: auth.organizationId },
    });
    if (!offer) throw ApiError.notFound('Offer not found', 'OFFER_NOT_FOUND');
    if (offer.status === 'ACCEPTED' || offer.status === 'WITHDRAWN') {
      throw ApiError.conflict(`Cannot withdraw offer in status ${offer.status}`, 'INVALID_OFFER_STATUS');
    }

    const updated = await prisma.recruitmentOffer.update({
      where: { id: offerId },
      data: {
        status: 'WITHDRAWN',
        responseTokenHash: null,
        withdrawnReason: reason ?? 'Withdrawn by HR',
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'OFFER_WITHDRAWN',
      entityType: 'RecruitmentOffer',
      entityId: offerId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason },
    });
    return updated;
  }

  public async respondToOfferByToken(
    decision: 'ACCEPT' | 'REJECT',
    rawToken: string,
    remarks: string | undefined,
  ) {
    const tokenHash = hashOneTimeToken(rawToken);
    const offer = await prisma.recruitmentOffer.findUnique({
      where: { responseTokenHash: tokenHash },
      include: { application: true },
    });
    if (!offer || offer.tokenUsedAt) {
      throw ApiError.badRequest('Invalid or already-used offer response token', 'INVALID_OFFER_TOKEN');
    }
    if (offer.status !== 'ISSUED') {
      throw ApiError.conflict(`Offer is no longer active (${offer.status})`, 'OFFER_NOT_ACTIVE');
    }
    if (offer.validUntil.getTime() < Date.now()) {
      await prisma.recruitmentOffer.update({
        where: { id: offer.id },
        data: { status: 'EXPIRED' },
      });
      throw ApiError.badRequest('This offer has expired', 'OFFER_EXPIRED');
    }

    const newOfferStatus = decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';
    const newStage: CandidateStage = decision === 'ACCEPT' ? 'OFFER_ACCEPTED' : 'OFFER_REJECTED';

    await prisma.$transaction(async (tx) => {
      const claim = await tx.recruitmentOffer.updateMany({
        where: { id: offer.id, status: 'ISSUED', tokenUsedAt: null },
        data: {
          status: newOfferStatus,
          tokenUsedAt: new Date(),
          respondedAt: new Date(),
          responseRemarks: remarks ?? null,
        },
      });
      if (claim.count === 0) {
        throw ApiError.conflict('Offer response has already been recorded', 'OFFER_ALREADY_RESPONDED');
      }
      await tx.jobApplication.update({
        where: { id: offer.applicationId },
        data: { stage: newStage },
      });
      await tx.candidateStageHistory.create({
        data: {
          organizationId: offer.organizationId,
          applicationId: offer.applicationId,
          fromStage: offer.application.stage,
          toStage: newStage,
          remarks: remarks ?? `Candidate ${newOfferStatus.toLowerCase()} offer`,
        },
      });
    });

    return { offerNumber: offer.offerNumber, status: newOfferStatus };
  }

  // ---------------------------------------------------------------------------
  // Idempotent, transaction-safe Candidate-to-Employee Conversion
  // ---------------------------------------------------------------------------

  public async convertCandidateToEmployee(
    auth: AdminAuthorizationContext,
    applicationId: string,
    input: {
      branchId: string;
      departmentId: string;
      designationId: string;
      moduleAssignments?: Array<{ branchId: string; moduleId: string; assignmentRole?: 'EMPLOYEE' | 'HEAD' }>;
      gender: 'MALE' | 'FEMALE' | 'OTHER';
      dateOfBirth: string;
      address: string;
      aadhaarNumber: string;
      joiningDate: string;
      employmentType: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'CONSULTANT' | 'INTERN';
      reportingManagerId?: string;
      bloodGroup?: string;
      secondaryMobile?: string;
      emergencyContactName?: string;
      emergencyContactMobile?: string;
      startProbation?: boolean;
      probationDays?: number;
      idempotencyKey?: string;
    },
    meta: RequestAuditMeta,
  ) {
    await requirePhase13Scope(auth, ['HR_RECRUITMENT', 'HR_OFFER_MANAGEMENT'], 'WRITE', input.branchId);

    const idemKey = input.idempotencyKey ?? `convert:${applicationId}`;

    // Fast idempotent replay check
    const existingConv = await prisma.candidateConversion.findFirst({
      where: {
        organizationId: auth.organizationId,
        OR: [{ applicationId }, { idempotencyKey: idemKey }],
      },
    });
    if (existingConv) {
      return { conversion: existingConv, idempotentReplay: true };
    }

    const app = await prisma.jobApplication.findFirst({
      where: { id: applicationId, organizationId: auth.organizationId },
      include: {
        candidate: true,
        jobOpening: true,
        offers: { where: { status: 'ACCEPTED' }, orderBy: { respondedAt: 'desc' }, take: 1 },
      },
    });
    if (!app) throw ApiError.notFound('Candidate application not found', 'CANDIDATE_NOT_FOUND');

    const acceptedOffer = app.offers[0];
    if (!acceptedOffer) {
      throw ApiError.conflict(
        'Candidate must have an ACCEPTED offer before converting to employee',
        'ACCEPTED_OFFER_REQUIRED',
      );
    }

    const [branch, dept, desig] = await Promise.all([
      prisma.branch.findFirst({
        where: { id: input.branchId, organizationId: auth.organizationId, deletedAt: null },
      }),
      prisma.department.findFirst({
        where: { id: input.departmentId, organizationId: auth.organizationId, deletedAt: null },
      }),
      prisma.designation.findFirst({
        where: {
          id: input.designationId,
          organizationId: auth.organizationId,
          departmentId: input.departmentId,
          deletedAt: null,
        },
      }),
    ]);
    if (!branch) throw ApiError.notFound('Target branch not found', 'BRANCH_NOT_FOUND');
    if (!dept) throw ApiError.notFound('Target department not found', 'DEPARTMENT_NOT_FOUND');
    if (!desig) throw ApiError.notFound('Target designation not found in department', 'DESIGNATION_NOT_FOUND');

    const dob = parseIsoDateOnly(input.dateOfBirth);
    const joinDate = parseIsoDateOnly(input.joiningDate);
    if (dob >= joinDate) {
      throw ApiError.validation([
        { field: 'dateOfBirth', message: 'dateOfBirth must be before joiningDate' },
      ]);
    }

    const aadhaarFingerprint = computeAadhaarFingerprint(input.aadhaarNumber);
    const aadhaarLastFour = input.aadhaarNumber.replace(/\D/g, '').slice(-4);

    const existingEmailUser = await prisma.user.findUnique({
      where: { email: app.candidate.normalizedEmail },
      select: { id: true },
    });
    if (existingEmailUser) {
      throw ApiError.conflict(
        'A user account with this candidate email already exists',
        'DUPLICATE_EMPLOYEE_EMAIL',
      );
    }
    const existingAadhaar = await prisma.employeeProfile.findFirst({
      where: { organizationId: auth.organizationId, aadhaarFingerprint },
      select: { id: true },
    });
    if (existingAadhaar) {
      throw ApiError.conflict(
        'An employee with this Aadhaar identity already exists in the organization',
        'DUPLICATE_AADHAAR',
      );
    }

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    const photoPlaceholderKey = `hrms/onboarding/pending-photo/${auth.organizationId}/${crypto.randomUUID()}`;

    const result = await prisma.$transaction(async (tx) => {
      // Concurrency-safe vacancy check and increment
      const jobUpdated = await tx.jobOpening.updateMany({
        where: {
          id: app.jobOpeningId,
          filledCount: { lt: app.jobOpening.vacancies },
        },
        data: { filledCount: { increment: 1 } },
      });
      if (jobUpdated.count === 0) {
        throw ApiError.conflict(
          'Approved vacancy count has been reached for this job opening',
          'VACANCY_LIMIT_REACHED',
        );
      }
      const updatedJob = await tx.jobOpening.findUnique({ where: { id: app.jobOpeningId } });
      if (updatedJob && updatedJob.filledCount >= updatedJob.vacancies) {
        await tx.jobOpening.update({
          where: { id: updatedJob.id },
          data: { status: 'FILLED' },
        });
      }

      const employeeCode = await employeeRepository.generateNextEmployeeCode(
        auth.organizationId,
        tx,
      );

      const user = await tx.user.create({
        data: {
          organizationId: auth.organizationId,
          fullName: app.candidate.fullName,
          email: app.candidate.normalizedEmail,
          mobile: app.candidate.mobile,
          passwordHash,
          isSuperAdmin: false,
          isActive: true,
          mustChangePassword: true,
        },
      });

      const employee = await tx.employeeProfile.create({
        data: {
          userId: user.id,
          organizationId: auth.organizationId,
          employeeCode,
          gender: input.gender,
          dateOfBirth: dob,
          address: input.address,
          secondaryMobile: input.secondaryMobile ?? null,
          emergencyContactName: input.emergencyContactName ?? null,
          emergencyContactMobile: input.emergencyContactMobile ?? null,
          bloodGroup: input.bloodGroup ?? null,
          designation: desig.designationName,
          joiningDate: joinDate,
          employmentType: input.employmentType,
          reportingManagerId: input.reportingManagerId ?? null,
          aadhaarLastFour,
          aadhaarFingerprint,
          profilePhotoKey: photoPlaceholderKey,
          createdBy: auth.userId,
        },
      });

      await tx.employeeDepartmentAssignment.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: employee.id,
          branchId: input.branchId,
          departmentId: input.departmentId,
          designationId: input.designationId,
          isPrimary: true,
          effectiveFrom: joinDate,
          assignedBy: auth.userId,
        },
      });

      if (input.moduleAssignments && input.moduleAssignments.length > 0) {
        for (const ma of input.moduleAssignments) {
          await tx.employeeModuleAssignment.create({
            data: {
              organizationId: auth.organizationId,
              employeeProfileId: employee.id,
              branchId: ma.branchId,
              moduleId: ma.moduleId,
              assignmentRole: ma.assignmentRole ?? 'EMPLOYEE',
              assignedBy: auth.userId,
            },
          });
        }
      }

      let probationId: string | null = null;
      if (input.startProbation !== false) {
        const probDays = input.probationDays ?? 90;
        const endIso = addDaysToIsoDate(input.joiningDate, probDays);
        const prob = await tx.employeeProbation.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: employee.id,
            branchId: input.branchId,
            departmentId: input.departmentId,
            reportingManagerId: input.reportingManagerId ?? null,
            joiningDate: joinDate,
            startDate: joinDate,
            originalEndDate: parseIsoDateOnly(endIso),
            currentEndDate: parseIsoDateOnly(endIso),
            durationDays: probDays,
            status: 'ACTIVE',
            createdBy: auth.userId,
          },
        });
        probationId = prob.id;
      }

      await tx.employeeEmploymentHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: employee.id,
          eventType: 'JOINED',
          effectiveDate: joinDate,
          branchId: input.branchId,
          departmentId: input.departmentId,
          designationId: input.designationId,
          referenceType: 'CandidateConversion',
          referenceId: app.id,
          summary: `Joined via recruitment conversion from offer ${acceptedOffer.offerNumber}`,
          metadata: toInputJson({ jobCode: app.jobOpening.jobCode, offerNumber: acceptedOffer.offerNumber }),
          recordedBy: auth.userId,
        },
      });

      await tx.jobApplication.update({
        where: { id: applicationId },
        data: { stage: 'JOINED', updatedBy: auth.userId },
      });
      await tx.candidateStageHistory.create({
        data: {
          organizationId: auth.organizationId,
          applicationId,
          fromStage: app.stage,
          toStage: 'JOINED',
          remarks: `Converted to employee ${employeeCode}`,
          changedBy: auth.userId,
        },
      });

      const conversion = await tx.candidateConversion.create({
        data: {
          organizationId: auth.organizationId,
          applicationId,
          offerId: acceptedOffer.id,
          employeeProfileId: employee.id,
          userId: user.id,
          employeeCode,
          probationId,
          idempotencyKey: idemKey,
          convertedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'CANDIDATE_CONVERTED_TO_EMPLOYEE',
          entityType: 'CandidateConversion',
          entityId: conversion.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { applicationId, employeeCode, employeeProfileId: employee.id, probationId },
        },
        tx,
      );

      // Note: Do NOT auto-create salary assignments from candidate expectations.
      return { conversion, employee, user: { id: user.id, email: user.email, fullName: user.fullName }, idempotentReplay: false };
    });

    return result;
  }
}

export const recruitmentService = new RecruitmentService();
