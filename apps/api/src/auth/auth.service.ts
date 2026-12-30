import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import {
  AUTH_REPOSITORY,
  type AuthRepository,
  type Category,
  type Company,
  type User,
} from './auth.repository';
import { hashPassword, verifyPassword } from './password';

export interface RegisterInput {
  companyName?: string;
  name?: string;
  email?: string;
  password?: string;
}

export interface LoginInput {
  email?: string;
  password?: string;
}

export interface RefreshInput {
  refreshToken?: string;
}

export interface AuthResult {
  accessToken: string;
  /** Token opaco de longa duração; rotaciona a cada uso em /auth/refresh. */
  refreshToken: string;
  refreshExpiresIn: number;
  tokenType: 'Bearer';
  expiresIn: number;
  user: { id: string; name: string; email: string; role: 'owner' };
  company: { id: string; name: string };
}

export interface AccessTokenPayload {
  sub: string;
  companyId: string;
  role: 'owner';
  iat: number;
  exp: number;
}

/** Validade do access token: 15 minutos. */
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

/** Validade do refresh token: 30 dias, com rotação a cada uso. */
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

/** Só o hash do refresh token é persistido; vazamento do banco não vaza sessão. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const DEFAULT_CATEGORIES: Array<Pick<Category, 'name' | 'kind'>> = [
  { name: 'Vendas', kind: 'receivable' },
  { name: 'Serviços', kind: 'receivable' },
  { name: 'Fornecedores', kind: 'payable' },
  { name: 'Aluguel', kind: 'payable' },
  { name: 'Impostos', kind: 'payable' },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/**
 * JWT HS256 assinado com HMAC-SHA256 da biblioteca padrão. O segredo vem
 * de `JWT_SECRET` (mínimo 32 caracteres); sem ele a autenticação responde
 * 503 em vez de assinar com segredo fraco ou embutido no código.
 */
export function signAccessToken(
  payload: Omit<AccessTokenPayload, 'iat' | 'exp'>,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(
    JSON.stringify({
      ...payload,
      iat: nowSeconds,
      exp: nowSeconds + ACCESS_TOKEN_TTL_SECONDS,
    }),
  );
  const signature = createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifyAccessToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): AccessTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  try {
    const parsedHeader = JSON.parse(
      Buffer.from(header, 'base64url').toString('utf8'),
    ) as { alg?: unknown };
    if (parsedHeader.alg !== 'HS256') return null;
  } catch {
    return null;
  }
  const expected = createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest();
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as AccessTokenPayload;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
      return null;
    }
    if (
      typeof payload.sub !== 'string' ||
      payload.sub === '' ||
      typeof payload.companyId !== 'string' ||
      payload.companyId === '' ||
      payload.role !== 'owner'
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_REPOSITORY) private readonly repository: AuthRepository,
  ) {}

  private secret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
      throw new ServiceUnavailableException(
        'Autenticação indisponível: defina JWT_SECRET com pelo menos 32 caracteres.',
      );
    }
    return secret;
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    const secret = this.secret();
    const companyName = input.companyName?.trim();
    const name = input.name?.trim();
    const email = input.email?.trim().toLowerCase();
    const password = input.password ?? '';
    if (!companyName) {
      throw new BadRequestException('Informe o nome da empresa.');
    }
    if (!name) throw new BadRequestException('Informe o seu nome.');
    if (!email || !EMAIL_PATTERN.test(email)) {
      throw new BadRequestException('Informe um e-mail válido.');
    }
    if (password.length < 8) {
      throw new BadRequestException(
        'A senha precisa ter pelo menos 8 caracteres.',
      );
    }
    if (await this.repository.findUserByEmail(email)) {
      throw new ConflictException('Já existe uma conta com este e-mail.');
    }

    const now = new Date().toISOString();
    const company: Company = {
      id: randomUUID(),
      name: companyName,
      createdAt: now,
    };
    const owner: User = {
      id: randomUUID(),
      companyId: company.id,
      name,
      email,
      passwordHash: await hashPassword(password),
      role: 'owner',
      createdAt: now,
    };
    const categories: Category[] = DEFAULT_CATEGORIES.map((category) => ({
      id: randomUUID(),
      companyId: company.id,
      ...category,
      createdAt: now,
    }));
    await this.repository.createCompanyWithOwner(company, owner, categories);
    return this.toResult(owner, company, secret);
  }

  async login(input: LoginInput): Promise<AuthResult> {
    const secret = this.secret();
    const email = input.email?.trim().toLowerCase() ?? '';
    const user = email
      ? await this.repository.findUserByEmail(email)
      : null;
    // Mesma resposta para e-mail inexistente e senha errada: não revela
    // se o e-mail está cadastrado.
    if (!user || !(await verifyPassword(input.password ?? '', user.passwordHash))) {
      throw new UnauthorizedException('E-mail ou senha inválidos.');
    }
    const company = await this.repository.findCompanyById(user.companyId);
    if (!company) {
      throw new UnauthorizedException('E-mail ou senha inválidos.');
    }
    return this.toResult(user, company, secret);
  }

  /**
   * Troca o refresh token por um novo par de tokens (rotação): o token
   * apresentado é revogado e um novo é emitido. Se um token já revogado
   * for apresentado de novo, é sinal de reuso/roubo: revoga todas as
   * sessões do usuário e exige novo login.
   */
  async refresh(input: RefreshInput): Promise<AuthResult> {
    const secret = this.secret();
    const presented = input.refreshToken?.trim() ?? '';
    const stored = presented
      ? await this.repository.findRefreshTokenByHash(
          hashRefreshToken(presented),
        )
      : null;
    if (!stored) {
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    }
    const now = new Date();
    if (stored.revokedAt) {
      await this.repository.revokeAllRefreshTokens(
        stored.userId,
        now.toISOString(),
      );
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    }
    if (new Date(stored.expiresAt).getTime() <= now.getTime()) {
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    }
    const user = await this.repository.findUserById(stored.userId);
    const company = user
      ? await this.repository.findCompanyById(user.companyId)
      : null;
    if (!user || !company) {
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    }
    await this.repository.revokeRefreshToken(stored.id, now.toISOString());
    return this.toResult(user, company, secret);
  }

  /** Revoga o refresh token apresentado. Idempotente e sem revelar se ele existia. */
  async logout(input: RefreshInput): Promise<void> {
    const presented = input.refreshToken?.trim() ?? '';
    if (!presented) return;
    const stored = await this.repository.findRefreshTokenByHash(
      hashRefreshToken(presented),
    );
    if (stored && !stored.revokedAt) {
      await this.repository.revokeRefreshToken(
        stored.id,
        new Date().toISOString(),
      );
    }
  }

  private async toResult(
    user: User,
    company: Company,
    secret: string,
  ): Promise<AuthResult> {
    const refreshToken = randomBytes(32).toString('base64url');
    const now = new Date();
    await this.repository.createRefreshToken({
      id: randomUUID(),
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(
        now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000,
      ).toISOString(),
      revokedAt: null,
      createdAt: now.toISOString(),
    });
    return {
      accessToken: signAccessToken(
        { sub: user.id, companyId: company.id, role: user.role },
        secret,
      ),
      refreshToken,
      refreshExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      company: { id: company.id, name: company.name },
    };
  }
}
