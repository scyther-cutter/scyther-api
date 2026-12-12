import { Elysia } from 'elysia';
import type { TokenService } from '@/application/ports/token-service';
import { AppError } from '@/domain/errors';

const bearer = /^Bearer (\S+)$/;

export function authenticated(tokens: TokenService) {
  return new Elysia({ name: 'authenticated' }).resolve(
    { as: 'scoped' },
    async ({ headers }) => {
      const token = bearer.exec(headers.authorization ?? '')?.[1];
      const userId = token && (await tokens.verify(token));
      if (!userId) {
        throw new AppError('UNAUTHORIZED', 'Sessão inválida ou expirada.');
      }
      return { userId };
    },
  );
}
