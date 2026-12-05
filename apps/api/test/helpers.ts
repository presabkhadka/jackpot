import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { cryptoRandomInt, DEFAULT_GAME_CONFIG, type RandomInt } from '@jackpot/game-engine';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { totp } from '../src/common/totp.js';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { publishGameVersion } from '../src/modules/game/publish-game-version.js';
import { SPIN_RNG } from '../src/modules/spins/spins.service.js';
import { REDIS } from '../src/redis/redis.token.js';
import { StripeGateway, type CheckoutInput } from '../src/modules/payments/stripe.gateway.js';
import { GoogleOAuthService } from '../src/modules/auth/google-oauth.service.js';
import { MailService, type MailMessage } from '../src/modules/mail/mail.service.js';
import Stripe from 'stripe';

/**
 * RNG for tests: returns queued values first, then falls back to the real
 * CSPRNG. Lets a test force a specific reel outcome.
 */
export class ControlledRng {
  private queue: number[] = [];
  readonly fn: RandomInt = (max) => {
    const next = this.queue.shift();
    return next === undefined ? cryptoRandomInt(max) : next;
  };
  force(...values: number[]) {
    this.queue.push(...values);
  }
  clear() {
    this.queue = [];
  }
}

// RNG values for the default config. Each reel totals 100 and the engine walks
// symbols in sorted order: APPLE, BELL, CHERRY, GRAPE, LEMON, ORANGE, SEVEN, WATERMELON.
// (reel 1 SEVEN = 82-87, reel 2 SEVEN = 82-87, reel 3 SEVEN = 82-86; APPLE starts at 0 on every reel)
export const OUTCOMES = {
  /** SEVEN SEVEN SEVEN, 200x */
  jackpot: [82, 82, 82],
  /** APPLE APPLE LEMON, no win */
  lose: [0, 0, 55],
  /** CHERRY APPLE APPLE, cherry on reel 1 pays 2x */
  cherry: [24, 0, 0],
};

/** Stripe stand-in: records Checkout requests instead of calling Stripe. Webhook verification stays real. */
export class FakeStripeGateway extends StripeGateway {
  readonly sessions: CheckoutInput[] = [];
  fail = false;
  override async createCheckoutSession(input: CheckoutInput) {
    if (this.fail) throw new Error('stripe down');
    this.sessions.push(input);
    return { id: `cs_test_${input.purchaseId}`, url: `https://checkout.stripe.test/${input.purchaseId}` };
  }
}

/** Mail stand-in: records every email instead of sending it. */
export class FakeMailService extends MailService {
  readonly sent: MailMessage[] = [];
  override async send(message: MailMessage) {
    this.sent.push(message);
  }
  /** The newest email to `to`. */
  last(to: string): MailMessage | undefined {
    return [...this.sent].reverse().find((m) => m.to === to);
  }
  /** The token in the newest email's `/<path>?token=` link to `to`. */
  tokenFor(to: string, path: 'verify-email' | 'reset-password'): string {
    const match = this.last(to)?.text.match(new RegExp(`/${path}\\?token=([\\w-]+)`));
    if (!match) throw new Error(`no ${path} email to ${to}`);
    return match[1]!;
  }
}

/** Google stand-in: the token endpoint returns whatever ID token the test queued. */
export class FakeGoogleOAuth extends GoogleOAuthService {
  nextIdToken: string | null = null;
  protected override async exchangeCode(): Promise<string> {
    if (!this.nextIdToken) throw new Error('no id token queued');
    return this.nextIdToken;
  }
}

