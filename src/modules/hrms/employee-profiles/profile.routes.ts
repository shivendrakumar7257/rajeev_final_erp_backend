import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  getEmployeeProfileCompletionController,
  getEmployeeProfileController,
  getMyProfileCompletionController,
  getMyProfileController,
  hrSubresourceHandlers,
  selfSubresourceHandlers,
  updateEmployeeProfileController,
  updateMyProfileController,
  verifyProfessionalRegistrationController,
} from './profile.controller.js';
import {
  createDependentBodySchema,
  createEmergencyContactBodySchema,
  createProfessionalRegistrationBodySchema,
  createQualificationBodySchema,
  createWorkExperienceBodySchema,
  hrUpdateProfileBodySchema,
  profileEmployeeIdParamsSchema,
  profileItemParamsSchema,
  selfItemParamsSchema,
  selfUpdateProfileBodySchema,
  updateDependentBodySchema,
  updateEmergencyContactBodySchema,
  updateProfessionalRegistrationBodySchema,
  updateQualificationBodySchema,
  updateWorkExperienceBodySchema,
  verifyProfessionalRegistrationBodySchema,
} from './profile.validation.js';

export const employeeProfileHrRouter = Router();
employeeProfileHrRouter.use(authenticate, requireOnboardedUser);

// Consolidated HR profile endpoints
employeeProfileHrRouter.get(
  '/:employeeId/profile/completion',
  validate({ params: profileEmployeeIdParamsSchema }),
  getEmployeeProfileCompletionController,
);
employeeProfileHrRouter.get(
  '/:employeeId/profile',
  validate({ params: profileEmployeeIdParamsSchema }),
  getEmployeeProfileController,
);
employeeProfileHrRouter.patch(
  '/:employeeId/profile',
  validate({ params: profileEmployeeIdParamsSchema, body: hrUpdateProfileBodySchema }),
  updateEmployeeProfileController,
);

// Emergency contacts
employeeProfileHrRouter.get('/:employeeId/emergency-contacts', validate({ params: profileEmployeeIdParamsSchema }), hrSubresourceHandlers.listEmergencyContacts);
employeeProfileHrRouter.post('/:employeeId/emergency-contacts', validate({ params: profileEmployeeIdParamsSchema, body: createEmergencyContactBodySchema }), hrSubresourceHandlers.createEmergencyContact);
employeeProfileHrRouter.patch('/:employeeId/emergency-contacts/:itemId', validate({ params: profileItemParamsSchema, body: updateEmergencyContactBodySchema }), hrSubresourceHandlers.updateEmergencyContact);
employeeProfileHrRouter.delete('/:employeeId/emergency-contacts/:itemId', validate({ params: profileItemParamsSchema }), hrSubresourceHandlers.deleteEmergencyContact);

// Dependents
employeeProfileHrRouter.get('/:employeeId/dependents', validate({ params: profileEmployeeIdParamsSchema }), hrSubresourceHandlers.listDependents);
employeeProfileHrRouter.post('/:employeeId/dependents', validate({ params: profileEmployeeIdParamsSchema, body: createDependentBodySchema }), hrSubresourceHandlers.createDependent);
employeeProfileHrRouter.patch('/:employeeId/dependents/:itemId', validate({ params: profileItemParamsSchema, body: updateDependentBodySchema }), hrSubresourceHandlers.updateDependent);
employeeProfileHrRouter.delete('/:employeeId/dependents/:itemId', validate({ params: profileItemParamsSchema }), hrSubresourceHandlers.deleteDependent);

// Qualifications
employeeProfileHrRouter.get('/:employeeId/qualifications', validate({ params: profileEmployeeIdParamsSchema }), hrSubresourceHandlers.listQualifications);
employeeProfileHrRouter.post('/:employeeId/qualifications', validate({ params: profileEmployeeIdParamsSchema, body: createQualificationBodySchema }), hrSubresourceHandlers.createQualification);
employeeProfileHrRouter.patch('/:employeeId/qualifications/:itemId', validate({ params: profileItemParamsSchema, body: updateQualificationBodySchema }), hrSubresourceHandlers.updateQualification);
employeeProfileHrRouter.delete('/:employeeId/qualifications/:itemId', validate({ params: profileItemParamsSchema }), hrSubresourceHandlers.deleteQualification);

// Work experience
employeeProfileHrRouter.get('/:employeeId/work-experiences', validate({ params: profileEmployeeIdParamsSchema }), hrSubresourceHandlers.listWorkExperiences);
employeeProfileHrRouter.post('/:employeeId/work-experiences', validate({ params: profileEmployeeIdParamsSchema, body: createWorkExperienceBodySchema }), hrSubresourceHandlers.createWorkExperience);
employeeProfileHrRouter.patch('/:employeeId/work-experiences/:itemId', validate({ params: profileItemParamsSchema, body: updateWorkExperienceBodySchema }), hrSubresourceHandlers.updateWorkExperience);
employeeProfileHrRouter.delete('/:employeeId/work-experiences/:itemId', validate({ params: profileItemParamsSchema }), hrSubresourceHandlers.deleteWorkExperience);

