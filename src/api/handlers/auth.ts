import { Elysia } from 'elysia';
import type { AuthController } from '@/adapters/input/auth/auth-controller';
import { loginBody } from '@/adapters/input/auth/validations/login';
import { registerBody } from '@/adapters/input/auth/validations/register';
import type { TokenService } from '@/application/ports/token-service';
import { authenticated } from '@/api/middleware/auth';

export function authHandlers(controller: AuthController, tokens: TokenService) {
  return new Elysia({ name: 'auth-handlers' })
    .post(
      '/auth/register',
      async ({ body, status }) => status(201, await controller.register(body)),
      {
        body: registerBody,
        detail: { tags: ['Auth'], summary: 'Creating an account' },
      },
    )
    .post('/auth/login', ({ body }) => controller.login(body), {
      body: loginBody,
      detail: { tags: ['Auth'], summary: 'Signing in' },
    })
    .use(authenticated(tokens))
    .get('/me', ({ userId }) => controller.me(userId), {
      detail: { tags: ['Auth'], summary: 'Reading the signed-in user' },
    });
}
