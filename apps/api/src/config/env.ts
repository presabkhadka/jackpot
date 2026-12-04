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
    /** Number of reverse proxies in front of the API (for client IPs used in rate limiting). */
    TRUST_PROXY_HOPS: z.coerce.number().int().nonnegative().default(0),
    /** Google OAuth (optional: the "Continue with Google" button is hidden without it). */
    GOOGLE_CLIENT_ID: optional(z.string().min(1)),
    GOOGLE_CLIENT_SECRET: optional(z.string().min(1)),
    /** Stripe (optional: the credit store is disabled without it). */
    STRIPE_SECRET_KEY: optional(z.string().regex(/^(sk|rk)_/, 'must be a Stripe secret or restricted key')),
    STRIPE_WEBHOOK_SECRET: optional(z.string().startsWith('whsec_')),
    /** 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts admin 2FA secrets at rest. */
    MFA_ENCRYPTION_KEY: optional(z.base64().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64')),
  })
  .transform((env) => ({
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  }));

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}
