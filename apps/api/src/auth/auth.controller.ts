import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import {
  AuthService,
  type AuthResult,
  type LoginInput,
  type RegisterInput,
} from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  /** Cria a empresa, o usuário dono e as categorias padrão. */
  @Post('register')
  register(@Body() body: RegisterInput): Promise<AuthResult> {
    return this.auth.register(body);
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() body: LoginInput): Promise<AuthResult> {
    return this.auth.login(body);
  }
}
