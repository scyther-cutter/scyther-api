import { LogoutAuthController } from '@/adapters/input/http/auth/logout.controller';
import { sessionCookie } from '@/container';
import Elysia from 'elysia';
import { logoutSchema } from './logout.schema';

const controller = new LogoutAuthController(sessionCookie);

export const logoutRoute = () =>
  new Elysia().post(
    '/auth/logout',
    ({ cookie }) => controller.logout(cookie),
    logoutSchema,
  );
