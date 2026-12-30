import type { LabCapability, LabMasterStatus, LabOperationalRole, LabOrderStatus, LabServiceType } from '@prisma/client';
import type { Router } from 'express';
import { Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { ApiError } from '../../utils/apiError.js';
import { sendSuccess } from '../../utils/response.js';
import { requireOnboardedUser } from '../access/authorization.service.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor-management/doctor.helpers.js';
import { labAccessService } from './lab-access/lab-access.service.js';
import { labCatalogueService } from './lab-catalogue/lab-catalogue.service.js';
import { labDashboardService } from './lab-dashboard/lab-dashboard.service.js';
import { labEmployeesService } from './lab-employees/lab-employees.service.js';
import { labExternalPartnersService } from './lab-external-partners/lab-external-partners.service.js';
import { labOrdersService } from './lab-orders/lab-orders.service.js';
import { generateLabOrderLabelPdf } from './lab-reports/lab-pdf.service.js';
import { labReportDocumentsService } from './lab-reports/lab-report-documents.service.js';
import { labReportUpload } from './lab-reports/lab-report-upload.js';
import { ALL_LAB_CAPABILITIES, isValidIsoCalendarDate } from './lab.constants.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const capEnum = z.enum(ALL_LAB_CAPABILITIES as unknown as [LabCapability, ...LabCapability[]]);
const roleEnum = z.enum(['LAB_ADMIN', 'LAB_TECHNICIAN', 'AUTHORIZED_REVIEWER', 'PATHOLOGIST', 'LAB_COORDINATOR']);
const masterStatusEnum = z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']);
const orderStatusEnum = z.enum([
  'DRAFT',
  'REGISTERED',
  'PENDING_PAYMENT',
  'CONFIRMED',
  'IN_PROGRESS',
  'REPORT_RECEIVED',
  'UNDER_REVIEW',
  'APPROVED',
  'RELEASED',
  'CANCELLED',
  'ON_HOLD',
]);

export function mountLaboratoryRoutes(apiRouter: Router): void {
  const labRouter = ExpressRouter();
  labRouter.use(authenticate, requireOnboardedUser);

  // Configuration & Permissions
  labRouter.get('/configuration', async (req, res, next) => {
    try {
      const cfg = await labAccessService.getConfiguration(getAuth(req).organizationId);
      sendSuccess(res, 200, 'Laboratory configuration fetched', { configured: Boolean(cfg), configuration: cfg });
    } catch (err) {
      next(err);
    }
  });

  labRouter.put(
    '/configuration',
    validate({
      body: z.object({
        erpModuleId: z.string().uuid(),
        orderPrefix: z.string().min(2).max(12).optional(),
        reportPrefix: z.string().min(2).max(12).optional(),
        staffCodePrefix: z.string().min(2).max(16).optional(),
        allowWalkInOrders: z.boolean().optional(),
        requireApprovalBeforeRelease: z.boolean().optional(),
        allowExternalReferrals: z.boolean().optional(),
        maxReportSizeMb: z.number().int().min(1).max(20).optional(),
        defaultTimezone: z.string().min(2).max(60).optional(),
        currency: z.string().length(3).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const cfg = await labAccessService.configureModule(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory configuration updated', cfg);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.post(
    '/permissions/grants',
    validate({
      body: z.object({
        userId: z.string().uuid(),
        branchId: z.string().uuid().nullable().optional(),
        capability: capEnum,
        canRead: z.boolean().default(true),
        canWrite: z.boolean().default(false),
        isDeny: z.boolean().default(false),
        reason: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const grant = await labAccessService.grantCapability(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'Laboratory capability granted', grant);
      } catch (err) {
        next(err);
      }
    },
  );

  // Lab Staff Management (Reuses existing EmployeeProfile)
  labRouter.post(
    '/staff',
    validate({
      body: z.object({
        employeeProfileId: z.string().uuid(),
        operationalRole: roleEnum,
        branchIds: z.array(z.string().uuid()).min(1),
        primaryBranchId: z.string().uuid().optional(),
        qualification: z.string().max(200).optional(),
        registrationReference: z.string().max(120).optional(),
        canSignReports: z.boolean().optional(),
        effectiveFrom: isoDate.optional(),
        effectiveTo: isoDate.optional(),
        remarks: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const staff = await labEmployeesService.assignEmployee(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'Laboratory staff assigned', staff);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/staff',
    validate({
      query: z.object({
        branchId: z.string().uuid().optional(),
        operationalRole: roleEnum.optional(),
        status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE']).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const q = getValidatedQuery<{ branchId?: string; operationalRole?: LabOperationalRole; status?: string }>(res);
        const items = await labEmployeesService.listStaff(getAuth(req), q);
        sendSuccess(res, 200, 'Laboratory staff fetched', { items });
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.patch(
    '/staff/:id/status',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE']),
        operationalRole: roleEnum.optional(),
        canSignReports: z.boolean().optional(),
        remarks: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const updated = await labEmployeesService.updateStaffStatus(getAuth(req), getParam(req, 'id'), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory staff status updated', updated);
      } catch (err) {
        next(err);
      }
    },
  );

  // Categories
  labRouter.post(
    '/categories',
    validate({
      body: z.object({
        categoryCode: z.string().min(2).max(40),
        categoryName: z.string().min(2).max(160),
        description: z.string().max(500).optional(),
        displayOrder: z.number().int().min(0).max(9999).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const cat = await labCatalogueService.createCategory(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'Laboratory category created', cat);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/categories',
    validate({ query: z.object({ status: masterStatusEnum.optional() }) }),
    async (req, res, next) => {
      try {
        const q = getValidatedQuery<{ status?: LabMasterStatus }>(res);
        const items = await labCatalogueService.listCategories(getAuth(req).organizationId, q.status);
        sendSuccess(res, 200, 'Laboratory categories fetched', { items });
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.patch(
    '/categories/:id',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        categoryName: z.string().min(2).max(160).optional(),
        description: z.string().max(500).optional(),
        displayOrder: z.number().int().min(0).max(9999).optional(),
        status: masterStatusEnum.optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const cat = await labCatalogueService.updateCategory(getAuth(req), getParam(req, 'id'), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory category updated', cat);
      } catch (err) {
        next(err);
      }
    },
  );

  // Tests Master
  labRouter.post(
    '/tests',
    validate({
      body: z.object({
        categoryId: z.string().uuid(),
        testCode: z.string().min(2).max(50),
        testName: z.string().min(2).max(200),
        displayName: z.string().min(2).max(200).optional(),
        description: z.string().max(1000).optional(),
        serviceType: z.enum(['INTERNAL', 'EXTERNAL', 'BOTH']).optional(),
        expectedReportingHours: z.number().int().min(1).max(720).optional(),
        patientFacingInfo: z.string().max(1000).optional(),
        bookingEnabled: z.boolean().optional(),
        websiteVisible: z.boolean().optional(),
        branchIds: z.array(z.string().uuid()).optional(),
        defaultPrice: z.union([z.string(), z.number()]).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const test = await labCatalogueService.createTest(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'Laboratory test created', test);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.post(
    '/tests/bulk-import',
    validate({
      body: z.object({
        rows: z
          .array(
            z.object({
              categoryCode: z.string().min(2).max(40),
              testCode: z.string().min(2).max(50),
              testName: z.string().min(2).max(200),
              displayName: z.string().max(200).optional(),
              serviceType: z.enum(['INTERNAL', 'EXTERNAL', 'BOTH']).optional(),
              expectedReportingHours: z.number().int().min(1).max(720).optional(),
              defaultPrice: z.union([z.string(), z.number()]).optional(),
            }),
          )
          .min(1)
          .max(500),
      }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ rows: Array<{ categoryCode: string; testCode: string; testName: string; displayName?: string; serviceType?: LabServiceType; expectedReportingHours?: number; defaultPrice?: string | number }> }>(req, res);
        const result = await labCatalogueService.bulkImportTests(getAuth(req), b.rows, getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory test catalogue import completed', result);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/tests',
    validate({
      query: z.object({
        categoryId: z.string().uuid().optional(),
        branchId: z.string().uuid().optional(),
        status: masterStatusEnum.optional(),
        search: z.string().max(100).optional(),
        websiteVisible: z.coerce.boolean().optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await labCatalogueService.listTests(getAuth(req).organizationId, getValidatedQuery(res));
        sendSuccess(res, 200, 'Laboratory tests fetched', data);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.patch(
    '/tests/:id',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        testName: z.string().min(2).max(200).optional(),
        displayName: z.string().min(2).max(200).optional(),
        description: z.string().max(1000).optional(),
        serviceType: z.enum(['INTERNAL', 'EXTERNAL', 'BOTH']).optional(),
        expectedReportingHours: z.number().int().min(1).max(720).optional(),
        patientFacingInfo: z.string().max(1000).optional(),
        bookingEnabled: z.boolean().optional(),
        websiteVisible: z.boolean().optional(),
        status: masterStatusEnum.optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const test = await labCatalogueService.updateTest(getAuth(req), getParam(req, 'id'), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory test updated', test);
      } catch (err) {
        next(err);
      }
    },
  );

  // Pricing & Price Preview
  labRouter.post(
    '/prices',
    validate({
      body: z.object({
        testId: z.string().uuid(),
        branchId: z.string().uuid().nullable().optional(),
        price: z.union([z.string(), z.number()]),
        effectiveFrom: isoDate,
        effectiveTo: isoDate.nullable().optional(),
        remarks: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const p = await labCatalogueService.setTestPrice(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'Laboratory test price recorded', p);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.post(
    '/prices/preview',
    validate({
      body: z.object({
        branchId: z.string().uuid(),
        testIds: z.array(z.string().uuid()).optional(),
        packageIds: z.array(z.string().uuid()).optional(),
        asOfDate: isoDate.optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const preview = await labCatalogueService.previewPrices(getAuth(req).organizationId, getValidatedBody(req, res));
        sendSuccess(res, 200, 'Laboratory price preview calculated', preview);
      } catch (err) {
        next(err);
      }
    },
  );

  // Packages
  labRouter.post(
    '/packages',
    validate({
      body: z.object({
        packageCode: z.string().min(2).max(50),
        packageName: z.string().min(2).max(200),
        description: z.string().max(1000).optional(),
        testIds: z.array(z.string().uuid()).min(1),
        regularPrice: z.union([z.string(), z.number()]),
        packagePrice: z.union([z.string(), z.number()]),
        effectiveFrom: isoDate.optional(),
        effectiveTo: isoDate.optional(),
        branchIds: z.array(z.string().uuid()).optional(),
        bookingEnabled: z.boolean().optional(),
        websiteVisible: z.boolean().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const pkg = await labCatalogueService.createPackage(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'Laboratory package created', pkg);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/packages',
    validate({ query: z.object({ branchId: z.string().uuid().optional() }) }),
    async (req, res, next) => {
      try {
        const q = getValidatedQuery<{ branchId?: string }>(res);
        const items = await labCatalogueService.listPackages(getAuth(req).organizationId, q.branchId);
        sendSuccess(res, 200, 'Laboratory packages fetched', { items });
      } catch (err) {
        next(err);
      }
    },
  );

  // External Partners
  labRouter.post(
    '/external-partners',
    validate({
      body: z.object({
        partnerCode: z.string().min(2).max(50),
        laboratoryName: z.string().min(2).max(200),
        contactPerson: z.string().max(150).optional(),
        email: z.string().email().optional(),
        contactNumber: z.string().max(30).optional(),
        address: z.string().max(500).optional(),
        agreementReference: z.string().max(120).optional(),
        dataSharingAllowed: z.boolean().optional(),
        branchIds: z.array(z.string().uuid()).optional(),
        services: z.array(z.object({ testId: z.string().uuid(), partnerCost: z.union([z.string(), z.number()]) })).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const p = await labExternalPartnersService.createPartner(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'External laboratory partner registered', p);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/external-partners',
    validate({ query: z.object({ status: masterStatusEnum.optional() }) }),
    async (req, res, next) => {
      try {
        const q = getValidatedQuery<{ status?: LabMasterStatus }>(res);
        const items = await labExternalPartnersService.listPartners(getAuth(req), q.status);
        sendSuccess(res, 200, 'External laboratory partners fetched', { items });
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.patch(
    '/external-partners/:id',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({
        laboratoryName: z.string().min(2).max(200).optional(),
        contactPerson: z.string().max(150).optional(),
        email: z.string().email().optional(),
        contactNumber: z.string().max(30).optional(),
        address: z.string().max(500).optional(),
        agreementReference: z.string().max(120).optional(),
        dataSharingAllowed: z.boolean().optional(),
        status: masterStatusEnum.optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const p = await labExternalPartnersService.updatePartner(getAuth(req), getParam(req, 'id'), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 200, 'External laboratory partner updated', p);
      } catch (err) {
        next(err);
      }
    },
  );

  // Doctor Investigation Requests Queue (Pending Lab Action)
  labRouter.get('/investigation-requests', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await labAccessService.assertCapability(auth, 'LAB_ORDER_READ', 'READ');
      const items = await prisma.doctorInvestigationRequest.findMany({
        where: { organizationId: auth.organizationId, status: { not: 'CANCELLED' } },
        include: {
          items: true,
          doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } },
          branch: { select: { id: true, branchCode: true, branchName: true } },
          labOrders: { select: { id: true, orderNumber: true, status: true } },
        },
        orderBy: { requestedAt: 'desc' },
        take: 100,
      });
      sendSuccess(res, 200, 'Doctor investigation requests fetched', { items });
    } catch (err) {
      next(err);
    }
  });

  // Lab Orders
  labRouter.post(
    '/orders',
    validate({
      body: z.object({
        branchId: z.string().uuid(),
        patientId: z.string().uuid(),
        doctorId: z.string().uuid().optional(),
        investigationRequestId: z.string().uuid().optional(),
        appointmentId: z.string().uuid().optional(),
        externalPartnerId: z.string().uuid().optional(),
        externalOrderRef: z.string().max(120).optional(),
        bookingSource: z.enum(['DOCTOR_REFERRAL', 'WALK_IN', 'EXISTING_PATIENT', 'WEBSITE', 'INTERNAL_REFERRAL', 'EXTERNAL_REFERRAL']).optional(),
        priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).optional(),
        expectedReportDate: z.string().datetime().optional(),
        operationalRemarks: z.string().max(1000).optional(),
        testIds: z.array(z.string().uuid()).optional(),
        packageIds: z.array(z.string().uuid()).optional(),
        autoGenerateInvoice: z.boolean().optional(),
        idempotencyKey: z.string().min(4).max(120).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const order = await labOrdersService.createOrder(getAuth(req), getValidatedBody(req, res), getAuditMeta(req, res));
        sendSuccess(res, 201, 'Laboratory order created', order);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/orders',
    validate({
      query: z.object({
        branchId: z.string().uuid().optional(),
        patientId: z.string().uuid().optional(),
        doctorId: z.string().uuid().optional(),
        status: orderStatusEnum.optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await labOrdersService.listOrders(getAuth(req), getValidatedQuery(res));
        sendSuccess(res, 200, 'Laboratory orders fetched', data);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/orders/:id',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const order = await labOrdersService.getOrderById(getAuth(req), getParam(req, 'id'));
        sendSuccess(res, 200, 'Laboratory order fetched', order);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.post(
    '/orders/:id/status',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ status: orderStatusEnum, reason: z.string().max(500).optional() }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ status: LabOrderStatus; reason?: string }>(req, res);
        const order = await labOrdersService.transitionStatus(getAuth(req), getParam(req, 'id'), b.status, b.reason, getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory order status updated', order);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.post(
    '/orders/:id/cancel',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ reason: z.string().min(3).max(500) }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ reason: string }>(req, res);
        const order = await labOrdersService.transitionStatus(getAuth(req), getParam(req, 'id'), 'CANCELLED', b.reason, getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory order cancelled', order);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/orders/:id/label-pdf',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const order = await prisma.labOrder.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: {
            organization: { select: { name: true } },
            branch: { select: { branchName: true } },
            patient: { select: { uhid: true, displayName: true } },
            items: { select: { itemNameSnapshot: true } },
          },
        });
        if (!order) throw ApiError.notFound('Laboratory order not found', 'LAB_ORDER_NOT_FOUND');
        await labAccessService.assertCapability(auth, 'LAB_ORDER_READ', 'READ', order.branchId);
        const pdf = await generateLabOrderLabelPdf({
          organizationName: order.organization.name,
          branchName: order.branch.branchName,
          orderNumber: order.orderNumber,
          uhid: order.patient.uhid,
          patientName: order.patient.displayName,
          bookingSource: order.bookingSource,
          priority: order.priority,
          createdAt: order.createdAt.toISOString(),
          itemNames: order.items.map((i) => i.itemNameSnapshot),
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="lab-label-${order.orderNumber}.pdf"`);
        res.status(200).send(pdf);
      } catch (err) {
        next(err);
      }
    },
  );

  // Report Documents Workflow
  labRouter.post(
    '/orders/:id/reports',
    labReportUpload.single('file'),
    async (req, res, next) => {
      try {
        if (!req.file) throw ApiError.badRequest('Report file is required (field name: file)', 'MISSING_FILE');
        const body = req.body as {
          reportingOrganization?: string;
          reportDate?: string;
          remarks?: string;
          autoSubmit?: string | boolean;
        };
        const rep = await labReportDocumentsService.uploadReport(
          getAuth(req),
          {
            orderId: getParam(req, 'id'),
            fileBuffer: req.file.buffer,
            originalFileName: req.file.originalname,
            reportingOrganization: body.reportingOrganization,
            reportDate: body.reportDate,
            remarks: body.remarks,
            autoSubmit: body.autoSubmit === true || body.autoSubmit === 'true',
          },
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Laboratory report uploaded', rep);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get('/reports/:id', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const rep = await prisma.labReportDocument.findFirst({
        where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
        include: { accessLogs: { orderBy: { accessedAt: 'desc' }, take: 50 } },
      });
      if (!rep) throw ApiError.notFound('Report not found', 'LAB_REPORT_NOT_FOUND');
      await labAccessService.assertCapability(auth, 'LAB_REPORT_READ', 'READ', rep.branchId);
      sendSuccess(res, 200, 'Laboratory report fetched', labReportDocumentsService.sanitizeReport(rep));
    } catch (err) {
      next(err);
    }
  });

  labRouter.post('/reports/:id/submit', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
    try {
      const rep = await labReportDocumentsService.submitReport(getAuth(req), getParam(req, 'id'), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Laboratory report submitted for review', rep);
    } catch (err) {
      next(err);
    }
  });

  labRouter.post(
    '/reports/:id/review',
    validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ reviewNote: z.string().max(1000).optional() }) }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ reviewNote?: string }>(req, res);
        const rep = await labReportDocumentsService.reviewReport(getAuth(req), getParam(req, 'id'), b.reviewNote, getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory report moved to under review', rep);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.post(
    '/reports/:id/reject',
    validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ reason: z.string().min(3).max(500) }) }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ reason: string }>(req, res);
        const rep = await labReportDocumentsService.rejectReport(getAuth(req), getParam(req, 'id'), b.reason, getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory report rejected', rep);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.post('/reports/:id/approve', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
    try {
      const rep = await labReportDocumentsService.approveReport(getAuth(req), getParam(req, 'id'), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Laboratory report approved', rep);
    } catch (err) {
      next(err);
    }
  });

  labRouter.post('/reports/:id/release', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
    try {
      const rep = await labReportDocumentsService.releaseReport(getAuth(req), getParam(req, 'id'), getAuditMeta(req, res));
      sendSuccess(res, 200, 'Laboratory report released', rep);
    } catch (err) {
      next(err);
    }
  });

  labRouter.post('/reports/:id/correct', labReportUpload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) throw ApiError.badRequest('Corrected report file is required', 'MISSING_FILE');
      const body = req.body as { correctionReason?: string; remarks?: string };
      if (!body.correctionReason || body.correctionReason.trim().length < 3) {
        throw ApiError.validation([{ field: 'correctionReason', message: 'Correction reason is required (min 3 characters)' }]);
      }
      const rep = await labReportDocumentsService.correctReport(
        getAuth(req),
        getParam(req, 'id'),
        {
          fileBuffer: req.file.buffer,
          originalFileName: req.file.originalname,
          correctionReason: body.correctionReason,
          remarks: body.remarks,
        },
        getAuditMeta(req, res),
      );
      sendSuccess(res, 201, 'Corrected laboratory report version uploaded', rep);
    } catch (err) {
      next(err);
    }
  });

  labRouter.post(
    '/reports/:id/withdraw',
    validate({ params: z.object({ id: z.string().uuid() }), body: z.object({ reason: z.string().min(3).max(500) }) }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ reason: string }>(req, res);
        const rep = await labReportDocumentsService.withdrawReport(getAuth(req), getParam(req, 'id'), b.reason, getAuditMeta(req, res));
        sendSuccess(res, 200, 'Laboratory report withdrawn', rep);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get('/reports/:id/download', validate({ params: z.object({ id: z.string().uuid() }) }), async (req, res, next) => {
    try {
      const { report, stream } = await labReportDocumentsService.getReportStreamForStaff(
        getAuth(req),
        getParam(req, 'id'),
        getAuditMeta(req, res),
      );
      res.setHeader('Content-Type', report.mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${report.reportNumber}-v${report.versionNumber}.${report.mimeType === 'application/pdf' ? 'pdf' : 'bin'}"`);
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  // Dashboard, Reports & Exports
  labRouter.get(
    '/dashboard',
    validate({ query: z.object({ branchId: z.string().uuid().optional() }) }),
    async (req, res, next) => {
      try {
        const q = getValidatedQuery<{ branchId?: string }>(res);
        const data = await labDashboardService.getDashboard(getAuth(req), q.branchId);
        sendSuccess(res, 200, 'Laboratory dashboard fetched', data);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/analytics/:reportType',
    validate({
      params: z.object({ reportType: z.string().min(2).max(60) }),
      query: z.object({ fromDate: isoDate.optional(), toDate: isoDate.optional(), branchId: z.string().uuid().optional() }),
    }),
    async (req, res, next) => {
      try {
        const data = await labDashboardService.getReportData(getAuth(req), getParam(req, 'reportType'), getValidatedQuery(res));
        sendSuccess(res, 200, 'Laboratory report generated', data);
      } catch (err) {
        next(err);
      }
    },
  );

  labRouter.get(
    '/analytics/:reportType/export',
    validate({
      params: z.object({ reportType: z.string().min(2).max(60) }),
      query: z.object({
        format: z.enum(['csv', 'xlsx', 'pdf']).default('csv'),
        fromDate: isoDate.optional(),
        toDate: isoDate.optional(),
        branchId: z.string().uuid().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const q = getValidatedQuery<{ format: 'csv' | 'xlsx' | 'pdf'; fromDate?: string; toDate?: string; branchId?: string }>(res);
        const out = await labDashboardService.exportReport(getAuth(req), getParam(req, 'reportType'), q.format, q);
        res.setHeader('Content-Type', out.contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${out.fileName}"`);
        res.status(200).send(out.buffer);
      } catch (err) {
        next(err);
      }
    },
  );

  // Audit Trail
  labRouter.get('/audit-logs', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await labAccessService.assertCapability(auth, 'LAB_AUDIT_READ', 'READ');
      const items = await prisma.auditLog.findMany({
        where: {
          organizationId: auth.organizationId,
          entityType: {
            in: ['LabConfiguration', 'LabStaffProfile', 'LabPermissionGrant', 'LabCategory', 'LabTest', 'LabTestPrice', 'LabPackage', 'LabExternalPartner', 'LabOrder', 'LabReportDocument'],
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      sendSuccess(res, 200, 'Laboratory audit logs fetched', { items });
    } catch (err) {
      next(err);
    }
  });

  apiRouter.use('/lab', labRouter);
}
