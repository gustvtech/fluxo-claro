import { Module } from '@nestjs/common';
import { Pool } from 'pg';
import { HealthController } from './health/health.controller';
import { HealthService } from './health/health.service';
import { AccountsController } from './accounts/accounts.controller';
import { AccountsService } from './accounts/accounts.service';
import {
  ACCOUNTS_REPOSITORY,
  InMemoryAccountsRepository,
  type AccountsRepository,
} from './accounts/accounts.repository';
import { PostgresAccountsRepository } from './accounts/postgres-accounts.repository';
import { runMigrations } from './database/migrations';

/**
 * Com `DATABASE_URL` (Docker Compose/produção), persiste no PostgreSQL e
 * aplica as migrations pendentes na subida. Sem ela, usa memória — o que
 * mantém dev local e testes rodando sem banco, com o mesmo contrato HTTP.
 */
async function createAccountsRepository(): Promise<AccountsRepository> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return new InMemoryAccountsRepository();
  const pool = new Pool({ connectionString });
  await runMigrations(pool);
  return new PostgresAccountsRepository(pool);
}

@Module({
  controllers: [HealthController, AccountsController],
  providers: [
    HealthService,
    AccountsService,
    { provide: ACCOUNTS_REPOSITORY, useFactory: createAccountsRepository },
  ],
})
export class AppModule {}
