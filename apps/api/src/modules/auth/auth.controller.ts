import { Body, Controller, Get, HttpCode, Logger, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Response } from 'express';
import { z } from 'zod';
import {
  emailOnlySchema,
  emailTokenSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  type AuthProvidersDto,
  type AuthResponse,
  type EmailOnlyRequest,
  type EmailTokenRequest,
  type LoginRequest,
  type RegisterRequest,
  type RegisterResponse,
  type ResetPasswordRequest,
} from '@jackpot/shared';
import { Public, type AuthedRequest } from '../../common/auth.decorators.js';
import { AuthService } from './auth.service.js';
import { GoogleOAuthService, OAuthFlowError } from './google-oauth.service.js';
import { SESSION_COOKIE, SessionService } from './session.service.js';
import type { Env } from '../../config/env.js';

// Resolved per request so the validated .env value is used.
const AUTH_THROTTLE = { default: { limit: () => Number(process.env.AUTH_RATE_LIMIT_PER_MINUTE ?? 10), ttl: 60_000 } };
const OAUTH_STATE_COOKIE = 'jackpot_oauth_state';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleOAuthService,
    private readonly sessions: SessionService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      path: '/',
    };
  }

  private async startSession(res: Response, userId: string) {
    const token = await this.sessions.create(userId);
    res.cookie(SESSION_COOKIE, token, { ...this.cookieOptions(), maxAge: this.sessions.ttlSeconds * 1000 });
  }

  /** Creates the account and emails a verification link. Doesn't sign in (see verify-email). */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('register')
  @ApiBody({ schema: z.toJSONSchema(registerSchema, { io: 'input' }) as object })
  register(@Body({ schema: registerSchema }) body: RegisterRequest): Promise<RegisterResponse> {
    return this.auth.register(body);
  }

  /** Opens the link from the sign-up email: confirms the address and signs in. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('verify-email')
  @HttpCode(200)
  @ApiBody({ schema: z.toJSONSchema(emailTokenSchema, { io: 'input' }) as object })
  async verifyEmail(
    @Body({ schema: emailTokenSchema }) body: EmailTokenRequest,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { userId, ...result } = await this.auth.verifyEmail(body.token);
    if (req.sessionTokenHash) await this.sessions.destroy(req.sessionTokenHash);
    await this.startSession(res, userId);
    return result;
  }

  /** Sends a new verification link. Always 204, whether or not the email is registered. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('resend-verification')
  @HttpCode(204)
  @ApiBody({ schema: z.toJSONSchema(emailOnlySchema, { io: 'input' }) as object })
  resendVerification(@Body({ schema: emailOnlySchema }) body: EmailOnlyRequest): Promise<void> {
    return this.auth.resendVerification(body.email);
  }

  /** Emails a password reset link. Always 204, whether or not the email is registered. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('forgot-password')
  @HttpCode(204)
  @ApiBody({ schema: z.toJSONSchema(emailOnlySchema, { io: 'input' }) as object })
  forgotPassword(@Body({ schema: emailOnlySchema }) body: EmailOnlyRequest): Promise<void> {
    return this.auth.forgotPassword(body.email);
  }

  /** Sets a new password from the emailed link, signs out every other session, and signs in here. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('reset-password')
  @HttpCode(200)
  @ApiBody({ schema: z.toJSONSchema(resetPasswordSchema, { io: 'input' }) as object })
  async resetPassword(
    @Body({ schema: resetPasswordSchema }) body: ResetPasswordRequest,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { userId, ...result } = await this.auth.resetPassword(body.token, body.password);
    if (req.sessionTokenHash) await this.sessions.destroy(req.sessionTokenHash);
    await this.startSession(res, userId);
    return result;
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login')
  @HttpCode(200)
  @ApiBody({ schema: z.toJSONSchema(loginSchema, { io: 'input' }) as object })
  async login(
    @Body({ schema: loginSchema }) body: LoginRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const { userId, ...result } = await this.auth.login(body);
    await this.startSession(res, userId);
    return result;
  }

  /** Which sign-in methods are available (the web app hides buttons for the rest). */
  @Public()
  @Get('providers')
  providers(): AuthProvidersDto {
    return { password: true, google: this.google.enabled };
  }

  /** Starts Google sign-in: redirects the browser to Google's consent screen. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Get('google')
  async googleStart(@Query('returnTo') returnTo: string | undefined, @Res() res: Response) {
    const web = this.config.get('WEB_ORIGIN', { infer: true });
    if (!this.google.enabled) return res.redirect(303, `${web}/login?error=oauth_failed`);
    const { url, state } = await this.google.start(returnTo ?? '/');
    res.cookie(OAUTH_STATE_COOKIE, state, { ...this.cookieOptions(), path: '/api/v1/auth/google', maxAge: 10 * 60 * 1000 });
    return res.redirect(303, url);
  }

  /** Google redirects back here. Signs the player in, then returns to the game (or /login with an error). */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Req() req: AuthedRequest,
    @Res() res: Response,
  ) {
    const web = this.config.get('WEB_ORIGIN', { infer: true });
    const cookieState: unknown = req.cookies?.[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, { ...this.cookieOptions(), path: '/api/v1/auth/google' });
    try {
      const { userId, returnTo } = await this.google.finish({
        code,
        state,
        cookieState: typeof cookieState === 'string' ? cookieState : undefined,
      });
      if (req.sessionTokenHash) await this.sessions.destroy(req.sessionTokenHash);
      await this.startSession(res, userId);
      return res.redirect(303, `${web}${returnTo}`);
    } catch (error) {
      const code = error instanceof OAuthFlowError ? error.code : 'oauth_failed';
      if (!(error instanceof OAuthFlowError)) this.logger.error(error);
      return res.redirect(303, `${web}/login?error=${code}`);
    }
  }

  /** Public so a stale cookie can always be cleared. */
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response): Promise<void> {
    if (req.sessionTokenHash) await this.sessions.destroy(req.sessionTokenHash);
    res.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }
}
