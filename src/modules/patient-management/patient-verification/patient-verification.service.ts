import crypto from 'node:crypto';
import type { PatientContactType, PatientVerificationPurpose } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import {
  patientEventsService,
  patientMessaging,
} from '../patient-notifications/patient-events.service.js';
import {
  generateNumericOtp,
  hashOtpValue,
  normalizeEmail,
  normalizePhoneNumber,
  timingSafeEqualHex,
} from '../patient.constants.js';
import { getPatientOtpHmacSecret } from '../patient.helpers.js';

export class PatientVerificationService {
  /**
   * Issue a single-use, HMAC-hashed OTP challenge bound to normalized contact + purpose + challengeId.
   * NEVER stores plaintext OTP, NEVER logs OTP, NEVER returns OTP in API response.
   * When live SMS/WhatsApp/SMTP is unavailable, honestly records PROVIDER_UNAVAILABLE.
   */
  public async sendOtp(
    auth: AdminAuthorizationContext | null,
    input: {
      organizationId: string;
      patientId?: string;
      contactId?: string;
      channel: PatientContactType;
      contactValue: string;
      purpose: PatientVerificationPurpose;
    },
    meta: RequestAuditMeta,
  ) {
    if (auth) {
      await patientAccessService.assertCapability(auth, 'PATIENT_CONTACT_VERIFY', 'WRITE');
    }
    const config = await patientAccessService.requireConfiguration(input.organizationId);

    const normalizedValue =
      input.channel === 'EMAIL'
        ? normalizeEmail(input.contactValue)
        : normalizePhoneNumber(input.contactValue);
    if (!normalizedValue) {
      throw ApiError.validation([{ field: 'contactValue', message: 'Invalid contact value' }]);
    }

    const now = new Date();
    // Enforce resend cooldown
    const recent = await prisma.patientContactVerification.findFirst({
      where: {
        organizationId: input.organizationId,
        normalizedValue,
        purpose: input.purpose,
        cooldownUntil: { gt: now },
        consumedAt: null,
        invalidatedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (recent) {
      throw ApiError.tooManyRequests(
        'Please wait before requesting another verification code.',
        'OTP_COOLDOWN_ACTIVE',
      );
    }

    // Invalidate previous unconsumed challenges for same contact + purpose
    await prisma.patientContactVerification.updateMany({
      where: {
        organizationId: input.organizationId,
        normalizedValue,
        purpose: input.purpose,
        consumedAt: null,
        invalidatedAt: null,
      },
      data: { invalidatedAt: now },
    });

    const otp = generateNumericOtp(6);
    const challengeId = crypto.randomUUID();
    const secret = getPatientOtpHmacSecret();
    const otpHash = hashOtpValue(otp, challengeId, normalizedValue, input.purpose, secret);
    const expiresAt = new Date(now.getTime() + config.otpExpirySeconds * 1000);
    const cooldownUntil = new Date(now.getTime() + config.otpCooldownSeconds * 1000);

    // Attempt real delivery via configured provider (never fakes success)
    let deliveryStatus: 'SENT' | 'PROVIDER_UNAVAILABLE' | 'FAILED' = 'PROVIDER_UNAVAILABLE';
    let providerRef: string | null = null;
    const messageBody = `Your Dr. Rajeev's Abhi Healthcare verification code is ${otp}. Valid for ${Math.round(config.otpExpirySeconds / 60)} minutes. Do not share this code.`;

    if (input.channel === 'EMAIL') {
      const res = await patientMessaging.sendEmailSafe({
        to: normalizedValue,
        subject: "Verification Code - Dr. Rajeev's Abhi Healthcare",
        text: messageBody,
        html: `<p>${messageBody}</p>`,
      });
      deliveryStatus = res.providerStatus;
      providerRef = res.providerRef ?? null;
    } else if (input.channel === 'WHATSAPP') {
      const res = await patientMessaging.whatsapp.sendMessage({
        recipient: normalizedValue,
        templateCode: 'PATIENT_OTP_VERIFY',
        bodyText: messageBody,
      });
      deliveryStatus = res.providerStatus;
      providerRef = res.providerRef ?? null;
    } else {
      const res = await patientMessaging.sms.sendMessage({
        recipient: normalizedValue,
        templateCode: 'PATIENT_OTP_VERIFY',
        bodyText: messageBody,
      });
      deliveryStatus = res.providerStatus;
      providerRef = res.providerRef ?? null;
    }

    const challenge = await prisma.patientContactVerification.create({
      data: {
        organizationId: input.organizationId,
        patientId: input.patientId ?? null,
        contactId: input.contactId ?? null,
        channel: input.channel,
        normalizedValue,
        purpose: input.purpose,
        challengeId,
        otpHash,
        expiresAt,
        maxAttempts: config.otpMaxAttempts,
        cooldownUntil,
        deliveryStatus,
        providerRef,
        requestedBy: auth?.userId ?? null,
      },
    });

    await auditService.record({
      organizationId: input.organizationId,
      actorId: auth?.userId ?? null,
      action: 'PATIENT_CONTACT_VERIFICATION_REQUESTED',
      entityType: 'PatientContactVerification',
      entityId: challenge.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      // NEVER log OTP or full contact value!
      metadata: {
        channel: input.channel,
        purpose: input.purpose,
        deliveryStatus,
        patientId: input.patientId ?? null,
      },
    });

    await patientEventsService.publish({
      organizationId: input.organizationId,
      eventType: 'PATIENT_CONTACT_VERIFICATION_REQUESTED',
      entityType: 'PatientContactVerification',
      entityId: challenge.id,
      payload: {
        challengeId,
        channel: input.channel,
        purpose: input.purpose,
        deliveryStatus,
      },
    });

    return {
      challengeId,
      channel: input.channel,
      purpose: input.purpose,
      expiresAt: expiresAt.toISOString(),
      cooldownUntil: cooldownUntil.toISOString(),
      deliveryStatus,
      message:
        deliveryStatus === 'SENT'
          ? 'Verification code sent.'
          : 'Verification challenge created, but external delivery provider is not configured.',
    };
  }

  /**
   * Transaction-safe single-use OTP verification with row locking (prevents simultaneous replay!).
   */
  public async verifyOtp(
    auth: AdminAuthorizationContext | null,
    input: {
      organizationId: string;
      challengeId: string;
      otp: string;
      purpose?: PatientVerificationPurpose;
    },
    meta: RequestAuditMeta,
  ) {
    const secret = getPatientOtpHmacSecret();

    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "patient_contact_verifications"
        WHERE "challenge_id" = ${input.challengeId}
          AND "organization_id" = ${input.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw ApiError.badRequest('Invalid or expired verification challenge', 'OTP_INVALID');
      }

      const row = await tx.patientContactVerification.findUniqueOrThrow({
        where: { id: locked[0]!.id },
      });

      if (input.purpose && row.purpose !== input.purpose) {
        throw ApiError.badRequest('Invalid verification purpose', 'OTP_INVALID');
      }
      if (row.consumedAt) {
        throw ApiError.conflict('Verification challenge has already been used', 'OTP_ALREADY_USED');
      }
      if (row.invalidatedAt) {
        throw ApiError.badRequest('Verification challenge has been invalidated', 'OTP_INVALID');
      }
      if (row.expiresAt <= new Date()) {
        throw ApiError.badRequest('Verification code has expired', 'OTP_EXPIRED');
      }
      if (row.attempts >= row.maxAttempts) {
        throw ApiError.tooManyRequests('Maximum verification attempts exceeded', 'OTP_MAX_ATTEMPTS');
      }

      const candidateHash = hashOtpValue(
        input.otp.trim(),
        row.challengeId,
        row.normalizedValue,
        row.purpose,
        secret,
      );

      if (!timingSafeEqualHex(candidateHash, row.otpHash)) {
        const nextAttempts = row.attempts + 1;
        await tx.patientContactVerification.update({
          where: { id: row.id },
          data: {
            attempts: nextAttempts,
            ...(nextAttempts >= row.maxAttempts ? { invalidatedAt: new Date() } : {}),
          },
        });
        return { verified: false as const, remainingAttempts: Math.max(0, row.maxAttempts - nextAttempts) };
      }

      const now = new Date();
      await tx.patientContactVerification.update({
        where: { id: row.id },
        data: { consumedAt: now, attempts: { increment: 1 } },
      });

      // Mark linked patient contact verified (does NOT grant access to other patients sharing this phone!)
      if (row.contactId) {
        await tx.patientContact.updateMany({
          where: { id: row.contactId, organizationId: input.organizationId },
          data: { isVerified: true, verifiedAt: now, verificationMethod: `${row.channel}_OTP` },
        });
      }
      if (row.patientId) {
        await tx.patient.updateMany({
          where: { id: row.patientId, organizationId: input.organizationId },
          data: { verificationStatus: 'PARTIALLY_VERIFIED' },
        });
      }

      await auditService.record(
        {
          organizationId: input.organizationId,
          actorId: auth?.userId ?? null,
          action: 'PATIENT_CONTACT_VERIFIED',
          entityType: 'PatientContactVerification',
          entityId: row.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { channel: row.channel, purpose: row.purpose, patientId: row.patientId },
        },
        tx,
      );

      await patientEventsService.publish(
        {
          organizationId: input.organizationId,
          eventType: 'PATIENT_CONTACT_VERIFIED',
          entityType: 'PatientContactVerification',
          entityId: row.id,
          eventKey: `PATIENT_CONTACT_VERIFIED:${row.id}`,
          payload: {
            challengeId: row.challengeId,
            channel: row.channel,
            purpose: row.purpose,
            patientId: row.patientId,
          },
        },
        tx,
      );

      return {
        verified: true as const,
        challengeId: row.challengeId,
        channel: row.channel,
        purpose: row.purpose,
        verifiedAt: now.toISOString(),
        patientId: row.patientId,
        contactId: row.contactId,
      };
    });

    if (!result.verified) {
      throw ApiError.badRequest(
        `Invalid verification code (${result.remainingAttempts} attempts remaining).`,
        'OTP_INVALID',
      );
    }

    return result;
  }

  public async resendOtp(
    auth: AdminAuthorizationContext | null,
    input: { organizationId: string; challengeId: string },
    meta: RequestAuditMeta,
  ) {
    const existing = await prisma.patientContactVerification.findFirst({
      where: { challengeId: input.challengeId, organizationId: input.organizationId },
    });
    if (!existing) {
      throw ApiError.notFound('Verification challenge not found', 'OTP_INVALID');
    }
    return this.sendOtp(
      auth,
      {
        organizationId: input.organizationId,
        patientId: existing.patientId ?? undefined,
        contactId: existing.contactId ?? undefined,
        channel: existing.channel,
        contactValue: existing.normalizedValue,
        purpose: existing.purpose,
      },
      meta,
    );
  }
}

export const patientVerificationService = new PatientVerificationService();
