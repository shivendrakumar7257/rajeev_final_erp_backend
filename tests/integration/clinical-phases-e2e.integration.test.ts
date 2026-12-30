import crypto from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { disconnectDatabase as DisconnectDatabaseFn, prisma as PrismaInstance } from '../../src/config/database.js';
import type { appointmentsService as AppointmentsServiceInstance } from '../../src/modules/appointment-management/appointments.service.js';
import type { billingInvoicesService as BillingInvoicesServiceInstance } from '../../src/modules/billing-management/billing-invoices.service.js';
import type { billingPaymentsService as BillingPaymentsServiceInstance } from '../../src/modules/billing-management/billing-payments.service.js';
import type { PaymentGatewayProvider, paymentGateway as PaymentGatewayInstance } from '../../src/modules/billing-management/payment-gateway.provider.js';
import type { communicationOutboxService as CommunicationOutboxServiceInstance } from '../../src/modules/communication-management/communication-outbox.service.js';
import type { communicationProviders as CommunicationProvidersInstance } from '../../src/modules/communication-management/communication.providers.js';
import type { doctorIntegrations as DoctorIntegrationsInstance } from '../../src/modules/doctor-management/integrations/doctor-integrations.registry.js';
import { assertConnectedToTestDatabase } from '../helpers/test-db-guard.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const HAS_SAFE_TEST_DB = (() => {
  if (!TEST_DB_URL) return false;
  try {
    const parsed = new URL(TEST_DB_URL);
    return parsed.pathname.replace(/^\//, '').toLowerCase().includes('test');
  } catch {
    return false;
  }
})();

if (HAS_SAFE_TEST_DB && TEST_DB_URL) {
  process.env.DATABASE_URL = TEST_DB_URL;
  process.env.LOGIN_RATE_LIMIT_MAX = '500';
  process.env.GLOBAL_RATE_LIMIT_MAX = '5000';
}

const describeDb = HAS_SAFE_TEST_DB ? describe : describe.skip;

