import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ApiException } from '../../common/api-exception.js';
import type { AuthedRequest } from '../../common/auth.decorators.js';
import { PrismaService } from '../../database/prisma.service.js';

/**
 * Admin routes: the session guard has already authenticated the user; this
 * checks their role in the database on every request, so revoking an admin
 * takes effect immediately (roles are never cached in the session).
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.userId) throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHENTICATED', 'Please log in');
    const user = await this.prisma.user.findUnique({ where: { id: req.userId }, select: { role: true } });
    if (user?.role !== 'ADMIN') throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Admins only');
    return true;
  }
}
