import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { emailService } from '../../services/email/email.service.js';

export interface ProviderSendResult {
  submitted: boolean;
  providerStatus: 'SUBMITTED' | 'SENT' | 'PROVIDER_UNAVAILABLE' | 'FAILED';
  providerName: string;
  providerMessageId?: string;
  sanitizedError?: string;
}

export interface EmailProvider {
  readonly isEnabled: boolean;
  readonly providerName: string;
  send(input: { to: string; subject: string; text: string; html: string }): Promise<ProviderSendResult>;
}

export interface WhatsAppProvider {
  readonly isEnabled: boolean;
  readonly providerName: string;
  sendTemplate(input: {
    toPhoneE164: string;
    templateName: string;
    languageCode: string;
    bodyParameters: string[];
  }): Promise<ProviderSendResult>;
  verifyWebhookChallenge(mode: string | undefined, verifyToken: string | undefined, challenge: string | undefined): string | null;
  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean;
}

export interface SmsProvider {
  readonly isEnabled: boolean;
  readonly providerName: string;
  send(input: { toPhoneE164: string; text: string; templateRef?: string }): Promise<ProviderSendResult>;
}

class SmtpEmailProvider implements EmailProvider {
  public readonly providerName = 'SMTP_NODEMAILER';

  public get isEnabled(): boolean {
    return Boolean(env.EMAIL_ENABLED && env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.EMAIL_FROM_ADDRESS);
  }

  public async send(input: { to: string; subject: string; text: string; html: string }): Promise<ProviderSendResult> {
    if (!env.EMAIL_ENABLED && !env.SMTP_HOST) {
      return {
        submitted: false,
        providerStatus: 'PROVIDER_UNAVAILABLE',
        providerName: this.providerName,
        sanitizedError: 'EMAIL_DISABLED_OR_NOT_CONFIGURED',
      };
    }
    const res = await emailService.sendEmail(input);
    if (res.accepted) {
      return {
        submitted: true,
        providerStatus: 'SENT',
        providerName: this.providerName,
        providerMessageId: res.messageId,
      };
    }
    return {
      submitted: false,
      providerStatus: res.sanitizedFailureReason === 'SMTP_NOT_CONFIGURED' ? 'PROVIDER_UNAVAILABLE' : 'FAILED',
      providerName: this.providerName,
      sanitizedError: res.sanitizedFailureReason ?? 'EMAIL_SEND_FAILED',
    };
  }
}

/**
 * Official Meta WhatsApp Business Cloud API Provider.
 * Endpoint: https://graph.facebook.com/{WHATSAPP_API_VERSION}/{WHATSAPP_PHONE_NUMBER_ID}/messages
 * Never marks message DELIVERED merely on API submit (waits for webhook callback!).
 */
class MetaWhatsAppCloudProvider implements WhatsAppProvider {
  public readonly providerName = 'META_WHATSAPP_CLOUD';

  public get isEnabled(): boolean {
    return Boolean(
      env.WHATSAPP_ENABLED &&
        env.WHATSAPP_PROVIDER === 'meta' &&
        env.WHATSAPP_PHONE_NUMBER_ID &&
        env.WHATSAPP_ACCESS_TOKEN,
    );
  }

  public async sendTemplate(input: {
    toPhoneE164: string;
    templateName: string;
    languageCode: string;
    bodyParameters: string[];
  }): Promise<ProviderSendResult> {
    if (!this.isEnabled) {
      return {
        submitted: false,
        providerStatus: 'PROVIDER_UNAVAILABLE',
        providerName: this.providerName,
        sanitizedError: 'WHATSAPP_PROVIDER_DISABLED_OR_UNCONFIGURED',
      };
    }

    const toDigits = input.toPhoneE164.replace(/\D/g, '');
    const url = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toDigits,
          type: 'template',
          template: {
            name: input.templateName,
            language: { code: input.languageCode },
            components:
              input.bodyParameters.length > 0
                ? [
                    {
                      type: 'body',
                      parameters: input.bodyParameters.map((text) => ({ type: 'text', text })),
                    },
                  ]
                : [],
          },
        }),
      });

      if (!response.ok) {
        return {
          submitted: false,
          providerStatus: 'FAILED',
          providerName: this.providerName,
          sanitizedError: `WHATSAPP_HTTP_${response.status}`,
        };
      }
      const data = (await response.json()) as { messages?: Array<{ id?: string }> };
      return {
        submitted: true,
        providerStatus: 'SUBMITTED', // NEVER mark DELIVERED without webhook callback!
        providerName: this.providerName,
        providerMessageId: data.messages?.[0]?.id,
      };
    } catch {
      return {
        submitted: false,
        providerStatus: 'FAILED',
        providerName: this.providerName,
        sanitizedError: 'WHATSAPP_NETWORK_ERROR',
      };
    }
  }

  public verifyWebhookChallenge(
    mode: string | undefined,
    verifyToken: string | undefined,
    challenge: string | undefined,
  ): string | null {
    if (
      mode === 'subscribe' &&
      env.WHATSAPP_WEBHOOK_VERIFY_TOKEN &&
      verifyToken === env.WHATSAPP_WEBHOOK_VERIFY_TOKEN &&
      challenge
    ) {
      return challenge;
    }
    return null;
  }

  public verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
    if (!env.WHATSAPP_APP_SECRET || !signatureHeader) return false;
    const expected = `sha256=${crypto
      .createHmac('sha256', env.WHATSAPP_APP_SECRET)
      .update(rawBody)
      .digest('hex')}`;
    const a = Buffer.from(expected);
    const b = Buffer.from(signatureHeader);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}

class UnconfiguredSmsProvider implements SmsProvider {
  public readonly providerName = 'SMS_UNCONFIGURED';
  public readonly isEnabled = false;

  public send(): Promise<ProviderSendResult> {
    return Promise.resolve({
      submitted: false,
      providerStatus: 'PROVIDER_UNAVAILABLE',
      providerName: this.providerName,
      sanitizedError: 'SMS_PROVIDER_NOT_CONFIGURED',
    });
  }
}

const defaultEmailProvider = new SmtpEmailProvider();
const defaultWhatsAppProvider = new MetaWhatsAppCloudProvider();
const defaultSmsProvider = new UnconfiguredSmsProvider();

export class CommunicationProviderRegistry {
  public email: EmailProvider = defaultEmailProvider;
  public whatsapp: WhatsAppProvider = defaultWhatsAppProvider;
  public sms: SmsProvider = defaultSmsProvider;

  public getStatus() {
    return {
      email: { enabled: this.email.isEnabled, provider: this.email.providerName },
      whatsapp: { enabled: this.whatsapp.isEnabled, provider: this.whatsapp.providerName },
      sms: { enabled: this.sms.isEnabled, provider: this.sms.providerName },
      realtime: { enabled: env.REALTIME_ENABLED },
    };
  }

  public reset(): void {
    this.email = defaultEmailProvider;
    this.whatsapp = defaultWhatsAppProvider;
    this.sms = defaultSmsProvider;
  }
}

export const communicationProviders = new CommunicationProviderRegistry();