describeDb('Phases 18–21 — Complete Multi-Module Clinical ERP PostgreSQL Integration & E2E Tests', () => {
  let app: Express;
  let prisma: typeof PrismaInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let paymentGateway: typeof PaymentGatewayInstance;
  let communicationProviders: typeof CommunicationProvidersInstance;
  let communicationOutboxService: typeof CommunicationOutboxServiceInstance;
  let appointmentsService: typeof AppointmentsServiceInstance;
  let billingPaymentsService: typeof BillingPaymentsServiceInstance;
  let billingInvoicesService: typeof BillingInvoicesServiceInstance;
  let doctorIntegrations: typeof DoctorIntegrationsInstance;

  let orgId = '';
  let branchDelhiId = '';
  let branchNoidaId = '';
  let superAdminUserId = '';
  let superAdminToken = '';
  let receptionistUserId = '';
  let receptionistToken = '';
  let receptionistEmpId = '';
  let receptionistProfileId = '';
  let approverUserId = '';
  let approverToken = '';
  let doctorId = '';
  let consultationTypeId = '';
  let patientRahulId = '';
  let patientRahulUhid = '';
  let counterId = '';
  let sessionId = '';
  let slotId1 = '';
  let slotId2 = '';
  let slotId3 = '';
  let slotId4 = '';
  let slotId5 = '';
  let slotId6 = '';

  const testSuffix = crypto.randomBytes(4).toString('hex');
  const webhookSecret = 'whsec_test_secret_1234567890';
  const paidOrders = new Map<string, { amountPaise: number; currency: string; paymentId: string; status: 'captured' }>();

  const mockGateway: PaymentGatewayProvider = {
    providerName: 'TEST_ADAPTER',
    isEnabled: true,
    keyIdPublic: 'rzp_test_mock_key',
    createOrder(input) {
      const id = `order_test_${crypto.randomBytes(6).toString('hex')}`;
      paidOrders.set(id, { amountPaise: input.amountPaise, currency: input.currency, paymentId: `pay_${crypto.randomBytes(6).toString('hex')}`, status: 'captured' });
      return Promise.resolve({ providerOrderId: id, amountPaise: input.amountPaise, currency: input.currency, status: 'created' });
    },
    verifyCheckoutSignature({ orderId, paymentId, signature }) {
      const expected = crypto.createHmac('sha256', 'test_secret').update(`${orderId}|${paymentId}`).digest('hex');
      return signature === expected;
    },
    verifyWebhookSignature(rawBody, signature) {
      const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
      return signature === expected;
    },
    fetchPayment(providerPaymentId) {
      for (const [orderId, data] of paidOrders.entries()) {
        if (data.paymentId === providerPaymentId) {
          return Promise.resolve({ providerPaymentId, providerOrderId: orderId, amountPaise: data.amountPaise, currency: data.currency, status: 'captured' as const });
        }
      }
      return Promise.resolve({ providerPaymentId, providerOrderId: 'unknown', amountPaise: 0, currency: 'INR', status: 'failed' as const });
    },
    createRefund(params) {
      return Promise.resolve({
        providerRefundId: `rfnd_${crypto.randomBytes(6).toString('hex')}`,
        providerPaymentId: params.providerPaymentId,
        amountPaise: params.amountPaise,
        status: 'processed' as const,
      });
    },
  };

  async function issueToken(userId: string) {
    const { generateAccessToken } = await import('../../src/utils/token.js');
    const sess = await prisma.authSession.create({
      data: {
        userId,
        expiresAt: new Date(Date.now() + 86400_000),
      },
    });
    return generateAccessToken({ userId, sessionId: sess.id }).token;
  }

  beforeAll(async () => {
    const dbMod = await import('../../src/config/database.js');
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;

    await assertConnectedToTestDatabase(prisma);

    const appMod = await import('../../src/app.js');
    app = appMod.createApp();

    const gwMod = await import('../../src/modules/billing-management/payment-gateway.provider.js');
    paymentGateway = gwMod.paymentGateway;
    paymentGateway.active = mockGateway;

    const commMod = await import('../../src/modules/communication-management/communication.providers.js');
    communicationProviders = commMod.communicationProviders;
    const outboxMod = await import('../../src/modules/communication-management/communication-outbox.service.js');
    communicationOutboxService = outboxMod.communicationOutboxService;
    const apptMod = await import('../../src/modules/appointment-management/appointments.service.js');
    appointmentsService = apptMod.appointmentsService;
    const payMod = await import('../../src/modules/billing-management/billing-payments.service.js');
    billingPaymentsService = payMod.billingPaymentsService;
    const invMod = await import('../../src/modules/billing-management/billing-invoices.service.js');
    billingInvoicesService = invMod.billingInvoicesService;
    const regMod = await import('../../src/modules/doctor-management/integrations/doctor-integrations.registry.js');
    doctorIntegrations = regMod.doctorIntegrations;

    // Reuse existing Super Admin/Org if test DB already enforces single super admin index, otherwise create fresh
    const existingSa = await prisma.user.findFirst({ where: { isSuperAdmin: true, isActive: true } });
    const org = existingSa
      ? await prisma.organization.findUniqueOrThrow({ where: { id: existingSa.organizationId } })
      : await prisma.organization.create({
          data: {
            name: `Dr. Rajeev's Abhi Healthcare Test ${testSuffix}`,
            email: `org-${testSuffix}@test.local`,
            phone: '+911140000000',
            address: 'Connaught Place, New Delhi',
            city: 'New Delhi',
            state: 'Delhi',
            country: 'India',
            postalCode: '110001',
            timezone: 'Asia/Kolkata',
          },
        });
    orgId = org.id;

    const makeUser = (name: string, email: string, isSuperAdmin = false) =>
      prisma.user.create({
        data: {
          organizationId: orgId,
          fullName: name,
          email,
          passwordHash: 'argon2id$synthetic$hash',
          isSuperAdmin,
          isActive: true,
          mustChangePassword: false,
        },
      });

    const sa = existingSa ?? (await makeUser('Super Admin Test', `sa-${testSuffix}@test.local`, true));
    const recUser = await makeUser('Riya Sharma', `riya-${testSuffix}@test.local`, false);
    const appUser = await makeUser('Finance Approver', `fin-${testSuffix}@test.local`, false);
    const docUser = await makeUser('Dr. Rajeev Kumar', `doc-${testSuffix}@test.local`, false);

    superAdminUserId = sa.id;
    receptionistUserId = recUser.id;
    approverUserId = appUser.id;

    superAdminToken = await issueToken(sa.id);
    receptionistToken = await issueToken(recUser.id);
    approverToken = await issueToken(appUser.id);

    const makeBranch = (code: string, name: string) =>
      prisma.branch.create({
        data: {
          organizationId: orgId,
          branchCode: code,
          branchName: name,
          branchAddress: `${name} Address`,
          branchMobile: '+919800000001',
          branchEmail: `${code.toLowerCase()}-${testSuffix}@test.local`,
          branchImageKey: `test/${testSuffix}/${code}.png`,
          branchImageMimeType: 'image/png',
          branchImageSize: 1024,
          isActive: true,
          createdBy: sa.id,
        },
      });

    const del = await makeBranch(`DEL${testSuffix.slice(0, 3).toUpperCase()}`, `Delhi Central ${testSuffix}`);
    const noi = await makeBranch(`NOI${testSuffix.slice(0, 3).toUpperCase()}`, `Noida Sector 18 ${testSuffix}`);
    branchDelhiId = del.id;
    branchNoidaId = noi.id;

    const makeMod = (name: string) =>
      prisma.erpModule.create({ data: { organizationId: orgId, moduleName: name, createdBy: sa.id } });

    const modRec = await makeMod(`Reception ${testSuffix}`);
    const modAppt = await makeMod(`Appointments ${testSuffix}`);
    const modBill = await makeMod(`Billing ${testSuffix}`);
    const modComm = await makeMod(`Communications ${testSuffix}`);
    const modDoc = await makeMod(`Doctors ${testSuffix}`);
    const modPat = await makeMod(`Patients ${testSuffix}`);

    // Configure modules via REST APIs
    await request(app).put('/api/v1/reception/configuration').set('Authorization', `Bearer ${superAdminToken}`).send({ erpModuleId: modRec.id, cashDiscrepancyThreshold: 0 });
    await request(app).put('/api/v1/appointments/configuration').set('Authorization', `Bearer ${superAdminToken}`).send({ erpModuleId: modAppt.id });
    await request(app).put('/api/v1/billing/configuration').set('Authorization', `Bearer ${superAdminToken}`).send({ erpModuleId: modBill.id });
    await request(app).put('/api/v1/communications/configuration').set('Authorization', `Bearer ${superAdminToken}`).send({ erpModuleId: modComm.id });
    await prisma.doctorConfiguration.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, erpModuleId: modDoc.id, configuredBy: sa.id },
      update: {},
    });
    await prisma.patientConfiguration.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, erpModuleId: modPat.id, configuredBy: sa.id },
      update: {},
    });

    // Create Employees
    const makeEmp = (userId: string, code: string, fp: string) =>
      prisma.employeeProfile.create({
        data: {
          userId,
          organizationId: orgId,
          employeeCode: code,
          dateOfBirth: new Date('1990-01-01'),
          gender: 'OTHER',
          permanentAddress: 'New Delhi',
          currentAddress: 'New Delhi',
          address: 'New Delhi',
          aadhaarFingerprint: `${fp}-${testSuffix}`,
          aadhaarLastFour: '1234',
          designation: 'Staff',
          joiningDate: new Date('2025-01-01'),
          profilePhotoKey: `test/${testSuffix}/${code}-photo.png`,
          createdBy: sa.id,
        },
      });

    const empRec = await makeEmp(recUser.id, `EMP-REC-${testSuffix}`, 'fp-rec');
    const empDoc = await makeEmp(docUser.id, `EMP-DOC-${testSuffix}`, 'fp-doc');
    receptionistEmpId = empRec.id;

    // Create Doctor Profile & Consultation Type & Fee (INR 1,000, advance INR 300)
    const doc = await prisma.doctorProfile.create({
      data: {
        organizationId: orgId,
        employeeId: empDoc.id,
        doctorCode: `DOC-${testSuffix.slice(0, 4).toUpperCase()}`,
        professionalDisplayName: 'Dr. Rajeev Kumar',
        primaryBranchId: branchDelhiId,
        profileStatus: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        isWebsiteVisible: true,
        createdBy: sa.id,
      },
    });
    doctorId = doc.id;

    const ct = await prisma.consultationType.create({
      data: {
        organizationId: orgId,
        consultationTypeCode: `CON-${testSuffix.slice(0, 4).toUpperCase()}`,
        name: 'General Consultation',
        consultationCategory: 'GENERAL',
        defaultDurationMinutes: 30,
        createdBy: sa.id,
      },
    });
    consultationTypeId = ct.id;

    await prisma.doctorConsultationFee.create({
      data: {
        organizationId: orgId,
        feeGroupId: crypto.randomUUID(),
        doctorId,
        branchId: branchDelhiId,
        consultationTypeId,
        consultationMode: 'IN_CLINIC',
        consultationFee: '1000.00',
        advancePaymentType: 'FIXED_ADVANCE',
        advancePaymentAmount: '300.00',
        followUpValidityDays: 14,
        freeFollowUpCount: 1,
        effectiveFrom: new Date('2026-01-01'),
        status: 'ACTIVE',
        createdBy: sa.id,
      },
    });

    // Fee for Noida branch (for cross-branch existing patient test)
    await prisma.doctorConsultationFee.create({
      data: {
        organizationId: orgId,
        feeGroupId: crypto.randomUUID(),
        doctorId,
        branchId: branchNoidaId,
        consultationTypeId,
        consultationMode: 'IN_CLINIC',
        consultationFee: '1000.00',
        advancePaymentType: 'NO_ADVANCE',
        advancePaymentAmount: '0.00',
        effectiveFrom: new Date('2026-01-01'),
        status: 'ACTIVE',
        createdBy: sa.id,
      },
    });

    // Create 6 distinct future slots
    const futureBase = new Date(Date.now() + 2 * 86400_000);
    futureBase.setUTCHours(4, 0, 0, 0);
    const bizDate = new Date(futureBase.toISOString().slice(0, 10));
    const slotIds: string[] = [];
    for (let i = 0; i < 6; i++) {
      const startAt = new Date(futureBase.getTime() + i * 3600_000);
      const endAt = new Date(startAt.getTime() + 30 * 60_000);
      const s = await prisma.doctorSlot.create({
        data: {
          organizationId: orgId,
          doctorId,
          branchId: branchDelhiId,
          consultationTypeId,
          consultationMode: 'IN_CLINIC',
          businessDate: bizDate,
          timezone: 'Asia/Kolkata',
          startAt,
          endAt,
          capacity: 1,
          status: 'AVAILABLE',
        },
      });
      slotIds.push(s.id);
    }
    [slotId1, slotId2, slotId3, slotId4, slotId5, slotId6] = slotIds as [string, string, string, string, string, string];

    // Create Central Patient Rahul Kumar
    const pat = await prisma.patient.create({
      data: {
        organizationId: orgId,
        uhid: `DRW-2026-${testSuffix.slice(0, 6).toUpperCase()}`,
        patientNumber: 1,
        registrationBranchId: branchDelhiId,
        registrationDate: new Date(),
        registrationSource: 'RECEPTION',
        firstName: 'Rahul',
        lastName: 'Kumar',
        displayName: 'Rahul Kumar',
        normalizedName: 'rahul kumar',
        normalizedMobileNumber: '+919876543221',
        mobileNumber: '+919876543221',
        normalizedEmail: `rahul-${testSuffix}@test.local`,
        email: `rahul-${testSuffix}@test.local`,
        patientStatus: 'ACTIVE',
        createdBy: sa.id,
      },
    });
    patientRahulId = pat.id;
    patientRahulUhid = pat.uhid;

    // Grant approver BILLING_REFUND_APPROVE + BILLING_REFUND_PROCESS + RECEPTION_DISCREPANCY_REVIEW
    await prisma.billingPermissionGrant.createMany({
      data: [
        { organizationId: orgId, userId: approverUserId, capability: 'BILLING_REFUND_APPROVE', canRead: true, canWrite: true, grantedBy: sa.id },
        { organizationId: orgId, userId: approverUserId, capability: 'BILLING_REFUND_PROCESS', canRead: true, canWrite: true, grantedBy: sa.id },
        { organizationId: orgId, userId: receptionistUserId, capability: 'BILLING_REFUND_REQUEST', canRead: true, canWrite: true, grantedBy: sa.id },
        { organizationId: orgId, userId: receptionistUserId, capability: 'BILLING_PAYMENT_COLLECT', canRead: true, canWrite: true, grantedBy: sa.id },
      ],
    });
    await prisma.receptionPermissionGrant.createMany({
      data: [
        { organizationId: orgId, userId: receptionistUserId, capability: 'RECEPTION_DASHBOARD_READ', canRead: true, canWrite: false, grantedBy: sa.id },
        { organizationId: orgId, userId: receptionistUserId, capability: 'RECEPTION_SHIFT_OPEN', canRead: true, canWrite: true, grantedBy: sa.id },
        { organizationId: orgId, userId: receptionistUserId, capability: 'RECEPTION_SHIFT_CLOSE', canRead: true, canWrite: true, grantedBy: sa.id },
        { organizationId: orgId, userId: receptionistUserId, capability: 'RECEPTION_APPOINTMENT_CREATE', canRead: true, canWrite: true, grantedBy: sa.id },
        { organizationId: orgId, userId: receptionistUserId, capability: 'RECEPTION_APPOINTMENT_READ', canRead: true, canWrite: false, grantedBy: sa.id },
        { organizationId: orgId, userId: approverUserId, capability: 'RECEPTION_DISCREPANCY_REVIEW', canRead: true, canWrite: true, grantedBy: sa.id },
      ],
    });
  });

  afterAll(async () => {
    paymentGateway.reset();
    communicationProviders.reset();
    await disconnectDatabase();
  });

  it('Phase 18 — wires real Phase 19 Appointment & Phase 20 Billing adapters into Phase 16 Doctor registry', () => {
    const status = doctorIntegrations.getStatus();
    expect(status.patientManagement.available).toBe(true);
    expect(status.appointmentManagement.available).toBe(true);
    expect(status.billingManagement.available).toBe(true);
    expect(status.labManagement.available).toBe(true);
    expect(status.pharmacyManagement.available).toBe(false);
  });

  it('Phase 18 — creates employee-linked receptionist, counter, assignment & enforces counter-session cash closing (Scenario 12)', async () => {
    const recRes = await request(app)
      .post('/api/v1/reception/receptionists')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ employeeId: receptionistEmpId, primaryBranchId: branchDelhiId, canCollectCash: true, canCollectOnline: true });
    expect(recRes.status).toBe(201);
    receptionistProfileId = recRes.body.data.id;
    expect(recRes.body.data.receptionistCode).toMatch(/^REC-/);

    const cntRes = await request(app)
      .post('/api/v1/reception/counters')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ branchId: branchDelhiId, counterCode: 'FD-01', counterName: 'Front Desk 01' });
    expect(cntRes.status).toBe(201);
    counterId = cntRes.body.data.id;

    await request(app)
      .post(`/api/v1/reception/counters/${counterId}/assign`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ receptionistId: receptionistProfileId });

    // Open session with INR 2,000 float
    const openRes = await request(app)
      .post('/api/v1/reception/sessions/open')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({ counterId, openingCash: 2000 });
    expect(openRes.status).toBe(201);
    sessionId = openRes.body.data.id;

    // Duplicate open on same counter must be rejected
    const dupOpen = await request(app)
      .post('/api/v1/reception/sessions/open')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({ counterId, openingCash: 1000 });
    expect(dupOpen.status).toBe(409);

    // Record INR 15,000 cash receipt and INR 1,000 cash refund directly on ledger
    const { receptionSessionsService } = await import('../../src/modules/receptionist-management/reception-sessions.service.js');
    const { Prisma } = await import('@prisma/client');
    await prisma.$transaction(async (tx) => {
      await receptionSessionsService.recordCashOrDigitalMovement(tx, {
        organizationId: orgId, sessionId, mode: 'CASH', kind: 'RECEIPT', amount: new Prisma.Decimal('15000.00'),
        referenceType: 'TestReceipt', referenceId: crypto.randomUUID(), recordedBy: receptionistUserId,
      });
      await receptionSessionsService.recordCashOrDigitalMovement(tx, {
        organizationId: orgId, sessionId, mode: 'CASH', kind: 'REFUND', amount: new Prisma.Decimal('1000.00'),
        referenceType: 'TestRefund', referenceId: crypto.randomUUID(), recordedBy: receptionistUserId,
      });
      await receptionSessionsService.recordCashOrDigitalMovement(tx, {
        organizationId: orgId, sessionId, mode: 'UPI', kind: 'RECEIPT', amount: new Prisma.Decimal('5000.00'),
        referenceType: 'TestUPI', referenceId: crypto.randomUUID(), recordedBy: receptionistUserId,
      });
    });

    // Close with actual INR 15,800 (expected 16,000; diff -200 — UPI 5000 MUST NOT mix into drawer cash!)
    const closeRes = await request(app)
      .post(`/api/v1/reception/sessions/${sessionId}/close`)
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({ actualClosingCash: 15800, discrepancyReason: 'Short change of INR 200 during rush hour' });
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.expectedClosingCash).toBe('16000.00');
    expect(closeRes.body.data.cashDiscrepancy).toBe('-200.00');
    expect(closeRes.body.data.status).toBe('DISCREPANCY_REVIEW');
  });

  it('Phase 19 — prevents two concurrent patients from booking the same single-capacity slot (Scenario 4)', async () => {
    const p2 = await prisma.patient.create({
      data: {
        organizationId: orgId, uhid: `DRW-2026-CONC-${testSuffix}`, patientNumber: 2,
        registrationBranchId: branchDelhiId, registrationDate: new Date(), registrationSource: 'RECEPTION',
        firstName: 'Second', lastName: 'Patient', displayName: 'Second Patient', normalizedName: 'second patient',
        patientStatus: 'ACTIVE', createdBy: superAdminUserId,
      },
    });

    const results = await Promise.allSettled([
      appointmentsService.createAppointment(
        { userId: superAdminUserId, organizationId: orgId, isSuperAdmin: true }, orgId,
        { branchId: branchDelhiId, patientId: patientRahulId, doctorId, consultationTypeId, slotId: slotId1, bookingSource: 'RECEPTION', paymentRequirementOverride: 'PAY_AT_CLINIC' },
        { requestId: 'c1', ipAddress: null, userAgent: null },
      ),
      appointmentsService.createAppointment(
        { userId: superAdminUserId, organizationId: orgId, isSuperAdmin: true }, orgId,
        { branchId: branchDelhiId, patientId: p2.id, doctorId, consultationTypeId, slotId: slotId1, bookingSource: 'RECEPTION', paymentRequirementOverride: 'PAY_AT_CLINIC' },
        { requestId: 'c2', ipAddress: null, userAgent: null },
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
  });

  it('Phase 19 & 20 — Website booking with verified payment, duplicate webhook idempotency & outbox events (Scenarios 1 & 5)', async () => {
    const appt = await appointmentsService.createAppointment(
      null, orgId,
      { branchId: branchDelhiId, patientId: patientRahulId, doctorId, consultationTypeId, slotId: slotId2, bookingSource: 'WEBSITE', idempotencyKey: `web-e2e-${testSuffix}` },
      { requestId: 'web1', ipAddress: null, userAgent: null },
    );
    expect(appt.appointmentStatus).toBe('PENDING_PAYMENT');

    const inv = await billingInvoicesService.createInvoice(
      null, orgId,
      { branchId: branchDelhiId, patientId: patientRahulId, appointmentId: appt.id, idempotencyKey: `web-inv-${testSuffix}`, autoIssue: true },
      { requestId: 'web-inv', ipAddress: null, userAgent: null },
    );
    expect(inv.grandTotal).toBe('1000.00');

    const order = await billingPaymentsService.createGatewayOrder(null, orgId, { invoiceId: inv.id }, { requestId: 'ord1', ipAddress: null, userAgent: null });
    const payMeta = paidOrders.get(order.providerOrderId)!;

    // Simulate duplicate webhook delivery!
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: payMeta.paymentId, order_id: order.providerOrderId, status: 'captured', amount: payMeta.amountPaise, currency: 'INR' } } },
    });
    const sig = crypto.createHmac('sha256', webhookSecret).update(webhookBody).digest('hex');

    const w1 = await billingPaymentsService.processRazorpayWebhook(webhookBody, sig, `evt_${testSuffix}`, { requestId: 'wh1', ipAddress: null, userAgent: null });
    const w2 = await billingPaymentsService.processRazorpayWebhook(webhookBody, sig, `evt_${testSuffix}`, { requestId: 'wh2', ipAddress: null, userAgent: null });
    expect(w1.duplicate).toBe(false);
    expect(w2.duplicate).toBe(true);

    // Verify SINGLE payment, SINGLE receipt, and CONFIRMED appointment!
    const payCount = await prisma.payment.count({ where: { appointmentId: appt.id } });
    const rcpCount = await prisma.paymentReceipt.count({ where: { invoiceId: inv.id } });
    const updatedAppt = await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } });
    expect(payCount).toBe(1);
    expect(rcpCount).toBe(1);
    expect(updatedAppt.appointmentStatus).toBe('CONFIRMED');
    expect(updatedAppt.paymentStatusProjection).toBe('PAID');

    // Queue confirmation notifications idempotently
    await communicationOutboxService.queueAppointmentConfirmation({
      organizationId: orgId, branchId: branchDelhiId, appointmentId: appt.id, appointmentNumber: appt.appointmentNumber,
      patientId: patientRahulId, patientName: 'Rahul Kumar', patientPhone: '+919876543221', patientEmail: `rahul-${testSuffix}@test.local`,
      doctorName: 'Dr. Rajeev Kumar', appointmentDate: appt.appointmentDate, appointmentTime: '10:00 AM', branchName: 'Delhi Central',
    });
    await communicationOutboxService.queueAppointmentConfirmation({
      organizationId: orgId, branchId: branchDelhiId, appointmentId: appt.id, appointmentNumber: appt.appointmentNumber,
      patientId: patientRahulId, patientName: 'Rahul Kumar', patientPhone: '+919876543221', patientEmail: `rahul-${testSuffix}@test.local`,
      doctorName: 'Dr. Rajeev Kumar', appointmentDate: appt.appointmentDate, appointmentTime: '10:00 AM', branchName: 'Delhi Central',
    });
    const outboxCount = await prisma.communicationMessage.count({ where: { entityId: appt.id } });
    expect(outboxCount).toBe(2); // Exactly 1 WhatsApp + 1 Email!
  });

  it('Phase 20 — enforces late payment after slot expiry goes to REQUIRES_REVIEW without double-booking (Scenario 6)', async () => {
    const p3 = await prisma.patient.create({
      data: {
        organizationId: orgId, uhid: `DRW-2026-LATE-${testSuffix}`, patientNumber: 3,
        registrationBranchId: branchDelhiId, registrationDate: new Date(), registrationSource: 'WEBSITE',
        firstName: 'Late', lastName: 'Payer', displayName: 'Late Payer', normalizedName: 'late payer',
        patientStatus: 'ACTIVE', createdBy: superAdminUserId,
      },
    });
    const p4 = await prisma.patient.create({
      data: {
        organizationId: orgId, uhid: `DRW-2026-WIN-${testSuffix}`, patientNumber: 4,
        registrationBranchId: branchDelhiId, registrationDate: new Date(), registrationSource: 'RECEPTION',
        firstName: 'Winning', lastName: 'Booker', displayName: 'Winning Booker', normalizedName: 'winning booker',
        patientStatus: 'ACTIVE', createdBy: superAdminUserId,
      },
    });

    const lateAppt = await appointmentsService.createAppointment(
      null, orgId,
      { branchId: branchDelhiId, patientId: p3.id, doctorId, consultationTypeId, slotId: slotId3, bookingSource: 'WEBSITE', idempotencyKey: `late-${testSuffix}` },
      { requestId: 'l1', ipAddress: null, userAgent: null },
    );
    const inv = await billingInvoicesService.createInvoice(
      null, orgId,
      { branchId: branchDelhiId, patientId: p3.id, appointmentId: lateAppt.id, autoIssue: true },
      { requestId: 'li1', ipAddress: null, userAgent: null },
    );
    const order = await billingPaymentsService.createGatewayOrder(null, orgId, { invoiceId: inv.id }, { requestId: 'lo1', ipAddress: null, userAgent: null });

    // Another patient validly books slotId3 while lateAppt was PENDING_PAYMENT
    await appointmentsService.createAppointment(
      { userId: superAdminUserId, organizationId: orgId, isSuperAdmin: true }, orgId,
      { branchId: branchDelhiId, patientId: p4.id, doctorId, consultationTypeId, slotId: slotId3, bookingSource: 'RECEPTION', paymentRequirementOverride: 'PAY_AT_CLINIC' },
      { requestId: 'w1', ipAddress: null, userAgent: null },
    );

    // Late payment succeeds — payment MUST be preserved & booking routed to REQUIRES_REVIEW!
    const payMeta = paidOrders.get(order.providerOrderId)!;
    const settled = await billingPaymentsService.settleCapturedGatewayPayment(order.orderId, payMeta.paymentId, 'TEST_LATE', null, { requestId: 'ls1', ipAddress: null, userAgent: null });
    expect(settled.settled).toBe(true);
    expect(settled.appointmentOutcome?.requiresReview).toBe(true);
    const checkAppt = await prisma.appointment.findUniqueOrThrow({ where: { id: lateAppt.id } });
    expect(checkAppt.appointmentStatus).toBe('REQUIRES_REVIEW');
    expect(checkAppt.paymentStatusProjection).toBe('PAID');
  });

  it('Phase 20 — enforces separation of duties on refunds and prevents over-refunding (Scenario 8)', async () => {
    const pay = await prisma.payment.findFirstOrThrow({
      where: { organizationId: orgId, amount: '1000.00' },
      orderBy: { createdAt: 'desc' },
    });

    // Receptionist requests INR 600 refund
    const r1 = await request(app)
      .post('/api/v1/refunds')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({ paymentId: pay.id, requestedAmount: 600, reason: 'Cancellation policy partial refund', idempotencyKey: `ref1-${testSuffix}` });
    expect(r1.status).toBe(201);
    const refundId = r1.body.data.id;

    // Self-approval MUST be rejected
    const selfApp = await request(app)
      .post(`/api/v1/refunds/${refundId}/approve`)
      .set('Authorization', `Bearer ${receptionistToken}`);
    expect(selfApp.status).toBe(403);

    // Separate approver approves & processes refund
    const appOk = await request(app)
      .post(`/api/v1/refunds/${refundId}/approve`)
      .set('Authorization', `Bearer ${approverToken}`);
    expect(appOk.status).toBe(200);

    const procOk = await request(app)
      .post(`/api/v1/refunds/${refundId}/process`)
      .set('Authorization', `Bearer ${approverToken}`);
    expect(procOk.status).toBe(200);
    expect(procOk.body.data.status).toBe('PROCESSED');

    // Second refund exceeding remaining INR 400 MUST fail
    const overRef = await request(app)
      .post('/api/v1/refunds')
      .set('Authorization', `Bearer ${receptionistToken}`)
      .send({ paymentId: pay.id, requestedAmount: 500, reason: 'Attempt over-refund', idempotencyKey: `ref2-${testSuffix}` });
    expect(overRef.status).toBe(409);
  });

  it('Phase 20 — handles partial advance payment (INR 300 advance + INR 700 balance = PAID) (Scenario 14)', async () => {
    const appt = await appointmentsService.createAppointment(
      { userId: superAdminUserId, organizationId: orgId, isSuperAdmin: true }, orgId,
      { branchId: branchDelhiId, patientId: patientRahulId, doctorId, consultationTypeId, slotId: slotId4, bookingSource: 'RECEPTION' },
      { requestId: 'adv1', ipAddress: null, userAgent: null },
    );
    const inv = await billingInvoicesService.createInvoice(
      { userId: superAdminUserId, organizationId: orgId, isSuperAdmin: true }, orgId,
      { branchId: branchDelhiId, patientId: patientRahulId, appointmentId: appt.id, autoIssue: true },
      { requestId: 'adv-inv', ipAddress: null, userAgent: null },
    );
    const pAdv = await request(app)
      .post('/api/v1/payments/cash')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ invoiceId: inv.id, amount: 300, isAdvance: true, idempotencyKey: `adv-p1-${testSuffix}` });
    expect(pAdv.status).toBe(201);
    expect(pAdv.body.data.invoice.status).toBe('PARTIALLY_PAID');
    expect(pAdv.body.data.invoice.outstandingBalance).toBe('700.00');

    const pBal = await request(app)
      .post('/api/v1/payments/cash')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ invoiceId: inv.id, amount: 700, idempotencyKey: `adv-p2-${testSuffix}` });
    expect(pBal.status).toBe(201);
    expect(pBal.body.data.invoice.status).toBe('PAID');
    expect(pBal.body.data.invoice.outstandingBalance).toBe('0.00');
  });

  it('Phase 19 — Check-in, Token Generation, Queue Call Next & Doctor Consultation Start/Complete (Scenario 2)', async () => {
    const appt = await appointmentsService.createAppointment(
      { userId: superAdminUserId, organizationId: orgId, isSuperAdmin: true }, orgId,
      { branchId: branchDelhiId, patientId: patientRahulId, doctorId, consultationTypeId, slotId: slotId5, bookingSource: 'WALK_IN', paymentRequirementOverride: 'PAY_AT_CLINIC' },
      { requestId: 'wi1', ipAddress: null, userAgent: null },
    );
    const checkInRes = await request(app)
      .post(`/api/v1/appointments/${appt.id}/check-in`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ checkInMethod: 'UHID', generateTokenAndQueue: true });
    expect(checkInRes.status).toBe(200);
    expect(checkInRes.body.data.token.tokenNumber).toBeTruthy();
    const queueId = checkInRes.body.data.queueEntry.id;

    // Duplicate check-in MUST be rejected
    const dupCheckIn = await request(app)
      .post(`/api/v1/appointments/${appt.id}/check-in`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ checkInMethod: 'UHID' });
    expect(dupCheckIn.status).toBe(409);

    // Call next -> Doctor starts -> Doctor completes
    const called = await request(app)
      .post('/api/v1/queues/call-next')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ doctorId, branchId: branchDelhiId, date: appt.appointmentDate });
    expect(called.status).toBe(200);
    expect(called.body.data.called).toBe(true);

    const started = await request(app).post(`/api/v1/queues/${queueId}/start-consultation`).set('Authorization', `Bearer ${superAdminToken}`).send({});
    expect(started.status).toBe(200);
    expect(started.body.data.encounterId).toBeTruthy();

    const completed = await request(app).post(`/api/v1/queues/${queueId}/complete`).set('Authorization', `Bearer ${superAdminToken}`).send({});
    expect(completed.status).toBe(200);
    const finalAppt = await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } });
    expect(finalAppt.appointmentStatus).toBe('COMPLETED');
  });

  it('Phase 21 — provider failure leaves appointment & payment intact and tracks retries (Scenario 10)', async () => {
    communicationProviders.whatsapp = {
      isEnabled: true,
      providerName: 'MOCK_FAIL_WA',
      sendTemplate: () => Promise.resolve({ submitted: false, providerStatus: 'FAILED', providerName: 'MOCK_FAIL_WA', sanitizedError: 'MOCK_OUTAGE' }),
      verifyWebhookChallenge: () => null,
      verifyWebhookSignature: () => false,
    };
    const msg = await communicationOutboxService.enqueueMessage({
      organizationId: orgId, idempotencyKey: `fail-${testSuffix}`, channel: 'WHATSAPP', eventType: 'TEST_FAIL',
      recipientValue: '+919876543221', renderedText: 'Test outage message',
    });
    const run = await communicationOutboxService.processDueMessages(orgId, 200);
    expect(run.failed).toBeGreaterThanOrEqual(1);
    const updated = await prisma.communicationMessage.findUniqueOrThrow({ where: { id: msg.id } });
    expect(updated.status).toBe('FAILED');
    expect(updated.nextRetryAt).toBeTruthy();
  });

  it('Phase 18 — blocks receptionist from accessing confidential doctor clinical routes & unauthorized refund approval (Scenario 15)', async () => {
    const clinicalRes = await request(app)
      .get('/api/v1/doctor-encounters')
      .set('Authorization', `Bearer ${receptionistToken}`);
    expect([403, 404]).toContain(clinicalRes.status);

    // Public booking disabled by default fails closed
    const pubRes = await request(app).get('/api/v1/public/booking/branches');
    expect(pubRes.status).toBe(503);

    // Existing patient cross-branch search without creating duplicate (Scenario 3)
    const searchRes = await request(app)
      .get(`/api/v1/reception/patients?uhid=${patientRahulUhid}&branchId=${branchNoidaId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.patients[0].uhid).toBe(patientRahulUhid);
  });

  it('Phase 18–21 — free follow-up entitlement cannot be double-consumed concurrently (Scenario 13)', async () => {
    const ent = await prisma.doctorFollowUpEntitlement.create({
      data: {
        organizationId: orgId, doctorId, patientId: patientRahulId,
        originalEncounterId: crypto.randomUUID(),
        totalFreeAllowed: 1, freeConsumedCount: 0,
        validUntil: new Date(Date.now() + 14 * 86400_000),
      },
    });
    const r = await Promise.allSettled([
      appointmentsService.createAppointment(
        { userId: superAdminUserId, organizationId: orgId, isSuperAdmin: true }, orgId,
        { branchId: branchDelhiId, patientId: patientRahulId, doctorId, consultationTypeId, slotId: slotId6, bookingSource: 'FOLLOW_UP' },
        { requestId: 'fu1', ipAddress: null, userAgent: null },
      ),
      appointmentsService.createAppointment(
        { userId: superAdminUserId, organizationId: orgId, isSuperAdmin: true }, orgId,
        { branchId: branchDelhiId, patientId: patientRahulId, doctorId, consultationTypeId, slotId: slotId6, bookingSource: 'FOLLOW_UP' },
        { requestId: 'fu2', ipAddress: null, userAgent: null },
      ),
    ]);
    expect(r.filter((x) => x.status === 'fulfilled').length).toBe(1);
    const refreshed = await prisma.doctorFollowUpEntitlement.findUniqueOrThrow({ where: { id: ent.id } });
    expect(refreshed.freeConsumedCount).toBe(1);
  });
});
