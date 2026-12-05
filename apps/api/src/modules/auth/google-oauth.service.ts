import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { createHash, randomBytes } from 'node:crypto';
import type { OAuthErrorCode } from '@jackpot/shared';
import { isUniqueViolation, PrismaService } from '../../database/prisma.service.js';
import { REDIS } from '../../redis/redis.token.js';
import { WalletService } from '../wallet/wallet.service.js';
import type { Env } from '../../config/env.js';

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const FLOW_TTL_SECONDS = 600;

/** The ID-token claims we rely on. */
export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

interface PendingFlow {
  verifier: string;
  nonce: string;
  returnTo: string;
}

export class OAuthFlowError extends Error {
  constructor(readonly code: OAuthErrorCode, message: string) {
    super(message);
  }
}

const b64url = (buf: Buffer) => buf.toString('base64url');

/** Only same-site paths, so the callback can't be turned into an open redirect. */
export function safeReturnTo(value: unknown): string {
  return typeof value === 'string' && /^\/(?![/\\])[\w\-./?=&%]*$/.test(value) ? value : '/';
}

/**
 * Google sign-in: OpenID Connect authorization-code flow with PKCE.
 *
 * - `state` is random, stored in Redis for 10 minutes (single use) and also set
 *   in an httpOnly cookie, so a callback only completes in the browser that started it.
 * - The ID token comes straight from Google's token endpoint over TLS, using our
 *   client secret, so per OIDC Core 3.1.3.7 its claims (iss, aud, exp, nonce) are
 *   checked without re-verifying the JWT signature.
 * - Accounts are matched by Google's stable `sub`, never by email. An email
 *   that already belongs to a password account is refused rather than linked:
 *   registration doesn't verify emails, so auto-linking would let someone
 *   pre-register a victim's address and share their account.
 */
