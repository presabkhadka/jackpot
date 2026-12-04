import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import type { MfaSetupDto, MfaStatusDto } from '@jackpot/shared';
import { ApiException } from '../../common/api-exception.js';
import { SecretBox } from '../../common/secret-box.js';
import { newTotpSecret, otpauthUrl, TOTP_STEP_SECONDS, verifyTotp } from '../../common/totp.js';
import { PrismaService } from '../../database/prisma.service.js';
import { REDIS } from '../../redis/redis.module.js';
import type { Env } from '../../config/env.js';
import { AttemptLimiter, MFA_POLICY } from './attempt-limiter.js';
import { SessionService } from './session.service.js';

const ISSUER = 'Fruit Machine Admin';

/**
 * Two-factor sign-in (TOTP authenticator app) for admin accounts. A password
 * session can play; admin routes also need the session to have passed a code
 * (AdminGuard). Seeds are encrypted at rest; each code works once.
 */
@Injectable()
export class MfaService {
  private readonly logger = new Logger(MfaService.name);
  private readonly box: SecretBox;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly limiter: AttemptLimiter,
    @Inject(REDIS) private readonly redis: Redis,
    config: ConfigService<Env, true>,
  ) {
    const key = config.get('MFA_ENCRYPTION_KEY', { infer: true });
    if (!key) this.logger.warn('MFA_ENCRYPTION_KEY is not set: using the development key for 2FA secrets');
    this.box = new SecretBox(key ?? SecretBox.devKey());
  }

  async status(userId: string, sessionMfa: boolean): Promise<MfaStatusDto> {
    const user = await this.user(userId);
    return { required: user.role === 'ADMIN', enrolled: user.totpEnabledAt !== null, verified: sessionMfa };
  }

  /** Starts (or restarts) enrolment: a fresh secret for the authenticator app. */
  async setup(userId: string): Promise<MfaSetupDto> {
    const user = await this.adminNotEnrolled(userId);
    const secret = newTotpSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecret: this.box.seal(secret) } });
    return { secret, otpauthUrl: otpauthUrl(secret, user.email, ISSUER) };
  }

  /** Finishes enrolment with a first code from the app; this session counts as verified. */
  async enable(userId: string, sessionHash: string, code: string): Promise<void> {
    const user = await this.adminNotEnrolled(userId);
    if (!user.totpSecret) throw new ApiException(HttpStatus.CONFLICT, 'MFA_SETUP_REQUIRED', 'Start two-factor setup first');
    await this.check(userId, user.totpSecret, code);
    await this.prisma.user.update({ where: { id: userId }, data: { totpEnabledAt: new Date() } });
    await this.sessions.markMfa(sessionHash, userId);
  }

  /** Second step of an admin sign-in. */
  async verify(userId: string, sessionHash: string, code: string): Promise<void> {
    const user = await this.user(userId);
    if (user.role !== 'ADMIN') throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Admins only');
    if (!user.totpEnabledAt || !user.totpSecret) {
      throw new ApiException(HttpStatus.CONFLICT, 'MFA_SETUP_REQUIRED', 'Set up two-factor sign-in first');
    }
    await this.check(userId, user.totpSecret, code);
    await this.sessions.markMfa(sessionHash, userId);
  }

  private async check(userId: string, sealedSecret: string, code: string) {
    await this.limiter.assertOpen('mfa', userId, MFA_POLICY);
    const step = verifyTotp(this.box.open(sealedSecret), code);
    // Each code is accepted once: a step at or before the last one used is a replay.
    const lastKey = `totp:last:${userId}`;
    const last = Number((await this.redis.get(lastKey)) ?? -1);
    if (step === null || step <= last) {
      await this.limiter.fail('mfa', userId, MFA_POLICY);
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'INVALID_MFA_CODE', 'That code is not valid. Enter the current code from your authenticator app.');
    }
    await this.redis.set(lastKey, step, 'EX', TOTP_STEP_SECONDS * 4);
    await this.limiter.reset('mfa', userId);
  }

  private async user(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, role: true, totpSecret: true, totpEnabledAt: true },
    });
  }

  private async adminNotEnrolled(userId: string) {
    const user = await this.user(userId);
    if (user.role !== 'ADMIN') throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Two-factor sign-in is for admin accounts');
    if (user.totpEnabledAt) {
      throw new ApiException(HttpStatus.CONFLICT, 'MFA_ALREADY_ENABLED', 'Two-factor sign-in is already set up for this account');
    }
    return user;
  }
}
