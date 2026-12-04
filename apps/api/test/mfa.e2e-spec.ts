import request from 'supertest';
import { totp } from '../src/common/totp.js';
import { createTestApp, registerAdmin, registerPlayer, resetData, type TestContext } from './helpers.js';

const NEXT = () => Date.now() + 30_000; // a code from the next step: valid, and not used yet

describe('admin two-factor sign-in & login lockout (integration)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(() => resetData(ctx));
  afterAll(() => ctx.app.close());

  /** Signs in again in a fresh browser: a password-only session. */
  async function signIn(email: string, password = 'correct-horse') {
    const agent = request.agent(ctx.app.getHttpServer());
    await agent.post('/api/v1/auth/login').send({ email, password }).expect(200);
    return agent;
  }

  describe('two-factor', () => {
    it('blocks admin routes until 2FA is set up, then until the session passes a code', async () => {
      const p = await registerPlayer(ctx);
      await ctx.prisma.user.update({ where: { id: p.user.id }, data: { role: 'ADMIN' } });
      expect((await p.agent.get('/api/v1/admin/overview').expect(403)).body.code).toBe('MFA_SETUP_REQUIRED');
      expect((await p.agent.get('/api/v1/auth/mfa')).body).toEqual({ required: true, enrolled: false, verified: false });

      const setup = (await p.agent.post('/api/v1/auth/mfa/setup').expect(201)).body as { secret: string; otpauthUrl: string };
      expect(setup.otpauthUrl).toMatch(/^otpauth:\/\/totp\/Fruit%20Machine%20Admin%3A.+\?secret=/);
      // The seed is encrypted at rest.
      const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: p.user.id } });
      expect(row.totpSecret).toMatch(/^v1\./);
      expect(row.totpSecret).not.toContain(setup.secret);

      expect((await p.agent.post('/api/v1/auth/mfa/enable').send({ code: '000000' }).expect(401)).body.code).toBe('INVALID_MFA_CODE');
      await p.agent.post('/api/v1/auth/mfa/enable').send({ code: totp(setup.secret) }).expect(204);
      await p.agent.get('/api/v1/admin/overview').expect(200);
      expect((await p.agent.get('/api/v1/auth/mfa')).body).toEqual({ required: true, enrolled: true, verified: true });
      // Enrolment can't be restarted (that would let a stolen password replace the app).
      expect((await p.agent.post('/api/v1/auth/mfa/setup').expect(409)).body.code).toBe('MFA_ALREADY_ENABLED');

      const fresh = await signIn(p.user.email);
      expect((await fresh.get('/api/v1/admin/overview').expect(403)).body.code).toBe('MFA_REQUIRED');
      await fresh.get('/api/v1/wallet').expect(200); // playing doesn't need 2FA
      await fresh.post('/api/v1/auth/mfa/verify').send({ code: totp(setup.secret, NEXT()) }).expect(204);
      await fresh.get('/api/v1/admin/overview').expect(200);
    });

    it('accepts each code only once', async () => {
      const admin = await registerAdmin(ctx);
      const code = totp(admin.secret, NEXT());
      const a = await signIn(admin.user.email);
      await a.post('/api/v1/auth/mfa/verify').send({ code }).expect(204);
      const b = await signIn(admin.user.email);
      expect((await b.post('/api/v1/auth/mfa/verify').send({ code }).expect(401)).body.code).toBe('INVALID_MFA_CODE');
      await b.get('/api/v1/admin/overview').expect(403);
    });

    it('locks 2FA after 5 wrong codes, even for the right code', async () => {
      const admin = await registerAdmin(ctx);
      const agent = await signIn(admin.user.email);
      for (let i = 0; i < 5; i++) await agent.post('/api/v1/auth/mfa/verify').send({ code: '000000' }).expect(401);
      const locked = await agent.post('/api/v1/auth/mfa/verify').send({ code: totp(admin.secret, NEXT()) }).expect(429);
      expect(locked.body.code).toBe('ACCOUNT_LOCKED');
      await agent.get('/api/v1/admin/overview').expect(403);
    });

    it('is only for admins', async () => {
      const { agent } = await registerPlayer(ctx);
      expect((await agent.get('/api/v1/auth/mfa')).body).toEqual({ required: false, enrolled: false, verified: false });
      await agent.post('/api/v1/auth/mfa/setup').expect(403);
      await agent.post('/api/v1/auth/mfa/verify').send({ code: '123456' }).expect(403);
      await ctx.http().get('/api/v1/auth/mfa').expect(401);
    });

    it('validates the code format', async () => {
      const admin = await registerAdmin(ctx);
      const agent = await signIn(admin.user.email);
      await agent.post('/api/v1/auth/mfa/verify').send({ code: '12345' }).expect(400);
      await agent.post('/api/v1/auth/mfa/verify').send({ code: 'abcdef' }).expect(400);
      const spaced = totp(admin.secret, NEXT());
      await agent.post('/api/v1/auth/mfa/verify').send({ code: `${spaced.slice(0, 3)} ${spaced.slice(3)}` }).expect(204);
    });

    it('keeps sessions made before 2FA existed working for play, but not for admin', async () => {
      const admin = await registerAdmin(ctx);
      const token = 'legacy-session-token';
      const { createHash } = await import('node:crypto');
      await ctx.redis.set(`sess:${createHash('sha256').update(token).digest('hex')}`, admin.user.id, 'EX', 60);
      const legacy = request.agent(ctx.app.getHttpServer());
      await legacy.get('/api/v1/wallet').set('Cookie', `jackpot_session=${token}`).expect(200);
      expect((await legacy.get('/api/v1/admin/overview').set('Cookie', `jackpot_session=${token}`).expect(403)).body.code).toBe('MFA_REQUIRED');
    });
  });

  describe('login lockout', () => {
    it('locks an email after 10 wrong passwords, whatever the IP, then lets the right password back in after the window', async () => {
      const { user } = await registerPlayer(ctx);
      for (let i = 0; i < 10; i++) {
        await ctx.http().post('/api/v1/auth/login').set('X-Forwarded-For', `10.0.0.${i}`).send({ email: user.email, password: 'wrong-password' }).expect(401);
      }
      const locked = await ctx.http().post('/api/v1/auth/login').send({ email: user.email, password: 'correct-horse' }).expect(429);
      expect(locked.body.code).toBe('ACCOUNT_LOCKED');
      expect(locked.body.message).toMatch(/Try again in 15 minutes/);

      // Simulate the window passing.
      const keys = await ctx.redis.keys('fail:login:*');
      await ctx.redis.del(...keys);
      await ctx.http().post('/api/v1/auth/login').send({ email: user.email, password: 'correct-horse' }).expect(200);
    });

    it('clears the count on a successful sign-in', async () => {
      const { user } = await registerPlayer(ctx);
      for (let i = 0; i < 9; i++) await ctx.http().post('/api/v1/auth/login').send({ email: user.email, password: 'wrong-password' }).expect(401);
      await ctx.http().post('/api/v1/auth/login').send({ email: user.email, password: 'correct-horse' }).expect(200);
      for (let i = 0; i < 9; i++) await ctx.http().post('/api/v1/auth/login').send({ email: user.email, password: 'wrong-password' }).expect(401);
      await ctx.http().post('/api/v1/auth/login').send({ email: user.email, password: 'correct-horse' }).expect(200);
    });

    it('locks unknown emails the same way, so a lock reveals nothing', async () => {
      for (let i = 0; i < 10; i++) await ctx.http().post('/api/v1/auth/login').send({ email: 'ghost@example.com', password: 'x' }).expect(401);
      expect((await ctx.http().post('/api/v1/auth/login').send({ email: 'ghost@example.com', password: 'x' }).expect(429)).body.code).toBe('ACCOUNT_LOCKED');
    });
  });
});
