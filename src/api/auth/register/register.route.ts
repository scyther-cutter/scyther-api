import { RegisterAuthController } from '@/adapters/input/http/auth/register.controller';
import { RegisterUseCase } from '@/application/use-cases/auth/register.use-case';
import { clock, passwordHasher, userRepository } from '@/container';
import Elysia from 'elysia';
import { registerSchema } from './register.schema';

const controller = new RegisterAuthController(
  new RegisterUseCase(userRepository, passwordHasher, clock),
);

export const registerRoute = () =>
  new Elysia().post(
    '/auth/register',
    ({ body }) => controller.register({ body }),
    registerSchema,
  );
