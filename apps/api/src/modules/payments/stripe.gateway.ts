import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import type { Env } from '../../config/env.js';

export interface CheckoutInput {
  purchaseId: string;
  userId: string;
  email: string;
  productName: string;
  description: string;
  amountCents: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
}

/**
 * Thin wrapper over the Stripe SDK: the only place that talks to Stripe.
 * Tests replace `createCheckoutSession`; webhook verification always uses the real SDK.
 */
@Injectable()
export class StripeGateway {
  private client: Stripe | null = null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  get enabled(): boolean {
    return !!(this.config.get('STRIPE_SECRET_KEY', { infer: true }) && this.config.get('STRIPE_WEBHOOK_SECRET', { infer: true }));
  }

  private stripe(): Stripe {
    this.client ??= new Stripe(this.config.get('STRIPE_SECRET_KEY', { infer: true })!, {
      maxNetworkRetries: 2,
      timeout: 15_000,
      appInfo: { name: 'fruit-machine-arcade' },
    });
    return this.client;
  }

  async createCheckoutSession(input: CheckoutInput): Promise<{ id: string; url: string }> {
    const session = await this.stripe().checkout.sessions.create(
      {
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: input.currency,
              unit_amount: input.amountCents,
              product_data: { name: input.productName, description: input.description },
            },
          },
        ],
        client_reference_id: input.purchaseId,
        customer_email: input.email,
        metadata: { purchaseId: input.purchaseId, userId: input.userId },
        payment_intent_data: { metadata: { purchaseId: input.purchaseId } },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        // Short-lived: Stripe's minimum is 30 minutes.
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      },
      // A retried request for the same purchase never creates a second session.
      { idempotencyKey: `checkout:${input.purchaseId}` },
    );
    if (!session.url) throw new Error('Stripe returned a Checkout Session without a URL');
    return { id: session.id, url: session.url };
  }

  /** Verifies the Stripe-Signature header against the raw body. Throws on any mismatch. */
  constructEvent(rawBody: Buffer, signature: string): Stripe.Event {
    return Stripe.webhooks.constructEvent(rawBody, signature, this.config.get('STRIPE_WEBHOOK_SECRET', { infer: true })!);
  }
}
