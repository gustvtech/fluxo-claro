import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { signAccessToken } from './auth.service';
import { JwtAuthGuard, type AuthenticatedUser } from './jwt-auth.guard';

const SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';

function contextWith(authorization?: string) {
  const request: {
    headers: { authorization?: string };
    user?: AuthenticatedUser;
  } = { headers: authorization ? { authorization } : {} };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('JwtAuthGuard', () => {
  const originalSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  it('aceita access token válido e anexa usuário e empresa do token', () => {
    const token = signAccessToken(
      { sub: 'usuario-1', companyId: 'empresa-1', role: 'owner' },
      SECRET,
    );
    const { context, request } = contextWith(`Bearer ${token}`);
    expect(new JwtAuthGuard().canActivate(context)).toBe(true);
    expect(request.user).toEqual({
      id: 'usuario-1',
      companyId: 'empresa-1',
      role: 'owner',
    });
  });

  it('rejeita requisição sem token ou sem o esquema Bearer', () => {
    const guard = new JwtAuthGuard();
    expect(() => guard.canActivate(contextWith().context)).toThrow(
      /Faça login/,
    );
    expect(() =>
      guard.canActivate(contextWith('Basic abc').context),
    ).toThrow(/Faça login/);
  });

  it('rejeita token adulterado, expirado ou de outro segredo', () => {
    const guard = new JwtAuthGuard();
    const token = signAccessToken(
      { sub: 'usuario-1', companyId: 'empresa-1', role: 'owner' },
      SECRET,
    );
    const [header, body] = token.split('.');
    expect(() =>
      guard.canActivate(contextWith(`Bearer ${header}.${body}.falsa`).context),
    ).toThrow(/inválida ou expirada/);

    const expired = signAccessToken(
      { sub: 'usuario-1', companyId: 'empresa-1', role: 'owner' },
      SECRET,
      Math.floor(Date.now() / 1000) - 60 * 60,
    );
    expect(() =>
      guard.canActivate(contextWith(`Bearer ${expired}`).context),
    ).toThrow(/inválida ou expirada/);

    const otherSecret = signAccessToken(
      { sub: 'usuario-1', companyId: 'empresa-1', role: 'owner' },
      'outro-segredo-com-mais-de-32-caracteres!!',
    );
    expect(() =>
      guard.canActivate(contextWith(`Bearer ${otherSecret}`).context),
    ).toThrow(/inválida ou expirada/);
  });

  it('sem JWT_SECRET responde indisponível em vez de aceitar qualquer token', () => {
    delete process.env.JWT_SECRET;
    expect(() =>
      new JwtAuthGuard().canActivate(contextWith('Bearer qualquer').context),
    ).toThrow(/JWT_SECRET/);
  });
});
