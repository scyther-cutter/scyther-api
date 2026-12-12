import { Elysia } from 'elysia';
import type { TokenService } from '@/application/ports/token-service';
import { unauthorized } from '@/domain/errors';

const bearer = /^Bearer (\S+)$/;

export function authenticated(tokens: TokenService) {
  return new Elysia({ name: 'authenticated' }).resolve(
    { as: 'scoped' },
    async ({ headers }) => {
      const token = bearer.exec(headers.authorization ?? '')?.[1];
      const userId = token && (await tokens.verify(token));
      if (!userId) {
        throw unauthorized();
      }
      return { userId };
    },
  );
}
