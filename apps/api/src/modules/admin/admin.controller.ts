import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  adminGrantCreditsSchema,
  adminPageQuerySchema,
  adminTransactionsQuerySchema,
  adminPlayersQuerySchema,
  creditPackInputSchema,
  creditPackPatchSchema,
  gameConfigDraftSchema,
  publishGameSchema,
  uuidParamSchema,
  type AdminCreditPackDto,
  type AdminGrantCreditsRequest,
  type AdminGrantResultDto,
  type AdminGameDto,
  type AdminOverviewDto,
  type AdminPlayerDto,
  type AdminPageQuery,
  type AdminTransactionsPage,
  type AdminTransactionsQuery,
  type AdminPlayersQuery,
  type AuditEntryDto,
  type CreditPackInput,
  type CreditPackPatch,
  type GameAnalysisResult,
  type Page,
  type PublishResultDto,
} from '@jackpot/shared';
import { CurrentUserId } from '../../common/auth.decorators.js';
import { AdminGuard } from './admin.guard.js';
import { AdminService } from './admin.service.js';

const slugParam = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const versionParam = z.coerce.number().int().positive();

@ApiTags('admin')
@ApiCookieAuth('jackpot_session')
@UseGuards(AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview(): Promise<AdminOverviewDto> {
    return this.admin.overview();
  }

  // ---- credit packs ----

  @Get('credit-packs')
  packs(): Promise<AdminCreditPackDto[]> {
    return this.admin.listPacks();
  }

  @Post('credit-packs')
  createPack(
    @CurrentUserId() adminId: string,
    @Body({ schema: creditPackInputSchema }) body: CreditPackInput,
  ): Promise<AdminCreditPackDto> {
    return this.admin.createPack(adminId, body);
  }

  @Patch('credit-packs/:slug')
  updatePack(
    @CurrentUserId() adminId: string,
    @Param('slug', { schema: slugParam }) slug: string,
    @Body({ schema: creditPackPatchSchema }) body: CreditPackPatch,
  ): Promise<AdminCreditPackDto> {
    return this.admin.updatePack(adminId, slug, body);
  }

  // ---- games ----

  @Get('games')
  games(): Promise<AdminGameDto[]> {
    return this.admin.listGames();
  }

  @Get('games/:slug')
  game(
    @Param('slug', { schema: slugParam }) slug: string,
  ): Promise<AdminGameDto> {
    return this.admin.getGame(slug);
  }

  /** Dry run: validation + exact RTP / hit frequency. Writes nothing. */
  @Post('games/:slug/analyze')
  analyze(
    @Body({ schema: gameConfigDraftSchema }) body: { config?: unknown },
  ): GameAnalysisResult {
    return this.admin.analyze(body.config);
  }

  @Post('games/:slug/publish')
  publish(
    @CurrentUserId() adminId: string,
    @Param('slug', { schema: slugParam }) slug: string,
    @Body({ schema: publishGameSchema })
    body: { config?: unknown; note?: string },
  ): Promise<PublishResultDto> {
    return this.admin.publish(adminId, slug, body.config, body.note);
  }

  @Post('games/:slug/versions/:version/activate')
  rollback(
    @CurrentUserId() adminId: string,
    @Param('slug', { schema: slugParam }) slug: string,
    @Param('version', { schema: versionParam }) version: number,
  ): Promise<PublishResultDto> {
    return this.admin.rollback(adminId, slug, version);
  }

  // ---- players & audit ----

  @Get('players')
  players(
    @Query({ schema: adminPlayersQuerySchema }) query: AdminPlayersQuery,
  ): Promise<Page<AdminPlayerDto>> {
    return this.admin.listPlayers(query);
  }

  @Post('players/:userId/credits')
  grantCredits(
    @CurrentUserId() adminId: string,
    @Param('userId', { schema: uuidParamSchema }) userId: string,
    @Body({ schema: adminGrantCreditsSchema }) body: AdminGrantCreditsRequest,
  ): Promise<AdminGrantResultDto> {
    return this.admin.grantCredits(adminId, userId, body);
  }

  @Post('players/:userId/unsuspend')
  @HttpCode(204)
  unsuspend(
    @CurrentUserId() adminId: string,
    @Param('userId', { schema: uuidParamSchema }) userId: string,
  ): Promise<void> {
    return this.admin.unsuspendPlayer(adminId, userId);
  }

  @Get('transactions')
  transactions(
    @Query({ schema: adminTransactionsQuerySchema })
    query: AdminTransactionsQuery,
  ): Promise<AdminTransactionsPage> {
    return this.admin.listTransactions(query);
  }

  @Get('audit-log')
  auditLog(
    @Query({ schema: adminPageQuerySchema }) query: AdminPageQuery,
  ): Promise<Page<AuditEntryDto>> {
    return this.admin.auditLog(query);
  }
}
