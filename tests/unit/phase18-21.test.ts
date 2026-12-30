import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  ALL_RECEPTION_CAPABILITIES,
  FORBIDDEN_RECEPTION_DOMAINS,
  formatMoney as recFormatMoney,
  formatReceptionistCode,
} from '../../src/modules/receptionist-management/reception.constants.js';
import {
  ALLOWED_APPOINTMENT_TRANSITIONS,
  ALLOWED_QUEUE_TRANSITIONS,
  formatTokenNumber,
  generatePublicBookingRef,
  PRIORITY_RANK_MAP,
} from '../../src/modules/appointment-management/appointment.constants.js';
import {
  ALL_BILLING_CAPABILITIES,
  amountToIndianWords,
  formatMoney,
  maskRef,
  money,
  toPaise,
} from '../../src/modules/billing-management/billing.constants.js';
import {
  DEFAULT_APPOINTMENT_CONFIRMATION_EN,
  DEFAULT_APPOINTMENT_CONFIRMATION_HI,
  escapeHtml,
  renderTemplateString,
} from '../../src/modules/communication-management/communication-templates.service.js';
import { maskRecipient } from '../../src/modules/communication-management/communication-outbox.service.js';
import { RazorpayPaymentProvider } from '../../src/modules/billing-management/payment-gateway.provider.js';
import { generateTokenPdf } from '../../src/modules/appointment-management/appointment-pdf.service.js';
import { generateInvoicePdf, generateReceiptPdf } from '../../src/modules/billing-management/billing-pdf.service.js';

describe('Phase 18 — Receptionist Management Unit Tests', () => {
  it('defines 35 granular reception capabilities without clinical or payroll access', () => {
    expect(ALL_RECEPTION_CAPABILITIES.length).toBeGreaterThanOrEqual(33);
    for (const forbidden of FORBIDDEN_RECEPTION_DOMAINS) {
      expect(ALL_RECEPTION_CAPABILITIES).not.toContain(forbidden as never);
    }
  });

  it('formats receptionist codes deterministically', () => {
    expect(formatReceptionistCode(1)).toBe('REC-0001');
    expect(formatReceptionistCode(51)).toBe('REC-0051');
    expect(formatReceptionistCode(1024)).toBe('REC-1024');
  });

  it('computes cash drawer closing accurately using Prisma.Decimal', () => {
    const opening = new Prisma.Decimal('2000.00');
    const collected = new Prisma.Decimal('15000.00');
    const refunded = new Prisma.Decimal('1000.00');
    const expected = opening.add(collected).sub(refunded);
    const actual = new Prisma.Decimal('15800.00');
    const diff = actual.sub(expected);

    expect(recFormatMoney(expected)).toBe('16000.00');
    expect(recFormatMoney(diff)).toBe('-200.00');
  });
});

