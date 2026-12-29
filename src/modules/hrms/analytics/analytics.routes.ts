import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { setPrivateFileHeaders } from '../phase13/phase13.helpers.js';
import { analyticsService } from './analytics.service.js';

export const dashboardRouter = Router();
dashboardRouter.use(authenticate, requireOnboardedUser);

dashboardRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'HR dashboard retrieved', await analyticsService.getOverviewDashboard(req.auth!));
  } catch (err) { next(err); }
});
dashboardRouter.get('/overview', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'HR dashboard overview retrieved', await analyticsService.getOverviewDashboard(req.auth!));
  } catch (err) { next(err); }
});
dashboardRouter.get('/headcount', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Headcount analytics retrieved', await analyticsService.getHeadcountAnalytics(req.auth!));
  } catch (err) { next(err); }
});
dashboardRouter.get('/attrition', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Attrition analytics retrieved', await analyticsService.getAttritionAnalytics(req.auth!));
  } catch (err) { next(err); }
});

for (const sec of [
  'attendance',
  'leaves',
  'payroll',
  'recruitment',
  'performance',
  'assets',
  'compliance',
  'upcoming-events',
  'pending-approvals',
  'employee-growth',
] as const) {
  dashboardRouter.get(`/${sec}`, async (req, res, next) => {
    try {
      sendSuccess(res, 200, `${sec} metrics retrieved`, await analyticsService.getSectionMetrics(req.auth!, sec));
    } catch (err) { next(err); }
  });
}

export const reportsRouter = Router();
reportsRouter.use(authenticate, requireOnboardedUser);

reportsRouter.get('/catalog', (_req, res) => {
  sendSuccess(res, 200, 'Report catalog retrieved', analyticsService.getReportCatalog());
});

reportsRouter.get('/:reportCode/export', async (req, res, next) => {
  try {
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    const file = await analyticsService.exportReport(req.auth!, req.params.reportCode, format);
    setPrivateFileHeaders(res, file.mimeType, file.filename, file.buffer);
  } catch (err) { next(err); }
});

reportsRouter.get('/:reportCode', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Report generated', await analyticsService.runReport(req.auth!, req.params.reportCode));
  } catch (err) { next(err); }
});
