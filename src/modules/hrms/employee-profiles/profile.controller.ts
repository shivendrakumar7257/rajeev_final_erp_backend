import type { NextFunction, Request, Response } from 'express';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { sendSuccess } from '../../../utils/response.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { employeeProfileService } from './profile.service.js';

function getMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? null,
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export async function getEmployeeProfileController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await employeeProfileService.getConsolidatedProfile(req.auth!, employeeId, 'HR');
    sendSuccess(res, 200, 'Employee profile fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateEmployeeProfileController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const body = res.locals.validated!.body as Record<string, unknown>;
    const result = await employeeProfileService.updateProfile(
      req.auth!,
      employeeId,
      body,
      'HR',
      getMeta(req, res),
    );
    sendSuccess(res, 200, 'Employee profile updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getEmployeeProfileCompletionController(req: Request, res: Response, next: NextFunction) {
  try {
    const { employeeId } = res.locals.validated!.params as { employeeId: string };
    const result = await employeeProfileService.getProfileCompletion(req.auth!, employeeId, 'HR');
    sendSuccess(res, 200, 'Profile completion fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getMyProfileController(req: Request, res: Response, next: NextFunction) {
  try {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(req.auth!);
    const result = await employeeProfileService.getConsolidatedProfile(req.auth!, own.id, 'SELF');
    sendSuccess(res, 200, 'Employee profile fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function updateMyProfileController(req: Request, res: Response, next: NextFunction) {
  try {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(req.auth!);
    const body = res.locals.validated!.body as Record<string, unknown>;
    const result = await employeeProfileService.updateProfile(
      req.auth!,
      own.id,
      body,
      'SELF',
      getMeta(req, res),
    );
    sendSuccess(res, 200, 'Profile updated successfully', result);
  } catch (err) {
    next(err);
  }
}

export async function getMyProfileCompletionController(req: Request, res: Response, next: NextFunction) {
  try {
    const own = await hrmsAccessService.requireOwnEmployeeProfile(req.auth!);
    const result = await employeeProfileService.getProfileCompletion(req.auth!, own.id, 'SELF');
    sendSuccess(res, 200, 'Profile completion fetched successfully', result);
  } catch (err) {
    next(err);
  }
}

// Generic helper factory for subresources
function makeSubresourceHandlers(mode: 'HR' | 'SELF') {
  const resolveEmpId = async (req: Request) => {
    if (mode === 'SELF') {
      return (await hrmsAccessService.requireOwnEmployeeProfile(req.auth!)).id;
    }
    return (resEmployeeId(req));
  };

  return {
    listEmergencyContacts: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.listEmergencyContacts(req.auth!, empId, mode);
        sendSuccess(res, 200, 'Emergency contacts fetched successfully', result);
      } catch (err) { next(err); }
    },
    createEmergencyContact: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.createEmergencyContact(req.auth!, empId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 201, 'Emergency contact created successfully', result);
      } catch (err) { next(err); }
    },
    updateEmergencyContact: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        const result = await employeeProfileService.updateEmergencyContact(req.auth!, empId, params.itemId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Emergency contact updated successfully', result);
      } catch (err) { next(err); }
    },
    deleteEmergencyContact: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        await employeeProfileService.deleteEmergencyContact(req.auth!, empId, params.itemId, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Emergency contact deleted successfully', { deleted: true });
      } catch (err) { next(err); }
    },

    listDependents: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.listDependents(req.auth!, empId, mode);
        sendSuccess(res, 200, 'Dependents fetched successfully', result);
      } catch (err) { next(err); }
    },
    createDependent: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.createDependent(req.auth!, empId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 201, 'Dependent created successfully', result);
      } catch (err) { next(err); }
    },
    updateDependent: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        const result = await employeeProfileService.updateDependent(req.auth!, empId, params.itemId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Dependent updated successfully', result);
      } catch (err) { next(err); }
    },
    deleteDependent: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        await employeeProfileService.deleteDependent(req.auth!, empId, params.itemId, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Dependent deleted successfully', { deleted: true });
      } catch (err) { next(err); }
    },

    listQualifications: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.listQualifications(req.auth!, empId, mode);
        sendSuccess(res, 200, 'Qualifications fetched successfully', result);
      } catch (err) { next(err); }
    },
    createQualification: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.createQualification(req.auth!, empId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 201, 'Qualification created successfully', result);
      } catch (err) { next(err); }
    },
    updateQualification: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        const result = await employeeProfileService.updateQualification(req.auth!, empId, params.itemId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Qualification updated successfully', result);
      } catch (err) { next(err); }
    },
    deleteQualification: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        await employeeProfileService.deleteQualification(req.auth!, empId, params.itemId, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Qualification deleted successfully', { deleted: true });
      } catch (err) { next(err); }
    },

    listWorkExperiences: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.listWorkExperiences(req.auth!, empId, mode);
        sendSuccess(res, 200, 'Work experiences fetched successfully', result);
      } catch (err) { next(err); }
    },
    createWorkExperience: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.createWorkExperience(req.auth!, empId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 201, 'Work experience created successfully', result);
      } catch (err) { next(err); }
    },
    updateWorkExperience: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        const result = await employeeProfileService.updateWorkExperience(req.auth!, empId, params.itemId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Work experience updated successfully', result);
      } catch (err) { next(err); }
    },
    deleteWorkExperience: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        await employeeProfileService.deleteWorkExperience(req.auth!, empId, params.itemId, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Work experience deleted successfully', { deleted: true });
      } catch (err) { next(err); }
    },

    listProfessionalRegistrations: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.listProfessionalRegistrations(req.auth!, empId, mode);
        sendSuccess(res, 200, 'Professional registrations fetched successfully', result);
      } catch (err) { next(err); }
    },
    createProfessionalRegistration: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const empId = mode === 'SELF' ? await resolveEmpId(req) : (res.locals.validated!.params as { employeeId: string }).employeeId;
        const result = await employeeProfileService.createProfessionalRegistration(req.auth!, empId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 201, 'Professional registration created successfully', result);
      } catch (err) { next(err); }
    },
    updateProfessionalRegistration: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        const result = await employeeProfileService.updateProfessionalRegistration(req.auth!, empId, params.itemId, res.locals.validated!.body as never, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Professional registration updated successfully', result);
      } catch (err) { next(err); }
    },
    deleteProfessionalRegistration: async (req: Request, res: Response, next: NextFunction) => {
      try {
        const params = res.locals.validated!.params as { employeeId?: string; itemId: string };
        const empId = mode === 'SELF' ? await resolveEmpId(req) : params.employeeId!;
        await employeeProfileService.deleteProfessionalRegistration(req.auth!, empId, params.itemId, mode, getMeta(req, res));
        sendSuccess(res, 200, 'Professional registration deleted successfully', { deleted: true });
      } catch (err) { next(err); }
    },
  };
}

function resEmployeeId(req: Request): string {
  return req.params.employeeId as string;
}

export const hrSubresourceHandlers = makeSubresourceHandlers('HR');
export const selfSubresourceHandlers = makeSubresourceHandlers('SELF');

export async function verifyProfessionalRegistrationController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const params = res.locals.validated!.params as { employeeId: string; itemId: string };
    const body = res.locals.validated!.body as { status: 'VERIFIED' | 'REJECTED' };
    const result = await employeeProfileService.verifyProfessionalRegistration(
      req.auth!,
      params.employeeId,
      params.itemId,
      body.status,
      getMeta(req, res),
    );
    sendSuccess(res, 200, 'Professional registration verification status updated', result);
  } catch (err) {
    next(err);
  }
}
