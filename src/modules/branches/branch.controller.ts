import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { sendSuccess } from '../../utils/response.js';
import { branchService } from './branch.service.js';
import type {
  BranchAuthorizationContext,
  BranchListQuery,
  CreateBranchInput,
  RequestAuditMeta,
  UpdateBranchInput,
} from './branch.types.js';
import { cleanupTempFiles, extractUploadedBranchFiles } from './branch.upload.js';

function getAuthContext(req: Request): BranchAuthorizationContext {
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
  const uploaded = extractUploadedBranchFiles(req);
  return [
    ...(uploaded.branchImage ? [uploaded.branchImage] : []),
    ...uploaded.certifications,
  ];
}

export async function createBranchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const tempFiles = getAllTempFiles(req);
  try {
    const auth = getAuthContext(req);
    const body = res.locals.validated?.body as CreateBranchInput;
    const uploaded = extractUploadedBranchFiles(req);

    const data = await branchService.createBranch(
      auth,
      body,
      uploaded.branchImage,
      uploaded.certifications,
      getAuditMeta(req, res),
    );

    sendSuccess(res, 201, 'Branch created successfully', data);
  } catch (err) {
    next(err);
  } finally {
    await cleanupTempFiles(tempFiles);
  }
}

export async function listBranchesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const query = res.locals.validated?.query as BranchListQuery;

    const data = await branchService.listBranches(auth, query);

    sendSuccess(res, 200, 'Branches fetched successfully', data);
  } catch (err) {
    next(err);
  }
}

export async function getBranchByIdController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };

    const data = await branchService.getBranchById(auth, id);

    sendSuccess(res, 200, 'Branch fetched successfully', data);
  } catch (err) {
    next(err);
  }
}

export async function updateBranchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const tempFiles = getAllTempFiles(req);
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };
    const body = (res.locals.validated?.body ?? {}) as UpdateBranchInput;
    const uploaded = extractUploadedBranchFiles(req);

    const data = await branchService.updateBranch(
      auth,
      id,
      body,
      uploaded.branchImage,
      uploaded.certifications,
      getAuditMeta(req, res),
    );

    sendSuccess(res, 200, 'Branch updated successfully', data);
  } catch (err) {
    next(err);
  } finally {
    await cleanupTempFiles(tempFiles);
  }
}

export async function updateBranchStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };
    const { isActive } = res.locals.validated?.body as { isActive: boolean };

    const data = await branchService.updateBranchStatus(
      auth,
      id,
      isActive,
      getAuditMeta(req, res),
    );

    const message = isActive
      ? 'Branch activated successfully'
      : 'Branch deactivated successfully';
    sendSuccess(res, 200, message, data);
  } catch (err) {
    next(err);
  }
}

export async function deleteBranchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };

    const data = await branchService.deleteBranch(auth, id, getAuditMeta(req, res));

    sendSuccess(res, 200, 'Branch deleted successfully', data);
  } catch (err) {
    next(err);
  }
}

export async function restoreBranchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };

    const data = await branchService.restoreBranch(auth, id, getAuditMeta(req, res));

    sendSuccess(res, 200, 'Branch restored successfully', data);
  } catch (err) {
    next(err);
  }
}

export async function removeCertificationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id, certificationId } = res.locals.validated?.params as {
      id: string;
      certificationId: string;
    };

    const data = await branchService.removeCertification(
      auth,
      id,
      certificationId,
      getAuditMeta(req, res),
    );

    sendSuccess(res, 200, 'Certification removed successfully', data);
  } catch (err) {
    next(err);
  }
}

export async function getBranchImageController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id } = res.locals.validated?.params as { id: string };

    const result = await branchService.getBranchImage(auth, id);

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (result.mode === 'redirect') {
      res.redirect(302, result.url);
      return;
    }

    res.setHeader('Content-Type', result.contentType);
    if (result.contentLength !== undefined) {
      res.setHeader('Content-Length', String(result.contentLength));
    }

    result.stream.on('error', (err) => {
      if (!res.headersSent) {
        next(err);
      } else {
        res.destroy(err);
      }
    });
    result.stream.pipe(res);
  } catch (err) {
    next(err);
  }
}

export async function downloadCertificationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = getAuthContext(req);
    const { id, certificationId } = res.locals.validated?.params as {
      id: string;
      certificationId: string;
    };

    const result = await branchService.getCertificationFile(auth, id, certificationId);

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (result.mode === 'redirect') {
      res.redirect(302, result.url);
      return;
    }

    res.setHeader('Content-Type', result.contentType);
    if (result.contentDisposition) {
      res.setHeader('Content-Disposition', result.contentDisposition);
    }
    if (result.contentLength !== undefined) {
      res.setHeader('Content-Length', String(result.contentLength));
    }

    result.stream.on('error', (err) => {
      if (!res.headersSent) {
        next(err);
      } else {
        res.destroy(err);
      }
    });
    result.stream.pipe(res);
  } catch (err) {
    next(err);
  }
}
