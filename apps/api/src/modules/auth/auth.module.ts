import { Module } from '@nestjs/common';
import { WalletModule } from '../wallet/wallet.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { GoogleOAuthService } from './google-oauth.service.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './session.service.js';

@Module({
  imports: [WalletModule],
  controllers: [AuthController],
  providers: [AuthService, GoogleOAuthService, SessionService, SessionGuard],
  exports: [SessionService, SessionGuard, GoogleOAuthService],
})
export class AuthModule {}
