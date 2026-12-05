import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

const base = { DATABASE_URL: 'postgresql://u:p@db:5432/x', REDIS_URL: 'redis://cache:6379' };
const production = {
  ...base,
  NODE_ENV: 'production',
  WEB_ORIGIN: 'https://play.example.com',
  ADMIN_ORIGIN: 'https://admin.example.com',
  TRUST_PROXY_HOPS: '1',
  STRIPE_SECRET_KEY: 'sk_live_abc',
  STRIPE_WEBHOOK_SECRET: 'whsec_abc',
  MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  SMTP_URL: 'smtps://resend:key@smtp.resend.com:465',
  MAIL_FROM: 'Fruit Machine <no-reply@example.com>',
};

describe('validateEnv', () => {
  it('keeps development permissive', () => {
    const env = validateEnv(base);
    expect(env).toMatchObject({ NODE_ENV: 'development', COOKIE_SECURE: false, TRUST_PROXY_HOPS: 0, WEB_ORIGIN: 'http://localhost:3000' });
  });

  it('accepts a complete production configuration, with secure cookies by default', () => {
    expect(validateEnv(production)).toMatchObject({ COOKIE_SECURE: true, TRUST_PROXY_HOPS: 1 });
    expect(validateEnv({ ...production, TRUST_PROXY_HOPS: '2' }).TRUST_PROXY_HOPS).toBe(2);
    // Without Stripe at all is fine: the store is simply closed.
    const { STRIPE_SECRET_KEY: _k, STRIPE_WEBHOOK_SECRET: _w, ...noStripe } = production;
    expect(() => validateEnv(noStripe)).not.toThrow();
  });

  it.each([
    ['COOKIE_SECURE', { COOKIE_SECURE: 'false' }, /COOKIE_SECURE: must not be false/],
    ['WEB_ORIGIN', { WEB_ORIGIN: 'http://play.example.com' }, /WEB_ORIGIN: must be an https/],
    ['ADMIN_ORIGIN missing', { ADMIN_ORIGIN: '' }, /ADMIN_ORIGIN: is required/],
    ['ADMIN_ORIGIN http', { ADMIN_ORIGIN: 'http://admin.example.com' }, /ADMIN_ORIGIN: must be an https/],
    ['same host', { ADMIN_ORIGIN: 'https://play.example.com:8443' }, /ADMIN_ORIGIN: must be on a different hostname/],
    ['TRUST_PROXY_HOPS', { TRUST_PROXY_HOPS: '' }, /TRUST_PROXY_HOPS: must be set/],
    ['TRUST_PROXY_HOPS of 0', { TRUST_PROXY_HOPS: '0' }, /TRUST_PROXY_HOPS: must be at least 1/],
    ['webhook secret', { STRIPE_WEBHOOK_SECRET: '' }, /STRIPE_WEBHOOK_SECRET: is required/],
    ['stripe key', { STRIPE_SECRET_KEY: '' }, /STRIPE_SECRET_KEY: is required/],
    ['SMTP_URL', { SMTP_URL: '' }, /SMTP_URL: is required/],
    ['MAIL_FROM', { MAIL_FROM: 'Fruit Machine <no-reply@localhost>' }, /MAIL_FROM: must be a real sender/],
    ['MFA key', { MFA_ENCRYPTION_KEY: '' }, /MFA_ENCRYPTION_KEY: is required/],
    ['MFA key size', { MFA_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') }, /MFA_ENCRYPTION_KEY: must be 32 bytes/],
  ])('refuses to start in production with an unsafe %s', (_name, override, message) => {
    expect(() => validateEnv({ ...production, ...override })).toThrow(message);
  });

  it('lists every problem at once', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(/WEB_ORIGIN[\s\S]*ADMIN_ORIGIN[\s\S]*TRUST_PROXY_HOPS[\s\S]*MFA_ENCRYPTION_KEY/);
  });
});
