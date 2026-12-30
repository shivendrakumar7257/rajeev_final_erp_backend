import Razorpay from 'razorpay';
import { validatePaymentVerification, validateWebhookSignature } from 'razorpay/dist/utils/razorpay-utils.js';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';

export interface CreateOrderInput {
  amountPaise: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface ProviderOrderResult {
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  status: string;
  rawMeta?: Record<string, unknown>;
}

export interface ProviderPaymentDetails {
  providerPaymentId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  method?: string;
}

export interface ProviderRefundResult {
  providerRefundId: string;
  providerPaymentId: string;
  amountPaise: number;
  status: 'pending' | 'processed' | 'failed';
}

export interface PaymentGatewayProvider {
  readonly providerName: string;
  readonly isEnabled: boolean;
  readonly keyIdPublic: string | null;

  createOrder(input: CreateOrderInput): Promise<ProviderOrderResult>;
  verifyCheckoutSignature(params: { orderId: string; paymentId: string; signature: string }): boolean;
  verifyWebhookSignature(rawBody: string, signature: string): boolean;
  fetchPayment(providerPaymentId: string): Promise<ProviderPaymentDetails>;
  createRefund(params: {
    providerPaymentId: string;
    amountPaise: number;
    notes?: Record<string, string>;
    idempotencyKey?: string;
  }): Promise<ProviderRefundResult>;
}

/**
 * Official Razorpay Standard Checkout Backend Provider (razorpay SDK v2.9.9).
 * Fail-closed when RAZORPAY_ENABLED=false or credentials are missing.
 * NEVER exposes RAZORPAY_KEY_SECRET or RAZORPAY_WEBHOOK_SECRET in responses.
 */
export class RazorpayPaymentProvider implements PaymentGatewayProvider {
  public readonly providerName = 'RAZORPAY';
  private client: Razorpay | null = null;

  public get isEnabled(): boolean {
    return Boolean(env.RAZORPAY_ENABLED && env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  }

  public get keyIdPublic(): string | null {
    return this.isEnabled ? env.RAZORPAY_KEY_ID || null : null;
  }

  private getClient(): Razorpay {
    if (!this.isEnabled) {
      throw ApiError.serviceUnavailable(
        'Razorpay payment gateway is disabled or missing server credentials.',
        'RAZORPAY_NOT_CONFIGURED',
      );
    }
    if (!this.client) {
      this.client = new Razorpay({
        key_id: env.RAZORPAY_KEY_ID,
        key_secret: env.RAZORPAY_KEY_SECRET,
      });
    }
    return this.client;
  }

  public async createOrder(input: CreateOrderInput): Promise<ProviderOrderResult> {
    const rzp = this.getClient();
    const order = await rzp.orders.create({
      amount: input.amountPaise,
      currency: input.currency,
      receipt: input.receipt.slice(0, 40),
      notes: input.notes ?? {},
    });
    return {
      providerOrderId: order.id,
      amountPaise: Number(order.amount),
      currency: order.currency,
      status: order.status,
      rawMeta: { receipt: order.receipt },
    };
  }

  public verifyCheckoutSignature(params: { orderId: string; paymentId: string; signature: string }): boolean {
    if (!this.isEnabled) return false;
    try {
      return validatePaymentVerification(
        { order_id: params.orderId, payment_id: params.paymentId },
        params.signature,
        env.RAZORPAY_KEY_SECRET,
      );
    } catch {
      return false;
    }
  }

  public verifyWebhookSignature(rawBody: string, signature: string): boolean {
    if (!env.RAZORPAY_WEBHOOK_SECRET || !signature) return false;
    try {
      return validateWebhookSignature(rawBody, signature, env.RAZORPAY_WEBHOOK_SECRET);
    } catch {
      return false;
    }
  }

  public async fetchPayment(providerPaymentId: string): Promise<ProviderPaymentDetails> {
    const rzp = this.getClient();
    const pay = await rzp.payments.fetch(providerPaymentId);
    return {
      providerPaymentId: pay.id,
      providerOrderId: String(pay.order_id ?? ''),
      amountPaise: Number(pay.amount),
      currency: String(pay.currency),
      status: pay.status as ProviderPaymentDetails['status'],
      method: pay.method,
    };
  }

  public async createRefund(params: {
    providerPaymentId: string;
    amountPaise: number;
    notes?: Record<string, string>;
  }): Promise<ProviderRefundResult> {
    const rzp = this.getClient();
    const refund = await rzp.payments.refund(params.providerPaymentId, {
      amount: params.amountPaise,
      notes: params.notes ?? {},
    });
    return {
      providerRefundId: refund.id,
      providerPaymentId: refund.payment_id,
      amountPaise: Number(refund.amount ?? params.amountPaise),
      status: refund.status === 'processed' ? 'processed' : refund.status === 'failed' ? 'failed' : 'pending',
    };
  }
}

export const defaultRazorpayProvider = new RazorpayPaymentProvider();

/**
 * Registry allows swapping an isolated test adapter during automated testing
 * while keeping production strictly bound to the official Razorpay provider.
 */
export class PaymentGatewayRegistry {
  public active: PaymentGatewayProvider = defaultRazorpayProvider;

  public reset(): void {
    this.active = defaultRazorpayProvider;
  }
}

export const paymentGateway = new PaymentGatewayRegistry();
