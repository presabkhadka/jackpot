import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export const IS_PUBLIC = 'isPublic';
/** Opt a route out of the global session guard. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export interface AuthedRequest extends Request {
  userId?: string;
  sessionTokenHash?: string;
  /** This session has passed the admin second factor (TOTP). */
  sessionMfa?: boolean;
}

/** The authenticated user's id (set by SessionGuard). */
export const CurrentUserId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.userId) throw new Error('CurrentUserId used on a public route');
  return req.userId;
});
