import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { mfaCodeSchema, type MfaCodeRequest, type MfaSetupDto, type MfaStatusDto } from '@jackpot/shared';
import type { AuthedRequest } from '../../common/auth.decorators.js';
import { MfaService } from './mfa.service.js';

const MFA_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

/** Admin two-factor sign-in. All routes need a (password or Google) session. */
@ApiTags('auth')
@ApiCookieAuth('jackpot_session')
@Controller('auth/mfa')
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Get()
  status(@Req() req: AuthedRequest): Promise<MfaStatusDto> {
    return this.mfa.status(req.userId!, req.sessionMfa === true);
  }

  @Throttle(MFA_THROTTLE)
  @Post('setup')
  setup(@Req() req: AuthedRequest): Promise<MfaSetupDto> {
    return this.mfa.setup(req.userId!);
  }

  @Throttle(MFA_THROTTLE)
  @Post('enable')
  @HttpCode(204)
  @ApiBody({ schema: z.toJSONSchema(mfaCodeSchema, { io: 'input' }) as object })
  enable(@Req() req: AuthedRequest, @Body({ schema: mfaCodeSchema }) body: MfaCodeRequest): Promise<void> {
    return this.mfa.enable(req.userId!, req.sessionTokenHash!, body.code);
  }

  @Throttle(MFA_THROTTLE)
  @Post('verify')
  @HttpCode(204)
  @ApiBody({ schema: z.toJSONSchema(mfaCodeSchema, { io: 'input' }) as object })
  verify(@Req() req: AuthedRequest, @Body({ schema: mfaCodeSchema }) body: MfaCodeRequest): Promise<void> {
    return this.mfa.verify(req.userId!, req.sessionTokenHash!, body.code);
  }
}
