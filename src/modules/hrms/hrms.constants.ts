import type { Readable } from 'node:stream';
import type { HrmsCapability, HrWeekday } from '@prisma/client';

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export const ALL_HRMS_CAPABILITIES: readonly HrmsCapability[] = [
  'HR_EMPLOYEE_DIRECTORY',
  'HR_EMPLOYEE_ASSIGNMENTS',
  'HR_DEPARTMENTS',
  'HR_DESIGNATIONS',
  'HR_POLICIES',
  'HR_EMPLOYEE_PROFILE',
  'HR_EMPLOYEE_DOCUMENTS',
  'HR_DOCUMENT_CATEGORIES',
  'HR_DOCUMENT_VERIFICATION',
  'HR_SENSITIVE_DOCUMENTS',
  'HR_EMPLOYEE_ID_CARDS',
  'HR_ONBOARDING',
  'HR_ONBOARDING_APPROVAL',
  'HR_LETTER_MANAGEMENT',
  'HR_ID_CARD_SETTINGS',
  // Phase 9 Capabilities
  'HR_SHIFT_MANAGEMENT',
  'HR_DUTY_ROSTER',
  'HR_ROSTER_APPROVAL',
  'HR_SHIFT_SWAP_APPROVAL',
  'HR_ATTENDANCE_MONITORING',
  'HR_ATTENDANCE_MANAGEMENT',
  'HR_MANUAL_ATTENDANCE',
  'HR_ATTENDANCE_SETTINGS',
  'HR_ATTENDANCE_EXPORT',
  'HR_ATTENDANCE_EVIDENCE',
  'HR_BREAK_MANAGEMENT',
  // Phase 10 Capabilities
  'HR_ATTENDANCE_REGULARIZATION',
  'HR_ATTENDANCE_CORRECTION_APPROVAL',
  'HR_OVERTIME_MANAGEMENT',
  'HR_OVERTIME_APPROVAL',
  'HR_OVERTIME_POLICY',
  'HR_LEAVE_TYPE_MANAGEMENT',
  'HR_LEAVE_POLICY_MANAGEMENT',
  'HR_LEAVE_MANAGEMENT',
  'HR_LEAVE_APPROVAL',
  'HR_LEAVE_BALANCE_MANAGEMENT',
  'HR_LEAVE_BALANCE_ADJUSTMENT',
  'HR_COMP_OFF_MANAGEMENT',
  'HR_COMP_OFF_APPROVAL',
  'HR_HOLIDAY_MANAGEMENT',
  'HR_HOLIDAY_APPROVAL',
  'HR_APPROVAL_WORKFLOW_SETTINGS',
  'HR_PHASE10_REPORT_EXPORT',
  'HR_LEAVE_SENSITIVE_DOCUMENTS',
  'HR_LEAVE_ENCASHMENT_APPROVAL',
  // Phase 11 Capabilities (ALL explicit-grant-only)
  'HR_SALARY_COMPONENTS',
  'HR_SALARY_STRUCTURES',
  'HR_SALARY_ASSIGNMENT',
  'HR_SALARY_VIEW',
  'HR_SALARY_REVISION',
  'HR_BANK_DETAILS',
  'HR_BANK_VERIFICATION',
  'HR_BANK_SENSITIVE_VIEW',
  'HR_PAYROLL_PROCESSING',
  'HR_PAYROLL_REVIEW',
  'HR_PAYROLL_APPROVAL',
  'HR_PAYROLL_LOCK',
  'HR_PAYROLL_ADJUSTMENT',
  'HR_PAYROLL_HOLD_RELEASE',
  'HR_PAYROLL_PAYMENT_RECORDING',
  'HR_PAYROLL_REPORT_EXPORT',
  'HR_BANK_TRANSFER_EXPORT',
  'HR_PAYSLIP_GENERATION',
  'HR_PAYSLIP_MANAGEMENT',
  'HR_PAYROLL_SETTINGS',
  // Phase 12 Capabilities (ALL explicit-grant-only)
  'HR_LOAN_POLICY',
  'HR_LOAN_MANAGEMENT',
  'HR_LOAN_APPROVAL',
  'HR_LOAN_DISBURSEMENT',
  'HR_LOAN_REPAYMENT',
  'HR_LOAN_ADJUSTMENT',
  'HR_SALARY_ADVANCE_APPROVAL',
  'HR_EXPENSE_CATEGORY',
  'HR_EXPENSE_POLICY',
  'HR_EXPENSE_MANAGEMENT',
  'HR_EXPENSE_APPROVAL',
  'HR_EXPENSE_DOCUMENTS',
  'HR_REIMBURSEMENT_PAYMENT',
  'HR_BONUS_POLICY',
  'HR_BONUS_MANAGEMENT',
  'HR_BONUS_APPROVAL',
  'HR_INCENTIVE_MANAGEMENT',
  'HR_INCENTIVE_APPROVAL',
  'HR_STATUTORY_CONFIGURATION',
  'HR_STATUTORY_VERIFICATION',
  'HR_STATUTORY_CALCULATION',
  'HR_STATUTORY_REPORTS',
  'HR_TAX_DECLARATIONS',
  'HR_TAX_DOCUMENT_VERIFICATION',
  'HR_COMPLIANCE_CALENDAR',
  'HR_FINANCIAL_REPORT_EXPORT',
  // Phase 13 Capabilities (ALL explicit-grant-only)
  'HR_RECRUITMENT',
  'HR_JOB_OPENINGS',
  'HR_CANDIDATES',
  'HR_CANDIDATE_DOCUMENTS',
  'HR_INTERVIEWS',
  'HR_OFFER_MANAGEMENT',
  'HR_PROBATION',
  'HR_CONFIRMATION_APPROVAL',
  'HR_PERFORMANCE',
  'HR_APPRAISAL',
  'HR_PROMOTION',
  'HR_INCREMENT',
  'HR_TRANSFER',
  // Phase 14 Capabilities (ALL explicit-grant-only)
  'HR_ASSET_MANAGEMENT',
  'HR_ASSET_ASSIGNMENT',
  'HR_ASSET_RECOVERY',
  'HR_TRAINING',
  'HR_TRAINING_CERTIFICATES',
  'HR_ANNOUNCEMENTS',
  'HR_CIRCULAR_APPROVAL',
  'HR_GRIEVANCES',
  'HR_CONFIDENTIAL_GRIEVANCES',
  'HR_DISCIPLINARY_ACTION',
  // Phase 15 Capabilities (ALL explicit-grant-only)
  'HR_RESIGNATION',
  'HR_EXIT_APPROVAL',
  'HR_EXIT_CLEARANCE',
  'HR_EXIT_INTERVIEW',
  'HR_FINAL_SETTLEMENT',
  'HR_FINAL_SETTLEMENT_APPROVAL',
  'HR_RELIEVING_LETTER',
  'HR_ANALYTICS',
  'HR_REPORT_EXPORT',
] as const;

