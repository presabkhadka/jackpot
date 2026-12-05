import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { createHash } from 'node:crypto';
import type { AuthResponse, LoginRequest, RegisterRequest, RegisterResponse, UserDto } from '@jackpot/shared';
import { ApiException } from '../../common/api-exception.js';
import { isUniqueViolation, PrismaService } from '../../database/prisma.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import { toCredits } from '../../common/credits.js';
import type { Env } from '../../config/env.js';
import type { UserRole } from '../../generated/prisma/client.js';
import { MailService } from '../mail/mail.service.js';
import { verifyEmailMessage } from '../mail/templates.js';
import { AttemptLimiter, LOGIN_POLICY } from './attempt-limiter.js';
import { EmailTokenService } from './email-tokens.service.js';

const invalidLink = () =>
  new ApiException(HttpStatus.BAD_REQUEST, 'INVALID_TOKEN', 'This link is invalid, expired or already used. Ask for a new one.');

// argon2id with OWASP-recommended parameters (19 MiB, 2 iterations).
const HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function toUserDto(user: { id: string; username: string; email: string; role: UserRole; createdAt: Date }): UserDto {
  return { id: user.id, username: user.username, email: user.email, role: user.role, createdAt: user.createdAt.toISOString() };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Verified against when the email is unknown, so response time doesn't reveal which emails exist. */
  private dummyHash: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly wallets: WalletService,
    private readonly config: ConfigService<Env, true>,
    private readonly limiter: AttemptLimiter,
    private readonly tokens: EmailTokenService,
    private readonly mail: MailService,
  ) {
    this.dummyHash = argon2.hash('not-a-real-password', HASH_OPTIONS);
  }

  /**
   * Creates the account and emails a verification link. It does not sign in:
   * the player signs in by opening the link (verifyEmail).
   */
  async register(input: RegisterRequest): Promise<RegisterResponse> {
    await this.assertAvailable(input.email, input.username);
    const passwordHash = await argon2.hash(input.password, HASH_OPTIONS);
    const initialCredits = this.config.get('INITIAL_CREDITS', { infer: true });

    let user: { id: string; username: string; email: string };
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: { username: input.username, email: input.email, passwordHash },
        });
        await this.wallets.open(tx, created.id, BigInt(initialCredits));
        return created;
      });
    } catch (error) {
      // Lost a race with a concurrent registration for the same email/username.
      if (isUniqueViolation(error)) await this.assertAvailable(input.email, input.username);
      throw error;
    }
    await this.sendVerification(user);
    return { status: 'VERIFY_EMAIL', email: user.email };
  }

  /** Opens an emailed verification link: confirms the address and signs the player in. */
  async verifyEmail(token: string): Promise<AuthResponse & { userId: string }> {
    const userId = await this.tokens.consume('verify', token);
    if (!userId) throw invalidLink();
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { wallet: true } });
    if (!user) throw invalidLink();
    const verified = user.emailVerifiedAt
      ? user
      : await this.prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() }, include: { wallet: true } });
    return { userId, user: toUserDto(verified), balance: toCredits(verified.wallet?.balance ?? 0n) };
  }

  /**
   * Sends a fresh verification link if the address belongs to an unverified
   * password account. Always succeeds silently, so it can't be used to find out
   * which emails are registered; at most one email per address per minute.
   */
  async resendVerification(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, username: true, email: true, passwordHash: true, emailVerifiedAt: true } });
    if (!user?.passwordHash || user.emailVerifiedAt) return;
    if (!(await this.tokens.claimCooldown('verify', email))) return;
    await this.sendVerification(user);
  }

  private async sendVerification(user: { id: string; username: string; email: string }) {
    const token = await this.tokens.issue('verify', user.id);
    const url = `${this.config.get('WEB_ORIGIN', { infer: true })}/verify-email?token=${token}`;
    try {
      await this.mail.send(verifyEmailMessage(user.email, user.username, url));
    } catch (error) {
      // The account exists either way; the player can ask for the email again.
      this.logger.error(`Could not send the verification email for user ${user.id}`, error as Error);
    }
  }

  async login(input: LoginRequest): Promise<AuthResponse & { userId: string }> {
    const lockId = createHash('sha256').update(input.email).digest('hex');
    await this.limiter.assertOpen('login', lockId, LOGIN_POLICY);
    try {
      const result = await this.checkPassword(input);
      await this.limiter.reset('login', lockId);
      return result;
    } catch (error) {
      if (error instanceof ApiException && error.code === 'INVALID_CREDENTIALS') await this.limiter.fail('login', lockId, LOGIN_POLICY);
      throw error;
    }
  }

  private async checkPassword(input: LoginRequest): Promise<AuthResponse & { userId: string }> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email }, include: { wallet: true } });
    // Google-only accounts have no password: verify against the dummy hash so they fail the same way.
    const valid = await argon2.verify(user?.passwordHash ?? (await this.dummyHash), input.password);
    if (user && !user.passwordHash) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    if (!user || !valid) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    // Only said after the right password, so it reveals nothing to someone guessing.
    if (!user.emailVerifiedAt) {
      throw new ApiException(
        HttpStatus.FORBIDDEN,
        'EMAIL_NOT_VERIFIED',
        'Confirm your email first: open the link we sent you, or ask for a new one.',
      );
    }
    return { userId: user.id, user: toUserDto(user), balance: toCredits(user.wallet?.balance ?? 0n) };
  }

  private async assertAvailable(email: string, username: string) {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email }, { username: { equals: username, mode: 'insensitive' } }] },
      select: { email: true },
    });
    if (!existing) return;
    if (existing.email === email) {
      throw new ApiException(HttpStatus.CONFLICT, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw new ApiException(HttpStatus.CONFLICT, 'USERNAME_TAKEN', 'This username is taken');
  }
}
