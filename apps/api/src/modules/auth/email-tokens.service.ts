import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { REDIS } from '../../redis/redis.module.js';

export type EmailTokenKind = 'verify' | 'reset';

export const EMAIL_TOKEN_TTL_SECONDS: Record<EmailTokenKind, number> = {
  verify: 24 * 60 * 60,
  reset: 60 * 60,
};

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Single-use tokens for links sent by email. The email holds a random token;
 * Redis holds only its SHA-256 (a Redis dump can't be turned into links).
 * Issuing a new token for a user cancels their previous one of the same kind,
 * so only the latest email works.
 */
@Injectable()
export class EmailTokenService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private key(kind: EmailTokenKind, tokenHash: string) {
    return `etok:${kind}:${tokenHash}`;
  }

  private latestKey(kind: EmailTokenKind, userId: string) {
    return `etok:${kind}:user:${userId}`;
  }

  async issue(kind: EmailTokenKind, userId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const ttl = EMAIL_TOKEN_TTL_SECONDS[kind];
    const previous = await this.redis.get(this.latestKey(kind, userId));
    if (previous) await this.redis.del(this.key(kind, previous));
    await this.redis.set(this.latestKey(kind, userId), hash(token), 'EX', ttl);
    await this.redis.set(this.key(kind, hash(token)), userId, 'EX', ttl);
    return token;
  }

  /** The user id the token was issued for, or null if unknown, expired or already used. */
  async consume(kind: EmailTokenKind, token: string): Promise<string | null> {
    const userId = await this.redis.getdel(this.key(kind, hash(token)));
    if (userId) await this.redis.del(this.latestKey(kind, userId));
    return userId;
  }

  /**
   * Allows one email of this kind per address per minute. Returns false while
   * cooling down, so repeated requests can't flood someone's inbox.
   */
  async claimCooldown(kind: EmailTokenKind, email: string): Promise<boolean> {
    return (await this.redis.set(`etok:cool:${kind}:${hash(email)}`, '1', 'EX', 60, 'NX')) === 'OK';
  }
}
