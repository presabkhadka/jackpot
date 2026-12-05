import request from 'supertest';
import { createTestApp, ledgerMismatches, registerPlayer, resetData, type TestContext } from './helpers.js';

describe('auth & player (integration)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetData(ctx));
  afterAll(() => ctx.app.close());

  it('sends security headers and no framework fingerprint', async () => {
    const res = await ctx.http().get('/api/v1/health');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('registers a player, who signs in by opening the emailed link, with initial credits in the ledger', async () => {
    const agent = request.agent(ctx.app.getHttpServer());
    const res = await agent
      .post('/api/v1/auth/register')
      .send({ username: 'alice', email: 'Alice@Example.com', password: 'super-secret-1' })
      .expect(201);

    // No session yet: the email must be confirmed first.
    expect(res.body).toEqual({ status: 'VERIFY_EMAIL', email: 'alice@example.com' });
    expect(res.headers['set-cookie']).toBeUndefined();
    await agent.get('/api/v1/player/me').expect(401);

    const verified = await agent
      .post('/api/v1/auth/verify-email')
      .send({ token: ctx.mail.tokenFor('alice@example.com', 'verify-email') })
      .expect(200);
    expect(verified.body).toMatchObject({ user: { username: 'alice', email: 'alice@example.com' }, balance: 1000 });
    expect(verified.body.user.passwordHash).toBeUndefined();
    const cookie = verified.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/jackpot_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const tx = await agent.get('/api/v1/wallet/transactions').expect(200);
    expect(tx.body.items).toEqual([
      expect.objectContaining({ type: 'INITIAL_CREDIT', amount: 1000, balanceAfter: 1000 }),
    ]);
    expect(await ledgerMismatches(ctx.prisma)).toEqual([]);
  });

  it('stores an argon2id hash, never the password', async () => {
    const { user } = await registerPlayer(ctx);
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('rejects duplicate email and (case-insensitive) duplicate username', async () => {
    const body = { username: 'bob', email: 'bob@example.com', password: 'super-secret-1' };
    await ctx.http().post('/api/v1/auth/register').send(body).expect(201);
    const dupEmail = await ctx.http().post('/api/v1/auth/register').send({ ...body, username: 'bob2' }).expect(409);
    expect(dupEmail.body.code).toBe('EMAIL_TAKEN');
    const dupUser = await ctx.http().post('/api/v1/auth/register').send({ ...body, username: 'BOB', email: 'x@example.com' }).expect(409);
    expect(dupUser.body.code).toBe('USERNAME_TAKEN');
  });

  it('validates the registration body', async () => {
    const res = await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ username: 'a', email: 'nope', password: 'short' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.details.map((d: { path: string }) => d.path).sort()).toEqual(['email', 'password', 'username']);
  });

  it('logs in, serves /player/me, and logs out (session revoked server-side)', async () => {
    await ctx.http().post('/api/v1/auth/register').send({ username: 'carol', email: 'carol@example.com', password: 'super-secret-1' });
    await ctx.http().post('/api/v1/auth/verify-email').send({ token: ctx.mail.tokenFor('carol@example.com', 'verify-email') }).expect(200);

    const agent = request.agent(ctx.app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ email: 'CAROL@example.com', password: 'super-secret-1' }).expect(200);
    const me = await agent.get('/api/v1/player/me').expect(200);
    expect(me.body).toMatchObject({ username: 'carol', balance: 1000 });

    const cookie = (await ctx.http().post('/api/v1/auth/login').send({ email: 'carol@example.com', password: 'super-secret-1' }))
      .headers['set-cookie']![0]!.split(';')[0]!;
    await ctx.http().post('/api/v1/auth/logout').set('Cookie', cookie).expect(204);
    // The old token no longer works even if a client keeps sending it.
    await ctx.http().get('/api/v1/player/me').set('Cookie', cookie).expect(401);
    // The agent's separate session is unaffected.
    await agent.get('/api/v1/player/me').expect(200);
  });

  it('rejects a wrong password and an unknown email with the same error', async () => {
    await ctx.http().post('/api/v1/auth/register').send({ username: 'dave', email: 'dave@example.com', password: 'super-secret-1' });
    const wrong = await ctx.http().post('/api/v1/auth/login').send({ email: 'dave@example.com', password: 'nope-nope' }).expect(401);
    const unknown = await ctx.http().post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'nope-nope' }).expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('protects private routes and leaves game metadata public', async () => {
    for (const path of ['/api/v1/wallet', '/api/v1/spins', '/api/v1/player/stats']) {
      const res = await ctx.http().get(path).expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    }
    await ctx.http().get('/api/v1/games').expect(200);
    await ctx.http().get('/api/v1/games/classic-fruits/configuration').expect(200);
    await ctx.http().get('/api/v1/health').expect(200);
  });
});
