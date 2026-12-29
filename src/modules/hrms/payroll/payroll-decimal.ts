import { Prisma, type PayrollRoundingMethod } from '@prisma/client';
import { ApiError } from '../../../utils/apiError.js';

export type DecimalInput = Prisma.Decimal | string | number | null | undefined;

export const ZERO = new Prisma.Decimal(0);
export const ONE = new Prisma.Decimal(1);
export const HUNDRED = new Prisma.Decimal(100);
export const TWELVE = new Prisma.Decimal(12);
export const SECONDS_PER_HOUR = new Prisma.Decimal(3600);

/**
 * Authoritative arbitrary-precision Decimal converter.
 * Never performs JS floating-point arithmetic on monetary amounts.
 */
export function d(value: DecimalInput): Prisma.Decimal {
  if (value === null || value === undefined || value === '') {
    return ZERO;
  }
  if (value instanceof Prisma.Decimal) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
      throw ApiError.validation([
        { field: 'amount', message: `Invalid decimal value: "${trimmed}"` },
      ]);
    }
    return new Prisma.Decimal(trimmed);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw ApiError.validation([{ field: 'amount', message: 'Decimal value must be finite' }]);
    }
    // Convert via exact string representation to avoid float arithmetic leakage
    return new Prisma.Decimal(String(value));
  }
  throw ApiError.validation([{ field: 'amount', message: 'Unsupported decimal input' }]);
}

export function dAdd(a: DecimalInput, b: DecimalInput): Prisma.Decimal {
  return d(a).plus(d(b));
}

export function dSub(a: DecimalInput, b: DecimalInput): Prisma.Decimal {
  return d(a).minus(d(b));
}

export function dMul(a: DecimalInput, b: DecimalInput): Prisma.Decimal {
  return d(a).times(d(b));
}

export function dDiv(a: DecimalInput, b: DecimalInput, fieldName = 'divisor'): Prisma.Decimal {
  const divisor = d(b);
  if (divisor.isZero()) {
    throw ApiError.validation([
      { field: fieldName, message: 'Division by zero is not permitted in salary calculations' },
    ]);
  }
  return d(a).dividedBy(divisor);
}

export function dSum(values: DecimalInput[]): Prisma.Decimal {
  let acc = ZERO;
  for (const v of values) {
    acc = acc.plus(d(v));
  }
  return acc;
}

export function dMax(a: DecimalInput, b: DecimalInput): Prisma.Decimal {
  const da = d(a);
  const db = d(b);
  return da.gte(db) ? da : db;
}

export function dMin(a: DecimalInput, b: DecimalInput): Prisma.Decimal {
  const da = d(a);
  const db = d(b);
  return da.lte(db) ? da : db;
}

export function dPctOf(base: DecimalInput, percentage: DecimalInput): Prisma.Decimal {
  return d(base).times(d(percentage)).dividedBy(HUNDRED);
}

/**
 * Apply configured rounding method to a monetary Decimal value.
 */
export function roundMoney(
  value: DecimalInput,
  method: PayrollRoundingMethod = 'HALF_UP',
  scale = 2,
): Prisma.Decimal {
  const amount = d(value);
  const safeScale = Math.max(0, Math.min(4, scale));
  switch (method) {
    case 'HALF_UP':
      return amount.toDecimalPlaces(safeScale, Prisma.Decimal.ROUND_HALF_UP);
    case 'HALF_EVEN':
      return amount.toDecimalPlaces(safeScale, Prisma.Decimal.ROUND_HALF_EVEN);
    case 'ROUND_UP':
      return amount.toDecimalPlaces(safeScale, Prisma.Decimal.ROUND_CEIL);
    case 'ROUND_DOWN':
      return amount.toDecimalPlaces(safeScale, Prisma.Decimal.ROUND_FLOOR);
    case 'NEAREST_RUPEE':
      return amount.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toDecimalPlaces(safeScale);
    case 'NEAREST_5': {
      const five = new Prisma.Decimal(5);
      return amount
        .dividedBy(five)
        .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
        .times(five)
        .toDecimalPlaces(safeScale);
    }
    case 'NEAREST_10': {
      const ten = new Prisma.Decimal(10);
      return amount
        .dividedBy(ten)
        .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
        .times(ten)
        .toDecimalPlaces(safeScale);
    }
    default:
      return amount.toDecimalPlaces(safeScale, Prisma.Decimal.ROUND_HALF_UP);
  }
}

