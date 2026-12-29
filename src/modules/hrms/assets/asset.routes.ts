import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { ISO_DATE_REGEX, UUID_REGEX } from '../hrms.constants.js';
import { getAuditMeta } from '../phase10/phase10.helpers.js';
import { setPrivateFileHeaders, validatedBody } from '../phase13/phase13.helpers.js';
import { assetService } from './asset.service.js';

const uuid = z.string().regex(UUID_REGEX, 'Must be a valid UUID');
const isoDate = z.string().regex(ISO_DATE_REGEX, 'Must be YYYY-MM-DD');
const idParam = z.object({ id: uuid });
const condEnum = z.enum(['NEW', 'GOOD', 'FAIR', 'POOR', 'DAMAGED']);

const createCatSchema = z.object({
  categoryCode: z.string().trim().min(2).max(40),
  categoryName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  isTrackable: z.boolean().optional(),
});

const createAssetSchema = z.object({
  name: z.string().trim().min(2).max(160),
  categoryId: uuid,
  branchId: uuid,
  brand: z.string().trim().max(100).optional(),
  model: z.string().trim().max(100).optional(),
  serialNumber: z.string().trim().max(120).optional(),
  purchaseDate: isoDate.optional(),
  purchaseValue: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  warrantyExpiry: isoDate.optional(),
  condition: condEnum.optional(),
  currentLocation: z.string().trim().max(200).optional(),
  remarks: z.string().trim().max(1000).optional(),
  warehouseRefCode: z.string().trim().max(80).optional(),
});

const updateAssetSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  brand: z.string().trim().max(100).optional(),
  model: z.string().trim().max(100).optional(),
  serialNumber: z.string().trim().max(120).optional(),
  currentLocation: z.string().trim().max(200).optional(),
  warrantyExpiry: isoDate.optional(),
  condition: condEnum.optional(),
  remarks: z.string().trim().max(1000).optional(),
});

const assignSchema = z.object({
  employeeProfileId: uuid,
  assignedDate: isoDate.optional(),
  remarks: z.string().trim().max(1000).optional(),
});

const returnSchema = z.object({
  returnDate: isoDate.optional(),
  conditionAtReturn: condEnum,
  remarks: z.string().trim().max(1000).optional(),
});

const replaceSchema = z.object({
  newAssetId: uuid,
  conditionAtReturn: condEnum,
  remarks: z.string().trim().max(1000).optional(),
});

const maintSchema = z.object({
  maintenanceType: z.string().trim().min(2).max(100),
  description: z.string().trim().min(3).max(2000),
  vendorName: z.string().trim().max(160).optional(),
  costAmount: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  startDate: isoDate.optional(),
});

const damageSchema = z.object({
  description: z.string().trim().min(3).max(2000),
  estimatedCost: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  recoveryProposed: z.boolean().optional(),
});

export const assetCategoriesRouter = Router();
assetCategoriesRouter.use(authenticate, requireOnboardedUser);
assetCategoriesRouter.post('/', validate({ body: createCatSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Asset category created', await assetService.createCategory(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});
assetCategoriesRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Asset categories retrieved', await assetService.listCategories(req.auth!));
  } catch (err) {
    next(err);
  }
});

export const assetsRouter = Router();
assetsRouter.use(authenticate, requireOnboardedUser);

assetsRouter.get('/expiring-warranties', async (req, res, next) => {
  try {
    const days = Number(req.query.days ?? 30);
    sendSuccess(res, 200, 'Expiring warranties retrieved', await assetService.getExpiringWarranties(req.auth!, Number.isFinite(days) ? days : 30));
  } catch (err) {
    next(err);
  }
});

assetsRouter.get('/export', async (req, res, next) => {
  try {
    const buf = await assetService.exportAssetsXlsx(req.auth!);
    setPrivateFileHeaders(res, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'asset-register.xlsx', buf);
  } catch (err) {
    next(err);
  }
});

assetsRouter.post('/', validate({ body: createAssetSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Asset created', await assetService.createAsset(req.auth!, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

assetsRouter.get('/', async (req, res, next) => {
  try {
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const data = await assetService.listAssets(req.auth!, {
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      page: Number.isFinite(page) && page >= 1 ? page : 1,
      limit: Number.isFinite(limit) && limit >= 1 && limit <= 100 ? limit : 20,
    });
    sendSuccess(res, 200, 'Assets retrieved', data);
  } catch (err) {
    next(err);
  }
});

assetsRouter.get('/:id', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Asset retrieved', await assetService.getAssetById(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

assetsRouter.patch('/:id', validate({ params: idParam, body: updateAssetSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Asset updated', await assetService.updateAsset(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

assetsRouter.post('/:id/assign', validate({ params: idParam, body: assignSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Asset assigned', await assetService.assignAsset(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

assetsRouter.post('/:id/return', validate({ params: idParam, body: returnSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Asset returned', await assetService.returnAsset(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

assetsRouter.post('/:id/replace', validate({ params: idParam, body: replaceSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Asset replaced', await assetService.replaceAsset(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

assetsRouter.post('/:id/maintenance', validate({ params: idParam, body: maintSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Maintenance recorded', await assetService.recordMaintenance(req.auth!, req.params.id as string, validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

assetsRouter.post('/:id/report-damage', validate({ params: idParam, body: damageSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Damage reported', await assetService.reportDamageOrLoss(req.auth!, req.params.id as string, 'DAMAGE', validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

assetsRouter.post('/:id/report-loss', validate({ params: idParam, body: damageSchema }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Loss reported', await assetService.reportDamageOrLoss(req.auth!, req.params.id as string, 'LOSS', validatedBody(res), getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});

assetsRouter.get('/:id/history', validate({ params: idParam }), async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'Asset history retrieved', await assetService.getAssetHistory(req.auth!, req.params.id as string));
  } catch (err) {
    next(err);
  }
});

// Self-service (/me/assets)
export const assetsSelfRouter = Router();
assetsSelfRouter.use(authenticate, requireOnboardedUser);
assetsSelfRouter.get('/assets', async (req, res, next) => {
  try {
    sendSuccess(res, 200, 'My assets retrieved', await assetService.getMyAssets(req.auth!));
  } catch (err) {
    next(err);
  }
});
assetsSelfRouter.post('/assets/:id/acknowledge', validate({ params: idParam }), async (req, res, next) => {
  try {
    const bodyObj = (req.body ?? {}) as Record<string, unknown>;
    const remarks = typeof bodyObj.remarks === 'string' ? bodyObj.remarks : undefined;
    sendSuccess(res, 200, 'Asset acknowledged', await assetService.acknowledgeMyAsset(req.auth!, req.params.id as string, remarks, getAuditMeta(req, res)));
  } catch (err) {
    next(err);
  }
});
assetsSelfRouter.post('/assets/:id/report-issue', validate({ params: idParam, body: z.object({ description: z.string().trim().min(3).max(2000) }) }), async (req, res, next) => {
  try {
    sendSuccess(res, 201, 'Issue reported', await assetService.reportMyAssetIssue(req.auth!, req.params.id as string, validatedBody<{ description: string }>(res).description));
  } catch (err) {
    next(err);
  }
});
