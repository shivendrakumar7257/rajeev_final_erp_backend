import type {
  LabCapability,
  LabOrderStatus,
  LabReportStatus,
} from '@prisma/client';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import type { PrismaDbClient } from '../audit/audit.repository.js';

export const DEFAULT_LAB_TIMEZONE = 'Asia/Kolkata';

export const ALL_LAB_CAPABILITIES: readonly LabCapability[] = [
  'LAB_CONFIGURATION_MANAGE',
  'LAB_EMPLOYEE_ASSIGN',
  'LAB_CATEGORY_MANAGE',
  'LAB_TEST_MASTER_MANAGE',
  'LAB_PRICING_MANAGE',
  'LAB_PACKAGE_MANAGE',
  'LAB_ORDER_CREATE',
  'LAB_ORDER_READ',
  'LAB_ORDER_UPDATE',
  'LAB_ORDER_CANCEL',
  'LAB_STATUS_UPDATE',
  'LAB_REPORT_UPLOAD',
  'LAB_REPORT_READ',
  'LAB_REPORT_REVIEW',
  'LAB_REPORT_APPROVE',
  'LAB_REPORT_RELEASE',
  'LAB_REPORT_CORRECT',
  'LAB_EXTERNAL_PARTNER_MANAGE',
  'LAB_BILLING_VIEW',
  'LAB_PAYMENT_COLLECT',
  'LAB_DASHBOARD_READ',
  'LAB_REPORT_EXPORT',
  'LAB_AUDIT_READ',
];

export const ALLOWED_LAB_ORDER_TRANSITIONS: Record<LabOrderStatus, ReadonlySet<LabOrderStatus>> = {
  DRAFT: new Set(['REGISTERED', 'PENDING_PAYMENT', 'CANCELLED']),
  REGISTERED: new Set(['PENDING_PAYMENT', 'CONFIRMED', 'ON_HOLD', 'CANCELLED']),
  PENDING_PAYMENT: new Set(['CONFIRMED', 'ON_HOLD', 'CANCELLED']),
  CONFIRMED: new Set(['IN_PROGRESS', 'ON_HOLD', 'CANCELLED']),
  IN_PROGRESS: new Set(['REPORT_RECEIVED', 'ON_HOLD', 'CANCELLED']),
  REPORT_RECEIVED: new Set(['UNDER_REVIEW', 'ON_HOLD', 'CANCELLED']),
  UNDER_REVIEW: new Set(['APPROVED', 'IN_PROGRESS', 'REPORT_RECEIVED', 'ON_HOLD']),
  APPROVED: new Set(['RELEASED', 'UNDER_REVIEW']),
  RELEASED: new Set(['UNDER_REVIEW']),
  ON_HOLD: new Set(['REGISTERED', 'PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'REPORT_RECEIVED', 'CANCELLED']),
  CANCELLED: new Set([]),
};

export const ALLOWED_LAB_REPORT_TRANSITIONS: Record<LabReportStatus, ReadonlySet<LabReportStatus>> = {
  DRAFT: new Set(['SUBMITTED', 'WITHDRAWN']),
  SUBMITTED: new Set(['UNDER_REVIEW', 'REJECTED', 'WITHDRAWN']),
  UNDER_REVIEW: new Set(['APPROVED', 'REJECTED', 'WITHDRAWN']),
  REJECTED: new Set(['SUBMITTED', 'WITHDRAWN']),
  APPROVED: new Set(['RELEASED', 'WITHDRAWN']),
  RELEASED: new Set(['SUPERSEDED', 'WITHDRAWN']),
  SUPERSEDED: new Set([]),
  WITHDRAWN: new Set([]),
};

export function toDecimal(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

export function money(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return toDecimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function formatMoney(value: string | number | Prisma.Decimal): string {
  return money(value).toFixed(2);
}

export function isValidIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const dt = DateTime.fromISO(value, { zone: 'utc' });
  return dt.isValid && dt.toISODate() === value;
}

export function parseIsoDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getTodayIsoDateInTimezone(timezone = DEFAULT_LAB_TIMEZONE): string {
  return DateTime.now().setZone(timezone).toISODate() ?? new Date().toISOString().slice(0, 10);
}

export function buildPagination(page: number, limit: number, total: number) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return { page, limit, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 };
}

export function isPrismaUniqueError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'P2002';
}

export function csvCell(value: unknown): string {
  const s =
    value === null || value === undefined
      ? ''
      : typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
          ? String(value)
          : value instanceof Date
            ? value.toISOString()
            : JSON.stringify(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function nextLabStaffCode(
  tx: PrismaDbClient,
  organizationId: string,
  prefix = 'LAB-EMP',
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "lab_code_counters" ("organization_id", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, 1, NOW())
    ON CONFLICT ("organization_id")
    DO UPDATE SET "last_value" = "lab_code_counters"."last_value" + 1, "updated_at" = NOW()
    RETURNING "last_value"
  `;
  const seq = rows[0]?.last_value ?? 1;
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

export async function nextLabYearlyNumber(
  tx: PrismaDbClient,
  tableName: 'lab_order_number_counters' | 'lab_report_number_counters',
  prefix: string,
  organizationId: string,
  timezone = DEFAULT_LAB_TIMEZONE,
): Promise<string> {
  const currentYear = DateTime.now().setZone(timezone).year;
  const rows = await tx.$queryRawUnsafe<Array<{ last_value: number; year: number }>>(
    `
    INSERT INTO "${tableName}" ("organization_id", "year", "last_value", "updated_at")
    VALUES ($1::uuid, $2::int, 1, NOW())
    ON CONFLICT ("organization_id")
    DO UPDATE SET
      "last_value" = CASE WHEN "${tableName}"."year" = $2::int THEN "${tableName}"."last_value" + 1 ELSE 1 END,
      "year" = $2::int,
      "updated_at" = NOW()
    RETURNING "last_value", "year"
    `,
    organizationId,
    currentYear,
  );
  const row = rows[0] ?? { last_value: 1, year: currentYear };
  return `${prefix}-${row.year}-${String(row.last_value).padStart(6, '0')}`;
}

export function nextLabOrderNumber(tx: PrismaDbClient, organizationId: string, prefix = 'LAB', tz?: string) {
  return nextLabYearlyNumber(tx, 'lab_order_number_counters', prefix, organizationId, tz);
}

export function nextLabReportNumber(tx: PrismaDbClient, organizationId: string, prefix = 'LREP', tz?: string) {
  return nextLabYearlyNumber(tx, 'lab_report_number_counters', prefix, organizationId, tz);
}
