import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { attendanceSettingsService } from './attendance-settings.service.js';
import { attendanceService } from './attendance.service.js';
import {
  attendanceBranchParamsSchema,
  attendanceExportQuerySchema,
  attendanceIdParamsSchema,
  attendanceListQuerySchema,
  checkInBodySchema,
  checkOutBodySchema,
  closeIncompleteAttendanceBodySchema,
  createAttendanceLocationBodySchema,
  employeeIdParamsSchema,
  evidenceIdParamsSchema,
  listLocationsQuerySchema,
  locationIdParamsSchema,
  manualAttendanceBodySchema,
  monthlySummaryQuerySchema,
  updateAttendanceLocationBodySchema,
  updateBranchAttendanceSettingsBodySchema,
  updateStatusBodySchema,
} from './attendance.validation.js';
import { cleanupSelfieTempFile, optionalSelfieUploadMiddleware } from './selfie.upload.js';

function auditMeta(req: Express.Request, res: Express.Response) {
  const r = req as unknown as { ip?: string; header(n: string): string | undefined };
  const s = res as unknown as { locals: { requestId?: string } };
  return {
    requestId: s.locals.requestId ?? 'unknown',
    ipAddress: extractClientIp(r.ip),
    userAgent: extractUserAgent(r.header('user-agent')),
  };
}

// ==============================================================================
// Attendance Settings & Locations
// ==============================================================================

export const attendanceSettingsRouter = Router();
attendanceSettingsRouter.use(authenticate, requireOnboardedUser);

