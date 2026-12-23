import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { HealthService } from './health/health.service';
import { AccountsController } from './accounts/accounts.controller';
import { AccountsService } from './accounts/accounts.service';

@Module({
  controllers: [HealthController, AccountsController],
  providers: [HealthService, AccountsService],
})
export class AppModule {}
