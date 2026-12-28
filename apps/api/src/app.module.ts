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
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import {
  AUTH_REPOSITORY,
  InMemoryAuthRepository,
  PostgresAuthRepository,
  type AuthRepository,
} from './auth/auth.repository';
import { runMigrations } from './database/migrations';

/**
 * Com `DATABASE_URL` (Docker Compose/produção), persiste no PostgreSQL e
 * aplica as migrations pendentes na subida. Sem ela, usa memória — o que
 * mantém dev local e testes rodando sem banco, com o mesmo contrato HTTP.
 * O pool é único e compartilhado entre os repositórios.
 */
let poolPromise: Promise<Pool> | null = null;

function getPool(connectionString: string): Promise<Pool> {
  poolPromise ??= (async () => {
    const pool = new Pool({ connectionString });
    await runMigrations(pool);
    return pool;
  })();
  return poolPromise;
}

async function createAccountsRepository(): Promise<AccountsRepository> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return new InMemoryAccountsRepository();
  return new PostgresAccountsRepository(await getPool(connectionString));
}

async function createAuthRepository(): Promise<AuthRepository> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return new InMemoryAuthRepository();
  return new PostgresAuthRepository(await getPool(connectionString));
}

@Module({
  controllers: [HealthController, AccountsController, AuthController],
  providers: [
    HealthService,
    AccountsService,
    AuthService,
    { provide: ACCOUNTS_REPOSITORY, useFactory: createAccountsRepository },
    { provide: AUTH_REPOSITORY, useFactory: createAuthRepository },
  ],
})
export class AppModule {}
