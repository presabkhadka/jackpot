import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { createHash } from 'node:crypto';
import type { AuthResponse, LoginRequest, RegisterRequest, UserDto } from '@jackpot/shared';
import { ApiException } from '../../common/api-exception.js';
import { isUniqueViolation, PrismaService } from '../../database/prisma.service.js';
import { WalletService } from '../wallet/wallet.service.js';
import { toCredits } from '../../common/credits.js';
import type { Env } from '../../config/env.js';
import type { UserRole } from '../../generated/prisma/client.js';
import { AttemptLimiter, LOGIN_POLICY } from './attempt-limiter.js';

// argon2id with OWASP-recommended parameters (19 MiB, 2 iterations).
const HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function toUserDto(user: { id: string; username: string; email: string; role: UserRole; createdAt: Date }): UserDto {
  return { id: user.id, username: user.username, email: user.email, role: user.role, createdAt: user.createdAt.toISOString() };
}

@Injectable()
export class AuthService {
  /** Verified against when the email is unknown, so response time doesn't reveal which emails exist. */
  private dummyHash: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly wallets: WalletService,
    private readonly config: ConfigService<Env, true>,
    private readonly limiter: AttemptLimiter,
  ) {
    this.dummyHash = argon2.hash('not-a-real-password', HASH_OPTIONS);
  }

  async register(input: RegisterRequest): Promise<AuthResponse> {
    await this.assertAvailable(input.email, input.username);
    const passwordHash = await argon2.hash(input.password, HASH_OPTIONS);
    const initialCredits = this.config.get('INITIAL_CREDITS', { infer: true });

    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { username: input.username, email: input.email, passwordHash },
        });
        const wallet = await this.wallets.open(tx, user.id, BigInt(initialCredits));
        return { user: toUserDto(user), balance: toCredits(wallet.balance) };
      });
    } catch (error) {
      // Lost a race with a concurrent registration for the same email/username.
      if (isUniqueViolation(error)) await this.assertAvailable(input.email, input.username);
      throw error;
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
