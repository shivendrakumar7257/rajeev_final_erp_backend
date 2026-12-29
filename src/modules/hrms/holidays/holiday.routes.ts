import { Router } from 'express';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { getAuditMeta, requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { holidayService } from './holiday.service.js';
import {
  cancelHolidayBodySchema,
  confirmHolidayImportBodySchema,
  createHolidayBodySchema,
  createHolidayCalendarBodySchema,
  createHolidayDutyBodySchema,
  holidayIdParamsSchema,
  updateHolidayBodySchema,
} from './holiday.validation.js';

export const holidayCalendarRouter = Router();
holidayCalendarRouter.use(authenticate, requireOnboardedUser);

holidayCalendarRouter.post('/', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'WRITE'), validate({ body: createHolidayCalendarBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Holiday calendar created', await holidayService.createCalendar(req.auth!, res.locals.validated!.body as Parameters<typeof holidayService.createCalendar>[1], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayCalendarRouter.get('/', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    sendSuccess(res, 200, 'Holiday calendars fetched', await holidayService.listCalendars(req.auth!, year));
  } catch (err) {
    next(err);
  }
});

holidayCalendarRouter.get('/:id', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Holiday calendar fetched', await holidayService.getCalendarById(req.auth!, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

export const holidayHrRouter = Router();
holidayHrRouter.use(authenticate, requireOnboardedUser);

// Static routes BEFORE /:id
holidayHrRouter.get('/dashboard', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Holiday dashboard fetched', await holidayService.getDashboard(req.auth!));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.get('/calendar', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    sendSuccess(res, 200, 'Holiday calendar fetched', await holidayService.listHolidays(req.auth!, { year, branchId, status: 'PUBLISHED' }));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.get('/import/template', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), async (_req, res, next) => {
  try {
    const buffer = await holidayService.buildImportTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="holiday-import-template.xlsx"');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.post('/import/preview', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'WRITE'), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { calendarId?: unknown; fileName?: unknown; rows?: unknown };
    const calendarId = typeof body.calendarId === 'string' ? body.calendarId : '';
    const fileName = typeof body.fileName === 'string' ? body.fileName : 'upload.csv';
    const rows = Array.isArray(body.rows) ? (body.rows as Array<Record<string, unknown>>) : [];
    sendSuccess(res, 200, 'Holiday import preview generated', await holidayService.previewImport(req.auth!, calendarId, fileName, rows));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.post('/import/confirm', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'WRITE'), validate({ body: confirmHolidayImportBodySchema }), async (req, res, next) => {
  try {
    const body = res.locals.validated!.body as { batchId: string };
    sendSuccess(res, 200, 'Holiday import confirmed as drafts', await holidayService.confirmImport(req.auth!, body.batchId, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.get('/export', hrmsAccessService.requireHrmsAccess('HR_PHASE10_REPORT_EXPORT', 'READ'), async (req, res, next) => {
  try {
    const rawFormat = typeof req.query.format === 'string' ? req.query.format : 'csv';
    const format = rawFormat.toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
    const exp = await holidayService.exportHolidays(req.auth!, format, getAuditMeta(req, res));
    res.setHeader('Content-Type', exp.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exp.fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(exp.buffer);
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.post('/', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'WRITE'), validate({ body: createHolidayBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Holiday created', await holidayService.createHoliday(req.auth!, res.locals.validated!.body as Parameters<typeof holidayService.createHoliday>[1], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.get('/', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), async (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    sendSuccess(res, 200, 'Holidays fetched', await holidayService.listHolidays(req.auth!, { year, branchId, status }));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.get('/:id', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Holiday fetched', await holidayService.getHolidayById(req.auth!, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.patch('/:id', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'WRITE'), validate({ params: holidayIdParamsSchema, body: updateHolidayBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Holiday updated', await holidayService.updateHoliday(req.auth!, String(req.params.id), res.locals.validated!.body as Parameters<typeof holidayService.updateHoliday>[2], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.post('/:id/publish', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_APPROVAL', 'WRITE'), validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Holiday published', await holidayService.publishHoliday(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.post('/:id/cancel', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_APPROVAL', 'WRITE'), validate({ params: holidayIdParamsSchema, body: cancelHolidayBodySchema }), async (req, res, next) => {
  try {
    const body = res.locals.validated!.body as { reason: string };
    sendSuccess(res, 200, 'Holiday cancelled', await holidayService.cancelHoliday(req.auth!, String(req.params.id), body.reason, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.delete('/:id', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'WRITE'), validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Holiday deleted', await holidayService.softDeleteHoliday(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.post('/:id/restore', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'WRITE'), validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Holiday restored', await holidayService.restoreHoliday(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.get('/:id/affected-rosters', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Affected rosters fetched', await holidayService.getAffectedRosters(req.auth!, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.post('/:id/duty-assignments', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'WRITE'), validate({ params: holidayIdParamsSchema, body: createHolidayDutyBodySchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Holiday duty assigned', await holidayService.assignHolidayDuty(req.auth!, String(req.params.id), res.locals.validated!.body as Parameters<typeof holidayService.assignHolidayDuty>[2], getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidayHrRouter.get('/:id/duty-assignments', hrmsAccessService.requireHrmsAccess('HR_HOLIDAY_MANAGEMENT', 'READ'), validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    const h = await holidayService.getHolidayById(req.auth!, String(req.params.id));
    sendSuccess(res, 200, 'Holiday duty assignments fetched', h.dutyAssignments);
  } catch (err) {
    next(err);
  }
});

export const holidaySelfRouter = Router();
holidaySelfRouter.use(authenticate, requireOnboardedUser);

holidaySelfRouter.get('/holidays', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My holidays fetched', await holidayService.listSelfHolidays(req.auth!, false));
  } catch (err) {
    next(err);
  }
});

holidaySelfRouter.get('/holidays/upcoming', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Upcoming holidays fetched', await holidayService.listSelfHolidays(req.auth!, true));
  } catch (err) {
    next(err);
  }
});

holidaySelfRouter.get('/holidays/optional', async (req, res, next) => {
  try {
    const items = await holidayService.listSelfHolidays(req.auth!, false);
    const emp = await requireAuthenticatedEmployee(req.auth!.organizationId, req.auth!.userId);
    const selections = await prisma.optionalHolidaySelection.findMany({
      where: { employeeProfileId: emp.id, status: { in: ['PENDING_APPROVAL', 'SELECTED'] } },
    });
    const selectedIds = new Set(selections.map((s) => s.holidayId));
    sendSuccess(
      res,
      200,
      'Optional holidays fetched',
      items.filter((h) => h.isOptional).map((h) => ({ ...h, isSelected: selectedIds.has(h.id) })),
    );
  } catch (err) {
    next(err);
  }
});

holidaySelfRouter.post('/holidays/optional/:id/select', validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Optional holiday selected', await holidayService.selectOptionalHolidaySelf(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

holidaySelfRouter.post('/holidays/optional/:id/cancel', validate({ params: holidayIdParamsSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Optional holiday selection cancelled', await holidayService.cancelOptionalHolidaySelf(req.auth!, String(req.params.id), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});
