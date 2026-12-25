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

@Controller('accounts')
export class AccountsController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
  ) {}

  @Post()
  create(@Body() body: CreateEntryInput): Promise<AccountEntryView> {
    return this.accounts.create(body);
  }

  @Get()
  list(
    @Query('kind') kind?: EntryKind,
    @Query('status') status?: EntryStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<AccountEntryView[]> {
    return this.accounts.list({ kind, status, from, to });
  }

  @Get('summary')
  summary(): Promise<AccountsSummary> {
    return this.accounts.summary();
  }

  @Get('cash-flow')
  cashFlow(@Query('days') days?: string): Promise<CashFlowProjection> {
    if (days === undefined) return this.accounts.cashFlow();
    return this.accounts.cashFlow(
      days.split(',').map((part) => Number(part.trim())),
    );
  }

  @Get(':id')
  get(@Param('id') id: string): Promise<AccountEntryView> {
    return this.accounts.get(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: UpdateEntryInput,
  ): Promise<AccountEntryView> {
    return this.accounts.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string): Promise<void> {
    return this.accounts.remove(id);
  }

  @Post(':id/settlements')
  settle(
    @Param('id') id: string,
    @Body() body: SettleInput,
  ): Promise<AccountEntryView> {
    return this.accounts.settle(id, body);
  }
}
