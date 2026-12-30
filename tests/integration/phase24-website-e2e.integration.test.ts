import crypto from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { disconnectDatabase as DisconnectDatabaseFn, prisma as PrismaInstance } from '../../src/config/database.js';
import type { paymentGateway as PaymentGatewayInstance } from '../../src/modules/billing-management/payment-gateway.provider.js';
import type { generatePortalAccessToken as GeneratePortalAccessTokenFn } from '../../src/modules/patient-portal/portal-security/portal-token.js';
import type { hashPassword as HashPasswordFn } from '../../src/utils/password.js';
import type { generateAccessToken as GenerateAccessTokenFn } from '../../src/utils/token.js';
import { assertConnectedToTestDatabase } from '../helpers/test-db-guard.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL;
const HAS_SAFE_TEST_DB = (() => {
  if (!TEST_DB_URL) return false;
  try {
    return new URL(TEST_DB_URL).pathname.replace(/^\//, '').toLowerCase().includes('test');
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

describeDb('Phase 24 — Multi-Website Hub, Content, Medicine Store & Wellness Academy E2E', () => {
  let app: Express;
  let prisma: typeof PrismaInstance;
  let disconnectDatabase: typeof DisconnectDatabaseFn;
  let paymentGateway: typeof PaymentGatewayInstance;
  let hashPassword: typeof HashPasswordFn;
  let generateAccessToken: typeof GenerateAccessTokenFn;
  let generatePortalAccessToken: typeof GeneratePortalAccessTokenFn;

  const suffix = crypto.randomBytes(4).toString('hex');
  const validPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');

  let orgId = '';
  let superAdminUserId = '';
  let superAdminToken = '';
  let clinicAdminToken = '';
  let storeAdminToken = '';
  let academyAdminToken = '';

  let clinicWebsiteId = '';
  const clinicCode = `DRWC-${suffix.toUpperCase()}`;
  let storeWebsiteId = '';
  const storeCode = `DRWM-${suffix.toUpperCase()}`;
  let academyWebsiteId = '';
  const academyCode = `DRWA-${suffix.toUpperCase()}`;
  let autoimmuneWebsiteId = '';
  const autoimmuneCode = `DRWAI-${suffix.toUpperCase()}`;
  const autismCode = `DRWAU-${suffix.toUpperCase()}`;

  let storeCustomerToken = '';
  let storeGuestToken = '';
  let lastUnitProductId = '';
  let rxProductId = '';
  let expiredProductId = '';
  let storeOrderId = '';
  let storeGwOrderId = '';
  const storePayId = `pay_store_${suffix}`;

  let academyStudent1Token = '';
  let academyStudent2Token = '';
  let academyCourseId = '';
  let academyChapterId = '';
  let academyAssetId = '';
  let academyPurchaseId = '';
  let academyGwOrderId = '';
  let academyEnrolmentId = '';

  let portalToken = '';

  async function issueStaffToken(userId: string): Promise<string> {
    const sess = await prisma.authSession.create({
      data: { userId, expiresAt: new Date(Date.now() + 3600_000) },
    });
    return generateAccessToken({ userId, sessionId: sess.id }).token;
  }

  // Deterministic isolated test payment gateway adapter (NO live Razorpay calls!)
  const fakePayments = new Map<string, { orderId: string; amountPaise: number; currency: string }>();

  beforeAll(async () => {
    const dbMod = await import('../../src/config/database.js');
    prisma = dbMod.prisma;
    disconnectDatabase = dbMod.disconnectDatabase;
    await assertConnectedToTestDatabase(prisma);

    const appMod = await import('../../src/app.js');
    app = appMod.createApp();
    paymentGateway = (await import('../../src/modules/billing-management/payment-gateway.provider.js')).paymentGateway;
    hashPassword = (await import('../../src/utils/password.js')).hashPassword;
    generateAccessToken = (await import('../../src/utils/token.js')).generateAccessToken;
    generatePortalAccessToken = (await import('../../src/modules/patient-portal/portal-security/portal-token.js')).generatePortalAccessToken;

    paymentGateway.active = {
      providerName: 'TEST_ADAPTER',
      isEnabled: true,
      keyIdPublic: 'rzp_test_synthetic',
      createOrder(input) {
        const orderId = `order_test_${crypto.randomBytes(6).toString('hex')}`;
        fakePayments.set(orderId, { orderId, amountPaise: input.amountPaise, currency: input.currency });
        return Promise.resolve({ providerOrderId: orderId, amountPaise: input.amountPaise, currency: input.currency, status: 'created' });
      },
      verifyCheckoutSignature(params) {
        return params.signature === `valid_sig_${params.orderId}_${params.paymentId}`;
      },
      verifyWebhookSignature(_rawBody, signature) {
        return signature === 'valid_webhook_sig';
      },
      fetchPayment(providerPaymentId) {
        const matched = [...fakePayments.entries()].find(([oid]) => providerPaymentId.includes(oid) || true);
        const rec = fakePayments.get(storeGwOrderId && providerPaymentId === storePayId ? storeGwOrderId : academyGwOrderId) ?? matched?.[1];
        if (!rec) return Promise.reject(new Error('Fake payment order missing'));
        return Promise.resolve({
          providerPaymentId,
          providerOrderId: rec.orderId,
          amountPaise: rec.amountPaise,
          currency: rec.currency,
          status: 'captured' as const,
          method: 'upi',
        });
      },
      createRefund(params) {
        return Promise.resolve({
          providerRefundId: `rfnd_test_${crypto.randomBytes(5).toString('hex')}`,
          providerPaymentId: params.providerPaymentId,
          amountPaise: params.amountPaise,
          status: 'processed' as const,
        });
      },
    };

    const pwHash = await hashPassword('StrongTestPass!2026#999');
    const existingSa = await prisma.user.findFirst({ where: { isSuperAdmin: true, isActive: true } });
    const org = existingSa
      ? await prisma.organization.findUniqueOrThrow({ where: { id: existingSa.organizationId } })
      : await prisma.organization.create({
          data: {
            name: `Phase24 Test Org ${suffix}`,
            email: `p24org-${suffix}@test.local`,
            phone: '9876543210',
            address: 'Test Address',
            city: 'Ranchi',
            state: 'Jharkhand',
            country: 'India',
            postalCode: '834001',
          },
        });
    orgId = org.id;

    if (existingSa) {
      superAdminUserId = existingSa.id;
    } else {
      const sa = await prisma.user.create({
        data: { organizationId: orgId, fullName: 'SA', email: `sa-p24-${suffix}@test.local`, passwordHash: pwHash, isSuperAdmin: true, isActive: true },
      });
      superAdminUserId = sa.id;
    }
    superAdminToken = await issueStaffToken(superAdminUserId);

    const clinicUser = await prisma.user.create({
      data: { organizationId: orgId, fullName: 'Clinic Admin', email: `clinic-adm-${suffix}@test.local`, passwordHash: pwHash, isActive: true },
    });
    const storeUser = await prisma.user.create({
      data: { organizationId: orgId, fullName: 'Store Admin', email: `store-adm-${suffix}@test.local`, passwordHash: pwHash, isActive: true },
    });
    const academyUser = await prisma.user.create({
      data: { organizationId: orgId, fullName: 'Academy Admin', email: `acad-adm-${suffix}@test.local`, passwordHash: pwHash, isActive: true },
    });
    clinicAdminToken = await issueStaffToken(clinicUser.id);
    storeAdminToken = await issueStaffToken(storeUser.id);
    academyAdminToken = await issueStaffToken(academyUser.id);

    // Create a dummy patient portal account token for cross-realm test
    const portalMobile = `+9199${String(parseInt(suffix, 16) % 100000000).padStart(8, '0')}`;
    const portalAcc = await prisma.patientPortalAccount.create({
      data: { organizationId: orgId, normalizedMobile: portalMobile, status: 'ACTIVE' },
    });
    const portalSess = await prisma.patientPortalSession.create({
      data: { accountId: portalAcc.id, expiresAt: new Date(Date.now() + 3600_000) },
    });
    portalToken = generatePortalAccessToken({ accountId: portalAcc.id, sessionId: portalSess.id, organizationId: orgId }).token;
  });

  afterAll(async () => {
    paymentGateway.reset();
    await disconnectDatabase();
  });

  it('Website Hub — Scenario 1: Super Admin creates all 5 websites, prevents duplicate domains, assigns scoped admins', async () => {
    const create = async (body: Record<string, unknown>) =>
      request(app).post('/api/v1/website-hub/websites').set('Authorization', `Bearer ${superAdminToken}`).send(body);

    const w1 = await create({ websiteCode: clinicCode, websiteName: 'Dr. Rajeev Clinic', websiteType: 'CLINIC', primaryDomain: `clinic-${suffix}.test` });
    expect(w1.status).toBe(201);
    clinicWebsiteId = w1.body.data.id;

    // Duplicate domain rejected
    const dup = await create({ websiteCode: `DUP-${suffix}`, websiteName: 'Dup', websiteType: 'AWARENESS', primaryDomain: `CLINIC-${suffix}.test` });
    expect(dup.status).toBe(409);

    const w2 = await create({ websiteCode: storeCode, websiteName: 'Medicine Store', websiteType: 'MEDICINE_STORE', primaryDomain: `store-${suffix}.test` });
    expect(w2.status).toBe(201);
    storeWebsiteId = w2.body.data.id;

    const w3 = await create({ websiteCode: academyCode, websiteName: 'Wellness Academy', websiteType: 'WELLNESS_ACADEMY', primaryDomain: `academy-${suffix}.test` });
    expect(w3.status).toBe(201);
    academyWebsiteId = w3.body.data.id;

    const w4 = await create({ websiteCode: autoimmuneCode, websiteName: 'Autoimmune Disorder', websiteType: 'AWARENESS', primaryDomain: `autoimmune-${suffix}.test` });
    expect(w4.status).toBe(201);
    autoimmuneWebsiteId = w4.body.data.id;

    const w5 = await create({ websiteCode: autismCode, websiteName: 'Autism Awareness', websiteType: 'AWARENESS', primaryDomain: `autism-${suffix}.test` });
    expect(w5.status).toBe(201);

    // Assign scoped admins
    const clinicAdm = await prisma.user.findUniqueOrThrow({ where: { email: `clinic-adm-${suffix}@test.local` } });
    const storeAdm = await prisma.user.findUniqueOrThrow({ where: { email: `store-adm-${suffix}@test.local` } });
    const acadAdm = await prisma.user.findUniqueOrThrow({ where: { email: `acad-adm-${suffix}@test.local` } });

    await request(app)
      .post(`/api/v1/website-hub/websites/${clinicWebsiteId}/admins`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ userId: clinicAdm.id, capabilities: ['WEBSITE_HUB_READ', 'WEBSITE_BLOG_CREATE', 'WEBSITE_BLOG_PUBLISH', 'WEBSITE_EVENT_MANAGE', 'WEBSITE_GALLERY_MANAGE'] })
      .expect(200);

    await request(app)
      .post(`/api/v1/website-hub/websites/${storeWebsiteId}/admins`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ userId: storeAdm.id, capabilities: ['WEBSITE_HUB_READ', 'STORE_PRODUCT_MANAGE', 'STORE_CATEGORY_MANAGE', 'STORE_INVENTORY_MANAGE', 'STORE_ORDER_READ', 'STORE_ORDER_MANAGE', 'STORE_REFUND_APPROVE', 'STORE_SHIPMENT_MANAGE', 'STORE_REPORT_READ'] })
      .expect(200);

    await request(app)
      .post(`/api/v1/website-hub/websites/${academyWebsiteId}/admins`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ userId: acadAdm.id, capabilities: ['WEBSITE_HUB_READ', 'ACADEMY_COURSE_MANAGE', 'ACADEMY_COURSE_PUBLISH', 'ACADEMY_MEDIA_UPLOAD', 'ACADEMY_STUDENT_READ', 'ACADEMY_ENROLMENT_MANAGE', 'ACADEMY_REPORT_READ'] })
      .expect(200);

    // Sidebar selector returns only Clinic for Clinic Admin
    const sel = await request(app).get('/api/v1/website-hub/selector').set('Authorization', `Bearer ${clinicAdminToken}`).expect(200);
    expect(sel.body.data.websites).toHaveLength(1);
    expect(sel.body.data.websites[0].id).toBe(clinicWebsiteId);
  });

  it('Website Hub — Scenario 2: Clinic admin denied Academy private data', async () => {
    const res = await request(app)
      .get(`/api/v1/academy-admin/${academyWebsiteId}/students`)
      .set('Authorization', `Bearer ${clinicAdminToken}`);
    expect(res.status).toBe(403);
  });

  it('Content — Scenarios 3-6: Blog isolation, HTML sanitization, Gallery, Clinic Events vs Awareness Event rejection', async () => {
    // Clinic creates & publishes blog with XSS payload
    const blogRes = await request(app)
      .post(`/api/v1/website-hub/blogs/${clinicWebsiteId}`)
      .set('Authorization', `Bearer ${clinicAdminToken}`)
      .send({
        title: 'Clinic Holistic Health Guide',
        detailedContent: '<p>Safe content</p><script>alert(1)</script>',
        authorName: 'Dr. Synthetic Author',
      })
      .expect(201);
    expect(blogRes.body.data.detailedContent).not.toContain('<script');

    await request(app)
      .post(`/api/v1/website-hub/blogs/${clinicWebsiteId}/${blogRes.body.data.id}/publish`)
      .set('Authorization', `Bearer ${clinicAdminToken}`)
      .expect(200);

    // Visible on Clinic
    const clinicPub = await request(app).get(`/api/v1/public/websites/${clinicCode}/blogs`).expect(200);
    expect(clinicPub.body.data.items.some((b: { id: string }) => b.id === blogRes.body.data.id)).toBe(true);

    // NOT visible on Autism website
    const autismPub = await request(app).get(`/api/v1/public/websites/${autismCode}/blogs`).expect(200);
    expect(autismPub.body.data.items).toHaveLength(0);

    // Gallery created independently on Autoimmune
    const gal = await request(app)
      .post(`/api/v1/website-hub/gallery/${autoimmuneWebsiteId}/albums`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ name: 'Awareness Drive 2027' })
      .expect(201);
    await request(app)
      .patch(`/api/v1/website-hub/gallery/${autoimmuneWebsiteId}/albums/${gal.body.data.id}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'PUBLISHED' })
      .expect(200);

    const autismGal = await request(app).get(`/api/v1/public/websites/${autismCode}/gallery`).expect(200);
    expect(autismGal.body.data.items).toHaveLength(0);

    // Clinic Event succeeds
    const evt = await request(app)
      .post(`/api/v1/website-hub/events/${clinicWebsiteId}`)
      .set('Authorization', `Bearer ${clinicAdminToken}`)
      .send({
        title: 'Wellness Camp 2027',
        fullDescription: '<p>Synthetic camp</p>',
        eventDate: '2027-06-15',
        startTime: '10:00',
        endTime: '14:00',
        eventMode: 'OFFLINE',
        city: 'Ranchi',
      })
      .expect(201);
    await request(app)
      .patch(`/api/v1/website-hub/events/${clinicWebsiteId}/${evt.body.data.id}/status`)
      .set('Authorization', `Bearer ${clinicAdminToken}`)
      .send({ status: 'PUBLISHED' })
      .expect(200);

    // Awareness website attempting Event management MUST be rejected!
    const deniedEvt = await request(app)
      .post(`/api/v1/website-hub/events/${autoimmuneWebsiteId}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ title: 'Blocked', fullDescription: 'No', eventDate: '2027-06-15', startTime: '10:00' });
    expect(deniedEvt.status).toBe(403);
  });

  it('Medicine Store — Scenarios 8-16: Bulk 400-product import, guest cart merge, overselling guard, expired & Rx guards, invoice & refund', async () => {
    // 1. Bulk import 400 synthetic products + 2 invalid rows (duplicate SKU & bad price)
    const rows = Array.from({ length: 400 }, (_, i) => ({
      rowNumber: i + 2,
      productName: `Synthetic Product ${suffix}-${i + 1}`,
      productPrice: '200',
      productSellingPrice: '150',
      productDescription: 'Synthetic catalog item',
      productImages: i === 0 ? '' : `img-${i + 1}.webp`, // row 2 missing image warning
      productUsage: 'Per label',
      sku: `BLK-${suffix.toUpperCase()}-${String(i + 1).padStart(4, '0')}`,
      stock: '10',
      productStatus: 'ACTIVE',
    }));
    rows.push({
      rowNumber: 402,
      productName: 'Dup SKU',
      productPrice: '100',
      productSellingPrice: '90',
      productDescription: 'Duplicate',
      productImages: 'x.webp',
      productUsage: 'Per label',
      sku: `BLK-${suffix.toUpperCase()}-0001`,
      stock: '5',
      productStatus: 'DRAFT',
    });
    rows.push({
      rowNumber: 403,
      productName: 'Invalid Price',
      productPrice: '100',
      productSellingPrice: '150',
      productDescription: 'Bad price',
      productImages: 'x.webp',
      productUsage: 'Per label',
      sku: `BAD-${suffix.toUpperCase()}`,
      stock: '5',
      productStatus: 'DRAFT',
    });

    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Products');
    ws.addRow(['Product Name', 'Product Price', 'Product Selling Price', 'Product Description', 'Product Images', 'Product Usage', 'SKU', 'Stock', 'Product Status']);
    for (let i = 0; i < 400; i++) {
      ws.addRow([
        `Synthetic Product ${suffix}-${i + 1}`,
        200,
        150,
        'Synthetic catalog item',
        i === 0 ? '' : `img-${i + 1}.webp`, // row 2 missing image warning
        'Per label',
        `BLK-${suffix.toUpperCase()}-${String(i + 1).padStart(4, '0')}`,
        10,
        'ACTIVE',
      ]);
    }
    ws.addRow(['Dup SKU', 100, 90, 'Duplicate', 'x.webp', 'Per label', `BLK-${suffix.toUpperCase()}-0001`, 5, 'DRAFT']);
    ws.addRow(['Invalid Price', 100, 150, 'Bad price', 'x.webp', 'Per label', `BAD-${suffix.toUpperCase()}`, 5, 'DRAFT']);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const preview = await request(app)
      .post(`/api/v1/store-admin/${storeWebsiteId}/products/bulk-import/preview`)
      .set('Authorization', `Bearer ${storeAdminToken}`)
      .field('idempotencyKey', `imp-${suffix}`)
      .attach('file', xlsxBuf, {
        filename: '400-products.xlsx',
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .expect(201);

    expect(preview.body.data.job.totalRows).toBe(402);
    expect(preview.body.data.job.errorRows).toBe(2);
    expect(preview.body.data.job.warningRows).toBe(1);

    const confirm = await request(app)
      .post(`/api/v1/store-admin/${storeWebsiteId}/products/bulk-import/${preview.body.data.job.id}/confirm`)
      .set('Authorization', `Bearer ${storeAdminToken}`)
      .expect(200);
    expect(confirm.body.data.job.importedRows).toBe(400);

    // 2. Create 1-unit product, Rx product, and expired product
    const pLast = await request(app)
      .post(`/api/v1/store-admin/${storeWebsiteId}/products`)
      .set('Authorization', `Bearer ${storeAdminToken}`)
      .send({ name: 'Last Unit Formula', sku: `LAST-${suffix}`, originalPrice: 500, sellingPrice: 400, stockQuantity: 1, status: 'ACTIVE' })
      .expect(201);
    lastUnitProductId = pLast.body.data.id;

    const pRx = await request(app)
      .post(`/api/v1/store-admin/${storeWebsiteId}/products`)
      .set('Authorization', `Bearer ${storeAdminToken}`)
      .send({ name: 'Rx Only Item', sku: `RX-${suffix}`, originalPrice: 500, sellingPrice: 400, stockQuantity: 5, prescriptionRequired: true, status: 'ACTIVE' })
      .expect(201);
    rxProductId = pRx.body.data.id;

    const pExp = await request(app)
      .post(`/api/v1/store-admin/${storeWebsiteId}/products`)
      .set('Authorization', `Bearer ${storeAdminToken}`)
      .send({ name: 'Expired Batch Item', sku: `EXP-${suffix}`, originalPrice: 500, sellingPrice: 400, stockQuantity: 5, expiryTrackingRequired: true, status: 'ACTIVE' })
      .expect(201);
    expiredProductId = pExp.body.data.id;

    await request(app)
      .post(`/api/v1/store-admin/${storeWebsiteId}/inventory/batches`)
      .set('Authorization', `Bearer ${storeAdminToken}`)
      .send({ productId: expiredProductId, batchNumber: 'OLD-1', expiryDate: '2020-01-01', quantity: 5 })
      .expect(201);

    // 3. Guest session adds product -> Customer signup & login merges cart!
    const gs = await request(app).post('/api/v1/store/auth/guest-session').set('X-Website-Code', storeCode).expect(201);
    storeGuestToken = gs.body.data.guestToken;

    await request(app)
      .post('/api/v1/store/cart/items')
      .set('X-Website-Code', storeCode)
      .set('X-Guest-Token', storeGuestToken)
      .send({ productId: lastUnitProductId, quantity: 1 })
      .expect(200);

    await request(app)
      .post('/api/v1/store/auth/signup')
      .set('X-Website-Code', storeCode)
      .send({ fullName: 'Buyer One', email: `buyer1-${suffix}@test.local`, password: 'StrongBuyerPass!2026#1' })
      .expect(201);

    const loginMerge = await request(app)
      .post('/api/v1/store/auth/login')
      .set('X-Website-Code', storeCode)
      .set('X-Guest-Token', storeGuestToken)
      .send({ email: `buyer1-${suffix}@test.local`, password: 'StrongBuyerPass!2026#1' })
      .expect(200);
    storeCustomerToken = loginMerge.body.data.accessToken;
    expect(loginMerge.body.data.mergedCart.mergedItems).toBe(1);

    // 4. Checkout via Razorpay reserves the final unit!
    const chk1 = await request(app)
      .post('/api/v1/store/checkout')
      .set('X-Website-Code', storeCode)
      .set('Authorization', `Bearer ${storeCustomerToken}`)
      .send({
        paymentMethod: 'RAZORPAY',
        idempotencyKey: `chk1-${suffix}`,
        shippingAddress: { fullName: 'Buyer One', mobile: '9876543210', addressLine1: '10 Demo Rd', city: 'Ranchi', state: 'JH', pincode: '834001' },
      })
      .expect(201);
    storeOrderId = chk1.body.data.order.id;
    storeGwOrderId = chk1.body.data.gatewayOrder.providerOrderId;

    // 5. Second buyer CANNOT buy final reserved unit (prevents overselling!)
    const gs2 = await request(app).post('/api/v1/store/auth/guest-session').set('X-Website-Code', storeCode).expect(201);
    const oversell = await request(app)
      .post('/api/v1/store/cart/items')
      .set('X-Website-Code', storeCode)
      .set('X-Guest-Token', gs2.body.data.guestToken)
      .send({ productId: lastUnitProductId, quantity: 1 });
    expect(oversell.status).toBe(409);

    // 6. Verify payment twice -> stock deducted EXACTLY ONCE!
    const payBody = { orderId: storeGwOrderId, paymentId: storePayId, signature: `valid_sig_${storeGwOrderId}_${storePayId}` };
    await request(app).post('/api/v1/store/payments/verify').set('X-Website-Code', storeCode).send(payBody).expect(200);
    const replay = await request(app).post('/api/v1/store/payments/verify').set('X-Website-Code', storeCode).send(payBody).expect(200);
    expect(replay.body.data.idempotentReplay).toBe(true);

    const pAfter = await prisma.storeProduct.findUniqueOrThrow({ where: { id: lastUnitProductId } });
    expect(pAfter.stockQuantity).toBe(0);
    expect(pAfter.soldQuantity).toBe(1);

    // 7. Download customer invoice PDF
    const invPdf = await request(app)
      .get(`/api/v1/store/orders/${storeOrderId}/invoice`)
      .set('X-Website-Code', storeCode)
      .set('Authorization', `Bearer ${storeCustomerToken}`)
      .expect(200);
    expect(invPdf.headers['content-type']).toContain('application/pdf');

    // 8. Expired product checkout blocked
    const gs3 = await request(app).post('/api/v1/store/auth/guest-session').set('X-Website-Code', storeCode).expect(201);
    await request(app).post('/api/v1/store/cart/items').set('X-Website-Code', storeCode).set('X-Guest-Token', gs3.body.data.guestToken).send({ productId: expiredProductId, quantity: 1 }).expect(200);
    const expChk = await request(app)
      .post('/api/v1/store/checkout')
      .set('X-Website-Code', storeCode)
      .set('X-Guest-Token', gs3.body.data.guestToken)
      .send({ paymentMethod: 'COD', idempotencyKey: `exp-${suffix}`, shippingAddress: { fullName: 'G', mobile: '9999999999', addressLine1: 'X', city: 'Y', state: 'Z', pincode: '834001' } });
    expect(expChk.status).toBe(409);

    // 9. Rx-required online sale fail-closed
    const gs4 = await request(app).post('/api/v1/store/auth/guest-session').set('X-Website-Code', storeCode).expect(201);
    await request(app).post('/api/v1/store/cart/items').set('X-Website-Code', storeCode).set('X-Guest-Token', gs4.body.data.guestToken).send({ productId: rxProductId, quantity: 1 }).expect(200);
    const rxChk = await request(app)
      .post('/api/v1/store/checkout')
      .set('X-Website-Code', storeCode)
      .set('X-Guest-Token', gs4.body.data.guestToken)
      .send({ paymentMethod: 'COD', idempotencyKey: `rx-${suffix}`, shippingAddress: { fullName: 'G', mobile: '9999999999', addressLine1: 'X', city: 'Y', state: 'Z', pincode: '834001' } });
    expect(rxChk.status).toBe(403);

    // 10. Excess refund blocked
    const excessRef = await request(app)
      .post(`/api/v1/store-admin/${storeWebsiteId}/orders/${storeOrderId}/refunds`)
      .set('Authorization', `Bearer ${storeAdminToken}`)
      .send({ requestedAmount: 99999, reason: 'Excess test', idempotencyKey: `xref-${suffix}` });
    expect(excessRef.status).toBe(409);
  });

  it('Academy — Scenarios 17-25: Signup, unpaid denial, purchase, duplicate callback, cross-student isolation, expiry, refund & public media block', async () => {
    // Admin creates course -> module -> chapter -> private PDF asset
    const course = await request(app)
      .post(`/api/v1/academy-admin/${academyWebsiteId}/courses`)
      .set('Authorization', `Bearer ${academyAdminToken}`)
      .send({ title: 'Intro to Homoeopathy', language: 'Hindi', originalPrice: 4999, sellingPrice: 2999, validityUnit: 'DAYS', validityValue: 365 })
      .expect(201);
    academyCourseId = course.body.data.id;

    await request(app)
      .patch(`/api/v1/academy-admin/${academyWebsiteId}/courses/${academyCourseId}/status`)
      .set('Authorization', `Bearer ${academyAdminToken}`)
      .send({ status: 'PUBLISHED' })
      .expect(200);

    const mod = await request(app)
      .post(`/api/v1/academy-admin/${academyWebsiteId}/courses/${academyCourseId}/modules`)
      .set('Authorization', `Bearer ${academyAdminToken}`)
      .send({ title: 'Module 1: Basics' })
      .expect(201);

    const ch = await request(app)
      .post(`/api/v1/academy-admin/${academyWebsiteId}/modules/${mod.body.data.id}/chapters`)
      .set('Authorization', `Bearer ${academyAdminToken}`)
      .send({ title: 'Chapter 1: Handbook', contentType: 'PDF' })
      .expect(201);
    academyChapterId = ch.body.data.id;

    const up = await request(app)
      .post(`/api/v1/academy-admin/${academyWebsiteId}/chapters/${academyChapterId}/assets`)
      .set('Authorization', `Bearer ${academyAdminToken}`)
      .field('kind', 'PDF')
      .field('title', 'Course Handbook PDF')
      .attach('file', validPdfBuffer, { filename: 'handbook.pdf', contentType: 'application/pdf' })
      .expect(201);
    academyAssetId = up.body.data.id;

    // Student 1 & Student 2 sign up
    const s1 = await request(app)
      .post('/api/v1/academy/auth/signup')
      .set('X-Website-Code', academyCode)
      .send({ fullName: 'Rahul Kumar', email: `s1-${suffix}@test.local`, password: 'StrongStudentPass!2026#1' })
      .expect(201);
    academyStudent1Token = s1.body.data.accessToken;

    const s2 = await request(app)
      .post('/api/v1/academy/auth/signup')
      .set('X-Website-Code', academyCode)
      .send({ fullName: 'Other Student', email: `s2-${suffix}@test.local`, password: 'StrongStudentPass!2026#2' })
      .expect(201);
    academyStudent2Token = s2.body.data.accessToken;

    // Unpaid student DENIED access to protected PDF asset
    const deniedUnpaid = await request(app)
      .get(`/api/v1/academy/content/assets/${academyAssetId}`)
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent1Token}`);
    expect(deniedUnpaid.status).toBe(403);

    // Private course PDF CANNOT be accessed via public media route!
    const deniedPub = await request(app).get(`/api/v1/public/media/${academyAssetId}`);
    expect(deniedPub.status).toBe(404);

    // Student 1 purchases course
    const pur = await request(app)
      .post('/api/v1/academy/purchases')
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent1Token}`)
      .send({ courseId: academyCourseId, idempotencyKey: `ap-${suffix}` })
      .expect(201);
    academyPurchaseId = pur.body.data.purchase.id;
    academyGwOrderId = pur.body.data.gatewayOrder.providerOrderId;

    const payId = `pay_acad_${suffix}`;
    const ver1 = await request(app)
      .post('/api/v1/academy/payments/verify')
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent1Token}`)
      .send({ orderId: academyGwOrderId, paymentId: payId, signature: `valid_sig_${academyGwOrderId}_${payId}` })
      .expect(200);
    academyEnrolmentId = ver1.body.data.enrolment.id;

    // Duplicate payment callback does NOT create duplicate enrolment or extend expiry
    const ver2 = await request(app)
      .post('/api/v1/academy/payments/verify')
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent1Token}`)
      .send({ orderId: academyGwOrderId, paymentId: payId, signature: `valid_sig_${academyGwOrderId}_${payId}` })
      .expect(200);
    expect(ver2.body.data.idempotentReplay).toBe(true);
    expect(ver2.body.data.enrolment.id).toBe(academyEnrolmentId);

    // Student 1 NOW gets access & updates progress
    await request(app)
      .get(`/api/v1/academy/content/assets/${academyAssetId}`)
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent1Token}`)
      .expect(200);

    const prog = await request(app)
      .post('/api/v1/academy/progress')
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent1Token}`)
      .send({ courseId: academyCourseId, chapterId: academyChapterId, markCompleted: true })
      .expect(200);
    expect(Number(prog.body.data.enrolment.progressPercent)).toBe(100);

    // Student 2 STILL denied Student 1's course content!
    const deniedS2 = await request(app)
      .get(`/api/v1/academy/content/assets/${academyAssetId}`)
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent2Token}`);
    expect(deniedS2.status).toBe(403);

    // Expired enrolment stops access IMMEDIATELY (live timestamp check!)
    await prisma.academyEnrolment.update({
      where: { id: academyEnrolmentId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const deniedExp = await request(app)
      .get(`/api/v1/academy/content/assets/${academyAssetId}`)
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent1Token}`);
    expect(deniedExp.status).toBe(403);
    expect(deniedExp.body.code).toBe('COURSE_ACCESS_EXPIRED');

    // Refund revokes course access
    await prisma.academyEnrolment.update({
      where: { id: academyEnrolmentId },
      data: { accessStatus: 'ACTIVE', expiresAt: new Date(Date.now() + 86400_000) },
    });
    await request(app)
      .post(`/api/v1/academy-admin/${academyWebsiteId}/purchases/${academyPurchaseId}/refund`)
      .set('Authorization', `Bearer ${academyAdminToken}`)
      .send({ reason: 'Student requested refund', idempotencyKey: `aref-${suffix}` })
      .expect(200);

    const deniedRef = await request(app)
      .get(`/api/v1/academy/content/assets/${academyAssetId}`)
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${academyStudent1Token}`);
    expect(deniedRef.status).toBe(403);
  });

  it('Security — Scenarios 26-28: Cross-realm token isolation across Store, Academy, Patient Portal, and ERP Admin', async () => {
    // Store token cannot authorize Academy routes
    const sToA = await request(app)
      .get('/api/v1/academy/my-courses')
      .set('X-Website-Code', academyCode)
      .set('Authorization', `Bearer ${storeCustomerToken}`);
    expect(sToA.status).toBe(401);

    // Academy token cannot access ERP admin routes
    const aToErp = await request(app)
      .get('/api/v1/website-hub/websites')
      .set('Authorization', `Bearer ${academyStudent1Token}`);
    expect(aToErp.status).toBe(401);

    // Patient Portal token cannot access Medicine Store private orders
    const pToS = await request(app)
      .get('/api/v1/store/orders')
      .set('X-Website-Code', storeCode)
      .set('Authorization', `Bearer ${portalToken}`);
    expect(pToS.status).toBe(401);
  });

  it('Background Jobs & Dashboard — runs locked Website Hub jobs and returns dashboard metrics', async () => {
    const { websiteJobsService } = await import('../../src/modules/website-hub/website-jobs.service.js');
    const results = await websiteJobsService.runAll(orgId, false);
    expect(results.every((r) => r.acquired)).toBe(true);

    const dash = await request(app)
      .get('/api/v1/website-hub/dashboard?preset=LAST_30_DAYS')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    expect(dash.body.data.summary.totalWebsites).toBeGreaterThanOrEqual(5);
  });
});
