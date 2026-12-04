import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ApiException } from '../../common/api-exception.js';
import type { AuthedRequest } from '../../common/auth.decorators.js';
import { PrismaService } from '../../database/prisma.service.js';

/**
 * Admin routes: the session guard has already authenticated the user; this
 * checks their role in the database on every request, so revoking an admin
 * takes effect immediately (roles are never cached in the session). Admin
 * accounts must have 2FA set up, and the session must have passed a code.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.userId) throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED', 'Please log in');
    const user = await this.prisma.user.findUnique({ where: { id: req.userId }, select: { role: true, totpEnabledAt: true } });
    if (user?.role !== 'ADMIN') throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Admins only');
    // A password alone is not enough for admin routes: the session must also have passed a 2FA code.
    if (!user.totpEnabledAt) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'MFA_SETUP_REQUIRED', 'Set up two-factor sign-in to use the admin panel');
    }
    if (!req.sessionMfa) throw new ApiException(HttpStatus.FORBIDDEN, 'MFA_REQUIRED', 'Enter your two-factor code to continue');
    return true;
  }
}
