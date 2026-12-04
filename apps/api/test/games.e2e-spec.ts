import { DEFAULT_GAME_CONFIG } from '@jackpot/game-engine';
import { publishGameVersion } from '../src/modules/game/publish-game-version.js';
import { createTestApp, OUTCOMES, registerPlayer, resetData, spin, type TestContext } from './helpers.js';

describe('games & versioned configuration (integration)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetData(ctx));
  afterAll(() => ctx.app.close());

  it('exposes the public configuration without reel weights', async () => {
    const res = await ctx.http().get('/api/v1/games/classic-fruits/configuration').expect(200);
    expect(res.body).toMatchObject({
      version: 1,
      reelCount: 3,
      bets: DEFAULT_GAME_CONFIG.bets,
      rtpBasisPoints: 9423,
      presentation: { reelStopMs: [1500, 2000, 2500] },
    });
    expect(res.body.symbols).toHaveLength(8);
    expect(JSON.stringify(res.body)).not.toContain('weights');
  });

  it('re-publishing an identical config is a no-op', async () => {
    const r = await publishGameVersion(ctx.prisma, { slug: 'classic-fruits', name: 'Classic Fruits', config: DEFAULT_GAME_CONFIG });
    expect(r).toMatchObject({ version: 1, created: false });
  });

  it('refuses to publish an invalid config', async () => {
    const bad = structuredClone(DEFAULT_GAME_CONFIG) as any;
    bad.paytable[0].pattern = ['BANANA', 'ANY', 'ANY'];
    await expect(publishGameVersion(ctx.prisma, { slug: 'classic-fruits', name: 'x', config: bad })).rejects.toThrow(/BANANA/);
    expect(await ctx.prisma.gameVersion.count()).toBe(1);
  });

  it('a config change becomes a new version; old spins stay interpretable', async () => {
    const { agent } = await registerPlayer(ctx);
    ctx.rng.force(...OUTCOMES.jackpot);
    const old = (await spin(agent, 10).expect(201)).body;

    const changed = structuredClone(DEFAULT_GAME_CONFIG);
    changed.paytable = changed.paytable.map((r) => (r.id === 'SEVEN_3' ? { ...r, name: 'Lucky sevens', multiplier: 100 } : r));
    const r = await publishGameVersion(ctx.prisma, { slug: 'classic-fruits', name: 'Classic Fruits', config: changed });
    expect(r).toMatchObject({ version: 2, created: true });

    ctx.rng.force(...OUTCOMES.jackpot);
    const fresh = (await spin(agent, 10).expect(201)).body;
    expect(fresh).toMatchObject({ gameVersion: 2, multiplier: 100, payoutAmount: 1000, winningRule: { name: 'Lucky sevens' } });

    const replay = (await agent.get(`/api/v1/spins/${old.id}`).expect(200)).body;
    expect(replay).toMatchObject({ gameVersion: 1, multiplier: 200, payoutAmount: 2000, winningRule: { name: 'Three sevens' } });
  });
});
