import { DEFAULT_GAME_CONFIG, analyze } from '@jackpot/game-engine';
import {
  createTestApp,
  OUTCOMES,
  registerAdmin,
  registerPlayer,
  resetData,
  spin,
  type TestContext,
} from './helpers.js';

const clone = () =>
  structuredClone(DEFAULT_GAME_CONFIG) as unknown as {
    paytable: Array<{ id: string; multiplier: number }>;
    reels: Array<{ weights: Record<string, number> }>;
    bets: number[];
    symbols: unknown[];
  };

describe('admin (integration)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetData(ctx));
  afterAll(() => ctx.app.close());

  describe('access', () => {
    it('requires a session and the admin role on every admin route', async () => {
      await ctx.http().get('/api/v1/admin/overview').expect(401);
      const { agent } = await registerPlayer(ctx);
      for (const path of [
        '/api/v1/admin/overview',
        '/api/v1/admin/credit-packs',
        '/api/v1/admin/games',
        '/api/v1/admin/players',
        '/api/v1/admin/transactions',
      ]) {
        expect((await agent.get(path).expect(403)).body.code).toBe('FORBIDDEN');
      }
      await agent
        .post('/api/v1/admin/credit-packs')
        .send({ slug: 'x', name: 'x', credits: 1, priceCents: 100 })
        .expect(403);
    });

    it('takes effect immediately when the role is revoked', async () => {
      const { agent, user } = await registerAdmin(ctx);
      await agent.get('/api/v1/admin/overview').expect(200);
      await ctx.prisma.user.update({
        where: { id: user.id },
        data: { role: 'PLAYER' },
      });
      await agent.get('/api/v1/admin/overview').expect(403);
    });

    it('reports the role on /player/me', async () => {
      const { agent } = await registerAdmin(ctx);
      expect((await agent.get('/api/v1/player/me')).body.role).toBe('ADMIN');
    });
  });

  describe('credit packs', () => {
    it('creates, edits and archives packs, and the store follows', async () => {
      const { agent } = await registerAdmin(ctx);
      const created = await agent
        .post('/api/v1/admin/credit-packs')
        .send({
          slug: 'whale',
          name: 'Whale',
          credits: 20000,
          priceCents: 9999,
          badge: 'Mega',
          sortOrder: 50,
        })
        .expect(201);
      expect(created.body).toMatchObject({
        id: 'whale',
        credits: 20000,
        priceCents: 9999,
        currency: 'usd',
        active: true,
        sold: 0,
      });

      await agent
        .post('/api/v1/admin/credit-packs')
        .send({ slug: 'whale', name: 'Dup', credits: 1, priceCents: 100 })
        .expect(409);
      await agent
        .post('/api/v1/admin/credit-packs')
        .send({ slug: 'cheap', name: 'Cheap', credits: 1, priceCents: 10 })
        .expect(400);

      await agent
        .patch('/api/v1/admin/credit-packs/whale')
        .send({ priceCents: 8999, badge: null })
        .expect(200);
      await agent
        .patch('/api/v1/admin/credit-packs/starter')
        .send({ active: false })
        .expect(200);

      const store = (await ctx.http().get('/api/v1/payments')).body.packs;
      expect(store.map((p: { id: string }) => p.id)).toEqual([
        'player',
        'whale',
      ]);
      expect(store[1]).toMatchObject({ priceCents: 8999, badge: null });

      const all = (await agent.get('/api/v1/admin/credit-packs').expect(200))
        .body;
      expect(
        all.map((p: { id: string; active: boolean }) => [p.id, p.active]),
      ).toEqual([
        ['starter', false],
        ['player', true],
        ['whale', true],
      ]);
    });

    it('records every change in the audit log', async () => {
      const { agent, user } = await registerAdmin(ctx);
      await agent
        .patch('/api/v1/admin/credit-packs/player')
        .send({ priceCents: 1099 })
        .expect(200);
      const log = (await agent.get('/api/v1/admin/audit-log').expect(200)).body
        .items;
      expect(log[0]).toMatchObject({
        admin: user.username,
        action: 'pack.update',
        entityType: 'credit_pack',
        entityId: 'player',
        before: expect.objectContaining({ priceCents: 999 }),
        after: expect.objectContaining({ priceCents: 1099 }),
      });
      await expect(
        ctx.prisma.$executeRaw`DELETE FROM admin_audit_log`,
      ).rejects.toThrow(/immutable/);
    });

    it('pages the audit log with a total and searches it in the database', async () => {
      const { agent, user } = await registerAdmin(ctx);
      for (const priceCents of [1001, 1002, 1003, 1004, 1005]) {
        await agent
          .patch('/api/v1/admin/credit-packs/player')
          .send({ priceCents })
          .expect(200);
      }
      const list = (query: Record<string, string | number>) =>
        agent.get('/api/v1/admin/audit-log').query(query);

      const first = (await list({ page: 1, pageSize: 2 }).expect(200)).body;
      expect(first).toMatchObject({
        page: 1,
        pageSize: 2,
        total: 5,
        pageCount: 3,
      });
      expect(first.items[0].after).toMatchObject({ priceCents: 1005 }); // newest first
      const second = (await list({ page: 2, pageSize: 2 }).expect(200)).body;
      const third = (await list({ page: 3, pageSize: 2 }).expect(200)).body;
      const ids = [...first.items, ...second.items, ...third.items].map(
        (e: { id: string }) => e.id,
      );
      expect(ids).toHaveLength(5);
      expect(new Set(ids).size).toBe(5); // no overlaps, no gaps

      expect((await list({ q: 'PACK.UPD' }).expect(200)).body).toMatchObject({
        total: 5,
      });
      expect(
        (await list({ q: user.username.toUpperCase() }).expect(200)).body,
      ).toMatchObject({ total: 5 });
      expect((await list({ q: 'credit_pack' }).expect(200)).body).toMatchObject(
        { total: 5 },
      );
      expect(
        (await list({ q: 'game.publish' }).expect(200)).body,
      ).toMatchObject({ total: 0, pageCount: 1, items: [] });
      await list({ page: 0 }).expect(400);
    });
  });

  describe('game configuration', () => {
    it('returns the full current config, including reel weights', async () => {
      const { agent } = await registerAdmin(ctx);
      const game = (
        await agent.get('/api/v1/admin/games/classic-fruits').expect(200)
      ).body;
      expect(game).toMatchObject({
        slug: 'classic-fruits',
        currentVersion: 1,
        versions: [expect.objectContaining({ version: 1, spins: 0 })],
      });
      expect(game.config.reels[0].weights.SEVEN).toBeGreaterThan(0);
    });

    it('analyzes drafts without saving: exact RTP for valid ones, issues for invalid ones', async () => {
      const { agent } = await registerAdmin(ctx);
      const ok = (
        await agent
          .post('/api/v1/admin/games/classic-fruits/analyze')
          .send({ config: DEFAULT_GAME_CONFIG })
          .expect(201)
      ).body;
      expect(ok.valid).toBe(true);
      expect(ok.analysis.rtp).toBeCloseTo(analyze(DEFAULT_GAME_CONFIG).rtp, 12);
      expect(ok.analysis.rules.length).toBe(
        DEFAULT_GAME_CONFIG.paytable.length,
      );

      const draft = clone();
      draft.reels.pop();
      const bad = (
        await agent
          .post('/api/v1/admin/games/classic-fruits/analyze')
          .send({ config: draft })
          .expect(201)
      ).body;
      expect(bad.valid).toBe(false);
      expect(bad.issues.length).toBeGreaterThan(0);

      const garbage = (
        await agent
          .post('/api/v1/admin/games/classic-fruits/analyze')
          .send({ config: { symbols: 'nope' } })
          .expect(201)
      ).body;
      expect(garbage.valid).toBe(false);
      expect(await ctx.prisma.gameVersion.count()).toBe(1);
    });

    it('publishes a new immutable version that new spins use, while old spins keep theirs', async () => {
      const { agent: admin } = await registerAdmin(ctx);
      const player = await registerPlayer(ctx);
      ctx.rng.force(...OUTCOMES.cherry);
      const before = (await spin(player.agent, 10).expect(201)).body;
      expect(before).toMatchObject({ gameVersion: 1, multiplier: 2 });

      const draft = clone();
      draft.paytable.find((r) => r.id === 'CHERRY_1')!.multiplier = 1;
      draft.bets = [1, 5, 10, 25];
      const published = (
        await admin
          .post('/api/v1/admin/games/classic-fruits/publish')
          .send({ config: draft, note: 'cherry 1x' })
          .expect(201)
      ).body;
      expect(published).toMatchObject({ version: 2, created: true });

      const cfg = (
        await ctx.http().get('/api/v1/games/classic-fruits/configuration')
      ).body;
      expect(cfg.version).toBe(2);
      expect(cfg.bets).toEqual([1, 5, 10, 25]);
      expect(
        cfg.paytable.find((r: { id: string }) => r.id === 'CHERRY_1')
          .multiplier,
      ).toBe(1);

      ctx.rng.force(...OUTCOMES.cherry);
      const after = (await spin(player.agent, 10).expect(201)).body;
      expect(after).toMatchObject({
        gameVersion: 2,
        multiplier: 1,
        payoutAmount: 10,
      });
      expect(
        (await player.agent.get(`/api/v1/spins/${before.id}`)).body,
      ).toMatchObject({ gameVersion: 1, multiplier: 2 });

      // Publishing the same config again is a no-op.
      expect(
        (
          await admin
            .post('/api/v1/admin/games/classic-fruits/publish')
            .send({ config: draft })
            .expect(201)
        ).body,
      ).toMatchObject({
        version: 2,
        created: false,
      });
      const audit = (await admin.get('/api/v1/admin/audit-log')).body.items;
      expect(
        audit.filter((a: { action: string }) => a.action === 'game.publish'),
      ).toHaveLength(1);
    });

    it('refuses to publish a config that pays back 99% or more', async () => {
      const { agent } = await registerAdmin(ctx);
      const draft = clone();
      draft.paytable.forEach((r) => (r.multiplier *= 5));
      const res = await agent
        .post('/api/v1/admin/games/classic-fruits/publish')
        .send({ config: draft })
        .expect(422);
      expect(res.body.code).toBe('INVALID_GAME_CONFIG');
      expect(await ctx.prisma.gameVersion.count()).toBe(1);
    });

    it('rejects drafts the cabinet cannot render', async () => {
      const { agent } = await registerAdmin(ctx);
      const draft = clone() as unknown as {
        reels: unknown[];
        paytable: Array<{ pattern: string[] }>;
        presentation: { reelStopMs: number[] };
      };
      draft.reels.push(structuredClone(draft.reels[0]));
      draft.paytable.forEach((r) => r.pattern.push('ANY'));
      draft.presentation.reelStopMs.push(3000);
      const res = await agent
        .post('/api/v1/admin/games/classic-fruits/publish')
        .send({ config: draft })
        .expect(422);
      expect(res.body.details).toEqual([
        { path: 'reels', message: 'The cabinet has exactly 3 reels' },
      ]);
    });

    it('rolls back to an earlier version', async () => {
      const { agent } = await registerAdmin(ctx);
      const draft = clone();
      draft.bets = [1, 2];
      await agent
        .post('/api/v1/admin/games/classic-fruits/publish')
        .send({ config: draft })
        .expect(201);
      await agent
        .post('/api/v1/admin/games/classic-fruits/versions/1/activate')
        .expect(201);
      expect(
        (await ctx.http().get('/api/v1/games/classic-fruits/configuration'))
          .body.version,
      ).toBe(1);
      await agent
        .post('/api/v1/admin/games/classic-fruits/versions/9/activate')
        .expect(404);
    });
  });

  describe('give credits', () => {
    it('credits the player through the ledger and audits it', async () => {
      const { agent: admin } = await registerAdmin(ctx);
      const p = await registerPlayer(ctx);
      const before = (await p.agent.get('/api/v1/wallet')).body.balance as number;

      const res = await admin
        .post(`/api/v1/admin/players/${p.user.id}/credits`)
        .send({ amount: 1000, reason: 'Goodwill after an outage' })
        .expect(201);
      expect(res.body).toEqual({
        userId: p.user.id,
        username: p.user.username,
        amount: 1000,
        balance: before + 1000,
      });

      expect((await p.agent.get('/api/v1/wallet')).body.balance).toBe(before + 1000);
      expect(
        (await p.agent.get('/api/v1/wallet/transactions')).body.items[0],
      ).toMatchObject({
        type: 'ADMIN_ADJUSTMENT',
        amount: 1000,
        balanceAfter: before + 1000,
        description: 'Admin grant: Goodwill after an outage',
      });
      const audit = await ctx.prisma.adminAuditLog.findFirstOrThrow({
        where: { action: 'player.grant_credits' },
      });
      expect(audit).toMatchObject({ entityId: p.user.id });
      expect(audit.after).toMatchObject({ amount: 1000, reason: 'Goodwill after an outage' });
      const mismatches = await ctx.prisma.$queryRaw<unknown[]>`
        SELECT w.id FROM wallets w LEFT JOIN wallet_transactions t ON t.wallet_id = w.id
        GROUP BY w.id, w.balance HAVING w.balance <> COALESCE(SUM(t.amount), 0)`;
      expect(mismatches).toEqual([]);
    });

    it('validates the amount and reason, and only admins can give', async () => {
      const { agent: admin } = await registerAdmin(ctx);
      const p = await registerPlayer(ctx);
      const url = `/api/v1/admin/players/${p.user.id}/credits`;
      for (const body of [
        { amount: 0, reason: 'zero' },
        { amount: -5, reason: 'negative' },
        { amount: 1.5, reason: 'fraction' },
        { amount: 100_001, reason: 'too many' },
        { amount: 10, reason: '' },
      ]) {
        await admin.post(url).send(body).expect(400);
      }
      await admin
        .post('/api/v1/admin/players/00000000-0000-7000-8000-000000000000/credits')
        .send({ amount: 10, reason: 'nobody' })
        .expect(404);
      await p.agent.post(url).send({ amount: 10, reason: 'self-service' }).expect(403);
      expect(await ctx.prisma.walletTransaction.count({ where: { type: 'ADMIN_ADJUSTMENT' } })).toBe(0);
    });
  });

  describe('players & overview', () => {
    it('lists and searches players, and summarises the day', async () => {
      const { agent } = await registerAdmin(ctx);
      const p = await registerPlayer(ctx);
      ctx.rng.force(...OUTCOMES.lose);
      await spin(p.agent, 10).expect(201);

      const found = (
        await agent
          .get('/api/v1/admin/players')
          .query({ q: p.user.username })
          .expect(200)
      ).body.items;
      expect(found).toEqual([
        expect.objectContaining({
          username: p.user.username,
          balance: 990,
          spins: 1,
          wagered: 10,
          won: 0,
          net: -10,
          role: 'PLAYER',
          google: false,
        }),
      ]);

      const overview = (await agent.get('/api/v1/admin/overview').expect(200))
        .body;
      expect(overview).toMatchObject({
        players: 2,
        spinsToday: 1,
        wageredToday: 10,
        paidOutToday: 0,
        creditsInCirculation: 1990,
      });
    });

    it('pages players with a total and searches in the database', async () => {
      const { agent } = await registerAdmin(ctx);
      const players = [];
      for (let i = 0; i < 5; i++) players.push(await registerPlayer(ctx));
      const list = (query: Record<string, string | number>) =>
        agent.get('/api/v1/admin/players').query(query);

      const first = (await list({ page: 1, pageSize: 2 }).expect(200)).body;
      expect(first).toMatchObject({
        page: 1,
        pageSize: 2,
        total: 6,
        pageCount: 3,
      });
      const second = (await list({ page: 2, pageSize: 2 }).expect(200)).body;
      const third = (await list({ page: 3, pageSize: 2 }).expect(200)).body;
      const ids = [...first.items, ...second.items, ...third.items].map(
        (p: { id: string }) => p.id,
      );
      expect(ids).toHaveLength(6);
      expect(new Set(ids).size).toBe(6); // no overlaps, no gaps

      const name = players[2]!.user.username;
      const found = (await list({ q: name.toUpperCase() }).expect(200)).body;
      expect(found).toMatchObject({
        total: 1,
        pageCount: 1,
        items: [expect.objectContaining({ username: name })],
      });
      expect(
        (await list({ q: 'no-such-player' }).expect(200)).body,
      ).toMatchObject({ total: 0, pageCount: 1, items: [] });
      await list({ page: 0 }).expect(400);
    });
  });

  describe('transactions', () => {
    it('lists the whole ledger newest first, with type filter, search and totals', async () => {
      const { agent } = await registerAdmin(ctx);
      const a = await registerPlayer(ctx);
      const b = await registerPlayer(ctx);
      ctx.rng.force(...OUTCOMES.cherry); // bet 10, win 20
      await spin(a.agent, 10).expect(201);
      ctx.rng.force(...OUTCOMES.lose); // bet 5, no win
      await spin(b.agent, 5).expect(201);
      const list = (query: Record<string, string | number> = {}) =>
        agent.get('/api/v1/admin/transactions').query(query);

      // Each player: a starting credit, a bet and (for a) a win.
      const all = (await list()).body;
      expect(all.total).toBe(all.items.length);
      expect(all.items[0]).toMatchObject({
        type: 'SPIN_DEDUCTION',
        amount: -5,
        username: b.user.username,
      }); // newest first
      expect(all.creditsOut).toBe(15);

      const bets = (await list({ type: 'SPIN_DEDUCTION' }).expect(200)).body;
      expect(bets).toMatchObject({ total: 2, creditsIn: 0, creditsOut: 15 });
      const wins = (await list({ type: 'SPIN_REWARD' }).expect(200)).body;
      expect(wins).toMatchObject({ total: 1, creditsIn: 20, creditsOut: 0 });
      expect(wins.items[0]).toMatchObject({
        amount: 20,
        username: a.user.username,
        userId: a.user.id,
      });

      const forA = (
        await list({ q: a.user.username.toUpperCase() }).expect(200)
      ).body;
      expect(
        forA.items.every(
          (t: { username: string }) => t.username === a.user.username,
        ),
      ).toBe(true);
      expect(forA.items.map((t: { type: string }) => t.type)).toEqual(
        expect.arrayContaining(['SPIN_DEDUCTION', 'SPIN_REWARD']),
      );

      const paged = (await list({ page: 2, pageSize: 1 }).expect(200)).body;
      expect(paged).toMatchObject({
        page: 2,
        pageSize: 1,
        pageCount: all.total,
      });
      expect(paged.items[0].id).toBe(all.items[1].id);

      await list({ type: 'NOT_A_TYPE' }).expect(400);
      await a.agent.get('/api/v1/admin/transactions').expect(403);
    });
  });
});