@Injectable()
export class GoogleOAuthService {
  private readonly logger = new Logger(GoogleOAuthService.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    private readonly wallets: WalletService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  get enabled(): boolean {
    return !!(this.config.get('GOOGLE_CLIENT_ID', { infer: true }) && this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }));
  }

  /** Browser-facing callback: goes through the web app's /api proxy, so the session cookie is first-party. */
  get redirectUri(): string {
    return `${this.config.get('WEB_ORIGIN', { infer: true })}/api/v1/auth/google/callback`;
  }

  async start(returnTo: string): Promise<{ url: string; state: string }> {
    const state = b64url(randomBytes(32));
    const verifier = b64url(randomBytes(48));
    const nonce = b64url(randomBytes(24));
    const flow: PendingFlow = { verifier, nonce, returnTo: safeReturnTo(returnTo) };
    await this.redis.set(this.key(state), JSON.stringify(flow), 'EX', FLOW_TTL_SECONDS);

    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_id: this.config.get('GOOGLE_CLIENT_ID', { infer: true })!,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: b64url(createHash('sha256').update(verifier).digest()),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return { url: url.toString(), state };
  }

  /** Completes the flow and returns the user to sign in, plus where to send the browser. */
  async finish(params: { code?: string; state?: string; cookieState?: string }): Promise<{ userId: string; returnTo: string }> {
    const { code, state, cookieState } = params;
    if (!code || !state || !cookieState || state !== cookieState) {
      throw new OAuthFlowError('oauth_failed', 'state mismatch or missing code');
    }
    const raw = await this.redis.getdel(this.key(state));
    if (!raw) throw new OAuthFlowError('oauth_failed', 'unknown or expired state');
    const flow = JSON.parse(raw) as PendingFlow;

    const idToken = await this.exchangeCode(code, flow.verifier);
    const identity = this.readIdToken(idToken, flow.nonce);
    if (!identity.emailVerified) throw new OAuthFlowError('oauth_unverified_email', 'Google email is not verified');

    const userId = await this.findOrCreateUser(identity);
    return { userId, returnTo: flow.returnTo };
  }

  /** POSTs the code to Google's token endpoint. Overridden in tests. */
  protected async exchangeCode(code: string, verifier: string): Promise<string> {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.config.get('GOOGLE_CLIENT_ID', { infer: true })!,
        client_secret: this.config.get('GOOGLE_CLIENT_SECRET', { infer: true })!,
        redirect_uri: this.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
    if (!res.ok || !body.id_token) {
      this.logger.warn(`Google token exchange failed: ${res.status} ${body.error ?? ''}`);
      throw new OAuthFlowError('oauth_failed', 'token exchange failed');
    }
    return body.id_token;
  }

  private readIdToken(idToken: string, expectedNonce: string): GoogleIdentity {
    let claims: Record<string, unknown>;
    try {
      claims = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new OAuthFlowError('oauth_failed', 'malformed id_token');
    }
    const now = Math.floor(Date.now() / 1000);
    const ok =
      typeof claims.iss === 'string' &&
      GOOGLE_ISSUERS.has(claims.iss) &&
      claims.aud === this.config.get('GOOGLE_CLIENT_ID', { infer: true }) &&
      typeof claims.exp === 'number' &&
      claims.exp > now &&
      claims.nonce === expectedNonce &&
      typeof claims.sub === 'string' &&
      typeof claims.email === 'string';
    if (!ok) throw new OAuthFlowError('oauth_failed', 'id_token claims rejected');
    return {
      sub: claims.sub as string,
      email: (claims.email as string).trim().toLowerCase(),
      emailVerified: claims.email_verified === true || claims.email_verified === 'true',
      name: typeof claims.name === 'string' ? claims.name : undefined,
    };
  }

  private async findOrCreateUser(identity: GoogleIdentity): Promise<string> {
    const linked = await this.prisma.oAuthAccount.findUnique({
      where: { provider_providerAccountId: { provider: 'GOOGLE', providerAccountId: identity.sub } },
      select: { userId: true },
    });
    if (linked) return linked.userId;

    if (await this.prisma.user.findUnique({ where: { email: identity.email }, select: { id: true } })) {
      throw new OAuthFlowError('oauth_email_in_use', 'email belongs to an existing account');
    }

    const initialCredits = BigInt(this.config.get('INITIAL_CREDITS', { infer: true }));
    for (let attempt = 0; attempt < 5; attempt++) {
      const username = usernameFor(identity, attempt);
      try {
        return await this.prisma.$transaction(async (tx) => {
          const user = await tx.user.create({ data: { username, email: identity.email, passwordHash: null, emailVerifiedAt: new Date() } });
          await tx.oAuthAccount.create({
            data: { userId: user.id, provider: 'GOOGLE', providerAccountId: identity.sub, email: identity.email },
          });
          await this.wallets.open(tx, user.id, initialCredits);
          return user.id;
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Same Google account finishing twice at once: use the winner.
        const raced = await this.prisma.oAuthAccount.findUnique({
          where: { provider_providerAccountId: { provider: 'GOOGLE', providerAccountId: identity.sub } },
          select: { userId: true },
        });
        if (raced) return raced.userId;
        if (await this.prisma.user.findUnique({ where: { email: identity.email }, select: { id: true } })) {
          throw new OAuthFlowError('oauth_email_in_use', 'email belongs to an existing account');
        }
        // Otherwise the username was taken: try another.
      }
    }
    throw new OAuthFlowError('oauth_failed', 'could not allocate a username');
  }

  private key(state: string) {
    return `oauth:google:${createHash('sha256').update(state).digest('hex')}`;
  }
}

/** "Ada Lovelace" / ada.l@x → "ada_lovelace", then "ada_lovelace_4821" on collisions. */
export function usernameFor(identity: Pick<GoogleIdentity, 'email' | 'name'>, attempt: number): string {
  const source = identity.name ?? identity.email.split('@')[0] ?? 'player';
  let base = source
    .normalize('NFKD')
    .replace(/[^\w\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 15);
  if (base.length < 3) base = `player${base}`.slice(0, 15);
  return attempt === 0 ? base : `${base}_${1000 + (randomBytes(2).readUInt16BE() % 9000)}`;
}
