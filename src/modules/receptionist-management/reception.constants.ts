import type { ReceptionCapability } from '@prisma/client';
import { Prisma } from '@prisma/client';
import {
  addDaysIso,
  buildPagination,
  csvEscapeFormulaSafe,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isPgCheckError,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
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
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
  toDecimal,
  UUID_REGEX,
};

export const DEFAULT_RECEPTION_TIMEZONE = 'Asia/Kolkata';

export const ALL_RECEPTION_CAPABILITIES: readonly ReceptionCapability[] = [
  'RECEPTION_DASHBOARD_READ',
  'RECEPTION_PATIENT_SEARCH',
  'RECEPTION_PATIENT_REGISTER',
  'RECEPTION_PATIENT_UPDATE',
  'RECEPTION_PATIENT_CONTACT_VERIFY',
  'RECEPTION_PATIENT_CARD_GENERATE',
  'RECEPTION_DOCTOR_DIRECTORY_READ',
  'RECEPTION_DOCTOR_AVAILABILITY_READ',
  'RECEPTION_APPOINTMENT_CREATE',
  'RECEPTION_APPOINTMENT_READ',
  'RECEPTION_APPOINTMENT_CONFIRM',
  'RECEPTION_APPOINTMENT_RESCHEDULE',
  'RECEPTION_APPOINTMENT_CANCEL',
  'RECEPTION_APPOINTMENT_CHECKIN',
  'RECEPTION_TOKEN_GENERATE',
  'RECEPTION_QUEUE_MANAGE',
  'RECEPTION_PATIENT_RECALL',
  'RECEPTION_PRIORITY_REQUEST',
  'RECEPTION_DOCTOR_REASSIGN',
  'RECEPTION_FEE_VIEW',
  'RECEPTION_PAYMENT_COLLECT',
  'RECEPTION_PAYMENT_HISTORY_READ',
  'RECEPTION_RECEIPT_PRINT',
  'RECEPTION_REFUND_REQUEST',
  'RECEPTION_DISCOUNT_REQUEST',
  'RECEPTION_FOLLOWUP_BOOK',
  'RECEPTION_NOTIFICATION_RESEND',
  'RECEPTION_SHIFT_OPEN',
  'RECEPTION_SHIFT_CLOSE',
  'RECEPTION_HANDOVER',
  'RECEPTION_REPORT_READ',
  'RECEPTION_REPORT_EXPORT',
  'RECEPTION_AUDIT_READ',
  'RECEPTION_COUNTER_MANAGE',
  'RECEPTION_DISCREPANCY_REVIEW',
] as const;

/**
 * High-trust capabilities that Admins never blindly inherit without explicit grant.
 * Financial review, discrepancy approval, counter management, audit read, and exports
 * follow strict default-deny.
 */
export const EXPLICIT_GRANT_ONLY_RECEPTION_CAPABILITIES: ReadonlySet<ReceptionCapability> = new Set([
  'RECEPTION_PAYMENT_COLLECT',
  'RECEPTION_PAYMENT_HISTORY_READ',
  'RECEPTION_REFUND_REQUEST',
  'RECEPTION_DISCOUNT_REQUEST',
  'RECEPTION_DISCREPANCY_REVIEW',
  'RECEPTION_REPORT_EXPORT',
  'RECEPTION_AUDIT_READ',
]);

/**
 * Capabilities a receptionist role NEVER receives implicitly.
 * Clinical notes, diagnosis, prescriptions, fee changes, self-refund/discount approval,
 * and payroll data live in separate owning modules with separate explicit capabilities.
 */
export const FORBIDDEN_RECEPTION_DOMAINS = [
  'DOCTOR_CONSULTATION_CREATE',
  'DOCTOR_CONSULTATION_UPDATE',
  'DOCTOR_CONSULTATION_FINALIZE',
  'DOCTOR_PRESCRIPTION_CREATE',
  'DOCTOR_PRESCRIPTION_SIGN',
  'DOCTOR_FEE_MANAGE',
  'DOCTOR_PATIENT_HISTORY_READ',
  'PATIENT_MEDICAL_HISTORY_WRITE',
  'BILLING_REFUND_APPROVE',
  'BILLING_DISCOUNT_APPROVE',
  'PAYROLL_VIEW',
] as const;

export function formatReceptionistCode(seq: number): string {
  return `REC-${String(seq).padStart(4, '0')}`;
}

export function moneyDecimal(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return toDecimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function formatMoney(value: string | number | Prisma.Decimal | null | undefined): string {
  if (value === null || value === undefined) return '0.00';
  return toDecimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
}
