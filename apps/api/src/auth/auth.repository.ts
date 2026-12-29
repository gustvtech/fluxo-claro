import type { Pool } from 'pg';

/** Token de injeção do repositório de autenticação (memória ou PostgreSQL). */
export const AUTH_REPOSITORY = 'AUTH_REPOSITORY';

export interface Company {
  id: string;
  name: string;
  createdAt: string;
}

export interface User {
  id: string;
  companyId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'owner';
  createdAt: string;
}

export interface RefreshToken {
  id: string;
  userId: string;
  /** Hash SHA-256 (hex) do token opaco; o token em si nunca é guardado. */
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface Category {
  id: string;
  companyId: string;
  name: string;
  kind: 'payable' | 'receivable';
  createdAt: string;
}

/**
 * Persistência de empresas, usuários e categorias. O cadastro cria os
 * três juntos (empresa + usuário dono + categorias padrão): no PostgreSQL
 * isso é uma transação, para nunca sobrar empresa sem dono.
 */
export interface AuthRepository {
  createCompanyWithOwner(
    company: Company,
    owner: User,
    categories: Category[],
  ): Promise<void>;
  findUserByEmail(email: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  findCompanyById(id: string): Promise<Company | null>;
  listCategories(companyId: string): Promise<Category[]>;
  createRefreshToken(token: RefreshToken): Promise<void>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshToken | null>;
  revokeRefreshToken(id: string, revokedAt: string): Promise<void>;
  /** Revoga todos os tokens ativos do usuário (reuso detectado). */
  revokeAllRefreshTokens(userId: string, revokedAt: string): Promise<void>;
}

export class InMemoryAuthRepository implements AuthRepository {
  private readonly companies = new Map<string, Company>();
  private readonly users = new Map<string, User>();
  private readonly categories: Category[] = [];
  private readonly refreshTokens: RefreshToken[] = [];

  createCompanyWithOwner(
    company: Company,
    owner: User,
    categories: Category[],
  ): Promise<void> {
    this.companies.set(company.id, structuredClone(company));
    this.users.set(owner.email, structuredClone(owner));
    this.categories.push(...structuredClone(categories));
    return Promise.resolve();
  }

  findUserByEmail(email: string): Promise<User | null> {
    const user = this.users.get(email);
    return Promise.resolve(user ? structuredClone(user) : null);
  }

  findUserById(id: string): Promise<User | null> {
    const user = [...this.users.values()].find((u) => u.id === id);
    return Promise.resolve(user ? structuredClone(user) : null);
  }

  findCompanyById(id: string): Promise<Company | null> {
    const company = this.companies.get(id);
    return Promise.resolve(company ? structuredClone(company) : null);
  }

  listCategories(companyId: string): Promise<Category[]> {
    return Promise.resolve(
      structuredClone(
        this.categories.filter((c) => c.companyId === companyId),
      ),
    );
  }

  createRefreshToken(token: RefreshToken): Promise<void> {
    this.refreshTokens.push(structuredClone(token));
    return Promise.resolve();
  }

  findRefreshTokenByHash(tokenHash: string): Promise<RefreshToken | null> {
    const token = this.refreshTokens.find((t) => t.tokenHash === tokenHash);
    return Promise.resolve(token ? structuredClone(token) : null);
  }

  revokeRefreshToken(id: string, revokedAt: string): Promise<void> {
    const token = this.refreshTokens.find((t) => t.id === id);
    if (token && !token.revokedAt) token.revokedAt = revokedAt;
    return Promise.resolve();
  }

  revokeAllRefreshTokens(userId: string, revokedAt: string): Promise<void> {
    for (const token of this.refreshTokens) {
      if (token.userId === userId && !token.revokedAt) {
        token.revokedAt = revokedAt;
      }
    }
    return Promise.resolve();
  }
}

interface UserRow {
  id: string;
  company_id: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'owner';
  created_at: Date;
}

export class PostgresAuthRepository implements AuthRepository {
  constructor(private readonly pool: Pool) {}

  async createCompanyWithOwner(
    company: Company,
    owner: User,
    categories: Category[],
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'INSERT INTO companies (id, name, created_at) VALUES ($1, $2, $3)',
        [company.id, company.name, company.createdAt],
      );
      await client.query(
        `INSERT INTO users
           (id, company_id, name, email, password_hash, role, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          owner.id,
          owner.companyId,
          owner.name,
          owner.email,
          owner.passwordHash,
          owner.role,
          owner.createdAt,
        ],
      );
      for (const category of categories) {
        await client.query(
          `INSERT INTO categories (id, company_id, name, kind, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            category.id,
            category.companyId,
            category.name,
            category.kind,
            category.createdAt,
          ],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const { rows } = await this.pool.query<UserRow>(
      `SELECT id, company_id, name, email, password_hash, role, created_at
         FROM users WHERE lower(email) = lower($1)`,
      [email],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      companyId: row.company_id,
      name: row.name,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async findUserById(id: string): Promise<User | null> {
    const { rows } = await this.pool.query<UserRow>(
      `SELECT id, company_id, name, email, password_hash, role, created_at
         FROM users WHERE id = $1`,
      [id],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      companyId: row.company_id,
      name: row.name,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async findCompanyById(id: string): Promise<Company | null> {
    const { rows } = await this.pool.query<{
      id: string;
      name: string;
      created_at: Date;
    }>('SELECT id, name, created_at FROM companies WHERE id = $1', [id]);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async listCategories(companyId: string): Promise<Category[]> {
    const { rows } = await this.pool.query<{
      id: string;
      company_id: string;
      name: string;
      kind: 'payable' | 'receivable';
      created_at: Date;
    }>(
      `SELECT id, company_id, name, kind, created_at
         FROM categories WHERE company_id = $1 ORDER BY kind, name`,
      [companyId],
    );
    return rows.map((row) => ({
      id: row.id,
      companyId: row.company_id,
      name: row.name,
      kind: row.kind,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async createRefreshToken(token: RefreshToken): Promise<void> {
    await this.pool.query(
      `INSERT INTO refresh_tokens
         (id, user_id, token_hash, expires_at, revoked_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        token.id,
        token.userId,
        token.tokenHash,
        token.expiresAt,
        token.revokedAt,
        token.createdAt,
      ],
    );
  }

  async findRefreshTokenByHash(
    tokenHash: string,
  ): Promise<RefreshToken | null> {
    const { rows } = await this.pool.query<{
      id: string;
      user_id: string;
      token_hash: string;
      expires_at: Date;
      revoked_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, user_id, token_hash, expires_at, revoked_at, created_at
         FROM refresh_tokens WHERE token_hash = $1`,
      [tokenHash],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      tokenHash: row.token_hash,
      expiresAt: new Date(row.expires_at).toISOString(),
      revokedAt: row.revoked_at
        ? new Date(row.revoked_at).toISOString()
        : null,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async revokeRefreshToken(id: string, revokedAt: string): Promise<void> {
    await this.pool.query(
      `UPDATE refresh_tokens SET revoked_at = $2
        WHERE id = $1 AND revoked_at IS NULL`,
      [id, revokedAt],
    );
  }

  async revokeAllRefreshTokens(
    userId: string,
    revokedAt: string,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE refresh_tokens SET revoked_at = $2
        WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId, revokedAt],
    );
  }
}