/**
 * Capabilities that MUST NEVER be automatically inherited from general HRMS Write access
 * (even for Branch Admins). Require an explicit HrmsPermissionGrant (or Super Admin).
 */
export const EXPLICIT_GRANT_ONLY_HRMS_CAPABILITIES: ReadonlySet<HrmsCapability> = new Set<HrmsCapability>([
  'HR_DOCUMENT_CATEGORIES',
  'HR_DOCUMENT_VERIFICATION',
  'HR_SENSITIVE_DOCUMENTS',
  'HR_ONBOARDING_APPROVAL',
  'HR_LETTER_MANAGEMENT',
  'HR_ID_CARD_SETTINGS',
  // Phase 9 sensitive & approval capabilities
  'HR_ROSTER_APPROVAL',
  'HR_SHIFT_SWAP_APPROVAL',
  'HR_MANUAL_ATTENDANCE',
  'HR_ATTENDANCE_SETTINGS',
  'HR_ATTENDANCE_EXPORT',
  'HR_ATTENDANCE_EVIDENCE',
  // Phase 10 explicit-grant-only approval, sensitive document, adjustment, workflow & export capabilities
  'HR_ATTENDANCE_CORRECTION_APPROVAL',
  'HR_OVERTIME_APPROVAL',
  'HR_LEAVE_APPROVAL',
  'HR_LEAVE_BALANCE_ADJUSTMENT',
  'HR_COMP_OFF_APPROVAL',
  'HR_HOLIDAY_APPROVAL',
  'HR_APPROVAL_WORKFLOW_SETTINGS',
  'HR_PHASE10_REPORT_EXPORT',
  'HR_LEAVE_SENSITIVE_DOCUMENTS',
  'HR_LEAVE_ENCASHMENT_APPROVAL',
  // Phase 11 financial & banking capabilities — explicit-grant-only, NEVER inherited
  'HR_SALARY_COMPONENTS',
  'HR_SALARY_STRUCTURES',
  'HR_SALARY_ASSIGNMENT',
  'HR_SALARY_VIEW',
  'HR_SALARY_REVISION',
  'HR_BANK_DETAILS',
  'HR_BANK_VERIFICATION',
  'HR_BANK_SENSITIVE_VIEW',
  'HR_PAYROLL_PROCESSING',
  'HR_PAYROLL_REVIEW',
  'HR_PAYROLL_APPROVAL',
  'HR_PAYROLL_LOCK',
  'HR_PAYROLL_ADJUSTMENT',
  'HR_PAYROLL_HOLD_RELEASE',
  'HR_PAYROLL_PAYMENT_RECORDING',
  'HR_PAYROLL_REPORT_EXPORT',
  'HR_BANK_TRANSFER_EXPORT',
  'HR_PAYSLIP_GENERATION',
  'HR_PAYSLIP_MANAGEMENT',
  'HR_PAYROLL_SETTINGS',
  // Phase 12 financial, loan, expense, bonus & statutory compliance — explicit-grant-only
  'HR_LOAN_POLICY',
  'HR_LOAN_MANAGEMENT',
  'HR_LOAN_APPROVAL',
  'HR_LOAN_DISBURSEMENT',
  'HR_LOAN_REPAYMENT',
  'HR_LOAN_ADJUSTMENT',
  'HR_SALARY_ADVANCE_APPROVAL',
  'HR_EXPENSE_CATEGORY',
  'HR_EXPENSE_POLICY',
  'HR_EXPENSE_MANAGEMENT',
  'HR_EXPENSE_APPROVAL',
  'HR_EXPENSE_DOCUMENTS',
  'HR_REIMBURSEMENT_PAYMENT',
  'HR_BONUS_POLICY',
  'HR_BONUS_MANAGEMENT',
  'HR_BONUS_APPROVAL',
  'HR_INCENTIVE_MANAGEMENT',
  'HR_INCENTIVE_APPROVAL',
  'HR_STATUTORY_CONFIGURATION',
  'HR_STATUTORY_VERIFICATION',
  'HR_STATUTORY_CALCULATION',
  'HR_STATUTORY_REPORTS',
  'HR_TAX_DECLARATIONS',
  'HR_TAX_DOCUMENT_VERIFICATION',
  'HR_COMPLIANCE_CALENDAR',
  'HR_FINANCIAL_REPORT_EXPORT',
  // Phase 13 recruitment, probation, performance, promotion, increment & transfer — explicit-grant-only
  'HR_RECRUITMENT',
  'HR_JOB_OPENINGS',
  'HR_CANDIDATES',
  'HR_CANDIDATE_DOCUMENTS',
  'HR_INTERVIEWS',
  'HR_OFFER_MANAGEMENT',
  'HR_PROBATION',
  'HR_CONFIRMATION_APPROVAL',
  'HR_PERFORMANCE',
  'HR_APPRAISAL',
  'HR_PROMOTION',
  'HR_INCREMENT',
  'HR_TRANSFER',
  // Phase 14 assets, training, announcements, grievances & disciplinary — explicit-grant-only
  'HR_ASSET_MANAGEMENT',
  'HR_ASSET_ASSIGNMENT',
  'HR_ASSET_RECOVERY',
  'HR_TRAINING',
  'HR_TRAINING_CERTIFICATES',
  'HR_ANNOUNCEMENTS',
  'HR_CIRCULAR_APPROVAL',
  'HR_GRIEVANCES',
  'HR_CONFIDENTIAL_GRIEVANCES',
  'HR_DISCIPLINARY_ACTION',
  // Phase 15 exit, settlement, analytics & report export — explicit-grant-only
  'HR_RESIGNATION',
  'HR_EXIT_APPROVAL',
  'HR_EXIT_CLEARANCE',
  'HR_EXIT_INTERVIEW',
  'HR_FINAL_SETTLEMENT',
  'HR_FINAL_SETTLEMENT_APPROVAL',
  'HR_RELIEVING_LETTER',
  'HR_ANALYTICS',
  'HR_REPORT_EXPORT',
]);

