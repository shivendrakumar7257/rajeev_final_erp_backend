import crypto from 'node:crypto';
import type { WebsiteCapability, WebsiteFeature, WebsiteType } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { ApiError } from '../../utils/apiError.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const ALLOWED_FEATURES_BY_TYPE: Record<WebsiteType, readonly WebsiteFeature[]> = {
  CLINIC: [
    'BLOG',
    'EVENT',
    'GALLERY',
    'EXISTING_CLINIC_BOOKING',
    'EXISTING_PATIENT_PORTAL',
  ],
  MEDICINE_STORE: [
    'PRODUCT',
    'CATEGORY',
    'INVENTORY',
    'CUSTOMER',
    'CART',
    'WISHLIST',
    'CHECKOUT',
    'ORDER',
    'PAYMENT',
    'SHIPMENT',
    'REFUND',
    'CONTACT',
  ],
  WELLNESS_ACADEMY: [
    'COURSE',
    'COURSE_CATEGORY',
    'COURSE_MEDIA',
    'STUDENT',
    'ENROLMENT',
    'COURSE_PAYMENT',
    'COURSE_PROGRESS',
  ],
  AWARENESS: ['BLOG', 'GALLERY'],
};

export const ALL_WEBSITE_CAPABILITIES: readonly WebsiteCapability[] = [
  'WEBSITE_HUB_READ',
  'WEBSITE_CREATE',
  'WEBSITE_UPDATE',
  'WEBSITE_ARCHIVE',
  'WEBSITE_DOMAIN_MANAGE',
  'WEBSITE_ADMIN_ASSIGN',
  'WEBSITE_SETTINGS_MANAGE',
  'WEBSITE_MEDIA_MANAGE',
  'WEBSITE_DASHBOARD_READ',
  'WEBSITE_REPORT_EXPORT',
  'WEBSITE_BLOG_CREATE',
  'WEBSITE_BLOG_UPDATE',
  'WEBSITE_BLOG_PUBLISH',
  'WEBSITE_BLOG_ARCHIVE',
  'WEBSITE_EVENT_MANAGE',
  'WEBSITE_GALLERY_MANAGE',
  'STORE_PRODUCT_MANAGE',
  'STORE_CATEGORY_MANAGE',
  'STORE_INVENTORY_MANAGE',
  'STORE_ORDER_READ',
  'STORE_ORDER_MANAGE',
  'STORE_CUSTOMER_READ',
  'STORE_PAYMENT_READ',
  'STORE_REFUND_REQUEST',
  'STORE_REFUND_APPROVE',
  'STORE_SHIPMENT_MANAGE',
  'STORE_ENQUIRY_MANAGE',
  'STORE_REPORT_READ',
  'ACADEMY_COURSE_MANAGE',
  'ACADEMY_COURSE_PUBLISH',
  'ACADEMY_MEDIA_UPLOAD',
  'ACADEMY_STUDENT_READ',
  'ACADEMY_ENROLMENT_MANAGE',
  'ACADEMY_PAYMENT_READ',
  'ACADEMY_REPORT_READ',
] as const;

export function normalizeDomain(raw: string): string {
  let d = raw.trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '');
  d = d.split('/')[0] ?? d;
  d = d.split('?')[0] ?? d;
  d = d.split('#')[0] ?? d;
  d = d.replace(/:\d+$/, '');
  d = d.replace(/\.+$/, '');
  if (!d || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/.test(d)) {
    throw ApiError.validation([{ field: 'domain', message: `Invalid domain name: "${raw}"` }]);
  }
  return d;
}

export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120) || `item-${crypto.randomBytes(4).toString('hex')}`;
}

export function normalizeWebsiteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

export function toDecimal(val: string | number | Prisma.Decimal): Prisma.Decimal {
  if (val instanceof Prisma.Decimal) return val;
  return new Prisma.Decimal(val);
}

export function money(val: string | number | Prisma.Decimal): Prisma.Decimal {
  return toDecimal(val).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function formatMoney(val: string | number | Prisma.Decimal | null | undefined): string {
  if (val === null || val === undefined) return '0.00';
  return toDecimal(val).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
}

export function toPaise(amount: Prisma.Decimal): number {
  return Math.round(amount.toDecimalPlaces(2).mul(100).toNumber());
}

export function hashOpaqueToken(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function generateOpaqueToken(prefix: string): { rawToken: string; tokenHash: string } {
  const rawToken = `${prefix}_${crypto.randomBytes(36).toString('base64url')}`;
  return { rawToken, tokenHash: hashOpaqueToken(rawToken) };
}

export function sanitizeRichTextHtml(input: string): string {
  if (!input) return '';
  let clean = input;
  // Strip script, style, iframe, object, embed, form, svg tags & contents where dangerous
  clean = clean.replace(/<\s*(script|style|iframe|object|embed|form|applet|meta|link|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  clean = clean.replace(/<\s*(script|style|iframe|object|embed|form|applet|meta|link|base|input|button)\b[^>]*\/?>/gi, '');
  // Strip inline event handlers (onclick, onerror, onload, etc.)
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Block javascript:, vbscript:, data:text/html URIs in href/src
  clean = clean.replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"']*\2/gi, '$1=$2#$2');
  clean = clean.replace(/(href|src)\s*=\s*(?:javascript|vbscript):[^\s>]*/gi, '$1="#"');
  return clean.trim();
}

export function validateSafeExternalUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw ApiError.validation([{ field: 'url', message: 'Only http:// and https:// URLs are allowed' }]);
    }
    return parsed.toString();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw ApiError.validation([{ field: 'url', message: 'Invalid URL format' }]);
  }
}

export function csvEscapeFormulaSafe(val: unknown): string {
  const s =
    val === null || val === undefined
      ? ''
      : typeof val === 'string'
        ? val
        : typeof val === 'number' || typeof val === 'boolean' || typeof val === 'bigint'
          ? String(val)
          : val instanceof Date
            ? val.toISOString()
            : JSON.stringify(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function isPrismaUniqueError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  );
}

export function isPgCheckError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : '';
  return msg.includes('violates check constraint') || msg.includes('23514');
}