export function roundRate(value: DecimalInput, scale = 4): Prisma.Decimal {
  return d(value).toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
}

export function roundFactor(value: DecimalInput, scale = 6): Prisma.Decimal {
  return d(value).toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Serialize monetary Decimal as fixed-scale decimal string (default "0.00").
 */
export function formatMoney(value: DecimalInput, scale = 2): string {
  return d(value).toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP).toFixed(scale);
}

export function formatMoneyOrNull(value: DecimalInput, scale = 2): string | null {
  if (value === null || value === undefined || value === '') return null;
  return formatMoney(value, scale);
}

export function formatRateOrNull(value: DecimalInput, scale = 4): string | null {
  if (value === null || value === undefined || value === '') return null;
  return d(value).toDecimalPlaces(scale, Prisma.Decimal.ROUND_HALF_UP).toFixed(scale);
}

/**
 * Format monetary amount using Indian numbering grouping (e.g. 12,34,567.89).
 */
export function formatIndianCurrency(value: DecimalInput, currency = 'INR', symbol = true): string {
  const fixed = formatMoney(value, 2);
  const isNeg = fixed.startsWith('-');
  const abs = isNeg ? fixed.slice(1) : fixed;
  const [intPart = '0', decPart = '00'] = abs.split('.');
  let formattedInt: string;
  if (intPart.length <= 3) {
    formattedInt = intPart;
  } else {
    const last3 = intPart.slice(-3);
    const rest = intPart.slice(0, -3);
    const grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    formattedInt = `${grouped},${last3}`;
  }
  const prefix = symbol ? (currency === 'INR' ? '₹' : `${currency} `) : '';
  return `${isNeg ? '-' : ''}${prefix}${formattedInt}.${decPart}`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n]!;
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one > 0 ? `${TENS[ten]!} ${ONES[one]!}` : TENS[ten]!;
}

function threeDigitsToWords(n: number): string {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundred > 0) parts.push(`${ONES[hundred]!} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));
  return parts.join(' ');
}

function integerToIndianWords(numStr: string): string {
  const cleaned = numStr.replace(/^0+/, '') || '0';
  if (cleaned === '0') return 'Zero';
  // Parse BigInt to support arbitrarily large INR values safely without float precision loss
  let n = BigInt(cleaned);
  const crore = n / 10000000n;
  n %= 10000000n;
  const lakh = n / 100000n;
  n %= 100000n;
  const thousand = n / 1000n;
  n %= 1000n;
  const rest = Number(n);

  const parts: string[] = [];
  if (crore > 0n) {
    parts.push(`${integerToIndianWords(crore.toString())} Crore`);
  }
  if (lakh > 0n) {
    parts.push(`${twoDigitsToWords(Number(lakh))} Lakh`);
  }
  if (thousand > 0n) {
    parts.push(`${twoDigitsToWords(Number(thousand))} Thousand`);
  }
  if (rest > 0) {
    parts.push(threeDigitsToWords(rest));
  }
  return parts.join(' ').trim();
}

/**
 * Convert a monetary decimal string into Indian English words (Rupees & Paise).
 * Example: "40500.50" -> "Rupees Forty Thousand Five Hundred and Fifty Paise Only"
 */
export function amountToIndianWords(value: DecimalInput, currency = 'INR'): string {
  const fixed = formatMoney(value, 2);
  const isNeg = fixed.startsWith('-');
  const abs = isNeg ? fixed.slice(1) : fixed;
  const [intPart = '0', decPart = '00'] = abs.split('.');
  const majorLabel = currency === 'INR' ? 'Rupees' : currency;
  const minorLabel = currency === 'INR' ? 'Paise' : 'Cents';
  const paiseNum = Number.parseInt(decPart, 10);
  const majorWords = integerToIndianWords(intPart);
  const prefix = isNeg ? 'Minus ' : '';
  if (paiseNum > 0) {
    const minorWords = twoDigitsToWords(paiseNum);
    return `${prefix}${majorLabel} ${majorWords} and ${minorWords} ${minorLabel} Only`;
  }
  return `${prefix}${majorLabel} ${majorWords} Only`;
}

export function isNonNegativeDecimal(value: DecimalInput): boolean {
  return d(value).gte(ZERO);
}

export function isPositiveDecimal(value: DecimalInput): boolean {
  return d(value).gt(ZERO);
}