export function sanitizeDownloadFilename(rawName: string, fallback = 'document'): string {
  const base = rawName
    .replace(/[\r\n"\\/:*?<>|\0]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return base.length > 0 ? base : fallback;
}

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR_REGEX.test(value);
}

export function isSafeWebsiteUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

export async function readStreamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const dt = parseIsoDateOnly(isoDate);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatDateOnly(dt);
}

export function addMonthsToIsoDate(isoDate: string, months: number): string {
  const dt = parseIsoDateOnly(isoDate);
  const targetDay = dt.getUTCDate();
  dt.setUTCDate(1);
  dt.setUTCMonth(dt.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(targetDay, lastDay));
  return formatDateOnly(dt);
}

export function getIsoDateInTimezone(date: Date, timeZone: string): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = fmt.formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC ISO calendar date
  }
  return formatDateOnly(date);
}

export function diffDaysBetweenIsoDates(fromIso: string, toIso: string): number {
  const a = parseIsoDateOnly(fromIso).getTime();
  const b = parseIsoDateOnly(toIso).getTime();
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export const ALL_WEEKDAYS: readonly HrWeekday[] = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

export function normalizeDisplayName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeComparisonKey(value: string): string {
  return normalizeDisplayName(value).toLowerCase();
}

export function isValidIsoCalendarDate(value: string, minYear = 1900, maxYear = 2200): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < minYear || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function parseIsoDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getTodayIsoDateUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getPreviousIsoDate(isoDate: string): string {
  const dt = parseIsoDateOnly(isoDate);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return formatDateOnly(dt);
}

export function isValidIanaTimezone(tz: string): boolean {
  if (!tz || tz.trim().length === 0 || tz.length > 100) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isPgErrorCode(err: unknown, code: string): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const rec = err as {
    code?: string;
    message?: string;
    cause?: { code?: string; originalCode?: string };
    meta?: {
      code?: string;
      driverAdapterError?: { cause?: { originalCode?: string; code?: string } };
    };
  };
  if (
    rec.code === code ||
    rec.cause?.code === code ||
    rec.cause?.originalCode === code ||
    rec.meta?.code === code ||
    rec.meta?.driverAdapterError?.cause?.originalCode === code ||
    rec.meta?.driverAdapterError?.cause?.code === code
  ) {
    return true;
  }
  if (typeof rec.message === 'string' && rec.message.includes(`Code: \`${code}\``)) {
    return true;
  }
  return false;
}

export function isPrismaUniqueError(err: unknown): boolean {
  return isPgErrorCode(err, 'P2002') || isPgErrorCode(err, '23505');
}
