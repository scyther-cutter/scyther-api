import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import { FakeTokenService } from '../../../test/support/fakes';
import { authenticated } from './auth';
import { errors } from './errors';

const app = new Elysia()
  .use(errors())
  .use(authenticated(new FakeTokenService()))
  .get('/whoami', ({ userId }) => ({ userId }));

const whoami = (authorization?: string) =>
  app.handle(
    new Request('http://localhost/whoami', {
      headers: authorization ? { authorization } : {},
    }),
  );

describe('authenticated', () => {
  test('gives the route the user id of a valid Bearer token', async () => {
    const response = await whoami('Bearer token-for:user-1');

    expect(await response.json()).toEqual({ userId: 'user-1' });
  });

  test.each([
    ['no header', undefined],
    ['another scheme', 'Basic token-for:user-1'],
    ['an empty Bearer', 'Bearer '],
    ['an invalid token', 'Bearer forged'],
  ])('answers 401 UNAUTHORIZED with %s', async (_, authorization) => {
    const response = await whoami(authorization);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' },
    });
  });
});
