import { randomUUID } from 'node:crypto';
import { createTestApp, ledgerMismatches, OUTCOMES, registerPlayer, resetData, spin, type TestContext } from './helpers.js';

describe('spins (integration)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetData(ctx));
  afterEach(async () => {
    // The core wallet invariant must hold after every scenario.
    expect(await ledgerMismatches(ctx.prisma)).toEqual([]);
  });
  afterAll(() => ctx.app.close());

  describe('complete spin workflow', () => {
    it('settles a losing spin: debit only', async () => {
      const { agent } = await registerPlayer(ctx);
      ctx.rng.force(...OUTCOMES.lose);
      const res = await spin(agent, 10).expect(201);
      expect(res.body).toMatchObject({
        status: 'COMPLETED',
        betAmount: 10,
        reels: ['APPLE', 'APPLE', 'LEMON'],
        isWinner: false,
        multiplier: 0,
        winningRule: null,
        payoutAmount: 0,
        balance: 990,
        gameVersion: 1,
      });
      const tx = await agent.get('/api/v1/wallet/transactions').expect(200);
      expect(tx.body.items.map((t: { type: string; amount: number }) => [t.type, t.amount])).toEqual([
        ['SPIN_DEDUCTION', -10],
        ['INITIAL_CREDIT', 1000],
      ]);
    });

    it('settles a jackpot: debit, then reward, both referencing the spin', async () => {
      const { agent } = await registerPlayer(ctx);
      ctx.rng.force(...OUTCOMES.jackpot);
      const res = await spin(agent, 10).expect(201);
      expect(res.body).toMatchObject({
        reels: ['SEVEN', 'SEVEN', 'SEVEN'],
        isWinner: true,
        multiplier: 200,
        winningRule: { id: 'SEVEN_3', name: 'Three sevens', tier: 'JACKPOT' },
        payoutAmount: 2000,
        balance: 2990,
      });
      const tx = await agent.get('/api/v1/wallet/transactions').expect(200);
      expect(tx.body.items.slice(0, 2)).toEqual([
        expect.objectContaining({ type: 'SPIN_REWARD', amount: 2000, balanceAfter: 2990, referenceId: res.body.id }),
        expect.objectContaining({ type: 'SPIN_DEDUCTION', amount: -10, balanceAfter: 990, referenceId: res.body.id }),
      ]);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(2990);
    });

    it('accepts the game UUID as well as the slug', async () => {
      const { agent } = await registerPlayer(ctx);
      const game = (await ctx.http().get('/api/v1/games/classic-fruits')).body;
      await spin(agent, 5, randomUUID(), game.id).expect(201);
    });

    it('rejects invalid bets without touching the wallet', async () => {
      const { agent } = await registerPlayer(ctx);
      expect((await spin(agent, 7).expect(400)).body.code).toBe('INVALID_BET');
      expect((await agent.post('/api/v1/games/classic-fruits/spins').set('Idempotency-Key', randomUUID()).send({ betAmount: -5 }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect((await agent.post('/api/v1/games/classic-fruits/spins').set('Idempotency-Key', randomUUID()).send({ betAmount: '10' }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect((await agent.post('/api/v1/games/classic-fruits/spins').send({ betAmount: 10 }).expect(400)).body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
      expect((await agent.post('/api/v1/games/classic-fruits/spins').set('Idempotency-Key', 'abc').send({ betAmount: 10 }).expect(400)).body.code).toBe('VALIDATION_FAILED');
      expect((await spin(agent, 10, randomUUID(), 'no-such-game').expect(404)).body.code).toBe('NOT_FOUND');
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(1000);
      expect(await ctx.prisma.spin.count()).toBe(0);
    });

    it('rejects spins on an inactive game', async () => {
      const { agent } = await registerPlayer(ctx);
      await ctx.prisma.game.update({ where: { slug: 'classic-fruits' }, data: { status: 'INACTIVE' } });
      expect((await spin(agent, 10).expect(409)).body.code).toBe('GAME_INACTIVE');
    });
  });

  describe('insufficient credits', () => {
    it('refuses a bet larger than the balance and changes nothing', async () => {
      const { agent } = await registerPlayer(ctx);
      for (let i = 0; i < 10; i++) {
        ctx.rng.force(...OUTCOMES.lose);
        await spin(agent, 100).expect(201);
      }
      const res = await spin(agent, 1).expect(422);
      expect(res.body.code).toBe('INSUFFICIENT_CREDITS');
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
      expect(await ctx.prisma.spin.count()).toBe(10);
    });
  });

  describe('idempotency', () => {
    it('returns the same persisted result for a repeated key and debits once', async () => {
      const { agent } = await registerPlayer(ctx);
      const key = randomUUID();
      ctx.rng.force(...OUTCOMES.cherry);
      const first = await spin(agent, 10, key).expect(201);
      const second = await spin(agent, 10, key).expect(201);
      expect(second.body).toEqual(first.body);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(1010);
      expect(await ctx.prisma.spin.count()).toBe(1);
    });

    it('still replays from Postgres when the Redis cache is gone', async () => {
      const { agent } = await registerPlayer(ctx);
      const key = randomUUID();
      const first = await spin(agent, 10, key).expect(201);
      const idemKeys = await ctx.redis.keys('idem:*');
      expect(idemKeys.length).toBeGreaterThan(0);
      await ctx.redis.del(...idemKeys);
      const second = await spin(agent, 10, key).expect(201);
      expect(second.body).toEqual(first.body);
      expect(await ctx.prisma.spin.count()).toBe(1);
    });

    it('rejects a key reused with a different bet', async () => {
      const { agent } = await registerPlayer(ctx);
      const key = randomUUID();
      await spin(agent, 10, key).expect(201);
      expect((await spin(agent, 25, key).expect(409)).body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    });

    it('scopes keys per player', async () => {
      const a = await registerPlayer(ctx);
      const b = await registerPlayer(ctx);
      const key = randomUUID();
      const ra = await spin(a.agent, 10, key).expect(201);
      const rb = await spin(b.agent, 10, key).expect(201);
      expect(ra.body.id).not.toBe(rb.body.id);
    });

    it('collapses concurrent duplicates of one request into one spin', async () => {
      const { agent } = await registerPlayer(ctx);
      const key = randomUUID();
      const results = await Promise.all(Array.from({ length: 10 }, () => spin(agent, 10, key)));
      expect(results.map((r) => r.status)).toEqual(Array(10).fill(201));
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(await ctx.prisma.spin.count()).toBe(1);
      expect(await ctx.prisma.walletTransaction.count({ where: { type: 'SPIN_DEDUCTION' } })).toBe(1);
    });

    it('collapses concurrent duplicates even when the balance covers only one', async () => {
      const { agent } = await registerPlayer(ctx);
      for (let i = 0; i < 9; i++) {
        ctx.rng.force(...OUTCOMES.lose);
        await spin(agent, 100).expect(201);
      }
      ctx.rng.force(...OUTCOMES.lose);
      const key = randomUUID();
      const results = await Promise.all(Array.from({ length: 5 }, () => spin(agent, 100, key)));
      expect(results.map((r) => r.status)).toEqual(Array(5).fill(201));
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
    });
  });

  describe('concurrency', () => {
    it('never lets parallel spins spend the same credits', async () => {
      const { agent } = await registerPlayer(ctx);
      // 1000 credits, 20 parallel bets of 100, all losing: exactly 10 can be paid for.
      for (let i = 0; i < 20; i++) ctx.rng.force(...OUTCOMES.lose);
      const results = await Promise.all(Array.from({ length: 20 }, () => spin(agent, 100)));
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 201)).toHaveLength(10);
      expect(statuses.filter((s) => s === 422)).toHaveLength(10);
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(0);
      expect(await ctx.prisma.spin.count()).toBe(10);
    });

    it('keeps balances exact under concurrent random spins from several players', async () => {
      const players = await Promise.all(Array.from({ length: 4 }, () => registerPlayer(ctx)));
      await Promise.all(players.flatMap((p) => Array.from({ length: 15 }, () => spin(p.agent, 10))));
      for (const p of players) {
        const { balance } = (await p.agent.get('/api/v1/wallet')).body;
        const spins = await ctx.prisma.spin.findMany({ where: { userId: p.user.id } });
        const expected = spins.reduce((b, s) => b - Number(s.betAmount) + Number(s.payoutAmount), 1000);
        expect(balance).toBe(expected);
      }
    });
  });

  describe('atomicity', () => {
    it('rolls back the debit when anything fails mid-spin', async () => {
      const { agent } = await registerPlayer(ctx);
      // An invalid RNG value makes outcome generation throw AFTER the debit ran.
      ctx.rng.force(-1);
      const res = await spin(agent, 50).expect(500);
      expect(res.body).toEqual({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong' });
      expect((await agent.get('/api/v1/wallet')).body.balance).toBe(1000);
      expect(await ctx.prisma.spin.count()).toBe(0);
      expect(await ctx.prisma.walletTransaction.count({ where: { type: 'SPIN_DEDUCTION' } })).toBe(0);

      // The same key can be retried and succeeds normally.
      ctx.rng.clear();
    });

    it('lets the client retry the same key after a failed attempt', async () => {
      const { agent } = await registerPlayer(ctx);
      const key = randomUUID();
      ctx.rng.force(-1);
      await spin(agent, 50, key).expect(500);
      const ok = await spin(agent, 50, key).expect(201);
      expect(ok.body.betAmount).toBe(50);
      expect(await ctx.prisma.spin.count()).toBe(1);
    });

    it('database refuses to mutate settled spins and ledger rows', async () => {
      const { agent } = await registerPlayer(ctx);
      const { body } = await spin(agent, 10).expect(201);
      // Raw SQL, so the assertion sees Postgres' own error (Prisma wraps it).
      await expect(ctx.prisma.$executeRaw`UPDATE spins SET payout_amount = 999999 WHERE id = ${body.id}::uuid`).rejects.toThrow(/immutable/);
      await expect(ctx.prisma.$executeRaw`DELETE FROM wallet_transactions`).rejects.toThrow(/immutable/);
      await expect(ctx.prisma.$executeRaw`UPDATE wallets SET balance = -1`).rejects.toThrow(/balance_non_negative/);
      expect((await agent.get(`/api/v1/spins/${body.id}`)).body.payoutAmount).toBe(body.payoutAmount);
    });
  });

  describe('rate limiting', () => {
    it('throttles spins per player (Redis-backed) without affecting other players', async () => {
      const a = await registerPlayer(ctx);
      const b = await registerPlayer(ctx);
      process.env.SPIN_RATE_LIMIT_PER_SECOND = '3';
      try {
        const results = await Promise.all(Array.from({ length: 8 }, () => spin(a.agent, 1)));
        const statuses = results.map((r) => r.status);
        expect(statuses.filter((s) => s === 201)).toHaveLength(3);
        expect(statuses.filter((s) => s === 429)).toHaveLength(5);
        expect(results.find((r) => r.status === 429)!.body.code).toBe('RATE_LIMITED');
        await spin(b.agent, 1).expect(201);
        expect(await ctx.prisma.spin.count({ where: { userId: a.user.id } })).toBe(3);
      } finally {
        process.env.SPIN_RATE_LIMIT_PER_SECOND = '10000';
      }
    });
  });

  describe('history', () => {
    it('lists newest first with cursor pagination and recovers the last spin', async () => {
      const { agent } = await registerPlayer(ctx);
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) ids.push((await spin(agent, 1).expect(201)).body.id);

      const last = await agent.get('/api/v1/spins?limit=1').expect(200);
      expect(last.body.items[0].id).toBe(ids[4]);

      const p1 = await agent.get('/api/v1/spins?limit=2').expect(200);
      const p2 = await agent.get(`/api/v1/spins?limit=2&cursor=${p1.body.nextCursor}`).expect(200);
      const p3 = await agent.get(`/api/v1/spins?limit=2&cursor=${p2.body.nextCursor}`).expect(200);
      expect([...p1.body.items, ...p2.body.items, ...p3.body.items].map((s: { id: string }) => s.id)).toEqual([...ids].reverse());
      expect(p3.body.nextCursor).toBeNull();

      const one = await agent.get(`/api/v1/spins/${ids[0]}`).expect(200);
      expect(one.body.id).toBe(ids[0]);
      await agent.get('/api/v1/spins?cursor=not-a-uuid').expect(400);
      await agent.get('/api/v1/spins?limit=500').expect(400);
    });

    it("never exposes another player's spins", async () => {
      const a = await registerPlayer(ctx);
      const b = await registerPlayer(ctx);
      const { body } = await spin(a.agent, 10).expect(201);
      await b.agent.get(`/api/v1/spins/${body.id}`).expect(404);
      expect((await b.agent.get('/api/v1/spins')).body.items).toEqual([]);
    });

    it('reports player stats that match the spins', async () => {
      const { agent } = await registerPlayer(ctx);
      ctx.rng.force(...OUTCOMES.jackpot, ...OUTCOMES.lose, ...OUTCOMES.cherry);
      await spin(agent, 10).expect(201);
      await spin(agent, 10).expect(201);
      await spin(agent, 10).expect(201);
      const stats = (await agent.get('/api/v1/player/stats').expect(200)).body;
      expect(stats).toEqual({
        balance: 1000 - 30 + 2000 + 20,
        totalSpins: 3,
        totalWins: 2,
        totalWagered: 30,
        totalRewards: 2020,
        biggestWin: 2000,
        personalReturn: 2020 / 30,
      });
    });
  });
});
