import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/** Blank env values (e.g. `STRIPE_SECRET_KEY=`) mean "not configured". */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    WEB_ORIGIN: z.url().default('http://localhost:3000'),
    /** Credits granted on sign-up. 0 = players must buy credits before they can spin. */
    INITIAL_CREDITS: z.coerce.number().int().nonnegative().default(0),
    SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(60 * 60 * 24 * 7),
    COOKIE_SECURE: bool.optional(),
    SPIN_RATE_LIMIT_PER_SECOND: z.coerce.number().int().positive().default(5),
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
    /**
     * How many hops of X-Forwarded-For to trust, so rate limits see the real client IP: the
     * number of proxies / load balancers in front of the Next.js apps (see docs/PRODUCTION.md).
     * Too low makes players share one IP; too high lets clients spoof it. Required in production.
     */
    TRUST_PROXY_HOPS: optional(z.coerce.number().int().nonnegative()),
    /** The admin panel's public origin. Production only: checked to be a different host from WEB_ORIGIN. */
    ADMIN_ORIGIN: optional(z.url()),
    /** Google OAuth (optional: the "Continue with Google" button is hidden without it). */
    GOOGLE_CLIENT_ID: optional(z.string().min(1)),
    GOOGLE_CLIENT_SECRET: optional(z.string().min(1)),
    /** Stripe (optional: the credit store is disabled without it). */
    STRIPE_SECRET_KEY: optional(z.string().regex(/^(sk|rk)_/, 'must be a Stripe secret or restricted key')),
    STRIPE_WEBHOOK_SECRET: optional(z.string().startsWith('whsec_')),
    /** SMTP server for transactional email, e.g. smtps://user:pass@smtp.resend.com:465. Dev default: Mailpit on :1025. */
    SMTP_URL: optional(z.string().regex(/^smtps?:\/\//, 'must be an smtp:// or smtps:// URL')),
    /** Sender of transactional email, e.g. "Fruit Machine <no-reply@example.com>". */
    MAIL_FROM: z.string().min(3).default('Fruit Machine <no-reply@localhost>'),
    /** 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts admin 2FA secrets at rest. */
    MFA_ENCRYPTION_KEY: optional(z.base64().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64')),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    for (const issue of productionIssues(env)) ctx.addIssue({ code: 'custom', path: [issue.key], message: issue.message });
  })
  .transform((env) => ({
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    TRUST_PROXY_HOPS: env.TRUST_PROXY_HOPS ?? 0,
  }));

/**
 * Settings that are fine for local development but unsafe in production. The API
 * refuses to start with NODE_ENV=production until they are fixed (docs/PRODUCTION.md).
 */
function productionIssues(env: {
  COOKIE_SECURE?: boolean;
  WEB_ORIGIN: string;
  ADMIN_ORIGIN?: string;
  TRUST_PROXY_HOPS?: number;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  MFA_ENCRYPTION_KEY?: string;
  SMTP_URL?: string;
  MAIL_FROM: string;
}): Array<{ key: string; message: string }> {
  const issues: Array<{ key: string; message: string }> = [];
  const add = (key: string, message: string) => issues.push({ key, message });
  const host = (url: string) => new URL(url).hostname;

  if (env.COOKIE_SECURE === false) add('COOKIE_SECURE', 'must not be false in production (session cookies would be sent over plain HTTP)');
  if (!env.WEB_ORIGIN.startsWith('https://')) add('WEB_ORIGIN', 'must be an https:// origin in production');
  if (!env.ADMIN_ORIGIN) {
    add('ADMIN_ORIGIN', 'is required in production (the admin panel origin, e.g. https://admin.example.com)');
  } else {
    if (!env.ADMIN_ORIGIN.startsWith('https://')) add('ADMIN_ORIGIN', 'must be an https:// origin in production');
    // Cookies are scoped by host, not port: on one host, signing in to the admin panel
    // would replace the player's session in the game (and the other way round).
    if (host(env.ADMIN_ORIGIN) === host(env.WEB_ORIGIN)) add('ADMIN_ORIGIN', 'must be on a different hostname from WEB_ORIGIN');
  }
  if (env.TRUST_PROXY_HOPS === undefined) {
    add('TRUST_PROXY_HOPS', 'must be set in production: the number of proxies/load balancers in front of the Next.js apps (see docs/PRODUCTION.md)');
  } else if (env.TRUST_PROXY_HOPS < 1) {
    // Next.js forwards a client-sent X-Forwarded-For unchanged: without a proxy in front, clients pick their own IP.
    add('TRUST_PROXY_HOPS', 'must be at least 1 in production: put a load balancer or CDN in front of the Next.js apps');
  }
  if (env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET) {
    add('STRIPE_WEBHOOK_SECRET', 'is required when STRIPE_SECRET_KEY is set (without it, paid purchases are never credited)');
  }
  if (env.STRIPE_WEBHOOK_SECRET && !env.STRIPE_SECRET_KEY) add('STRIPE_SECRET_KEY', 'is required when STRIPE_WEBHOOK_SECRET is set');
  if (!env.SMTP_URL) add('SMTP_URL', 'is required in production (sign-up verification and password reset emails)');
  if (env.MAIL_FROM.includes('@localhost')) add('MAIL_FROM', 'must be a real sender address in production, e.g. "Fruit Machine <no-reply@example.com>"');
  if (!env.MFA_ENCRYPTION_KEY) add('MFA_ENCRYPTION_KEY', 'is required in production (generate with: openssl rand -base64 32)');
  return issues;
}

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}