/** An unsigned JWT-shaped ID token (signature isn't checked: it comes from the token endpoint over TLS). */
export function fakeIdToken(claims: Record<string, unknown>) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'RS256' })}.${enc(claims)}.signature`;
}

/** Signs a Stripe event exactly like Stripe does, with the test webhook secret. */
export function signedStripeEvent(type: string, object: Record<string, unknown>) {
  const payload = JSON.stringify({ id: `evt_${randomUUID()}`, object: 'event', type, data: { object }, api_version: '2026-11-18.endive' });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });
  return { payload, header };
}

export interface TestContext {
  app: INestApplication;
  prisma: PrismaService;
  redis: Redis;
  rng: ControlledRng;
  stripe: FakeStripeGateway;
  google: FakeGoogleOAuth;
  mail: FakeMailService;
  http: () => ReturnType<typeof request>;
}

export async function createTestApp(): Promise<TestContext> {
  const rng = new ControlledRng();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SPIN_RNG)
    .useValue(rng.fn)
    .overrideProvider(StripeGateway)
    .useClass(FakeStripeGateway)
    .overrideProvider(GoogleOAuthService)
    .useClass(FakeGoogleOAuth)
    .overrideProvider(MailService)
    .useClass(FakeMailService)
    .compile();
  const app = configureApp(moduleRef.createNestApplication({ rawBody: true }));
  await app.init();
  const prisma = app.get(PrismaService);
  const redis = app.get<Redis>(REDIS);
  const stripe = app.get(StripeGateway) as FakeStripeGateway;
  const google = app.get(GoogleOAuthService) as FakeGoogleOAuth;
  const mail = app.get(MailService) as FakeMailService;
  return { app, prisma, redis, rng, stripe, google, mail, http: () => request(app.getHttpServer()) };
}

/** Wipe all data and re-publish the default game. TRUNCATE bypasses the row-level immutability triggers. */
export async function resetData(ctx: TestContext) {
  await ctx.prisma.$executeRawUnsafe(
    'TRUNCATE "spins", "wallet_transactions", "wallets", "purchases", "oauth_accounts", "admin_audit_log", "credit_packs", "users", "game_versions", "games" CASCADE',
  );
  await ctx.prisma.$executeRawUnsafe(`
    INSERT INTO "credit_packs" ("id", "slug", "name", "credits", "price_cents", "currency", "badge", "sort_order", "updated_at") VALUES
      (gen_random_uuid(), 'starter', 'Starter', 500, 499, 'usd', NULL, 10, now()),
      (gen_random_uuid(), 'player', 'Player', 1200, 999, 'usd', 'Popular', 20, now())`);
  await ctx.redis.flushdb();
  ctx.rng.clear();
  ctx.stripe.sessions.length = 0;
  ctx.stripe.fail = false;
  ctx.google.nextIdToken = null;
  ctx.mail.sent.length = 0;
  await publishGameVersion(ctx.prisma, { slug: 'classic-fruits', name: 'Classic Fruits', config: DEFAULT_GAME_CONFIG });
}

let userSeq = 0;

/**
 * Registers a fresh user and confirms their email through the emailed link, as a
 * player would; returns a supertest agent carrying the resulting session cookie.
 */
export async function registerPlayer(ctx: TestContext) {
  const n = ++userSeq;
  const agent = request.agent(ctx.app.getHttpServer());
  const email = `p${n}_${Date.now()}@test.dev`;
  await agent
    .post('/api/v1/auth/register')
    .send({ username: `player${n}_${Date.now() % 100000}`, email, password: 'correct-horse' })
    .expect(201);
  const res = await agent.post('/api/v1/auth/verify-email').send({ token: ctx.mail.tokenFor(email, 'verify-email') }).expect(200);
  return { agent, user: res.body.user as { id: string; email: string; username: string } };
}

export function spin(agent: ReturnType<typeof request.agent>, bet: number, key: string = randomUUID(), game = 'classic-fruits') {
  return agent.post(`/api/v1/games/${game}/spins`).set('Idempotency-Key', key).send({ betAmount: bet });
}

/** Asserts the core wallet invariant for every wallet: balance == SUM(ledger). */
export async function ledgerMismatches(prisma: PrismaService) {
  return prisma.$queryRaw<Array<{ id: string }>>`
    SELECT w.id FROM wallets w
    LEFT JOIN wallet_transactions t ON t.wallet_id = w.id
    GROUP BY w.id, w.balance
    HAVING w.balance <> COALESCE(SUM(t.amount), 0)`;
}

/**
 * Registers a player, makes them an admin (as `pnpm admin:grant` would) and sets up
 * two-factor sign-in, so the returned agent's session can use admin routes.
 * `secret` gives codes for later sign-ins: `totp(secret, Date.now() + 30_000)` is a
 * code not used yet (each code works once).
 */
export async function registerAdmin(ctx: TestContext) {
  const p = await registerPlayer(ctx);
  await ctx.prisma.user.update({ where: { id: p.user.id }, data: { role: 'ADMIN' } });
  const { secret } = (await p.agent.post('/api/v1/auth/mfa/setup').expect(201)).body as { secret: string };
  await p.agent.post('/api/v1/auth/mfa/enable').send({ code: totp(secret) }).expect(204);
  return { ...p, secret };
}