export function buildPagination(page = 1, limit = 20): { page: number; limit: number; skip: number; take: number } {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
  return { page: safePage, limit: safeLimit, skip: (safePage - 1) * safeLimit, take: safeLimit };
}

export function resolveDateRange(preset?: string, from?: string, to?: string, timezone = DEFAULT_TIMEZONE): {
  start: Date;
  end: Date;
  label: string;
} {
  const now = DateTime.now().setZone(timezone);
  if (from && to) {
    const s = DateTime.fromISO(from, { zone: timezone }).startOf('day');
    const e = DateTime.fromISO(to, { zone: timezone }).endOf('day');
    if (!s.isValid || !e.isValid || e < s) {
      throw ApiError.validation([{ field: 'dateRange', message: 'Invalid custom date range' }]);
    }
    return { start: s.toJSDate(), end: e.toJSDate(), label: 'CUSTOM' };
  }
  switch ((preset ?? 'LAST_30_DAYS').toUpperCase()) {
    case 'TODAY':
      return { start: now.startOf('day').toJSDate(), end: now.endOf('day').toJSDate(), label: 'TODAY' };
    case 'LAST_7_DAYS':
      return { start: now.minus({ days: 6 }).startOf('day').toJSDate(), end: now.endOf('day').toJSDate(), label: 'LAST_7_DAYS' };
    case 'CURRENT_MONTH':
      return { start: now.startOf('month').toJSDate(), end: now.endOf('month').toJSDate(), label: 'CURRENT_MONTH' };
    case 'CURRENT_FINANCIAL_YEAR': {
      // Indian Financial Year: 1 Apr to 31 Mar
      const fyStartYear = now.month >= 4 ? now.year : now.year - 1;
      const start = DateTime.fromObject({ year: fyStartYear, month: 4, day: 1 }, { zone: timezone }).startOf('day');
      const end = DateTime.fromObject({ year: fyStartYear + 1, month: 3, day: 31 }, { zone: timezone }).endOf('day');
      return { start: start.toJSDate(), end: end.toJSDate(), label: 'CURRENT_FINANCIAL_YEAR' };
    }
    case 'LAST_30_DAYS':
    default:
      return { start: now.minus({ days: 29 }).startOf('day').toJSDate(), end: now.endOf('day').toJSDate(), label: 'LAST_30_DAYS' };
  }
}

export async function nextCommerceNumber(
  tx: PrismaDbClient,
  organizationId: string,
  websiteId: string,
  counterType: string,
  prefix: string,
  timezone = DEFAULT_TIMEZONE,
): Promise<string> {
  const year = DateTime.now().setZone(timezone).year;
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "commerce_number_counters" ("organization_id", "website_id", "counter_type", "year_key", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, ${websiteId}::uuid, ${counterType}, ${year}::int, 1, NOW())
    ON CONFLICT ("organization_id", "website_id", "counter_type", "year_key")
    DO UPDATE SET "last_value" = "commerce_number_counters"."last_value" + 1, "updated_at" = NOW()
    RETURNING "last_value"
  `;
  const seq = rows[0]?.last_value ?? 1;
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || counterType.slice(0, 3);
  return `${cleanPrefix}-${year}-${String(seq).padStart(6, '0')}`;
}

export function assertFeaturesAllowedForType(websiteType: WebsiteType, features: WebsiteFeature[]): void {
  const allowed = new Set<WebsiteFeature>(ALLOWED_FEATURES_BY_TYPE[websiteType]);
  const invalid = features.filter((f) => !allowed.has(f));
  if (invalid.length > 0) {
    throw ApiError.validation(
      [{ field: 'enabledFeatures', message: `Features not permitted for ${websiteType}: ${invalid.join(', ')}` }],
      `Unsupported features for website type ${websiteType}`,
      'WEBSITE_FEATURE_NOT_ALLOWED',
    );
  }
}

export function computeAttributeKey(attrs: Record<string, string | number>): string {
  return Object.keys(attrs)
    .sort()
    .map((k) => `${k.trim().toLowerCase()}=${String(attrs[k] ?? '').trim().toLowerCase()}`)
    .join('|');
}
