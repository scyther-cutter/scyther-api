import { describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import { FakeTokenService } from '@test/support/fakes';
import { authenticated } from './auth';
import { errors } from './errors';

const app = new Elysia()
  .use(errors())
  .use(authenticated(new FakeTokenService()))
  .get('/whoami', ({ userId }) => ({ userId }));

const whoami = (headers: Record<string, string>) =>
  app.handle(new Request('http://localhost/whoami', { headers }));

const validCookie = 'scyther_session=token-for:user-1';

describe('authenticated', () => {
  test('gives the route the user id of a valid Bearer token', async () => {
    const response = await whoami({
      authorization: 'Bearer token-for:user-1',
    });

    expect(await response.json()).toEqual({ userId: 'user-1' });
  });

  test('gives the route the user id of a valid session cookie', async () => {
    const response = await whoami({ cookie: `theme=dark; ${validCookie}` });

    expect(await response.json()).toEqual({ userId: 'user-1' });
  });

  test('prefers the Bearer token to the session cookie', async () => {
    const response = await whoami({
      authorization: 'Bearer token-for:user-2',
      cookie: validCookie,
    });

    expect(await response.json()).toEqual({ userId: 'user-2' });
  });

  const refused: [string, Record<string, string>][] = [
    ['no credentials', {}],
    ['another scheme', { authorization: 'Basic token-for:user-1' }],
    ['an empty Bearer', { authorization: 'Bearer ' }],
    ['an invalid token', { authorization: 'Bearer forged' }],
    ['an invalid cookie', { cookie: 'scyther_session=forged' }],
    ['an empty cookie', { cookie: 'scyther_session=' }],
    [
      'an invalid token and a valid cookie',
      { authorization: 'Bearer forged', cookie: validCookie },
    ],
    [
      'another scheme and a valid cookie',
      { authorization: 'Basic token-for:user-1', cookie: validCookie },
    ],
    [
      'an empty header and a valid cookie',
      { authorization: '', cookie: validCookie },
    ],
  ];

  test.each(refused)('answers 401 UNAUTHORIZED with %s', async (_, headers) => {
    const response = await whoami(headers);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: 'UNAUTHORIZED', message: 'Sessão inválida ou expirada.' },
    });
  });
});
