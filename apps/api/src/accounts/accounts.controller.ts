import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  AccountsService,
  type AccountEntryView,
  type AccountsSummary,
  type CashFlowProjection,
  type CreateEntryInput,
  type EntryKind,
  type EntryStatus,
  type SettleInput,
  type UpdateEntryInput,
} from './accounts.service';
import {
  CurrentUser,
  JwtAuthGuard,
  type AuthenticatedUser,
} from '../auth/jwt-auth.guard';

/**
 * Todas as rotas de contas exigem login. A empresa é a do token
 * (`user.companyId`), nunca um campo do corpo/query: é isso que isola
 * os dados de cada empresa.
 */
@Controller('accounts')
@UseGuards(JwtAuthGuard)
export class AccountsController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
  ) {}

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: CreateEntryInput,
  ): Promise<AccountEntryView> {
    return this.accounts.create(user.companyId, body);
  }

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('kind') kind?: EntryKind,
    @Query('status') status?: EntryStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<AccountEntryView[]> {
    return this.accounts.list(user.companyId, { kind, status, from, to });
  }

  @Get('summary')
  summary(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AccountsSummary> {
    return this.accounts.summary(user.companyId);
  }

  @Get('cash-flow')
  cashFlow(
    @CurrentUser() user: AuthenticatedUser,
    @Query('days') days?: string,
  ): Promise<CashFlowProjection> {
    if (days === undefined) return this.accounts.cashFlow(user.companyId);
    return this.accounts.cashFlow(
      user.companyId,
      days.split(',').map((part) => Number(part.trim())),
    );
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<AccountEntryView> {
    return this.accounts.get(user.companyId, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: UpdateEntryInput,
  ): Promise<AccountEntryView> {
    return this.accounts.update(user.companyId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    return this.accounts.remove(user.companyId, id);
  }

  @Post(':id/settlements')
  settle(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: SettleInput,
  ): Promise<AccountEntryView> {
    // recordedBy vem do token: o corpo não pode registrar baixa "por"
    // outra pessoa.
    return this.accounts.settle(user.companyId, id, {
      ...body,
      recordedBy: user.id,
    });
  }
}
