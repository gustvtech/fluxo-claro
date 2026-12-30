import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { verifyAccessToken } from './auth.service';

/** Usuário autenticado, extraído do access token pelo guard. */
export interface AuthenticatedUser {
  id: string;
  companyId: string;
  role: 'owner';
}

interface RequestWithUser {
  headers: { authorization?: string };
  user?: AuthenticatedUser;
}

/**
 * Protege rotas que exigem login: valida o access token JWT (HS256) do
 * cabeçalho `Authorization: Bearer <token>` e anexa o usuário à requisição.
 * A empresa (`companyId`) vem sempre do token, nunca do corpo — é ela que
 * isola os dados de cada empresa nas consultas.
 *
 * Sem `JWT_SECRET` válido responde 503 (mesma regra dos endpoints de
 * autenticação), em vez de aceitar qualquer token.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
      throw new ServiceUnavailableException(
        'Autenticação indisponível: defina JWT_SECRET com pelo menos 32 caracteres.',
      );
    }
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const authorization = request.headers.authorization ?? '';
    const [scheme, token] = authorization.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Faça login para continuar.');
    }
    const payload = verifyAccessToken(token, secret);
    if (!payload) {
      throw new UnauthorizedException('Sessão inválida ou expirada.');
    }
    request.user = {
      id: payload.sub,
      companyId: payload.companyId,
      role: payload.role,
    };
    return true;
  }
}

/** Injeta o usuário autenticado pelo `JwtAuthGuard` no handler. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (!request.user) {
      throw new UnauthorizedException('Faça login para continuar.');
    }
    return request.user;
  },
);
