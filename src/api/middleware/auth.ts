import {
  SessionCookie,
  type CookieJar,
} from '@/adapters/input/http/auth/session-cookie';
import type { TokenService } from '@/application/ports/token-service';
import { unauthorized } from '@/domain/errors';
import { Elysia } from 'elysia';

const bearer = /^Bearer (\S+)$/;

const tokenFrom = (authorization: string | undefined, cookies: CookieJar) =>
  authorization === undefined
    ? SessionCookie.read(cookies)
    : bearer.exec(authorization)?.[1];

export function authenticated(tokens: TokenService) {
  return new Elysia().resolve({ as: 'scoped' }, async ({ headers, cookie }) => {
    const token = tokenFrom(headers.authorization, cookie);
    const userId = token && (await tokens.verify(token));

    if (!userId) {
      throw unauthorized();
    }

    return { userId };
  });
}
