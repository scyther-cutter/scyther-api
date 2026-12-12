import type { GetCurrentUserUseCase } from '@/application/use-cases/auth/get-current-user.use-case';
import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import { status } from 'elysia';
import { UserPresenter } from './presenters/user.presenter';

export class MeAuthController {
  constructor(private readonly getCurrentUserUseCase: GetCurrentUserUseCase) {}

  async me(userId: string) {
    const user = await this.getCurrentUserUseCase.execute(userId);

    logger.info({ message: 'User retrieved successfully', userId });

    return status(HttpStatus.OK, UserPresenter.toHttp(user));
  }
}
