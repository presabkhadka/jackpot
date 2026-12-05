import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { REDIS } from '../../redis/redis.module.js';
import type { Env } from '../../config/env.js';

export const SESSION_COOKIE = 'jackpot_session';

/**
 * Opaque server-side sessions in Redis. The browser holds a random token in an
 * httpOnly cookie; Redis stores only its SHA-256, so a Redis dump cannot be
 * replayed as cookies. Expiry is sliding (refreshed on every authenticated request).
 */
@Injectable()
export class SessionService {
  private readonly ttl: number;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    config: ConfigService<Env, true>,
  ) {
    this.ttl = config.get('SESSION_TTL_SECONDS', { infer: true });
  }

  get ttlSeconds() {
    return this.ttl;
  }

  static hash(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private key(hash: string) {
    return `sess:${hash}`;
  }

  /** Every session hash of a user, so they can all be ended at once (password reset). */
  private userKey(userId: string) {
    return `usess:${userId}`;
  }

  async create(userId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const hash = SessionService.hash(token);
    await this.redis
      .multi()
      .set(this.key(hash), JSON.stringify({ u: userId }), 'EX', this.ttl)
      .sadd(this.userKey(userId), hash)
      .expire(this.userKey(userId), this.ttl)
      .exec();
    return token;
  }

  /** Ends every session of a user (signs them out on all devices). */
  async destroyAllForUser(userId: string): Promise<void> {
    const hashes = await this.redis.smembers(this.userKey(userId));
    if (hashes.length) await this.redis.del(...hashes.map((h) => this.key(h)));
    await this.redis.del(this.userKey(userId));
  }

  /** Returns the user id (and whether 2FA was passed) and slides the expiry, or null for an unknown/expired token. */
  async resolve(token: string): Promise<{ userId: string; hash: string; mfa: boolean } | null> {
    const hash = SessionService.hash(token);
    const raw = await this.redis.getex(this.key(hash), 'EX', this.ttl);
    if (!raw) return null;
    // Sessions created before 2FA existed hold the bare user id.
    if (!raw.startsWith('{')) return { userId: raw, hash, mfa: false };
    const value = JSON.parse(raw) as { u: string; m?: boolean };
    return { userId: value.u, hash, mfa: value.m === true };
  }

  /** Marks the session as having passed the second factor (keeps its expiry). */
  async markMfa(hash: string, userId: string): Promise<void> {
    await this.redis.set(this.key(hash), JSON.stringify({ u: userId, m: true }), 'KEEPTTL', 'XX');
  }

  async destroy(hash: string): Promise<void> {
    await this.redis.del(this.key(hash));
  }
}
