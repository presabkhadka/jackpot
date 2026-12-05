import { Module } from '@nestjs/common';
import { WalletModule } from '../wallet/wallet.module.js';
import { MailModule } from '../mail/mail.module.js';
import { AttemptLimiter } from './attempt-limiter.js';
import { EmailTokenService } from './email-tokens.service.js';
import { AuthController } from './auth.controller.js';
import { MfaController } from './mfa.controller.js';
import { MfaService } from './mfa.service.js';
import { AuthService } from './auth.service.js';
import { GoogleOAuthService } from './google-oauth.service.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './session.service.js';

@Module({
  imports: [WalletModule, MailModule],
  controllers: [AuthController, MfaController],
  providers: [AuthService, GoogleOAuthService, SessionService, SessionGuard, AttemptLimiter, MfaService, EmailTokenService],
  exports: [SessionService, SessionGuard, GoogleOAuthService],
})
export class AuthModule {}
