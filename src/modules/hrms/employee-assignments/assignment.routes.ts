import { Router } from 'express';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import {
  createEmployeeDeptAssignmentController,
  endEmployeeDeptAssignmentController,
  listEmployeeDeptAssignmentsController,
  updateEmployeeDeptAssignmentController,
} from './assignment.controller.js';
import {
  createEmployeeDepartmentAssignmentBodySchema,
  employeeAssignmentEmployeeParamsSchema,
  employeeDeptAssignmentParamsSchema,
  endEmployeeDepartmentAssignmentBodySchema,
  listEmployeeDeptAssignmentsQuerySchema,
  updateEmployeeDepartmentAssignmentBodySchema,
} from './assignment.validation.js';

export const employeeDepartmentAssignmentRouter = Router();

employeeDepartmentAssignmentRouter.use(authenticate, requireOnboardedUser);

employeeDepartmentAssignmentRouter.post(
  '/:employeeId/department-assignments',
  validate({
    params: employeeAssignmentEmployeeParamsSchema,
    body: createEmployeeDepartmentAssignmentBodySchema,
  }),
  createEmployeeDeptAssignmentController,
);
employeeDepartmentAssignmentRouter.get(
  '/:employeeId/department-assignments',
  validate({
    params: employeeAssignmentEmployeeParamsSchema,
    query: listEmployeeDeptAssignmentsQuerySchema,
  }),
  listEmployeeDeptAssignmentsController,
);
employeeDepartmentAssignmentRouter.patch(
  '/:employeeId/department-assignments/:assignmentId',
  validate({
    params: employeeDeptAssignmentParamsSchema,
    body: updateEmployeeDepartmentAssignmentBodySchema,
  }),
  updateEmployeeDeptAssignmentController,
);
employeeDepartmentAssignmentRouter.post(
  '/:employeeId/department-assignments/:assignmentId/end',
  validate({
    params: employeeDeptAssignmentParamsSchema,
    body: endEmployeeDepartmentAssignmentBodySchema,
  }),
  endEmployeeDeptAssignmentController,
);
