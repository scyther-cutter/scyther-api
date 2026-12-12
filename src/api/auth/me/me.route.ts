import { MeAuthController } from '@/adapters/input/http/auth/me.controller';
import { authenticated } from '@/api/middleware/auth';
import { GetCurrentUserUseCase } from '@/application/use-cases/auth/get-current-user.use-case';
import { tokenService, userRepository } from '@/container';
import Elysia from 'elysia';
import { meSchema } from './me.schema';

const controller = new MeAuthController(
  new GetCurrentUserUseCase(userRepository),
);

export const meRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .get('/me', ({ userId }) => controller.me(userId), meSchema);
