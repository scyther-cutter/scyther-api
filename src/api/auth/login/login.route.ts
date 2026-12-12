import { LoginAuthController } from '@/adapters/input/http/auth/login.controller';
import { LoginUseCase } from '@/application/use-cases/auth/login.use-case';
import { passwordHasher, tokenService, userRepository } from '@/container';
import Elysia from 'elysia';
import { loginSchema } from './login.schema';

const controller = new LoginAuthController(
  new LoginUseCase(userRepository, passwordHasher, tokenService),
);

export const loginRoute = () =>
  new Elysia().post(
    '/auth/login',
    ({ body }) => controller.login({ body }),
    loginSchema,
  );
