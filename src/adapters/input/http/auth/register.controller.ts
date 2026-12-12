import type { RegisterUseCase } from '@/application/use-cases/auth/register.use-case';
import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import { status } from 'elysia';
import { UserPresenter } from './presenters/user.presenter';
import { registerRequestSchema } from './validations/register.validation';
import { validateRequest } from '../validate-request';

export class RegisterAuthController {
  constructor(private readonly registerUseCase: RegisterUseCase) {}

  async register(request: unknown) {
    const { body } = validateRequest(registerRequestSchema, request);

    const user = await this.registerUseCase.execute(body);

    logger.info({ message: 'User registered', userId: user.id });

    return status(HttpStatus.CREATED, UserPresenter.toHttp(user));
  }
}
