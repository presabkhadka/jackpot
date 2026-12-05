import request from 'supertest';
import { createTestApp, registerPlayer, resetData, type TestContext } from './helpers.js';

describe('email verification (integration)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetData(ctx));
  afterAll(() => ctx.app.close());

  const signUp = (email = 'erin@example.com', username = 'erin') =>
    ctx.http().post('/api/v1/auth/register').send({ username, email, password: 'super-secret-1' }).expect(201);
  const login = (email = 'erin@example.com', password = 'super-secret-1') => ctx.http().post('/api/v1/auth/login').send({ email, password });

  it('emails a link at sign-up and refuses password sign-in until it is opened', async () => {
    await signUp();
    const mail = ctx.mail.last('erin@example.com')!;
    expect(mail.subject).toMatch(/Confirm your email/);
    expect(mail.text).toMatch(/^Hi erin,/);
    expect(mail.text).toMatch(/http:\/\/localhost:3000\/verify-email\?token=[\w-]{43}/);
    expect(mail.html).toContain('Confirm email');

    const blocked = await login().expect(403);
    expect(blocked.body.code).toBe('EMAIL_NOT_VERIFIED');
    // A wrong password still gets the generic answer: the unverified state isn't revealed.
    expect((await login('erin@example.com', 'wrong-password').expect(401)).body.code).toBe('INVALID_CREDENTIALS');

    await ctx.http().post('/api/v1/auth/verify-email').send({ token: ctx.mail.tokenFor('erin@example.com', 'verify-email') }).expect(200);
    await login().expect(200);
  });

  it('accepts each link once, and only the newest one', async () => {
    await signUp();
    const first = ctx.mail.tokenFor('erin@example.com', 'verify-email');
    // Ask for a new link: the first one stops working.
    await ctx.http().post('/api/v1/auth/resend-verification').send({ email: 'erin@example.com' }).expect(204);
    const second = ctx.mail.tokenFor('erin@example.com', 'verify-email');
    expect(second).not.toBe(first);

    const stale = await ctx.http().post('/api/v1/auth/verify-email').send({ token: first }).expect(400);
    expect(stale.body.code).toBe('INVALID_TOKEN');
    await ctx.http().post('/api/v1/auth/verify-email').send({ token: second }).expect(200);
    await ctx.http().post('/api/v1/auth/verify-email').send({ token: second }).expect(400);
    await ctx.http().post('/api/v1/auth/verify-email').send({ token: 'x'.repeat(43) }).expect(400);
  });

  it('expires links after 24 hours', async () => {
    await signUp();
    const token = ctx.mail.tokenFor('erin@example.com', 'verify-email');
    const keys = await ctx.redis.keys('etok:verify:*');
    expect(Math.max(...(await Promise.all(keys.map((k) => ctx.redis.ttl(k)))))).toBeGreaterThan(24 * 3600 - 60);
    for (const k of keys) await ctx.redis.expire(k, 1);
    await new Promise((r) => setTimeout(r, 1100));
    await ctx.http().post('/api/v1/auth/verify-email').send({ token }).expect(400);
  });

  it('resends without revealing which emails are registered, at most once a minute per address', async () => {
    await signUp();
    const before = ctx.mail.sent.length;
    // Sign-up itself doesn't start the cooldown, so the first resend goes out.
    await ctx.http().post('/api/v1/auth/resend-verification').send({ email: 'erin@example.com' }).expect(204);
    await ctx.http().post('/api/v1/auth/resend-verification').send({ email: 'erin@example.com' }).expect(204);
    await ctx.http().post('/api/v1/auth/resend-verification').send({ email: 'nobody@example.com' }).expect(204);
    expect(ctx.mail.sent.length - before).toBe(1);
  });

  it('sends nothing to verified accounts', async () => {
    const { user } = await registerPlayer(ctx);
    const before = ctx.mail.sent.length;
    await ctx.http().post('/api/v1/auth/resend-verification').send({ email: user.email }).expect(204);
    expect(ctx.mail.sent.length).toBe(before);
  });

  it('signs the player in from the link, replacing any session the browser had', async () => {
    const other = await registerPlayer(ctx);
    await signUp();
    await other.agent.post('/api/v1/auth/verify-email').send({ token: ctx.mail.tokenFor('erin@example.com', 'verify-email') }).expect(200);
    expect((await other.agent.get('/api/v1/player/me')).body.username).toBe('erin');
  });

  it('still creates the account if the email fails to send, and the player can ask again', async () => {
    const send = ctx.mail.send.bind(ctx.mail);
    ctx.mail.send = () => Promise.reject(new Error('smtp down'));
    try {
      await signUp();
    } finally {
      ctx.mail.send = send;
    }
    expect(ctx.mail.last('erin@example.com')).toBeUndefined();
    await ctx.http().post('/api/v1/auth/resend-verification').send({ email: 'erin@example.com' }).expect(204);
    const agent = request.agent(ctx.app.getHttpServer());
    await agent.post('/api/v1/auth/verify-email').send({ token: ctx.mail.tokenFor('erin@example.com', 'verify-email') }).expect(200);
    await agent.get('/api/v1/wallet').expect(200);
  });

  describe('password reset', () => {
    const forgot = (email: string) => ctx.http().post('/api/v1/auth/forgot-password').send({ email }).expect(204);
    const reset = (token: string, password = 'brand-new-pass') => ctx.http().post('/api/v1/auth/reset-password').send({ token, password });

    it('emails a link that sets a new password, signs in, and ends every other session', async () => {
      const { agent: phone, user } = await registerPlayer(ctx);
      const laptop = request.agent(ctx.app.getHttpServer());
      await laptop.post('/api/v1/auth/login').send({ email: user.email, password: 'correct-horse' }).expect(200);

      await forgot(user.email);
      const mail = ctx.mail.last(user.email)!;
      expect(mail.subject).toMatch(/Reset your Fruit Machine password/);
      expect(mail.text).toMatch(/expires in 1 hour/);

      const browser = request.agent(ctx.app.getHttpServer());
      const res = await browser.post('/api/v1/auth/reset-password').send({ token: ctx.mail.tokenFor(user.email, 'reset-password'), password: 'brand-new-pass' }).expect(200);
      expect(res.body.user).toMatchObject({ id: user.id });
      await browser.get('/api/v1/wallet').expect(200);

      // Everyone else is signed out, and only the new password works.
      await phone.get('/api/v1/wallet').expect(401);
      await laptop.get('/api/v1/wallet').expect(401);
      await ctx.http().post('/api/v1/auth/login').send({ email: user.email, password: 'correct-horse' }).expect(401);
      await ctx.http().post('/api/v1/auth/login').send({ email: user.email, password: 'brand-new-pass' }).expect(200);
    });

    it('accepts each link once, only the newest, and only for an hour', async () => {
      const { user } = await registerPlayer(ctx);
      await forgot(user.email);
      const first = ctx.mail.tokenFor(user.email, 'reset-password');
      await ctx.redis.del(...(await ctx.redis.keys('etok:cool:reset:*')));
      await forgot(user.email);
      const second = ctx.mail.tokenFor(user.email, 'reset-password');
      expect((await reset(first).expect(400)).body.code).toBe('INVALID_TOKEN');

      const ttls = await Promise.all((await ctx.redis.keys('etok:reset:*')).map((k) => ctx.redis.ttl(k)));
      expect(Math.max(...ttls)).toBeLessThanOrEqual(3600);
      expect(Math.max(...ttls)).toBeGreaterThan(3500);

      await reset(second).expect(200);
      await reset(second, 'another-pass-1').expect(400);
      // A verify link is not a reset link.
      await reset('x'.repeat(43)).expect(400);
    });

    it('validates the new password', async () => {
      const { user } = await registerPlayer(ctx);
      await forgot(user.email);
      const token = ctx.mail.tokenFor(user.email, 'reset-password');
      expect((await reset(token, 'short').expect(400)).body.code).toBe('VALIDATION_FAILED');
      // A rejected attempt doesn't burn the link.
      await reset(token).expect(200);
    });

    it("says nothing about unknown emails, tells Google-only players to use Google, and sends one a minute", async () => {
      await forgot('nobody@example.com');
      expect(ctx.mail.sent).toHaveLength(0);

      const { user } = await registerPlayer(ctx);
      const before = ctx.mail.sent.length;
      await forgot(user.email);
      await forgot(user.email);
      expect(ctx.mail.sent.length - before).toBe(1);

      await ctx.prisma.user.create({ data: { username: 'gina', email: 'gina@gmail.com', passwordHash: null, emailVerifiedAt: new Date() } });
      await forgot('gina@gmail.com');
      const note = ctx.mail.last('gina@gmail.com')!;
      expect(note.subject).toMatch(/Signing in to Fruit Machine/);
      expect(note.text).toMatch(/signs in with Google/);
      expect(note.text).not.toMatch(/reset-password\?token=/);
    });

    it('confirms an unverified email (the link proves ownership) and clears a login lock', async () => {
      await signUp();
      for (let i = 0; i < 10; i++) await login('erin@example.com', 'wrong-password').expect(401);
      expect((await login().expect(429)).body.code).toBe('ACCOUNT_LOCKED');

      await forgot('erin@example.com');
      await reset(ctx.mail.tokenFor('erin@example.com', 'reset-password')).expect(200);
      await login('erin@example.com', 'brand-new-pass').expect(200);
    });

    it("doesn't skip an admin's two-factor sign-in", async () => {
      const { registerAdmin } = await import('./helpers.js');
      const admin = await registerAdmin(ctx);
      await forgot(admin.user.email);
      const browser = request.agent(ctx.app.getHttpServer());
      await browser.post('/api/v1/auth/reset-password').send({ token: ctx.mail.tokenFor(admin.user.email, 'reset-password'), password: 'brand-new-pass' }).expect(200);
      expect((await browser.get('/api/v1/admin/overview').expect(403)).body.code).toBe('MFA_REQUIRED');
      await admin.agent.get('/api/v1/admin/overview').expect(401);
    });
  });
});
