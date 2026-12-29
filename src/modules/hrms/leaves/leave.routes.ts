import { Router } from 'express';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { approvalWorkflowService } from '../approvals/approval.service.js';
import { approveActionBodySchema, rejectActionBodySchema, requestChangesBodySchema } from '../approvals/approval.validation.js';
import { parseIsoDateOnly, sanitizeDownloadFilename } from '../hrms.constants.js';
import { createPhase10AttachmentUpload, getAuditMeta, requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { leaveService } from './leave.service.js';
import {
  adjustLeaveBalanceBodySchema,
  cancelLeaveBodySchema,
  createEncashmentBodySchema,
  createLeavePolicyBodySchema,
  createLeaveRequestBodySchema,
  createLeaveTypeBodySchema,
  leaveAttachmentParamsSchema,
  leaveEmployeeParamsSchema,
  leaveIdParamsSchema,
  leavePolicyVersionInputSchema,
  leavePreviewBodySchema,
  leaveVersionParamsSchema,
  partialCancelLeaveBodySchema,
  updateLeavePolicyBodySchema,
  updateLeaveRequestBodySchema,
  updateLeaveTypeBodySchema,
  updateLeaveTypeStatusBodySchema,
} from './leave.validation.js';

const optionalLeaveFile = createPhase10AttachmentUpload('file', env.HRMS_LEAVE_ATTACHMENT_MAX_SIZE_BYTES, true);
const requiredLeaveFile = createPhase10AttachmentUpload('file', env.HRMS_LEAVE_ATTACHMENT_MAX_SIZE_BYTES, false);

// ============================================================================
// Leave Type Management
// ============================================================================
export const leaveTypeRouter = Router();
leaveTypeRouter.use(authenticate, requireOnboardedUser);

leaveTypeRouter.post('/', hrmsAccessService.requireHrmsAccess('HR_LEAVE_TYPE_MANAGEMENT', 'WRITE'), validate({ body: createLeaveTypeBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Leave type created successfully', await leaveService.createLeaveType(req.auth!, res.locals.validated!.body as Parameters<typeof leaveService.createLeaveType>[1], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveTypeRouter.get('/', hrmsAccessService.requireHrmsAccess('HR_LEAVE_TYPE_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave types fetched', await leaveService.listLeaveTypes(req.auth!, req.query.includeDeleted === 'true'));
  } catch (err) {
    next(err);
  }
});

leaveTypeRouter.get('/:id', hrmsAccessService.requireHrmsAccess('HR_LEAVE_TYPE_MANAGEMENT', 'READ'), validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave type fetched', await leaveService.getLeaveTypeById(req.auth!, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

leaveTypeRouter.patch('/:id', hrmsAccessService.requireHrmsAccess('HR_LEAVE_TYPE_MANAGEMENT', 'WRITE'), validate({ params: leaveIdParamsSchema, body: updateLeaveTypeBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave type updated', await leaveService.updateLeaveType(req.auth!, String(req.params.id), res.locals.validated!.body as Parameters<typeof leaveService.updateLeaveType>[2], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveTypeRouter.patch('/:id/status', hrmsAccessService.requireHrmsAccess('HR_LEAVE_TYPE_MANAGEMENT', 'WRITE'), validate({ params: leaveIdParamsSchema, body: updateLeaveTypeStatusBodySchema }), async (req, res, next) => {
  try {
    const body = res.locals.validated!.body as { isActive: boolean };
    sendSuccess(res, 200, 'Leave type status updated', await leaveService.setLeaveTypeStatus(req.auth!, String(req.params.id), body.isActive, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveTypeRouter.delete('/:id', hrmsAccessService.requireHrmsAccess('HR_LEAVE_TYPE_MANAGEMENT', 'WRITE'), validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave type deleted', await leaveService.softDeleteLeaveType(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveTypeRouter.patch('/:id/restore', hrmsAccessService.requireHrmsAccess('HR_LEAVE_TYPE_MANAGEMENT', 'WRITE'), validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave type restored', await leaveService.restoreLeaveType(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Leave Policy Management
// ============================================================================
export const leavePolicyRouter = Router();
leavePolicyRouter.use(authenticate, requireOnboardedUser);

// Static /effective BEFORE /:id
leavePolicyRouter.get('/effective', hrmsAccessService.requireHrmsAccess('HR_LEAVE_POLICY_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const leaveTypeId = typeof req.query.leaveTypeId === 'string' ? req.query.leaveTypeId : '';
    const employeeProfileId = typeof req.query.employeeProfileId === 'string' ? req.query.employeeProfileId : '';
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : '';
    const date = typeof req.query.date === 'string' ? req.query.date : new Date().toISOString().slice(0, 10);
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId: req.auth!.organizationId },
      include: { departmentAssignments: { where: { effectiveTo: null } } },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    const resolved = await leaveService.resolveEffectiveLeavePolicy(req.auth!.organizationId, leaveTypeId, emp, branchId, date);
    sendSuccess(res, 200, 'Effective leave policy resolved', resolved);
  } catch (err) {
    next(err);
  }
});

leavePolicyRouter.post('/', hrmsAccessService.requireHrmsAccess('HR_LEAVE_POLICY_MANAGEMENT', 'WRITE'), validate({ body: createLeavePolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Leave policy created', await leaveService.createLeavePolicy(req.auth!, res.locals.validated!.body as Parameters<typeof leaveService.createLeavePolicy>[1], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leavePolicyRouter.get('/', hrmsAccessService.requireHrmsAccess('HR_LEAVE_POLICY_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const ltId = typeof req.query.leaveTypeId === 'string' ? req.query.leaveTypeId : undefined;
    sendSuccess(res, 200, 'Leave policies fetched', await leaveService.listLeavePolicies(req.auth!, ltId));
  } catch (err) {
    next(err);
  }
});

leavePolicyRouter.get('/:id', hrmsAccessService.requireHrmsAccess('HR_LEAVE_POLICY_MANAGEMENT', 'READ'), validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave policy fetched', await leaveService.getLeavePolicyById(req.auth!, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

leavePolicyRouter.patch('/:id', hrmsAccessService.requireHrmsAccess('HR_LEAVE_POLICY_MANAGEMENT', 'WRITE'), validate({ params: leaveIdParamsSchema, body: updateLeavePolicyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave policy updated', await leaveService.updateLeavePolicy(req.auth!, String(req.params.id), res.locals.validated!.body as Parameters<typeof leaveService.updateLeavePolicy>[2], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leavePolicyRouter.post('/:id/versions', hrmsAccessService.requireHrmsAccess('HR_LEAVE_POLICY_MANAGEMENT', 'WRITE'), validate({ params: leaveIdParamsSchema, body: leavePolicyVersionInputSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Leave policy version created', await leaveService.createLeavePolicyVersion(req.auth!, String(req.params.id), res.locals.validated!.body as Record<string, unknown>, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leavePolicyRouter.post('/:id/versions/:versionId/publish', hrmsAccessService.requireHrmsAccess('HR_LEAVE_POLICY_MANAGEMENT', 'WRITE'), validate({ params: leaveVersionParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave policy version published', await leaveService.publishLeavePolicyVersion(req.auth!, String(req.params.id), String(req.params.versionId), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leavePolicyRouter.get('/:id/versions', hrmsAccessService.requireHrmsAccess('HR_LEAVE_POLICY_MANAGEMENT', 'READ'), validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    const p = await leaveService.getLeavePolicyById(req.auth!, String(req.params.id));
    sendSuccess(res, 200, 'Leave policy versions fetched', p.versions);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// Employee Self-Service Leave & Encashment
// ============================================================================
export const leaveSelfRouter = Router();
leaveSelfRouter.use(authenticate, requireOnboardedUser);

leaveSelfRouter.get('/leave-types', async (req, res, next) => {
  try {
    const items = await prisma.leaveType.findMany({
      where: { organizationId: req.auth!.organizationId, deletedAt: null, isActive: true },
      orderBy: { leaveName: 'asc' },
    });
    sendSuccess(res, 200, 'Active leave types fetched', items);
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.get('/leave-balances', async (req, res, next) => {
  try {
    const ly = typeof req.query.leaveYearKey === 'string' ? req.query.leaveYearKey : undefined;
    sendSuccess(res, 200, 'My leave balances fetched', await leaveService.getMyBalances(req.auth!, ly));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.get('/leave-ledger', async (req, res, next) => {
  try {
    const ltId = typeof req.query.leaveTypeId === 'string' ? req.query.leaveTypeId : undefined;
    sendSuccess(res, 200, 'My leave ledger fetched', await leaveService.getMyLedger(req.auth!, ltId));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leaves/preview', validate({ body: leavePreviewBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave preview calculated', await leaveService.previewSelf(req.auth!, res.locals.validated!.body as Parameters<typeof leaveService.previewSelf>[1]));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leaves', optionalLeaveFile, validate({ body: createLeaveRequestBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Leave request created successfully', await leaveService.createSelf(req.auth!, res.locals.validated!.body as Parameters<typeof leaveService.createSelf>[1], req.file, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.get('/leaves', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My leave requests fetched', await leaveService.listSelfLeaves(req.auth!));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.get('/leaves/:id', validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    const emp = await requireAuthenticatedEmployee(req.auth!.organizationId, req.auth!.userId);
    const lr = await prisma.leaveRequest.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId, employeeProfileId: emp.id },
      include: { leaveType: true, days: true, attachments: { select: { id: true, originalFileName: true, mimeType: true, fileSize: true, isMedical: true } } },
    });
    if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
    sendSuccess(res, 200, 'Leave request fetched', lr);
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.patch('/leaves/:id', validate({ params: leaveIdParamsSchema, body: updateLeaveRequestBodySchema }), async (req, res, next) => {
  try {
    const emp = await requireAuthenticatedEmployee(req.auth!.organizationId, req.auth!.userId);
    const lr = await prisma.leaveRequest.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId, employeeProfileId: emp.id },
    });
    if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
    if (lr.status !== 'DRAFT' && lr.status !== 'CHANGES_REQUESTED') {
      throw ApiError.conflict('Only DRAFT or CHANGES_REQUESTED leaves can be edited', 'INVALID_STATE_TRANSITION');
    }
    const body = res.locals.validated!.body as Record<string, unknown>;
    const updated = await prisma.leaveRequest.update({
      where: { id: lr.id },
      data: {
        ...(typeof body.fromDate === 'string' ? { fromDate: parseIsoDateOnly(body.fromDate) } : {}),
        ...(typeof body.toDate === 'string' ? { toDate: parseIsoDateOnly(body.toDate) } : {}),
        ...(body.durationType ? { durationType: body.durationType as never } : {}),
        ...(typeof body.reason === 'string' ? { reason: body.reason } : {}),
        ...(body.emergencyContact !== undefined ? { emergencyContact: body.emergencyContact as string | null } : {}),
        ...(body.handoverDetails !== undefined ? { handoverDetails: body.handoverDetails as string | null } : {}),
      },
    });
    sendSuccess(res, 200, 'Leave request updated', updated);
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leaves/:id/submit', validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave request submitted for approval', await leaveService.submitSelf(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leaves/:id/withdraw', validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave request withdrawn', await leaveService.withdrawSelf(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leaves/:id/resubmit', validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave request resubmitted', await leaveService.submitSelf(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leaves/:id/cancel', validate({ params: leaveIdParamsSchema, body: cancelLeaveBodySchema }), async (req, res, next) => {
  try {
    const body = res.locals.validated!.body as { reason: string };
    sendSuccess(res, 200, 'Leave request cancelled', await leaveService.cancelApprovedSelf(req.auth!, String(req.params.id), body.reason, undefined, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leaves/:id/partial-cancel', validate({ params: leaveIdParamsSchema, body: partialCancelLeaveBodySchema }), async (req, res, next) => {
  try {
    const body = res.locals.validated!.body as { dates: string[]; reason: string };
    sendSuccess(res, 200, 'Leave partially cancelled', await leaveService.cancelApprovedSelf(req.auth!, String(req.params.id), body.reason, body.dates, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leaves/:id/attachments', requiredLeaveFile, validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    if (!req.file) throw ApiError.badRequest('File is required', 'FILE_REQUIRED');
    const reqBody = (req.body ?? {}) as { isMedical?: unknown };
    const isMedical = reqBody.isMedical === 'true' || reqBody.isMedical === true;
    sendSuccess(res, 201, 'Leave attachment uploaded', await leaveService.uploadAttachmentSelf(req.auth!, String(req.params.id), req.file, isMedical, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.get('/leaves/:id/attachments/:attachmentId', validate({ params: leaveAttachmentParamsSchema }), async (req, res, next) => {
  try {
    const f = await leaveService.downloadAttachment(req.auth!, String(req.params.id), String(req.params.attachmentId), getAuditMeta(req, res));
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFilename(f.originalFileName)}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(f.buffer);
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.get('/leave-encashment/eligibility', async (req, res, next) => {
  try {
    const ltId = typeof req.query.leaveTypeId === 'string' ? req.query.leaveTypeId : undefined;
    sendSuccess(res, 200, 'Leave encashment eligibility fetched', await leaveService.getEncashmentEligibilitySelf(req.auth!, ltId));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.post('/leave-encashment', validate({ body: createEncashmentBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Leave encashment request created', await leaveService.createEncashmentSelf(req.auth!, res.locals.validated!.body as Parameters<typeof leaveService.createEncashmentSelf>[1], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveSelfRouter.get('/leave-encashment', async (req, res, next) => {
  try {
    const emp = await requireAuthenticatedEmployee(req.auth!.organizationId, req.auth!.userId);
    const items = await prisma.leaveEncashmentRequest.findMany({
      where: { organizationId: req.auth!.organizationId, employeeProfileId: emp.id },
      include: { leaveType: true },
      orderBy: { createdAt: 'desc' },
    });
    sendSuccess(res, 200, 'My encashment requests fetched', items);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// HR Leave Management, Balances, Encashment & Reports
// ============================================================================
export const leaveHrRouter = Router();
leaveHrRouter.use(authenticate, requireOnboardedUser);

// Static routes BEFORE /:id
leaveHrRouter.get('/dashboard', hrmsAccessService.requireHrmsAccess('HR_LEAVE_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave dashboard fetched', await leaveService.getDashboard(req.auth!));
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.get('/calendar', hrmsAccessService.requireHrmsAccess('HR_LEAVE_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    sendSuccess(res, 200, 'Leave calendar fetched', await leaveService.listHrLeaves(req.auth!, branchId, 'APPROVED'));
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.get('/team-calendar', async (req, res, next) => {
  try {
    const emp = await requireAuthenticatedEmployee(req.auth!.organizationId, req.auth!.userId);
    const reports = await prisma.employeeProfile.findMany({
      where: { organizationId: req.auth!.organizationId, reportingManagerId: emp.id },
      select: { id: true },
    });
    const ids = reports.map((r) => r.id);
    const leaves = await prisma.leaveRequest.findMany({
      where: { organizationId: req.auth!.organizationId, employeeProfileId: { in: ids }, status: 'APPROVED' },
      select: { id: true, employeeProfileId: true, fromDate: true, toDate: true, durationType: true, status: true },
    });
    sendSuccess(res, 200, 'Team leave calendar fetched', leaves);
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.get('/reports', hrmsAccessService.requireHrmsAccess('HR_LEAVE_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    sendSuccess(res, 200, 'Leave reports fetched', await leaveService.listHrLeaves(req.auth!, branchId, status));
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.get('/export', hrmsAccessService.requireHrmsAccess('HR_PHASE10_REPORT_EXPORT', 'READ'), async (req, res, next) => {
  try {
    const rawFormat = typeof req.query.format === 'string' ? req.query.format : 'csv';
    const format = rawFormat.toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const exported = await leaveService.exportLeaves(req.auth!, format, branchId, getAuditMeta(req, res));
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(exported.buffer);
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.get('/', hrmsAccessService.requireHrmsAccess('HR_LEAVE_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    sendSuccess(res, 200, 'Leave requests fetched', await leaveService.listHrLeaves(req.auth!, branchId, status));
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.get('/:id', hrmsAccessService.requireHrmsAccess('HR_LEAVE_MANAGEMENT', 'READ'), validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    const lr = await prisma.leaveRequest.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: { leaveType: true, days: true, attachments: { select: { id: true, originalFileName: true, mimeType: true, fileSize: true, isMedical: true } } },
    });
    if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
    await hrmsAccessService.assertHrmsBranchScope(req.auth!, 'HR_LEAVE_MANAGEMENT', 'READ', lr.branchId);
    sendSuccess(res, 200, 'Leave request fetched', lr);
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.post('/:id/approve', validate({ params: leaveIdParamsSchema, body: approveActionBodySchema }), async (req, res, next) => {
  try {
    const body = res.locals.validated!.body as { comment?: string };
    sendSuccess(res, 200, 'Leave approval processed', await leaveService.approveByHr(req.auth!, String(req.params.id), body.comment, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.post('/:id/reject', validate({ params: leaveIdParamsSchema, body: rejectActionBodySchema }), async (req, res, next) => {
  try {
    const body = res.locals.validated!.body as { reason: string };
    sendSuccess(res, 200, 'Leave rejected', await leaveService.rejectByHr(req.auth!, String(req.params.id), body.reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.post('/:id/request-changes', validate({ params: leaveIdParamsSchema, body: requestChangesBodySchema }), async (req, res, next) => {
  try {
    const lr = await prisma.leaveRequest.findFirst({ where: { id: String(req.params.id), organizationId: req.auth!.organizationId } });
    if (!lr?.approvalRequestId) throw ApiError.notFound('Submitted leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
    const body = res.locals.validated!.body as { comment: string };
    sendSuccess(res, 200, 'Changes requested', await approvalWorkflowService.requestChanges(req.auth!, lr.approvalRequestId, body.comment, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.get('/:id/history', hrmsAccessService.requireHrmsAccess('HR_LEAVE_MANAGEMENT', 'READ'), validate({ params: leaveIdParamsSchema }), async (req, res, next) => {
  try {
    const lr = await prisma.leaveRequest.findFirst({ where: { id: String(req.params.id), organizationId: req.auth!.organizationId } });
    if (!lr) throw ApiError.notFound('Leave request not found', 'LEAVE_REQUEST_NOT_FOUND');
    const history = lr.approvalRequestId
      ? await prisma.approvalActionHistory.findMany({ where: { approvalRequestId: lr.approvalRequestId }, orderBy: { createdAt: 'asc' } })
      : [];
    sendSuccess(res, 200, 'Leave approval history fetched', history);
  } catch (err) {
    next(err);
  }
});

leaveHrRouter.get('/:id/attachments/:attachmentId', validate({ params: leaveAttachmentParamsSchema }), async (req, res, next) => {
  try {
    const f = await leaveService.downloadAttachment(req.auth!, String(req.params.id), String(req.params.attachmentId), getAuditMeta(req, res));
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFilename(f.originalFileName)}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(f.buffer);
  } catch (err) {
    next(err);
  }
});

export const leaveBalancesHrRouter = Router();
leaveBalancesHrRouter.use(authenticate, requireOnboardedUser);

leaveBalancesHrRouter.get('/', hrmsAccessService.requireHrmsAccess('HR_LEAVE_BALANCE_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const items = await prisma.leaveBalanceAccount.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { leaveType: true, employeeProfile: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } } },
      take: 200,
    });
    sendSuccess(res, 200, 'Leave balances fetched', items);
  } catch (err) {
    next(err);
  }
});

leaveBalancesHrRouter.get('/:employeeId', hrmsAccessService.requireHrmsAccess('HR_LEAVE_BALANCE_MANAGEMENT', 'READ'), validate({ params: leaveEmployeeParamsSchema }), async (req, res, next) => {
  try {
    const items = await prisma.leaveBalanceAccount.findMany({
      where: { organizationId: req.auth!.organizationId, employeeProfileId: String(req.params.employeeId) },
      include: { leaveType: true },
    });
    sendSuccess(res, 200, 'Employee leave balances fetched', items);
  } catch (err) {
    next(err);
  }
});

leaveBalancesHrRouter.get('/:employeeId/ledger', hrmsAccessService.requireHrmsAccess('HR_LEAVE_BALANCE_MANAGEMENT', 'READ'), validate({ params: leaveEmployeeParamsSchema }), async (req, res, next) => {
  try {
    const items = await prisma.leaveLedgerEntry.findMany({
      where: { organizationId: req.auth!.organizationId, employeeProfileId: String(req.params.employeeId) },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    sendSuccess(res, 200, 'Employee leave ledger fetched', items);
  } catch (err) {
    next(err);
  }
});

leaveBalancesHrRouter.post('/:employeeId/adjust', hrmsAccessService.requireHrmsAccess('HR_LEAVE_BALANCE_ADJUSTMENT', 'WRITE'), validate({ params: leaveEmployeeParamsSchema, body: adjustLeaveBalanceBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Leave balance adjusted successfully', await leaveService.adjustBalanceByHr(req.auth!, String(req.params.employeeId), res.locals.validated!.body as Parameters<typeof leaveService.adjustBalanceByHr>[2], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

export const leaveEncashmentHrRouter = Router();
leaveEncashmentHrRouter.use(authenticate, requireOnboardedUser);

leaveEncashmentHrRouter.get('/', hrmsAccessService.requireHrmsAccess('HR_LEAVE_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const items = await prisma.leaveEncashmentRequest.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { leaveType: true, employeeProfile: { select: { id: true, employeeCode: true, user: { select: { fullName: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    sendSuccess(res, 200, 'Leave encashment requests fetched', items);
  } catch (err) {
    next(err);
  }
});

leaveEncashmentHrRouter.post('/:id/approve', hrmsAccessService.requireHrmsAccess('HR_LEAVE_ENCASHMENT_APPROVAL', 'WRITE'), validate({ params: leaveIdParamsSchema, body: approveActionBodySchema }), async (req, res, next) => {
  try {
    const enc = await prisma.leaveEncashmentRequest.findFirst({ where: { id: String(req.params.id), organizationId: req.auth!.organizationId } });
    if (!enc?.approvalRequestId) throw ApiError.notFound('Encashment approval request not found', 'NOT_FOUND');
    const body = res.locals.validated!.body as { comment?: string };
    sendSuccess(res, 200, 'Leave encashment approved', await approvalWorkflowService.approve(req.auth!, enc.approvalRequestId, body.comment, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveEncashmentHrRouter.post('/:id/reject', hrmsAccessService.requireHrmsAccess('HR_LEAVE_ENCASHMENT_APPROVAL', 'WRITE'), validate({ params: leaveIdParamsSchema, body: rejectActionBodySchema }), async (req, res, next) => {
  try {
    const enc = await prisma.leaveEncashmentRequest.findFirst({ where: { id: String(req.params.id), organizationId: req.auth!.organizationId } });
    if (!enc?.approvalRequestId) throw ApiError.notFound('Encashment approval request not found', 'NOT_FOUND');
    const body = res.locals.validated!.body as { reason: string };
    sendSuccess(res, 200, 'Leave encashment rejected', await approvalWorkflowService.reject(req.auth!, enc.approvalRequestId, body.reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

leaveEncashmentHrRouter.post('/:id/cancel', validate({ params: leaveIdParamsSchema, body: cancelLeaveBodySchema }), async (req, res, next) => {
  try {
    const enc = await prisma.leaveEncashmentRequest.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: { employeeProfile: { select: { userId: true } } },
    });
    if (!enc) throw ApiError.notFound('Encashment request not found', 'NOT_FOUND');
    if (enc.employeeProfile.userId !== req.auth!.userId && !req.auth!.isSuperAdmin) {
      throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const { leaveLedgerService } = await import('./leave-ledger.service.js');
      await leaveLedgerService.releaseReservationTx(tx, 'LeaveEncashmentRequest', enc.id);
      if (enc.approvalRequestId) await approvalWorkflowService.withdraw(tx, enc.approvalRequestId, req.auth!.userId);
      return tx.leaveEncashmentRequest.update({ where: { id: enc.id }, data: { status: 'CANCELLED', payrollReady: false } });
    });
    sendSuccess(res, 200, 'Leave encashment cancelled', updated);
  } catch (err) {
    next(err);
  }
});
