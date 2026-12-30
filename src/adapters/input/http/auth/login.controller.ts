import type {
  LoginInput,
  LoginUseCase,
} from '@/application/use-cases/auth/login.use-case';
import { HttpStatus } from '@/libs/http';
import { status } from 'elysia';
import { TokenPresenter } from './presenters/token.presenter';
import type { CookieJar, SessionCookie } from './session-cookie';

export class LoginAuthController {
  constructor(
    private readonly loginUseCase: LoginUseCase,
    private readonly sessionCookie: SessionCookie,
  ) {}

  async login(
    ip: string | undefined,
    body: Omit<LoginInput, 'ip'>,
    cookies: CookieJar,
  ) {
    const issued = await this.loginUseCase.execute({ ...body, ip });
    this.sessionCookie.write(cookies, issued.token);

    return status(HttpStatus.OK, TokenPresenter.toHttp(issued));
  }
}
