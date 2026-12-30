import crypto from 'node:crypto';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import { normalizePhoneNumber } from '../patient.constants.js';
import { getPatientOtpHmacSecret } from '../patient.helpers.js';
import { patientVerificationService } from '../patient-verification/patient-verification.service.js';

/**
 * Clean, typed integration contracts prepared for future Website Booking (`drrajeevclinic.com`)
 * and future Patient Portal Authentication modules.
 *
 * SECURITY BOUNDARIES:
 * - NO unauthenticated mobile lookup returning patient demographics or family records.
 * - NO Razorpay / payment processing in Phase 17.
 * - NO duplicate appointment system in Phase 17.
 * - Mobile OTP verification alone does NOT grant medical record access.
 */

export interface WebsiteBookingPatientContract {
  beginOnlineRegistration(input: {
    organizationId: string;
    branchId: string;
    doctorId?: string;
    idempotencyKey: string;
    websiteId?: string;
    mobileNumber: string;
  }): Promise<{ intentId: string; challengeId: string; deliveryStatus: string; expiresAt: string }>;

  verifyOnlineContact(input: {
    organizationId: string;
    intentId: string;
    challengeId: string;
    otp: string;
  }): Promise<{ intentId: string; verified: boolean }>;

  linkFutureBookingReference(input: {
    organizationId: string;
    intentId: string;
    patientId: string;
    bookingReference: string;
  }): Promise<{ intentId: string; status: string }>;
}

export interface PatientPortalOwnershipContract {
  readonly isPortalAuthImplemented: false;
  readonly ownershipBoundary: 'PATIENT_IDENTITY_SEPARATED_FROM_CREDENTIALS';
  getPortalCapabilities(): string[];
}

export const websiteBookingPatientContract: WebsiteBookingPatientContract = {
  async beginOnlineRegistration(input) {
    const normMobile = normalizePhoneNumber(input.mobileNumber);
    if (!normMobile) {
      throw ApiError.validation([{ field: 'mobileNumber', message: 'Valid mobile number required' }]);
    }
    const contactHash = crypto
      .createHmac('sha256', getPatientOtpHmacSecret())
      .update(`booking-intent:${input.organizationId}:${normMobile}`)
      .digest('hex');

    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const intent = await prisma.patientBookingIntent.upsert({
      where: { organizationId_idempotencyKey: { organizationId: input.organizationId, idempotencyKey: input.idempotencyKey } },
      create: {
        organizationId: input.organizationId,
        branchId: input.branchId,
        doctorId: input.doctorId ?? null,
        idempotencyKey: input.idempotencyKey,
        websiteId: input.websiteId ?? 'drrajeevclinic.com',
        contactHash,
        status: 'INITIATED',
        expiresAt,
      },
      update: {},
    });

    const otp = await patientVerificationService.sendOtp(
      null,
      {
        organizationId: input.organizationId,
        channel: 'MOBILE',
        contactValue: normMobile,
        purpose: 'ONLINE_BOOKING',
      },
      { requestId: `booking-intent:${intent.id}`, ipAddress: null, userAgent: null },
    );

    await prisma.patientBookingIntent.update({
      where: { id: intent.id },
      data: { verificationId: otp.challengeId },
    });

    return {
      intentId: intent.id,
      challengeId: otp.challengeId,
      deliveryStatus: otp.deliveryStatus,
      expiresAt: expiresAt.toISOString(),
    };
  },

  async verifyOnlineContact(input) {
    const verified = await patientVerificationService.verifyOtp(
      null,
      {
        organizationId: input.organizationId,
        challengeId: input.challengeId,
        otp: input.otp,
        purpose: 'ONLINE_BOOKING',
      },
      { requestId: `booking-verify:${input.intentId}`, ipAddress: null, userAgent: null },
    );
    await prisma.patientBookingIntent.update({
      where: { id: input.intentId },
      data: { status: 'CONTACT_VERIFIED', verifiedAt: new Date() },
    });
    return { intentId: input.intentId, verified: verified.verified };
  },

  async linkFutureBookingReference(input) {
    const updated = await prisma.patientBookingIntent.update({
      where: { id: input.intentId },
      data: {
        patientId: input.patientId,
        bookingReference: input.bookingReference,
        status: 'BOOKING_LINKED',
      },
    });
    return { intentId: updated.id, status: updated.status };
  },
};

export const patientPortalOwnershipContract: PatientPortalOwnershipContract = {
  isPortalAuthImplemented: false,
  ownershipBoundary: 'PATIENT_IDENTITY_SEPARATED_FROM_CREDENTIALS',
  getPortalCapabilities() {
    return [
      'OWN_PATIENT_RECORD',
      'AUTHORIZED_FAMILY_MEMBERS',
      'AUTHORIZED_MINOR_DEPENDENTS',
      'APPOINTMENTS_WHEN_INTEGRATED',
      'PRESCRIPTIONS_WHEN_INTEGRATED',
      'LAB_REPORTS_WHEN_INTEGRATED',
      'INVOICES_WHEN_INTEGRATED',
      'DOCUMENTS_PATIENT_VISIBLE',
    ];
  },
};
