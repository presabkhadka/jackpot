import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Rate-limit per authenticated user when known, otherwise per client IP. */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, any>): Promise<string> {
    return typeof req.userId === 'string' ? `user:${req.userId}` : `ip:${req.ip}`;
  }
}
