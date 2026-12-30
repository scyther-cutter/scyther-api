import { LoginAuthController } from '@/adapters/input/http/auth/login.controller';
import { LoginUseCase } from '@/application/use-cases/auth/login.use-case';
import {
  loginEmailLimiter,
  loginIpLimiter,
  passwordHasher,
  sessionCookie,
  tokenService,
  userRepository,
} from '@/container';
import { clientIp } from '@/libs/http';
import Elysia from 'elysia';
import { loginSchema } from './login.schema';

const controller = new LoginAuthController(
  new LoginUseCase(userRepository, passwordHasher, tokenService, {
    ip: loginIpLimiter,
    email: loginEmailLimiter,
  }),
  sessionCookie,
);

export const loginRoute = () =>
  new Elysia().post(
    '/auth/login',
    ({ body, request, cookie }) =>
      controller.login(clientIp(request.headers), body, cookie),
    loginSchema,
  );
