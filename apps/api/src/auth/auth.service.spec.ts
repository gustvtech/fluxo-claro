import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InMemoryAuthRepository } from './auth.repository';
import { AuthService, verifyAccessToken } from './auth.service';
import { hashPassword, verifyPassword } from './password';

const SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';

function makeService() {
  const repository = new InMemoryAuthRepository();
  return { repository, service: new AuthService(repository) };
}

const validRegister = {
  companyName: 'Padaria Exemplo',
  name: 'Maria Exemplo',
  email: 'Maria@Exemplo.com',
  password: 'senha-forte-123',
};

describe('AuthService', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = SECRET;
  });

  afterEach(() => {
    delete process.env.JWT_SECRET;
  });

  it('cadastra empresa + dono + categorias padrão e devolve token válido', async () => {
    const { repository, service } = makeService();
    const result = await service.register(validRegister);

    expect(result.tokenType).toBe('Bearer');
    expect(result.expiresIn).toBe(900);
    expect(result.user.email).toBe('maria@exemplo.com');
    expect(result.company.name).toBe('Padaria Exemplo');
    expect(result).not.toHaveProperty('passwordHash');

    const payload = verifyAccessToken(result.accessToken, SECRET);
    expect(payload?.sub).toBe(result.user.id);
    expect(payload?.companyId).toBe(result.company.id);

    const categories = await repository.listCategories(result.company.id);
    expect(categories.map((c) => c.name)).toContain('Vendas');
    expect(categories).toHaveLength(5);

    const stored = await repository.findUserByEmail('maria@exemplo.com');
    expect(stored?.passwordHash).toMatch(/^scrypt\$/);
    expect(stored?.passwordHash).not.toContain('senha-forte-123');
  });

  it('login com a senha certa devolve novo token', async () => {
    const { service } = makeService();
    await service.register(validRegister);
    const result = await service.login({
      email: 'maria@exemplo.com',
      password: 'senha-forte-123',
    });
    expect(verifyAccessToken(result.accessToken, SECRET)?.role).toBe('owner');
  });

  it('senha errada e e-mail inexistente dão a mesma resposta', async () => {
    const { service } = makeService();
    await service.register(validRegister);
    await expect(
      service.login({ email: 'maria@exemplo.com', password: 'outra-senha' }),
    ).rejects.toThrow('E-mail ou senha inválidos.');
    await expect(
      service.login({ email: 'ninguem@exemplo.com', password: 'x' }),
    ).rejects.toThrow('E-mail ou senha inválidos.');
  });

  it('recusa e-mail duplicado, senha curta e e-mail inválido', async () => {
    const { service } = makeService();
    await service.register(validRegister);
    await expect(service.register(validRegister)).rejects.toThrow(
      'Já existe uma conta com este e-mail.',
    );
    await expect(
      service.register({ ...validRegister, email: 'a@b.com', password: 'curta' }),
    ).rejects.toThrow('pelo menos 8 caracteres');
    await expect(
      service.register({ ...validRegister, email: 'sem-arroba' }),
    ).rejects.toThrow('e-mail válido');
  });

  it('sem JWT_SECRET a autenticação responde indisponível', async () => {
    delete process.env.JWT_SECRET;
    const { service } = makeService();
    await expect(service.register(validRegister)).rejects.toThrow(
      'JWT_SECRET',
    );
  });

  it('token adulterado ou expirado não verifica', async () => {
    const { service } = makeService();
    const { accessToken } = await service.register(validRegister);
    const [header, body] = accessToken.split('.');
    expect(verifyAccessToken(`${header}.${body}.assinatura-falsa`, SECRET)).toBeNull();
    const future = Math.floor(Date.now() / 1000) + 901;
    expect(verifyAccessToken(accessToken, SECRET, future)).toBeNull();
  });
});

describe('password', () => {
  it('hash verifica só com a senha certa', async () => {
    const stored = await hashPassword('minha-senha');
    expect(await verifyPassword('minha-senha', stored)).toBe(true);
    expect(await verifyPassword('outra', stored)).toBe(false);
    expect(await verifyPassword('minha-senha', 'formato-invalido')).toBe(false);
  });
});
