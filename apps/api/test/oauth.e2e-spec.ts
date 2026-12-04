import request from 'supertest';
import { safeReturnTo, usernameFor } from '../src/modules/auth/google-oauth.service.js';
import { createTestApp, fakeIdToken, registerPlayer, resetData, type TestContext } from './helpers.js';

const CLIENT_ID = 'google-client-id.apps.googleusercontent.com';

describe('Google sign-in (integration)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetData(ctx));
  afterAll(() => ctx.app.close());

  /** Runs the redirect leg and returns an agent holding the state cookie, plus state and nonce. */
  async function startFlow(returnTo = '/') {
    const agent = request.agent(ctx.app.getHttpServer());
    const res = await agent.get('/api/v1/auth/google').query({ returnTo }).expect(303);
    const url = new URL(res.headers.location!);
    return { agent, res, url, state: url.searchParams.get('state')!, nonce: url.searchParams.get('nonce')! };
  }

  function claims(nonce: string, over: Record<string, unknown> = {}) {
    return {
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      exp: Math.floor(Date.now() / 1000) + 600,
      sub: '108234567890123456789',
      email: 'Gina.Google@gmail.com',
      email_verified: true,
      name: 'Gina Google',
      nonce,
      ...over,
    };
  }

  const callback = (agent: ReturnType<typeof request.agent>, state: string) =>
    agent.get('/api/v1/auth/google/callback').query({ code: 'auth-code', state }).expect(303);

  it('advertises Google as a provider', async () => {
    expect((await ctx.http().get('/api/v1/auth/providers').expect(200)).body).toEqual({ password: true, google: true });
  });

  it('redirects to Google with PKCE, state and nonce, and binds the state to the browser', async () => {
    const { res, url, state } = await startFlow();
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: 'http://localhost:3000/api/v1/auth/google/callback',
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
    });
    expect(url.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    const cookie = res.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toContain(`jackpot_oauth_state=${state}`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth\/google/);
  });

  it('creates a Google account on first sign-in and signs the player in', async () => {
    const { agent, state, nonce } = await startFlow('/?from=google');
    ctx.google.nextIdToken = fakeIdToken(claims(nonce));
    const res = await callback(agent, state);
    expect(res.headers.location).toBe('http://localhost:3000/?from=google');
    expect([res.headers['set-cookie'] ?? []].flat().join(';')).toMatch(/jackpot_session=/);

    const me = (await agent.get('/api/v1/player/me').expect(200)).body;
    expect(me).toMatchObject({ username: 'gina_google', email: 'gina.google@gmail.com', role: 'PLAYER' });
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'gina.google@gmail.com' }, include: { oauthAccounts: true } });
    expect(user.passwordHash).toBeNull();
    expect(user.oauthAccounts).toEqual([expect.objectContaining({ provider: 'GOOGLE', providerAccountId: '108234567890123456789' })]);
  });

  it('signs a returning Google user into the same account', async () => {
    const first = await startFlow();
    ctx.google.nextIdToken = fakeIdToken(claims(first.nonce));
    await callback(first.agent, first.state);

    const again = await startFlow();
    // Even if their Google email changed: accounts are matched by `sub`.
    ctx.google.nextIdToken = fakeIdToken(claims(again.nonce, { email: 'new.address@gmail.com' }));
    await callback(again.agent, again.state);

    expect(await ctx.prisma.user.count()).toBe(1);
    expect((await again.agent.get('/api/v1/player/me').expect(200)).body.email).toBe('gina.google@gmail.com');
  });

  it('never links a Google login to an existing password account with the same email', async () => {
    const { user } = await registerPlayer(ctx);
    const { agent, state, nonce } = await startFlow();
    ctx.google.nextIdToken = fakeIdToken(claims(nonce, { email: user.email }));
    const res = await callback(agent, state);
    expect(res.headers.location).toBe('http://localhost:3000/login?error=oauth_email_in_use');
    expect(await ctx.prisma.oAuthAccount.count()).toBe(0);
    await agent.get('/api/v1/player/me').expect(401);
  });

  it('refuses unverified Google emails', async () => {
    const { agent, state, nonce } = await startFlow();
    ctx.google.nextIdToken = fakeIdToken(claims(nonce, { email_verified: false }));
    expect((await callback(agent, state)).headers.location).toBe('http://localhost:3000/login?error=oauth_unverified_email');
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it.each([
    ['a different nonce', { nonce: 'not-the-nonce' }],
    ['another client as audience', { aud: 'someone-else' }],
    ['an expired token', { exp: Math.floor(Date.now() / 1000) - 5 }],
    ['a foreign issuer', { iss: 'https://evil.example' }],
  ])('rejects ID tokens with %s', async (_label, bad) => {
    const { agent, state, nonce } = await startFlow();
    ctx.google.nextIdToken = fakeIdToken(claims(nonce, bad));
    expect((await callback(agent, state)).headers.location).toBe('http://localhost:3000/login?error=oauth_failed');
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('rejects a callback from a browser that did not start the flow (login CSRF)', async () => {
    const { state, nonce } = await startFlow();
    ctx.google.nextIdToken = fakeIdToken(claims(nonce));
    const victim = request.agent(ctx.app.getHttpServer());
    expect((await callback(victim, state)).headers.location).toBe('http://localhost:3000/login?error=oauth_failed');
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('accepts each state only once', async () => {
    const { agent, state, nonce } = await startFlow();
    ctx.google.nextIdToken = fakeIdToken(claims(nonce));
    await callback(agent, state);
    // Replay with the cookie re-attached.
    const replay = await agent
      .get('/api/v1/auth/google/callback')
      .set('Cookie', `jackpot_oauth_state=${state}`)
      .query({ code: 'auth-code', state })
      .expect(303);
    expect(replay.headers.location).toBe('http://localhost:3000/login?error=oauth_failed');
  });

  it('keeps Google-only accounts out of password login', async () => {
    const { agent, state, nonce } = await startFlow();
    ctx.google.nextIdToken = fakeIdToken(claims(nonce));
    await callback(agent, state);
    const res = await ctx.http().post('/api/v1/auth/login').send({ email: 'gina.google@gmail.com', password: 'anything-at-all' }).expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('only returns to same-site paths', () => {
    expect(safeReturnTo('/?purchase=1')).toBe('/?purchase=1');
    expect(safeReturnTo('//evil.example')).toBe('/');
    expect(safeReturnTo('/\\evil.example')).toBe('/');
    expect(safeReturnTo('https://evil.example')).toBe('/');
    expect(safeReturnTo(undefined)).toBe('/');
  });

  it('derives valid usernames', () => {
    expect(usernameFor({ email: 'x@y.z', name: 'Zoë Ångström-Lee' }, 0)).toBe('zoe_angstromlee');
    expect(usernameFor({ email: 'al@y.z' }, 0)).toBe('playeral');
    expect(usernameFor({ email: 'gina@y.z', name: 'Gina' }, 1)).toMatch(/^gina_\d{4}$/);
  });
});
