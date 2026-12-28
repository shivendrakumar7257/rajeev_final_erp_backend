import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import { adminService } from './admin.service.js';
import type {
  AdminAuthorizationContext,
  AdminListQuery,
  CreateAdminInput,
  RequestAuditMeta,
  UpdateAdminInput,
} from './admin.types.js';
import { cleanupAdminTempFiles, extractUploadedAdminFiles } from './admin.upload.js';

function getAuthContext(req: Request): AdminAuthorizationContext {
  if (!req.auth) {
    throw ApiError.unauthorized('Authentication required', 'UNAUTHORIZED');
  }
  return {
    userId: req.auth.userId,
    organizationId: req.auth.organizationId,
    isSuperAdmin: req.auth.isSuperAdmin,
  };
}

function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

function getAllTempFiles(req: Request): Express.Multer.File[] {
  const uploaded = extractUploadedAdminFiles(req);
  return [
    ...(uploaded.profilePhoto ? [uploaded.profilePhoto] : []),
    ...(uploaded.aadhaarDocument ? [uploaded.aadhaarDocument] : []),
  ];
}

export async function createAdminController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const tempFiles = getAllTempFiles(req);
  try {
    const auth = getAuthContext(req);
    const body = res.locals.validated?.body as CreateAdminInput;
    const uploaded = extractUploadedAdminFiles(req);

    const data = await adminService.createAdmin(
      auth,
      body,
      uploaded.profilePhoto,
      uploaded.aadhaarDocument,
      getAuditMeta(req, res),
    );

    sendSuccess(res, 201, 'Admin created successfully', data);
  } catch (err) {
    next(err);
  } finally {
    await cleanupAdminTempFiles(tempFiles);
  }
}

export async function listAdminsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const query = res.locals.validated?.query as AdminListQuery;

    const data = await adminService.listAdmins(auth, query);

    sendSuccess(res, 200, 'Admins fetched successfully', data);
  } catch (err) {
    next(err);
  }
}

export async function getAdminByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };

    const data = await adminService.getAdminById(auth, id);

    sendSuccess(res, 200, 'Admin fetched successfully', data);
  } catch (err) {
    next(err);
  }
}

export async function updateAdminController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const tempFiles = getAllTempFiles(req);
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };
    const body = (res.locals.validated?.body ?? {}) as UpdateAdminInput;
    const uploaded = extractUploadedAdminFiles(req);

    const data = await adminService.updateAdmin(
      auth,
      id,
      body,
      uploaded.profilePhoto,
      uploaded.aadhaarDocument,
      getAuditMeta(req, res),
    );

    sendSuccess(res, 200, 'Admin updated successfully', data);
  } catch (err) {
    next(err);
  } finally {
    await cleanupAdminTempFiles(tempFiles);
  }
}

export async function updateAdminStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };
    const { isActive } = res.locals.validated?.body as { isActive: boolean };

    const data = await adminService.updateAdminStatus(
      auth,
      id,
      isActive,
      getAuditMeta(req, res),
    );

    const message = isActive
      ? 'Admin activated successfully'
      : 'Admin deactivated successfully';
    sendSuccess(res, 200, message, data);
  } catch (err) {
    next(err);
  }
}

export async function resendAdminInvitationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };

    const data = await adminService.resendInvitation(auth, id, getAuditMeta(req, res));

    const message =
      data.emailDeliveryStatus === 'ACCEPTED'
        ? 'Admin invitation resent successfully'
        : 'Admin invitation regenerated, but email submission failed';

    sendSuccess(res, 200, message, data);
  } catch (err) {
    next(err);
  }
}

export async function getAdminPhotoController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };

    const result = await adminService.getAdminPhoto(auth, id, getAuditMeta(req, res));

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.contentLength));
    res.status(200).end(result.buffer);
  } catch (err) {
    next(err);
  }
}

export async function getAdminAadhaarDocumentController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };

    const result = await adminService.getAdminAadhaarDocument(auth, id, getAuditMeta(req, res));

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.contentLength));
    res.status(200).end(result.buffer);
  } catch (err) {
    next(err);
  }
}