attendanceSettingsRouter.get(
  '/branches/:branchId',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_SETTINGS', 'READ'),
  validate({ params: attendanceBranchParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceSettingsService.getBranchSettingsForHr(
        req.auth!,
        String(req.params.branchId),
      );
      sendSuccess(res, 200, 'Branch attendance settings retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceSettingsRouter.put(
  '/branches/:branchId',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_SETTINGS', 'WRITE'),
  validate({ params: attendanceBranchParamsSchema, body: updateBranchAttendanceSettingsBodySchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceSettingsService.upsertBranchSettings(
        req.auth!,
        String(req.params.branchId),
        res.locals.validated!.body as Parameters<typeof attendanceSettingsService.upsertBranchSettings>[2],
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Branch attendance settings updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

export const attendanceLocationsRouter = Router();
attendanceLocationsRouter.use(authenticate, requireOnboardedUser);

attendanceLocationsRouter.post(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_SETTINGS', 'WRITE'),
  validate({ body: createAttendanceLocationBodySchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceSettingsService.createLocation(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof attendanceSettingsService.createLocation>[1],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Attendance location created successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceLocationsRouter.get(
  '/',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_SETTINGS', 'READ'),
  validate({ query: listLocationsQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceSettingsService.listLocations>[1];
      const data = await attendanceSettingsService.listLocations(req.auth!, q);
      sendSuccess(res, 200, 'Attendance locations retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceLocationsRouter.patch(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_SETTINGS', 'WRITE'),
  validate({ params: locationIdParamsSchema, body: updateAttendanceLocationBodySchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceSettingsService.updateLocation(
        req.auth!,
        String(req.params.id),
        res.locals.validated!.body as Parameters<typeof attendanceSettingsService.updateLocation>[2],
      );
      sendSuccess(res, 200, 'Attendance location updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceLocationsRouter.patch(
  '/:id/status',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_SETTINGS', 'WRITE'),
  validate({ params: locationIdParamsSchema, body: updateStatusBodySchema }),
  async (req, res, next) => {
    try {
      const body = res.locals.validated!.body as { isActive: boolean };
      const data = await attendanceSettingsService.updateLocation(
        req.auth!,
        String(req.params.id),
        { isActive: body.isActive },
      );
      sendSuccess(res, 200, 'Attendance location status updated successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceLocationsRouter.delete(
  '/:id',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_SETTINGS', 'WRITE'),
  validate({ params: locationIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceSettingsService.deleteLocation(req.auth!, String(req.params.id));
      sendSuccess(res, 200, 'Attendance location deleted successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

// ==============================================================================
// Employee Self-Service Attendance (/api/v1/hrms/me/attendance/...)
// ==============================================================================

export const attendanceSelfRouter = Router();
attendanceSelfRouter.use(authenticate, requireOnboardedUser);

attendanceSelfRouter.post(
  '/attendance/check-in',
  optionalSelfieUploadMiddleware,
  validate({ body: checkInBodySchema }),
  async (req, res, next) => {
    try {
      const idempotencyKey = req.header('idempotency-key') ?? undefined;
      const result = await attendanceService.checkIn(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof attendanceService.checkIn>[1],
        req.file,
        idempotencyKey,
        auditMeta(req, res),
      );
      sendSuccess(res, result.statusCode, 'Checked in successfully', result.body);
    } catch (err) {
      next(err);
    } finally {
      await cleanupSelfieTempFile(req.file);
    }
  },
);

attendanceSelfRouter.post(
  '/attendance/check-out',
  optionalSelfieUploadMiddleware,
  validate({ body: checkOutBodySchema }),
  async (req, res, next) => {
    try {
      const idempotencyKey = req.header('idempotency-key') ?? undefined;
      const result = await attendanceService.checkOut(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof attendanceService.checkOut>[1],
        req.file,
        idempotencyKey,
        auditMeta(req, res),
      );
      sendSuccess(res, result.statusCode, 'Checked out successfully', result.body);
    } catch (err) {
      next(err);
    } finally {
      await cleanupSelfieTempFile(req.file);
    }
  },
);

attendanceSelfRouter.get('/attendance/today', async (req, res, next) => {
  try {
    const data = await attendanceService.getMyAttendanceToday(req.auth!);
    sendSuccess(res, 200, 'Today attendance retrieved successfully', data);
  } catch (err) {
    next(err);
  }
});

attendanceSelfRouter.get('/attendance/live', async (req, res, next) => {
  try {
    const data = await attendanceService.getMyLiveAttendance(req.auth!);
    sendSuccess(res, 200, 'Live attendance retrieved successfully', data);
  } catch (err) {
    next(err);
  }
});

attendanceSelfRouter.get(
  '/attendance/history',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as { page: number; limit: number; startDate?: string; endDate?: string };
      const data = await attendanceService.getMyAttendanceHistory(req.auth!, q);
      sendSuccess(res, 200, 'Attendance history retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceSelfRouter.get(
  '/attendance/calendar',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as { page: number; limit: number; startDate?: string; endDate?: string };
      const data = await attendanceService.getMyAttendanceHistory(req.auth!, { ...q, limit: 100 });
      sendSuccess(res, 200, 'Attendance calendar retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceSelfRouter.get(
  '/attendance/monthly-summary',
  validate({ query: monthlySummaryQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as { year: number; month: number };
      const data = await attendanceService.getMyMonthlySummary(req.auth!, q.year, q.month);
      sendSuccess(res, 200, 'Monthly attendance summary retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceSelfRouter.get(
  '/attendance/:attendanceId',
  validate({ params: attendanceIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceService.getMyAttendanceDetail(
        req.auth!,
        String(req.params.attendanceId),
      );
      sendSuccess(res, 200, 'Attendance detail retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

// ==============================================================================
// HR Attendance Management (/api/v1/hrms/attendance/...)
// ALL static routes registered BEFORE /:attendanceId!
// ==============================================================================

export const attendanceHrRouter = Router();
attendanceHrRouter.use(authenticate, requireOnboardedUser);

attendanceHrRouter.get(
  '/dashboard',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.getDashboard>[1];
      const data = await attendanceService.getDashboard(req.auth!, q);
      sendSuccess(res, 200, 'Attendance dashboard retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/live-employees',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.listAttendance>[1];
      const data = await attendanceService.listAttendance(req.auth!, { ...q, extraFilter: 'LIVE' });
      sendSuccess(res, 200, 'Live employees retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/absent-employees',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.listAttendance>[1];
      const data = await attendanceService.listAttendance(req.auth!, { ...q, extraFilter: 'ABSENT' });
      sendSuccess(res, 200, 'Absent employees retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/late-employees',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.listAttendance>[1];
      const data = await attendanceService.listAttendance(req.auth!, { ...q, extraFilter: 'LATE' });
      sendSuccess(res, 200, 'Late employees retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/early-exits',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.listAttendance>[1];
      const data = await attendanceService.listAttendance(req.auth!, { ...q, extraFilter: 'EARLY_EXIT' });
      sendSuccess(res, 200, 'Early exits retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/missed-punches',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.listAttendance>[1];
      const data = await attendanceService.listAttendance(req.auth!, { ...q, extraFilter: 'MISSED_PUNCH' });
      sendSuccess(res, 200, 'Missed punches retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/calendar',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.listAttendance>[1];
      const data = await attendanceService.listAttendance(req.auth!, { ...q, limit: 100 });
      sendSuccess(res, 200, 'Attendance calendar retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/export',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_EXPORT', 'READ'),
  validate({ query: attendanceExportQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.exportAttendance>[1];
      const out = await attendanceService.exportAttendance(req.auth!, q, auditMeta(req, res));
      res.setHeader('Content-Type', out.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
      res.status(200).send(out.buffer);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/evidence/:evidenceId/selfie',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_EVIDENCE', 'READ'),
  validate({ params: evidenceIdParamsSchema }),
  async (req, res, next) => {
    try {
      const result = await attendanceService.getSelfieEvidenceBuffer(
        req.auth!,
        String(req.params.evidenceId),
        auditMeta(req, res),
      );
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Cache-Control', 'no-store, private');
      res.status(200).send(result.buffer);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/employees/:employeeId',
  validate({ params: employeeIdParamsSchema, query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.listAttendance>[1];
      const data = await attendanceService.listAttendance(req.auth!, {
        ...q,
        employeeId: String(req.params.employeeId),
      });
      sendSuccess(res, 200, 'Employee attendance retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.post(
  '/manual',
  hrmsAccessService.requireHrmsAccess('HR_MANUAL_ATTENDANCE', 'WRITE'),
  validate({ body: manualAttendanceBodySchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceService.createManualAttendance(
        req.auth!,
        res.locals.validated!.body as Parameters<typeof attendanceService.createManualAttendance>[1],
        auditMeta(req, res),
      );
      sendSuccess(res, 201, 'Manual attendance recorded successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.post(
  '/:attendanceId/close-incomplete',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_MANAGEMENT', 'WRITE'),
  validate({ params: attendanceIdParamsSchema, body: closeIncompleteAttendanceBodySchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceService.closeIncompleteAttendance(
        req.auth!,
        String(req.params.attendanceId),
        res.locals.validated!.body as Parameters<typeof attendanceService.closeIncompleteAttendance>[2],
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Incomplete attendance closed successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/:attendanceId/punches',
  validate({ params: attendanceIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceService.getAttendancePunches(
        req.auth!,
        String(req.params.attendanceId),
      );
      sendSuccess(res, 200, 'Attendance punches retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/:attendanceId/evidence',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_EVIDENCE', 'READ'),
  validate({ params: attendanceIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceService.getAttendanceEvidence(
        req.auth!,
        String(req.params.attendanceId),
        auditMeta(req, res),
      );
      sendSuccess(res, 200, 'Attendance evidence retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/:attendanceId',
  validate({ params: attendanceIdParamsSchema }),
  async (req, res, next) => {
    try {
      const data = await attendanceService.getAttendanceDetailForHr(
        req.auth!,
        String(req.params.attendanceId),
      );
      sendSuccess(res, 200, 'Attendance record retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

attendanceHrRouter.get(
  '/',
  validate({ query: attendanceListQuerySchema }),
  async (req, res, next) => {
    try {
      const q = res.locals.validated!.query as Parameters<typeof attendanceService.listAttendance>[1];
      const data = await attendanceService.listAttendance(req.auth!, q);
      sendSuccess(res, 200, 'Attendance list retrieved successfully', data);
    } catch (err) {
      next(err);
    }
  },
);
