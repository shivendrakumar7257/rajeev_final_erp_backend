import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { payrollReadinessService } from './payroll-readiness.service.js';

export const payrollSummaryRouter = Router();
payrollSummaryRouter.use(authenticate, requireOnboardedUser);

payrollSummaryRouter.get(
  '/payroll-summary',
  hrmsAccessService.requireHrmsAccess('HR_ATTENDANCE_REGULARIZATION', 'READ'),
  async (req, res, next) => {
    try {
      const data = await payrollReadinessService.getPayrollSummary(req.auth!, {
        employeeProfileId: typeof req.query.employeeProfileId === 'string' ? req.query.employeeProfileId : undefined,
        branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
        departmentId: typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
        year: req.query.year ? Number(req.query.year) : undefined,
        month: req.query.month ? Number(req.query.month) : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      });
      sendSuccess(res, 200, 'Payroll-ready attendance summary fetched successfully', data);
    } catch (err) {
      next(err);
    }
  },
);

export const timeOffSelfSummaryRouter = Router();
timeOffSelfSummaryRouter.use(authenticate, requireOnboardedUser);

timeOffSelfSummaryRouter.get('/time-off-summary', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Time-off summary fetched', await payrollReadinessService.getMyTimeOffSummary(req.auth!));
  } catch (err) {
    next(err);
  }
});
