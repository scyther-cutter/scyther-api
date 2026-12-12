import type {
  LoginInput,
  LoginUseCase,
} from '@/application/use-cases/auth/login.use-case';
import { HttpStatus } from '@/libs/http';
import { status } from 'elysia';
import { TokenPresenter } from './presenters/token.presenter';

export class LoginAuthController {
  constructor(private readonly loginUseCase: LoginUseCase) {}

  async login(body: LoginInput) {
    const issued = await this.loginUseCase.execute(body);

    return status(HttpStatus.OK, TokenPresenter.toHttp(issued));
  }
}
