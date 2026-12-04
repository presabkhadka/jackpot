import { randomUUID } from 'node:crypto';
import {
  createTestApp,
  ledgerMismatches,
  OUTCOMES,
  registerPlayer,
  resetData,
  signedStripeEvent,
  spin,
  type TestContext,
} from './helpers.js';

// This file runs the API as production does: players start with zero credits.
vi.hoisted(() => {
  process.env.INITIAL_CREDITS = '0';
});

/** A Checkout Session object as Stripe would send it for a purchase. */
function session(purchaseId: string, over: Record<string, unknown> = {}) {
  return {
    id: `cs_test_${purchaseId}`,
    object: 'checkout.session',
    client_reference_id: purchaseId,
    metadata: { purchaseId },
    amount_total: 499,
    currency: 'usd',
    payment_status: 'paid',
    payment_intent: 'pi_test_123',
    ...over,
  };
}

describe('credits & payments (integration)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetData(ctx));
  afterAll(() => ctx.app.close());

  const deliver = (type: string, object: Record<string, unknown>) => {
    const { payload, header } = signedStripeEvent(type, object);
    return ctx.http().post('/api/v1/payments/webhook').set('Stripe-Signature', header).set('Content-Type', 'application/json').send(payload);
  };

  async function buy(agent: Awaited<ReturnType<typeof registerPlayer>>['agent'], packId = 'starter') {
    const res = await agent.post('/api/v1/payments/checkout').send({ packId }).expect(201);
    return res.body as { purchaseId: string; url: string };
  }

  describe('zero starting credits', () => {
    it('opens new players with an empty wallet and no ledger rows', async () => {
      const { agent } = await registerPlayer(ctx);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
      expect((await agent.get('/api/v1/wallet/transactions')).body.items).toEqual([]);
    });

    it('refuses to spin without credits and records nothing', async () => {
      const { agent } = await registerPlayer(ctx);
      const res = await spin(agent, 1).expect(422);
      expect(res.body.code).toBe('INSUFFICIENT_CREDITS');
      expect(await ctx.prisma.spin.count()).toBe(0);
      expect(await ctx.prisma.walletTransaction.count()).toBe(0);
    });
  });

  describe('store', () => {
    it('lists active packs with server-side prices', async () => {
      const res = await ctx.http().get('/api/v1/payments').expect(200);
      expect(res.body).toEqual({
        enabled: true,
        packs: [
          { id: 'starter', name: 'Starter', credits: 500, priceCents: 499, currency: 'usd', badge: null },
          { id: 'player', name: 'Player', credits: 1200, priceCents: 999, currency: 'usd', badge: 'Popular' },
        ],
      });
    });

    it('requires a session to check out', async () => {
      await ctx.http().post('/api/v1/payments/checkout').send({ packId: 'starter' }).expect(401);
    });

    it('rejects unknown and archived packs', async () => {
      const { agent } = await registerPlayer(ctx);
      expect((await agent.post('/api/v1/payments/checkout').send({ packId: 'free-money' }).expect(422)).body.code).toBe('INVALID_PACK');
      await ctx.prisma.creditPack.update({ where: { slug: 'player' }, data: { active: false } });
      expect((await agent.post('/api/v1/payments/checkout').send({ packId: 'player' }).expect(422)).body.code).toBe('INVALID_PACK');
    });

    it('creates a pending purchase priced by the server and a Checkout Session for it', async () => {
      const { agent, user } = await registerPlayer(ctx);
      const { purchaseId, url } = await buy(agent);
      expect(url).toBe(`https://checkout.stripe.test/${purchaseId}`);
      expect(ctx.stripe.sessions[0]).toMatchObject({
        purchaseId,
        userId: user.id,
        email: user.email,
        amountCents: 499,
        currency: 'usd',
        successUrl: `http://localhost:3000/?purchase=${purchaseId}`,
      });
      const purchase = (await agent.get(`/api/v1/payments/purchases/${purchaseId}`).expect(200)).body;
      expect(purchase).toMatchObject({ id: purchaseId, packId: 'starter', credits: 500, priceCents: 499, status: 'PENDING' });
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
    });

    it('marks the purchase FAILED when Stripe is unreachable', async () => {
      const { agent } = await registerPlayer(ctx);
      ctx.stripe.fail = true;
      expect((await agent.post('/api/v1/payments/checkout').send({ packId: 'starter' }).expect(502)).body.code).toBe('PAYMENTS_UNAVAILABLE');
      expect(await ctx.prisma.purchase.findFirstOrThrow()).toMatchObject({ status: 'FAILED' });
    });

    it("hides other players' purchases", async () => {
      const a = await registerPlayer(ctx);
      const b = await registerPlayer(ctx);
      const { purchaseId } = await buy(a.agent);
      await b.agent.get(`/api/v1/payments/purchases/${purchaseId}`).expect(404);
    });
  });

  describe('webhook fulfilment', () => {
    it('credits the wallet once a paid session is reported, then the player can spin', async () => {
      const { agent } = await registerPlayer(ctx);
      const { purchaseId } = await buy(agent);

      await deliver('checkout.session.completed', session(purchaseId)).expect(200, { received: true });

      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(500);
      expect((await agent.get(`/api/v1/payments/purchases/${purchaseId}`)).body).toMatchObject({ status: 'COMPLETED' });
      expect((await agent.get('/api/v1/wallet/transactions')).body.items).toEqual([
        expect.objectContaining({ type: 'PURCHASE', amount: 500, balanceAfter: 500, referenceId: purchaseId }),
      ]);

      ctx.rng.force(...OUTCOMES.lose);
      await spin(agent, 10).expect(201);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(490);
      expect(await ledgerMismatches(ctx.prisma)).toEqual([]);
    });

    it('credits exactly once when Stripe delivers the same event repeatedly and concurrently', async () => {
      const { agent } = await registerPlayer(ctx);
      const { purchaseId } = await buy(agent);
      const { payload, header } = signedStripeEvent('checkout.session.completed', session(purchaseId));
      const send = () =>
        ctx.http().post('/api/v1/payments/webhook').set('Stripe-Signature', header).set('Content-Type', 'application/json').send(payload);

      const results = await Promise.all(Array.from({ length: 8 }, send));
      expect(results.map((r) => r.status)).toEqual(Array(8).fill(200));
      await send().expect(200);

      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(500);
      expect(await ctx.prisma.walletTransaction.count({ where: { type: 'PURCHASE' } })).toBe(1);
    });

    it('rejects events with a bad or missing signature', async () => {
      const { agent } = await registerPlayer(ctx);
      const { purchaseId } = await buy(agent);
      const { payload } = signedStripeEvent('checkout.session.completed', session(purchaseId));
      const forged = `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`;

      const bad = await ctx.http().post('/api/v1/payments/webhook').set('Stripe-Signature', forged).set('Content-Type', 'application/json').send(payload);
      expect(bad.status).toBe(400);
      expect(bad.body.code).toBe('INVALID_WEBHOOK');
      await ctx.http().post('/api/v1/payments/webhook').set('Content-Type', 'application/json').send(payload).expect(400);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
    });

    it('refuses to credit when the paid amount or currency differs from the order', async () => {
      const { agent } = await registerPlayer(ctx);
      const { purchaseId } = await buy(agent);
      await deliver('checkout.session.completed', session(purchaseId, { amount_total: 1 })).expect(200);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
      expect((await agent.get(`/api/v1/payments/purchases/${purchaseId}`)).body.status).toBe('FAILED');

      const second = await buy(agent);
      await deliver('checkout.session.completed', session(second.purchaseId, { currency: 'eur' })).expect(200);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
    });

    it('waits for delayed payment methods to settle', async () => {
      const { agent } = await registerPlayer(ctx);
      const { purchaseId } = await buy(agent);
      await deliver('checkout.session.completed', session(purchaseId, { payment_status: 'unpaid' })).expect(200);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);

      await deliver('checkout.session.async_payment_succeeded', session(purchaseId)).expect(200);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(500);
    });

    it('closes expired and failed sessions without crediting, and never reopens them', async () => {
      const { agent } = await registerPlayer(ctx);
      const expired = await buy(agent);
      await deliver('checkout.session.expired', session(expired.purchaseId, { payment_status: 'unpaid' })).expect(200);
      expect((await agent.get(`/api/v1/payments/purchases/${expired.purchaseId}`)).body.status).toBe('EXPIRED');
      await deliver('checkout.session.completed', session(expired.purchaseId)).expect(200);

      const failed = await buy(agent);
      await deliver('checkout.session.async_payment_failed', session(failed.purchaseId)).expect(200);
      expect((await agent.get(`/api/v1/payments/purchases/${failed.purchaseId}`)).body.status).toBe('FAILED');

      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
    });

    it('ignores events for unknown purchases and unrelated event types', async () => {
      await deliver('checkout.session.completed', session(randomUUID())).expect(200);
      await deliver('customer.created', { id: 'cus_1', object: 'customer' }).expect(200);
      expect(await ctx.prisma.walletTransaction.count()).toBe(0);
    });

    it('keeps the price the player saw even if the pack changes before payment', async () => {
      const { agent } = await registerPlayer(ctx);
      const { purchaseId } = await buy(agent);
      await ctx.prisma.creditPack.update({ where: { slug: 'starter' }, data: { credits: 10n, priceCents: 9999 } });
      await deliver('checkout.session.completed', session(purchaseId)).expect(200);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(500);
    });
  });

  describe('database guards', () => {
    async function fundedWallet() {
      const { agent, user } = await registerPlayer(ctx);
      const { purchaseId } = await buy(agent);
      await deliver('checkout.session.completed', session(purchaseId)).expect(200);
      const wallet = await ctx.prisma.wallet.findUniqueOrThrow({ where: { userId: user.id } });
      return { wallet, purchaseId };
    }

    it('rejects a balance change without a matching ledger row', async () => {
      const { wallet } = await fundedWallet();
      await expect(ctx.prisma.$executeRaw`UPDATE wallets SET balance = balance + 100 WHERE id = ${wallet.id}::uuid`).rejects.toThrow(
        /does not match its ledger/,
      );
      expect((await ctx.prisma.wallet.findUniqueOrThrow({ where: { id: wallet.id } })).balance).toBe(500n);
    });

    it('rejects a ledger row without the matching balance change', async () => {
      const { wallet } = await fundedWallet();
      await expect(
        ctx.prisma.$executeRaw`INSERT INTO wallet_transactions (id, wallet_id, type, amount, balance_after)
                               VALUES (gen_random_uuid(), ${wallet.id}::uuid, 'ADMIN_ADJUSTMENT', 100, 600)`,
      ).rejects.toThrow(/does not match its ledger/);
    });

    it('rejects a wallet created with credits but no ledger', async () => {
      const { user } = await registerPlayer(ctx);
      await ctx.prisma.$executeRaw`DELETE FROM wallets WHERE user_id = ${user.id}::uuid`;
      await expect(
        ctx.prisma.$executeRaw`INSERT INTO wallets (id, user_id, balance, updated_at) VALUES (gen_random_uuid(), ${user.id}::uuid, 1000, now())`,
      ).rejects.toThrow(/does not match its ledger/);
    });

    it('makes completed purchases final', async () => {
      const { purchaseId } = await fundedWallet();
      await expect(ctx.prisma.$executeRaw`UPDATE purchases SET status = 'PENDING', completed_at = NULL WHERE id = ${purchaseId}::uuid`).rejects.toThrow(
        /is final/,
      );
      await expect(ctx.prisma.$executeRaw`DELETE FROM purchases WHERE id = ${purchaseId}::uuid`).rejects.toThrow(/immutable/);
    });
  });
});