// Professional registrations
employeeProfileHrRouter.get('/:employeeId/professional-registrations', validate({ params: profileEmployeeIdParamsSchema }), hrSubresourceHandlers.listProfessionalRegistrations);
employeeProfileHrRouter.post('/:employeeId/professional-registrations', validate({ params: profileEmployeeIdParamsSchema, body: createProfessionalRegistrationBodySchema }), hrSubresourceHandlers.createProfessionalRegistration);
employeeProfileHrRouter.patch('/:employeeId/professional-registrations/:itemId', validate({ params: profileItemParamsSchema, body: updateProfessionalRegistrationBodySchema }), hrSubresourceHandlers.updateProfessionalRegistration);
employeeProfileHrRouter.post('/:employeeId/professional-registrations/:itemId/verify', validate({ params: profileItemParamsSchema, body: verifyProfessionalRegistrationBodySchema }), verifyProfessionalRegistrationController);
employeeProfileHrRouter.delete('/:employeeId/professional-registrations/:itemId', validate({ params: profileItemParamsSchema }), hrSubresourceHandlers.deleteProfessionalRegistration);

// Self-service router mounted under /api/v1/hrms/me
export const employeeProfileSelfRouter = Router();
employeeProfileSelfRouter.use(authenticate, requireOnboardedUser);

employeeProfileSelfRouter.get('/profile/completion', getMyProfileCompletionController);
employeeProfileSelfRouter.get('/profile', getMyProfileController);
employeeProfileSelfRouter.patch('/profile', validate({ body: selfUpdateProfileBodySchema }), updateMyProfileController);

employeeProfileSelfRouter.get('/emergency-contacts', selfSubresourceHandlers.listEmergencyContacts);
employeeProfileSelfRouter.post('/emergency-contacts', validate({ body: createEmergencyContactBodySchema }), selfSubresourceHandlers.createEmergencyContact);
employeeProfileSelfRouter.patch('/emergency-contacts/:itemId', validate({ params: selfItemParamsSchema, body: updateEmergencyContactBodySchema }), selfSubresourceHandlers.updateEmergencyContact);
employeeProfileSelfRouter.delete('/emergency-contacts/:itemId', validate({ params: selfItemParamsSchema }), selfSubresourceHandlers.deleteEmergencyContact);

employeeProfileSelfRouter.get('/dependents', selfSubresourceHandlers.listDependents);
employeeProfileSelfRouter.post('/dependents', validate({ body: createDependentBodySchema }), selfSubresourceHandlers.createDependent);
employeeProfileSelfRouter.patch('/dependents/:itemId', validate({ params: selfItemParamsSchema, body: updateDependentBodySchema }), selfSubresourceHandlers.updateDependent);
employeeProfileSelfRouter.delete('/dependents/:itemId', validate({ params: selfItemParamsSchema }), selfSubresourceHandlers.deleteDependent);

employeeProfileSelfRouter.get('/qualifications', selfSubresourceHandlers.listQualifications);
employeeProfileSelfRouter.post('/qualifications', validate({ body: createQualificationBodySchema }), selfSubresourceHandlers.createQualification);
employeeProfileSelfRouter.patch('/qualifications/:itemId', validate({ params: selfItemParamsSchema, body: updateQualificationBodySchema }), selfSubresourceHandlers.updateQualification);
employeeProfileSelfRouter.delete('/qualifications/:itemId', validate({ params: selfItemParamsSchema }), selfSubresourceHandlers.deleteQualification);

employeeProfileSelfRouter.get('/work-experiences', selfSubresourceHandlers.listWorkExperiences);
employeeProfileSelfRouter.post('/work-experiences', validate({ body: createWorkExperienceBodySchema }), selfSubresourceHandlers.createWorkExperience);
employeeProfileSelfRouter.patch('/work-experiences/:itemId', validate({ params: selfItemParamsSchema, body: updateWorkExperienceBodySchema }), selfSubresourceHandlers.updateWorkExperience);
employeeProfileSelfRouter.delete('/work-experiences/:itemId', validate({ params: selfItemParamsSchema }), selfSubresourceHandlers.deleteWorkExperience);

employeeProfileSelfRouter.get('/professional-registrations', selfSubresourceHandlers.listProfessionalRegistrations);
employeeProfileSelfRouter.post('/professional-registrations', validate({ body: createProfessionalRegistrationBodySchema }), selfSubresourceHandlers.createProfessionalRegistration);
employeeProfileSelfRouter.patch('/professional-registrations/:itemId', validate({ params: selfItemParamsSchema, body: updateProfessionalRegistrationBodySchema }), selfSubresourceHandlers.updateProfessionalRegistration);
employeeProfileSelfRouter.delete('/professional-registrations/:itemId', validate({ params: selfItemParamsSchema }), selfSubresourceHandlers.deleteProfessionalRegistration);
