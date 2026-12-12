import type { LoginUseCase } from '@/application/use-cases/auth/login.use-case';
import { HttpStatus } from '@/libs/http';
import { status } from 'elysia';
import { TokenPresenter } from './presenters/token.presenter';
import { loginRequestSchema } from './validations/login.validation';
import { validateRequest } from '../validate-request';

export class LoginAuthController {
  constructor(private readonly loginUseCase: LoginUseCase) {}

  async login(request: unknown) {
    const { body } = validateRequest(loginRequestSchema, request);

    const issued = await this.loginUseCase.execute(body);

    return status(HttpStatus.OK, TokenPresenter.toHttp(issued));
  }
}