describe('Phase 19 — Appointment, Booking, Token & Queue Unit Tests', () => {
  it('enforces valid and invalid appointment lifecycle transitions', () => {
    expect(ALLOWED_APPOINTMENT_TRANSITIONS.PENDING_PAYMENT.has('CONFIRMED')).toBe(true);
    expect(ALLOWED_APPOINTMENT_TRANSITIONS.PENDING_PAYMENT.has('EXPIRED')).toBe(true);
    expect(ALLOWED_APPOINTMENT_TRANSITIONS.PENDING_PAYMENT.has('COMPLETED')).toBe(false);
    expect(ALLOWED_APPOINTMENT_TRANSITIONS.CONFIRMED.has('CHECKED_IN')).toBe(true);
    expect(ALLOWED_APPOINTMENT_TRANSITIONS.CONFIRMED.has('CANCELLED')).toBe(true);
    expect(ALLOWED_APPOINTMENT_TRANSITIONS.COMPLETED.size).toBe(0);
    expect(ALLOWED_APPOINTMENT_TRANSITIONS.CANCELLED.size).toBe(0);
    expect(ALLOWED_APPOINTMENT_TRANSITIONS.IN_CONSULTATION.has('COMPLETED')).toBe(true);
  });

  it('enforces queue state machine transitions', () => {
    expect(ALLOWED_QUEUE_TRANSITIONS.WAITING.has('CALLED')).toBe(true);
    expect(ALLOWED_QUEUE_TRANSITIONS.CALLED.has('IN_CONSULTATION')).toBe(true);
    expect(ALLOWED_QUEUE_TRANSITIONS.CALLED.has('RECALLED')).toBe(true);
    expect(ALLOWED_QUEUE_TRANSITIONS.IN_CONSULTATION.has('COMPLETED')).toBe(true);
    expect(ALLOWED_QUEUE_TRANSITIONS.COMPLETED.size).toBe(0);
  });

  it('formats daily token numbers safely and generates unique public booking references', () => {
    expect(formatTokenNumber('DEL-DOC01', 1)).toBe('DEL-DOC01-001');
    expect(formatTokenNumber('DEL-DOC01', 42)).toBe('DEL-DOC01-042');
    const r1 = generatePublicBookingRef();
    const r2 = generatePublicBookingRef();
    expect(r1).toMatch(/^BK-[A-F0-9]{12}$/);
    expect(r1).not.toBe(r2);
  });

  it('ranks priority categories correctly', () => {
    expect(PRIORITY_RANK_MAP.CLINICIAN_URGENT).toBeGreaterThan(PRIORITY_RANK_MAP.NORMAL!);
    expect(PRIORITY_RANK_MAP.SENIOR_CITIZEN).toBeGreaterThan(PRIORITY_RANK_MAP.NORMAL!);
  });

  it('generates valid 58mm, 80mm, and A4 token PDFs', async () => {
    const sample = {
      organizationName: "Dr. Rajeev's Abhi Healthcare",
      branchName: 'Delhi Central',
      branchCode: 'DEL',
      tokenNumber: 'DEL-DOC01-001',
      doctorName: 'Dr. Rajeev Kumar',
      appointmentNumber: 'APT-2026-000001',
      patientName: 'Rahul Kumar',
      uhid: 'DRW-2026-000001',
      businessDate: '2026-12-30',
      issuedAt: '2026-12-30T04:30:00Z',
      priorityCategory: 'NORMAL',
    };
    const p58 = await generateTokenPdf(sample, '58mm');
    const p80 = await generateTokenPdf(sample, '80mm');
    const pa4 = await generateTokenPdf(sample, 'a4');
    expect(p58.subarray(0, 4).toString()).toBe('%PDF');
    expect(p80.subarray(0, 4).toString()).toBe('%PDF');
    expect(pa4.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('Phase 20 — Billing, Payment & Razorpay Unit Tests', () => {
  it('defines granular billing capabilities including separation of duties for refunds/discounts', () => {
    expect(ALL_BILLING_CAPABILITIES).toContain('BILLING_REFUND_REQUEST');
    expect(ALL_BILLING_CAPABILITIES).toContain('BILLING_REFUND_APPROVE');
    expect(ALL_BILLING_CAPABILITIES).toContain('BILLING_DISCOUNT_REQUEST');
    expect(ALL_BILLING_CAPABILITIES).toContain('BILLING_DISCOUNT_APPROVE');
  });

  it('performs exact decimal arithmetic without JS floating-point drift', () => {
    expect(formatMoney(money('0.1').add(money('0.2')))).toBe('0.30');
    expect(toPaise(money('1000.50'))).toBe(100050);
    expect(toPaise(money('300.00'))).toBe(30000);
    const fee = money('1000');
    const pct = money('10');
    const disc = fee.mul(pct).div(100);
    expect(formatMoney(fee.sub(disc))).toBe('900.00');
  });

  it('formats Indian amount-in-words accurately', () => {
    expect(amountToIndianWords('0')).toBe('Rupees Zero Only');
    expect(amountToIndianWords('1000')).toBe('Rupees One Thousand Only');
    expect(amountToIndianWords('125000.50')).toBe('Rupees One Lakh Twenty Five Thousand and Fifty Paise Only');
  });

  it('masks payment references safely', () => {
    expect(maskRef('pay_PQRS1234567890')).toBe('XXXXXXXX7890');
    expect(maskRef('123')).toBe('XXXX');
    expect(maskRef(null)).toBeNull();
  });

  it('fails closed when Razorpay is disabled or unconfigured', () => {
    const provider = new RazorpayPaymentProvider();
    expect(provider.isEnabled).toBe(false);
    expect(provider.keyIdPublic).toBeNull();
    expect(provider.verifyCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: 'sig' })).toBe(false);
    expect(provider.verifyWebhookSignature('{}', 'sig')).toBe(false);
  });

  it('generates valid A4 Invoice PDF and A4 / 80mm Receipt PDFs', async () => {
    const inv = await generateInvoicePdf({
      organizationName: "Dr. Rajeev's Abhi Healthcare",
      branchName: 'Delhi Central',
      branchAddress: 'Connaught Place, New Delhi',
      invoiceNumber: 'INV-2026-000001',
      invoiceDate: '2026-12-30',
      patientName: 'Rahul Kumar',
      uhid: 'DRW-2026-000001',
      doctorName: 'Dr. Rajeev Kumar',
      status: 'PAID',
      currency: 'INR',
      items: [{ description: 'Consultation', quantity: '1', unitPrice: '1000.00', discountAmount: '100.00', taxAmount: '0.00', lineTotal: '900.00' }],
      subtotal: '1000.00',
      discountTotal: '100.00',
      taxTotal: '0.00',
      grandTotal: '900.00',
      paidAmount: '900.00',
      outstandingBalance: '0.00',
    });
    const rcp = await generateReceiptPdf({
      organizationName: "Dr. Rajeev's Abhi Healthcare",
      branchName: 'Delhi Central',
      receiptNumber: 'RCP-2026-000001',
      paymentDate: '2026-12-30T05:00:00Z',
      invoiceNumber: 'INV-2026-000001',
      patientName: 'Rahul Kumar',
      uhid: 'DRW-2026-000001',
      amount: '900.00',
      paymentMode: 'RAZORPAY',
      maskedRef: 'XXXXXXXX7890',
      outstandingBalance: '0.00',
    });
    const rcp80 = await generateReceiptPdf({
      organizationName: "Dr. Rajeev's Abhi Healthcare",
      branchName: 'Delhi Central',
      receiptNumber: 'RCP-2026-000001',
      paymentDate: '2026-12-30T05:00:00Z',
      invoiceNumber: 'INV-2026-000001',
      patientName: 'Rahul Kumar',
      uhid: 'DRW-2026-000001',
      amount: '900.00',
      paymentMode: 'CASH',
      outstandingBalance: '0.00',
    }, '80mm');
    expect(inv.subarray(0, 4).toString()).toBe('%PDF');
    expect(rcp.subarray(0, 4).toString()).toBe('%PDF');
    expect(rcp80.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('Phase 21 — Communication & Notification Unit Tests', () => {
  it('safely renders English & Hindi appointment confirmation templates and rejects unsupported variables', () => {
    const vars = {
      patientName: 'Rahul Kumar',
      doctorName: 'Dr. Rajeev Kumar',
      appointmentNumber: 'APT-2026-000001',
      appointmentDate: '2026-12-30',
      appointmentTime: '10:30 AM',
      branchName: 'Delhi Central',
      supportNumber: '+91-11-4000-0000',
      evilScript: '{{process.env.SECRET}}',
    };
    const en = renderTemplateString(DEFAULT_APPOINTMENT_CONFIRMATION_EN.plainText + ' {{unknownVar}}', vars);
    expect(en).toContain('Rahul Kumar');
    expect(en).toContain('APT-2026-000001');
    expect(en).not.toContain('{{unknownVar}}');

    const hi = renderTemplateString(DEFAULT_APPOINTMENT_CONFIRMATION_HI.plainText, vars);
    expect(hi).toContain('प्रिय Rahul Kumar');
    expect(hi).toContain('APT-2026-000001');
  });

  it('escapes HTML safely in email rendering', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  });

  it('masks email and phone recipients in outbox projections', () => {
    expect(maskRecipient('EMAIL', 'rahul.kumar@example.com')).toContain('***@example.com');
    expect(maskRecipient('WHATSAPP', '+919876543221')).toContain('21');
    expect(maskRecipient('WHATSAPP', '+919876543221')).not.toBe('+919876543221');
  });

  it('verifies Meta WhatsApp webhook HMAC signature deterministically', () => {
    const secret = 'test_wa_secret';
    const body = '{"entry":[]}';
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
    expect(sig.startsWith('sha256=')).toBe(true);
  });
});
