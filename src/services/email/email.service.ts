import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import {
  buildAdminWelcomeEmail,
  buildPasswordChangedEmail,
  type AdminWelcomeEmailData,
  type PasswordChangedEmailData,
} from './templates/admin-onboarding.template.js';
import {
  buildEmployeeWelcomeEmail,
  type EmployeeWelcomeEmailData,
} from './templates/employee-onboarding.template.js';
import {
  buildDocumentExpiryReminderEmail,
  buildLetterIssuedEmail,
  buildOnboardingStartedEmail,
  type DocumentExpiryReminderEmailData,
  type LetterIssuedEmailData,
  type OnboardingStartedEmailData,
} from './templates/hrms-phase8.template.js';

export interface EmailSubmissionResult {
  accepted: boolean;
  sanitizedFailureReason: string | null;
  messageId?: string;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Strip potential credentials, URLs with userinfo, and verbose stack details
 * from SMTP errors before persisting or logging them.
 */
export function sanitizeSmtpErrorReason(err: unknown): string {
  if (!err) return 'EMAIL_DELIVERY_FAILED';

  const errorObj = err as { code?: unknown; responseCode?: unknown; message?: unknown };
  const code = typeof errorObj.code === 'string' ? errorObj.code : undefined;
  const responseCode =
    typeof errorObj.responseCode === 'number' ? String(errorObj.responseCode) : undefined;

  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') {
    return 'SMTP_CONNECTION_TIMEOUT';
  }
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EHOSTUNREACH') {
    return 'SMTP_HOST_UNREACHABLE';
  }
  if (code === 'EAUTH' || responseCode === '535') {
    return 'SMTP_AUTHENTICATION_FAILED';
  }
  if (code === 'EENVELOPE') {
    return 'SMTP_RECIPIENT_REJECTED';
  }
  if (responseCode) {
    return `SMTP_REJECTED_${responseCode}`;
  }
  if (code && /^[A-Z0-9_]{3,40}$/.test(code)) {
    return `SMTP_ERROR_${code}`;
  }

  return 'SMTP_DELIVERY_FAILED';
}

