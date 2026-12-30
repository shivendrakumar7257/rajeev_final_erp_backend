import type { BillingCapability } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import {
  addDaysIso,
  buildPagination,
  csvEscapeFormulaSafe,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isPgCheckError,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
  toDecimal,
  UUID_REGEX,
} from '../doctor-management/doctor.constants.js';

export {
  addDaysIso,
  buildPagination,
  csvEscapeFormulaSafe,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isPgCheckError,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
  toDecimal,
  UUID_REGEX,
};

export const DEFAULT_BILLING_CURRENCY = 'INR';
export const DEFAULT_BILLING_TIMEZONE = 'Asia/Kolkata';

export const ALL_BILLING_CAPABILITIES: readonly BillingCapability[] = [
  'BILLING_CONFIG_MANAGE',
  'BILLING_FEE_PREVIEW',
  'BILLING_INVOICE_CREATE',
  'BILLING_INVOICE_READ',
  'BILLING_INVOICE_ISSUE',
  'BILLING_INVOICE_VOID',
  'BILLING_PAYMENT_COLLECT',
  'BILLING_PAYMENT_READ',
  'BILLING_PAYMENT_VERIFY',
  'BILLING_RECEIPT_PRINT',
  'BILLING_DISCOUNT_REQUEST',
  'BILLING_DISCOUNT_APPROVE',
  'BILLING_REFUND_REQUEST',
  'BILLING_REFUND_APPROVE',
  'BILLING_REFUND_PROCESS',
  'BILLING_CREDIT_NOTE_MANAGE',
  'BILLING_CASH_ADJUST',
  'BILLING_RECONCILE',
  'BILLING_REPORT_READ',
  'BILLING_REPORT_EXPORT',
] as const;

export function money(val: string | number | Prisma.Decimal): Prisma.Decimal {
  return toDecimal(val).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function formatMoney(val: string | number | Prisma.Decimal | null | undefined): string {
  if (val === null || val === undefined) return '0.00';
  return toDecimal(val).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
}

export function toPaise(amountInr: Prisma.Decimal): number {
  return Math.round(amountInr.toDecimalPlaces(2).mul(100).toNumber());
}

export function maskRef(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const clean = ref.trim();
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.min(8, clean.length - 4))}${clean.slice(-4)}`;
}

export async function nextBillingNumber(
  tx: PrismaDbClient,
  organizationId: string,
  counterType: 'INVOICE' | 'RECEIPT' | 'REFUND' | 'CREDIT_NOTE',
  prefix: string,
  timezone = DEFAULT_BILLING_TIMEZONE,
): Promise<string> {
  const year = DateTime.now().setZone(timezone).year;
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "billing_number_counters" ("organization_id", "counter_type", "year_key", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, ${counterType}, ${year}::int, 1, NOW())
    ON CONFLICT ("organization_id", "counter_type", "year_key")
    DO UPDATE SET "last_value" = "billing_number_counters"."last_value" + 1, "updated_at" = NOW()
    RETURNING "last_value"
  `;
  const seq = rows[0]?.last_value ?? 1;
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || counterType.slice(0, 3);
  return `${cleanPrefix}-${year}-${String(seq).padStart(6, '0')}`;
}

/**
 * Indian numbering system amount-in-words converter (Crores, Lakhs, Thousands, Rupees, Paise).
 */
export function amountToIndianWords(amount: string | number | Prisma.Decimal): string {
  const dec = money(amount);
  const whole = dec.floor().toNumber();
  const paise = dec.sub(whole).mul(100).round().toNumber();

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n < 20) return ones[n] ?? '';
    return `${tens[Math.floor(n / 10)] ?? ''}${n % 10 ? ` ${ones[n % 10]}` : ''}`.trim();
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    return [h > 0 ? `${ones[h]} Hundred` : '', rem > 0 ? twoDigits(rem) : ''].filter(Boolean).join(' ');
  };

  if (whole === 0 && paise === 0) return 'Rupees Zero Only';

  const parts: string[] = [];
  let n = whole;
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;

  if (crore > 0) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n > 0) parts.push(threeDigits(n));

  let result = whole > 0 ? `Rupees ${parts.join(' ')}` : 'Rupees Zero';
  if (paise > 0) result += ` and ${twoDigits(paise)} Paise`;
  return `${result} Only`;
}
