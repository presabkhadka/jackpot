import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { ApiException } from '../../common/api-exception.js';
import { REDIS } from '../../redis/redis.module.js';

export interface AttemptPolicy {
  /** Failures allowed inside the window before the key is locked. */
  max: number;
  windowSeconds: number;
}

/** Password sign-in: 10 wrong passwords lock that email for 15 minutes, whichever IPs they came from. */
export const LOGIN_POLICY: AttemptPolicy = { max: 10, windowSeconds: 15 * 60 };
/** Admin 2FA codes: 5 wrong codes lock that account's 2FA for 15 minutes. */
export const MFA_POLICY: AttemptPolicy = { max: 5, windowSeconds: 15 * 60 };

/**
 * Counts failures per account (not per IP) in Redis, so spreading guesses over
 * many IPs doesn't help. The window starts at the first failure; success clears it.
 * Unknown emails are counted too, so a lock reveals nothing about which accounts exist.
 */
@Injectable()
export class AttemptLimiter {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private key(scope: string, id: string) {
    return `fail:${scope}:${id}`;
  }

  async assertOpen(scope: string, id: string, policy: AttemptPolicy): Promise<void> {
    const count = Number((await this.redis.get(this.key(scope, id))) ?? 0);
    if (count < policy.max) return;
    const ttl = await this.redis.ttl(this.key(scope, id));
    const minutes = Math.max(1, Math.ceil(ttl / 60));
    throw new ApiException(
      HttpStatus.TOO_MANY_REQUESTS,
      'ACCOUNT_LOCKED',
      `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    );
  }

  async fail(scope: string, id: string, policy: AttemptPolicy): Promise<void> {
    const key = this.key(scope, id);
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, policy.windowSeconds);
  }

  async reset(scope: string, id: string): Promise<void> {
    await this.redis.del(this.key(scope, id));
  }
}