function buildFromAddress(): string {
  const fromEmail = env.EMAIL_FROM_ADDRESS || env.SMTP_USER || 'no-reply@localhost';
  const safeName = env.EMAIL_FROM_NAME.replace(/[\r\n"<>]/g, ' ').trim();
  return `"${safeName}" <${fromEmail}>`;
}

export class EmailService {
  private customTransport: Transporter | null = null;
  private smtpTransport: Transporter | null = null;

  /**
   * Inject a custom Nodemailer transport (used by automated tests to prevent real emails).
   */
  public setTransport(transport: Transporter | null): void {
    this.customTransport = transport;
  }

  private getTransport(): Transporter | null {
    if (this.customTransport) {
      return this.customTransport;
    }

    if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS || !env.EMAIL_FROM_ADDRESS) {
      return null;
    }

    if (!this.smtpTransport) {
      this.smtpTransport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        requireTLS: !env.SMTP_SECURE && env.IS_PRODUCTION,
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
        tls: {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
        // Never emit SMTP payloads, credentials, or message bodies into logs
        logger: false,
        debug: false,
      });
    }

    return this.smtpTransport;
  }

  public async sendEmail(input: SendEmailInput): Promise<EmailSubmissionResult> {
    const transport = this.getTransport();
    if (!transport) {
      logger.warn(
        { event: 'email_send_skipped', reason: 'SMTP_NOT_CONFIGURED' },
        'SMTP transport is not configured; email submission marked as failed',
      );
      return {
        accepted: false,
        sanitizedFailureReason: 'SMTP_NOT_CONFIGURED',
      };
    }

    try {
      const info = (await transport.sendMail({
        from: buildFromAddress(),
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      })) as { accepted?: unknown[]; messageId?: string };

      const acceptedCount = Array.isArray(info.accepted) ? info.accepted.length : 1;
      if (acceptedCount === 0) {
        return {
          accepted: false,
          sanitizedFailureReason: 'SMTP_RECIPIENT_REJECTED',
        };
      }

      return {
        accepted: true,
        sanitizedFailureReason: null,
        messageId: typeof info.messageId === 'string' ? info.messageId : undefined,
      };
    } catch (err) {
      const sanitizedReason = sanitizeSmtpErrorReason(err);
      logger.warn(
        { event: 'email_send_failed', reason: sanitizedReason },
        'SMTP email submission failed',
      );
      return {
        accepted: false,
        sanitizedFailureReason: sanitizedReason,
      };
    }
  }

  public async sendAdminWelcomeEmail(
    data: Omit<AdminWelcomeEmailData, 'loginUrl' | 'validityHours'> & {
      loginUrl?: string;
      validityHours?: number;
    },
  ): Promise<EmailSubmissionResult> {
    const template = buildAdminWelcomeEmail({
      fullName: data.fullName,
      adminCode: data.adminCode,
      email: data.email,
      temporaryPassword: data.temporaryPassword,
      loginUrl: data.loginUrl ?? env.ERP_LOGIN_URL,
      validityHours: data.validityHours ?? env.ADMIN_TEMP_PASSWORD_EXPIRY_HOURS,
    });

    return this.sendEmail({
      to: data.email,
      subject: template.subject,
      text: template.text,
      html: template.html,
    });
  }

  public async sendEmployeeWelcomeEmail(
    data: Omit<EmployeeWelcomeEmailData, 'loginUrl' | 'validityHours'> & {
      loginUrl?: string;
      validityHours?: number;
    },
  ): Promise<EmailSubmissionResult> {
    const template = buildEmployeeWelcomeEmail({
      fullName: data.fullName,
      employeeCode: data.employeeCode,
      designation: data.designation,
      joiningDate: data.joiningDate,
      branches: data.branches,
      modules: data.modules,
      email: data.email,
      temporaryPassword: data.temporaryPassword,
      loginUrl: data.loginUrl ?? env.ERP_LOGIN_URL,
      validityHours: data.validityHours ?? env.ADMIN_TEMP_PASSWORD_EXPIRY_HOURS,
    });

    return this.sendEmail({
      to: data.email,
      subject: template.subject,
      text: template.text,
      html: template.html,
    });
  }

  public async sendPasswordChangedEmail(
    data: Omit<PasswordChangedEmailData, 'loginUrl'> & { loginUrl?: string },
  ): Promise<EmailSubmissionResult> {
    const template = buildPasswordChangedEmail({
      fullName: data.fullName,
      email: data.email,
      changedAtIso: data.changedAtIso,
      loginUrl: data.loginUrl ?? env.ERP_LOGIN_URL,
    });

    return this.sendEmail({
      to: data.email,
      subject: template.subject,
      text: template.text,
      html: template.html,
    });
  }

  public async sendDocumentExpiryReminderEmail(
    to: string,
    data: Omit<DocumentExpiryReminderEmailData, 'loginUrl'> & { loginUrl?: string },
  ): Promise<EmailSubmissionResult> {
    const template = buildDocumentExpiryReminderEmail({
      ...data,
      loginUrl: data.loginUrl ?? env.ERP_LOGIN_URL,
    });
    return this.sendEmail({
      to,
      subject: template.subject,
      text: template.text,
      html: template.html,
    });
  }

  public async sendOnboardingStartedEmail(
    to: string,
    data: Omit<OnboardingStartedEmailData, 'loginUrl'> & { loginUrl?: string },
  ): Promise<EmailSubmissionResult> {
    const template = buildOnboardingStartedEmail({
      ...data,
      loginUrl: data.loginUrl ?? env.ERP_LOGIN_URL,
    });
    return this.sendEmail({
      to,
      subject: template.subject,
      text: template.text,
      html: template.html,
    });
  }

  public async sendLetterIssuedEmail(
    to: string,
    data: Omit<LetterIssuedEmailData, 'loginUrl'> & { loginUrl?: string },
  ): Promise<EmailSubmissionResult> {
    const template = buildLetterIssuedEmail({
      ...data,
      loginUrl: data.loginUrl ?? env.ERP_LOGIN_URL,
    });
    return this.sendEmail({
      to,
      subject: template.subject,
      text: template.text,
      html: template.html,
    });
  }
}

export const emailService = new EmailService();
