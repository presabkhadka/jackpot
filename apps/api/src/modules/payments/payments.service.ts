import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Stripe from 'stripe';
import type { CheckoutResponse, CreditPackDto, Paginated, PaginationQuery, PaymentsInfoDto, PurchaseDto } from '@jackpot/shared';
import { ApiException, accountSuspended } from '../../common/api-exception.js';
import { toCredits } from '../../common/credits.js';
import { uuidv7 } from '../../common/uuidv7.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { CreditPack, Purchase } from '../../generated/prisma/client.js';
import { WalletService } from '../wallet/wallet.service.js';
import { StripeGateway } from './stripe.gateway.js';
import type { Env } from '../../config/env.js';

export function toPackDto(p: CreditPack): CreditPackDto {
  return {
    id: p.slug,
    name: p.name,
    credits: toCredits(p.credits),
    priceCents: p.priceCents,
    currency: p.currency,
    badge: p.badge,
  };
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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stripe fields that are either an id or an expanded object. */
function idOf(ref: string | { id: string } | null | undefined): string | null {
  return typeof ref === 'string' ? ref : (ref?.id ?? null);
}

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
    const packs = await this.prisma.creditPack.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { priceCents: 'asc' }],
    });
    return { enabled: true, packs: packs.map(toPackDto) };
  }

  async createCheckout(userId: string, packSlug: string): Promise<CheckoutResponse> {
    if (!this.stripe.enabled) {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'PAYMENTS_UNAVAILABLE', 'The credit store is not available right now');
    }
    const pack = await this.prisma.creditPack.findUnique({
      where: { slug: packSlug },
    });
    if (!pack || !pack.active) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'INVALID_PACK', 'That credit pack is not for sale');
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, suspendedAt: true },
    });
    if (user.suspendedAt) throw accountSuspended();

    // Order first, with the price and credits snapshotted from the pack.
    const purchase = await this.prisma.purchase.create({
      data: {
        id: uuidv7(),
        userId,
        packId: pack.slug,
        credits: pack.credits,
        priceCents: pack.priceCents,
        currency: pack.currency,
      },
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
      await this.prisma.purchase.updateMany({
        where: { id: purchase.id, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
      throw new ApiException(HttpStatus.BAD_GATEWAY, 'PAYMENTS_UNAVAILABLE', 'Could not start checkout. Please try again.');
    }
    await this.prisma.purchase.update({
      where: { id: purchase.id },
      data: { stripeSessionId: session.id },
    });
    return { purchaseId: purchase.id, url: session.url };
  }

  async getPurchase(userId: string, purchaseId: string): Promise<PurchaseDto> {
    const purchase = await this.prisma.purchase.findFirst({
      where: { id: purchaseId, userId },
    });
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
    return {
      items: items.map(toPurchaseDto),
      nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null,
    };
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
      case 'charge.refunded': {
        const charge = event.data.object;
        if (!charge.refunded) {
          // Partial refund: the credits stay. Decide by hand whether to suspend the account.
          this.logger.warn(`Partial refund on charge ${charge.id} (${charge.amount_refunded}/${charge.amount}): credits not taken back`);
          return;
        }
        await this.reverse(idOf(charge.payment_intent), charge.metadata?.purchaseId, 'REFUNDED');
        return;
      }
      case 'charge.dispute.created': {
        const dispute = event.data.object;
        await this.reverse(idOf(dispute.payment_intent), dispute.metadata?.purchaseId, 'DISPUTED', dispute.reason);
        return;
      }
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
    const purchase = await this.prisma.purchase.findUnique({
      where: { id: purchaseId },
    });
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
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          stripeSessionId: session.id,
          stripePaymentIntentId: paymentIntent,
        },
      });
      if (won.count === 0) return;
      const wallet = await tx.wallet.findUniqueOrThrow({
        where: { userId: purchase.userId },
        select: { id: true },
      });
      await this.wallets.credit(tx, wallet.id, {
        type: 'PURCHASE',
        amount: purchase.credits,
        referenceId: purchase.id,
        description: `Bought ${toCredits(purchase.credits).toLocaleString('en-US')} credits (${purchase.packId})`,
      });
    });
    this.logger.log(`Purchase ${purchase.id} completed: +${purchase.credits} credits for user ${purchase.userId}`);
  }

  /**
   * A refund or chargeback on a purchase: takes the credits back (as many as the
   * wallet still holds) with a PURCHASE_REVERSAL ledger row, and suspends the
   * account after a chargeback or when the credits were already spent.
   *
   * The purchase row is locked first, so this and fulfilment never interleave.
   * Moving it to REFUNDED/DISPUTED is the idempotency guard: a repeated event
   * finds it already reversed and does nothing. A refund or dispute that arrives
   * before the purchase was fulfilled closes it, so it is never credited.
   */
  private async reverse(paymentIntentId: string | null, purchaseId: string | undefined, status: 'REFUNDED' | 'DISPUTED', reason?: string) {
    const or = [
      ...(paymentIntentId ? [{ stripePaymentIntentId: paymentIntentId }] : []),
      ...(purchaseId && UUID.test(purchaseId) ? [{ id: purchaseId }] : []),
    ];
    const found = or.length ? await this.prisma.purchase.findFirst({ where: { OR: or } }) : null;
    if (!found) {
      this.logger.warn(`${status} event for an unknown purchase (payment intent ${paymentIntentId ?? '-'})`);
      return;
    }

    const outcome = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT "status"::text AS "status" FROM "purchases" WHERE "id" = ${found.id}::uuid FOR UPDATE`;
      if (locked?.status !== 'PENDING' && locked?.status !== 'COMPLETED') return null; // already reversed or never paid
      await tx.purchase.update({ where: { id: found.id }, data: { status } });

      let taken = 0n;
      if (locked.status === 'COMPLETED') {
        const label = status === 'REFUNDED' ? 'Refund' : 'Chargeback';
        ({ taken } = await this.wallets.debitUpTo(tx, found.userId, {
          type: 'PURCHASE_REVERSAL',
          amount: found.credits,
          referenceId: found.id,
          description: `${label}: ${toCredits(found.credits).toLocaleString('en-US')} credits taken back (${found.packId})`,
        }));
      }
      const shortfall = locked.status === 'COMPLETED' ? found.credits - taken : 0n;
      const suspendReason =
        status === 'DISPUTED'
          ? `Chargeback on purchase ${found.id}${reason ? ` (${reason})` : ''}`
          : shortfall > 0n
            ? `Refunded purchase ${found.id}: ${toCredits(shortfall)} credits were already spent`
            : null;
      if (suspendReason) {
        await tx.user.updateMany({
          where: { id: found.userId, suspendedAt: null },
          data: {
            suspendedAt: new Date(),
            suspendedReason: suspendReason.slice(0, 200),
          },
        });
      }
      return { taken, shortfall, suspended: suspendReason !== null };
    });
    if (outcome) {
      this.logger.warn(
        `Purchase ${found.id} ${status}: -${outcome.taken} credits` +
          (outcome.shortfall > 0n ? `, ${outcome.shortfall} already spent` : '') +
          (outcome.suspended ? `; user ${found.userId} suspended` : ''),
      );
    }
  }

  private async close(session: Stripe.Checkout.Session, status: 'FAILED' | 'EXPIRED') {
    const purchaseId = this.purchaseIdOf(session);
    if (!purchaseId) return;
    await this.prisma.purchase.updateMany({
      where: { id: purchaseId, status: 'PENDING' },
      data: { status },
    });
  }
}
