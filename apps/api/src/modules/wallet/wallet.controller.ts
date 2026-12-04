import { Controller, Get, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { paginationQuerySchema, type Paginated, type PaginationQuery, type WalletDto, type WalletTransactionDto } from '@jackpot/shared';
import { CurrentUserId } from '../../common/auth.decorators.js';
import { WalletService } from './wallet.service.js';

@ApiTags('wallet')
@ApiCookieAuth('jackpot_session')
@Controller('wallet')
export class WalletController {
  constructor(private readonly wallets: WalletService) {}

  @Get()
  get(@CurrentUserId() userId: string): Promise<WalletDto> {
    return this.wallets.getForUser(userId);
  }

  @Get('transactions')
  transactions(
    @CurrentUserId() userId: string,
    @Query({ schema: paginationQuerySchema }) page: PaginationQuery,
  ): Promise<Paginated<WalletTransactionDto>> {
    return this.wallets.listTransactions(userId, page);
  }
}
