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

  async create(userId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.redis.set(this.key(SessionService.hash(token)), userId, 'EX', this.ttl);
    return token;
  }

  /** Returns the user id and slides the expiry, or null for an unknown/expired token. */
  async resolve(token: string): Promise<{ userId: string; hash: string } | null> {
    const hash = SessionService.hash(token);
    const userId = await this.redis.getex(this.key(hash), 'EX', this.ttl);
    return userId ? { userId, hash } : null;
  }

  async destroy(hash: string): Promise<void> {
    await this.redis.del(this.key(hash));
  }
}
