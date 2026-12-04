import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Stripe from 'stripe';
import type { CheckoutResponse, CreditPackDto, Paginated, PaginationQuery, PaymentsInfoDto, PurchaseDto } from '@jackpot/shared';
import { ApiException } from '../../common/api-exception.js';
import { toCredits } from '../../common/credits.js';
import { uuidv7 } from '../../common/uuidv7.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { CreditPack, Purchase } from '../../generated/prisma/client.js';
import { WalletService } from '../wallet/wallet.service.js';
import { StripeGateway } from './stripe.gateway.js';
import type { Env } from '../../config/env.js';

export function toPackDto(p: CreditPack): CreditPackDto {
  return { id: p.slug, name: p.name, credits: toCredits(p.credits), priceCents: p.priceCents, currency: p.currency, badge: p.badge };
}

function toPurchaseDto(p: Purchase): PurchaseDto {
  return {
    id: p.id,
    packId: p.packId,
    credits: toCredits(p.credits),
    priceCents: p.priceCents,
    currency: p.currency,
    status: p.status,
    createdAt: p.createdAt.toISOString(),
    completedAt: p.completedAt?.toISOString() ?? null,
  };
}

/**
 * Credit purchases through Stripe Checkout.
 *
 * The browser never decides that a payment succeeded: credits are added only
 * when a signature-verified webhook reports a paid session whose amount and
 * currency match the order. Fulfilment is one transaction that moves the
 * purchase PENDING -> COMPLETED with a conditional UPDATE and writes the
 * PURCHASE ledger row, so a webhook delivered twice (or concurrently) credits once.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wallets: WalletService,
    private readonly stripe: StripeGateway,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async info(): Promise<PaymentsInfoDto> {
    if (!this.stripe.enabled) return { enabled: false, packs: [] };
    const packs = await this.prisma.creditPack.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { priceCents: 'asc' }] });
    return { enabled: true, packs: packs.map(toPackDto) };
  }

  async createCheckout(userId: string, packSlug: string): Promise<CheckoutResponse> {
    if (!this.stripe.enabled) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'PAYMENTS_UNAVAILABLE', 'The credit store is not available right now');
    }
    const pack = await this.prisma.creditPack.findUnique({ where: { slug: packSlug } });
    if (!pack || !pack.active) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'INVALID_PACK', 'That credit pack is not for sale');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });

    // Order first, with the price and credits snapshotted from the pack.
    const purchase = await this.prisma.purchase.create({
      data: { id: uuidv7(), userId, packId: pack.slug, credits: pack.credits, priceCents: pack.priceCents, currency: pack.currency },
    });

    const web = this.config.get('WEB_ORIGIN', { infer: true });
    const credits = toCredits(pack.credits).toLocaleString('en-US');
    let session: { id: string; url: string };
    try {
      session = await this.stripe.createCheckoutSession({
        purchaseId: purchase.id,
        userId,
        email: user.email,
        productName: `${credits} virtual credits (${pack.name})`,
        description: 'Virtual credits for Fruit Machine Arcade. No cash value; cannot be redeemed or exchanged for prizes.',
        amountCents: pack.priceCents,
        currency: pack.currency,
        successUrl: `${web}/?purchase=${purchase.id}`,
        cancelUrl: `${web}/?purchase=${purchase.id}&cancelled=1`,
      });
    } catch (error) {
      this.logger.error(`Stripe checkout failed for purchase ${purchase.id}`, error as Error);
      await this.prisma.purchase.updateMany({ where: { id: purchase.id, status: 'PENDING' }, data: { status: 'FAILED' } });
      throw new ApiException(HttpStatus.BAD_GATEWAY, 'PAYMENTS_UNAVAILABLE', 'Could not start checkout. Please try again.');
    }
    await this.prisma.purchase.update({ where: { id: purchase.id }, data: { stripeSessionId: session.id } });
    return { purchaseId: purchase.id, url: session.url };
  }

  async getPurchase(userId: string, purchaseId: string): Promise<PurchaseDto> {
    const purchase = await this.prisma.purchase.findFirst({ where: { id: purchaseId, userId } });
    if (!purchase) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Purchase not found');
    return toPurchaseDto(purchase);
  }

  async listPurchases(userId: string, page: PaginationQuery): Promise<Paginated<PurchaseDto>> {
    const rows = await this.prisma.purchase.findMany({
      where: { userId, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: page.limit + 1,
    });
    const items = rows.slice(0, page.limit);
    return { items: items.map(toPurchaseDto), nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null };
  }

  verifyWebhook(rawBody: Buffer | undefined, signature: string | undefined): Stripe.Event {
    if (!this.stripe.enabled) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'PAYMENTS_UNAVAILABLE', 'Payments are not configured');
    if (!rawBody || !signature) throw new ApiException(HttpStatus.BAD_REQUEST, 'INVALID_WEBHOOK', 'Missing body or signature');
    try {
      return this.stripe.constructEvent(rawBody, signature);
    } catch {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'INVALID_WEBHOOK', 'Invalid webhook signature');
    }
  }

  async handleEvent(event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case 'checkout.session.completed':
        // Card payments are paid here; delayed methods (bank debits) settle later.
        if (event.data.object.payment_status === 'paid') await this.fulfil(event.data.object);
        return;
      case 'checkout.session.async_payment_succeeded':
        await this.fulfil(event.data.object);
        return;
      case 'checkout.session.async_payment_failed':
        await this.close(event.data.object, 'FAILED');
        return;
      case 'checkout.session.expired':
        await this.close(event.data.object, 'EXPIRED');
        return;
      default:
        return; // Not subscribed / not relevant.
    }
  }

  private purchaseIdOf(session: Stripe.Checkout.Session): string | null {
    return session.client_reference_id ?? session.metadata?.purchaseId ?? null;
  }

  private async fulfil(session: Stripe.Checkout.Session) {
    const purchaseId = this.purchaseIdOf(session);
    if (!purchaseId) return;
    const purchase = await this.prisma.purchase.findUnique({ where: { id: purchaseId } });
    if (!purchase) {
      this.logger.warn(`Webhook for unknown purchase ${purchaseId} (session ${session.id})`);
      return;
    }
    if (purchase.status !== 'PENDING') return; // Already handled (duplicate delivery).

    const matches =
      (purchase.stripeSessionId === null || purchase.stripeSessionId === session.id) &&
      session.amount_total === purchase.priceCents &&
      session.currency?.toLowerCase() === purchase.currency;
    if (!matches) {
      this.logger.error(
        `Refusing to credit purchase ${purchase.id}: session ${session.id} paid ${session.amount_total} ${session.currency}, ` +
          `order is ${purchase.priceCents} ${purchase.currency}`,
      );
      await this.close(session, 'FAILED');
      return;
    }

    const paymentIntent = typeof session.payment_intent === 'string' ? session.payment_intent : (session.payment_intent?.id ?? null);
    await this.prisma.$transaction(async (tx) => {
      // The conditional transition is the idempotency guard: only one delivery wins.
      const won = await tx.purchase.updateMany({
        where: { id: purchase.id, status: 'PENDING' },
        data: { status: 'COMPLETED', completedAt: new Date(), stripeSessionId: session.id, stripePaymentIntentId: paymentIntent },
      });
      if (won.count === 0) return;
      const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: purchase.userId }, select: { id: true } });
      await this.wallets.credit(tx, wallet.id, {
        type: 'PURCHASE',
        amount: purchase.credits,
        referenceId: purchase.id,
        description: `Bought ${toCredits(purchase.credits).toLocaleString('en-US')} credits (${purchase.packId})`,
      });
    });
    this.logger.log(`Purchase ${purchase.id} completed: +${purchase.credits} credits for user ${purchase.userId}`);
  }

  private async close(session: Stripe.Checkout.Session, status: 'FAILED' | 'EXPIRED') {
    const purchaseId = this.purchaseIdOf(session);
    if (!purchaseId) return;
    await this.prisma.purchase.updateMany({ where: { id: purchaseId, status: 'PENDING' }, data: { status } });
  }
}
