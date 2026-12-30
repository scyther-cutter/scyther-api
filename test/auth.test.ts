import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { createTestApp } from './support/app';

const { request } = await createTestApp();
afterEach(() => setSystemTime());

const json = (method: string, body: unknown) => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

let sequence = 0;
const uniqueEmail = () => `person${++sequence}@example.com`;

const register = (body: Record<string, unknown>) =>
  request('/auth/register', json('POST', body));

const login = (email: string, password: string) =>
  request('/auth/login', json('POST', { email, password }));

const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());

function sessionCookieOf(response: Response) {
  const [cookie, ...others] = response.headers.getSetCookie();
  expect(others).toEqual([]);
  const [pair, ...attributes] = cookie!.split('; ');
  const [name, value] = pair!.split('=');
  expect(name).toBe('scyther_session');
  return { value, attributes: attributes.sort() };
}

const attributesLasting = (seconds: number) => [
  'HttpOnly',
  `Max-Age=${seconds}`,
  'Path=/',
  'SameSite=Strict',
  'Secure',
];

async function registeredUser() {
  const email = uniqueEmail();
  const password = 'correct horse';
  const response = await register({ name: 'Grace Hopper', email, password });
  const { id } = (await response.json()) as { id: string };
  return { id, email, password };
}

describe('POST /auth/register', () => {
  test('creates the account with a normalized e-mail', async () => {
    setSystemTime(new Date('2026-12-12T12:00:00Z'));

    const response = await register({
      name: 'Ada Lovelace',
      email: '  Ada.Register@Example.COM ',
      password: 'correct horse',
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      id: expect.any(String),
      name: 'Ada Lovelace',
      email: 'ada.register@example.com',
      createdAt: '2026-12-12T12:00:00.000Z',
    });
  });

  test('refuses an e-mail already in use, whatever its case or spacing', async () => {
    const email = uniqueEmail();
    await register({ name: 'First', email, password: 'correct horse' });

    const response = await register({
      name: 'Second',
      email: `  ${email.toUpperCase()}  `,
      password: 'another secret',
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: 'EMAIL_TAKEN', message: expect.any(String) },
    });
  });

  test.each([
    ['a password shorter than 8 characters', { password: 'x'.repeat(7) }],
    ['a password longer than 72 characters', { password: 'x'.repeat(73) }],
    ['an empty name', { name: '   ' }],
    ['a name longer than 100 characters', { name: 'x'.repeat(101) }],
    ['an invalid e-mail', { email: 'not-an-email' }],
    ['a missing field', { password: undefined }],
  ])('refuses %s', async (_, override) => {
    const response = await register({
      name: 'Valid Name',
      email: uniqueEmail(),
      password: 'correct horse',
      ...override,
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: { code: 'VALIDATION_ERROR', message: expect.any(String) },
    });
  });

  test('accepts the boundary lengths, counting characters', async () => {
    const response = await register({
      name: 'é'.repeat(100),
      email: uniqueEmail(),
      password: '🔒'.repeat(72),
    });

    expect(response.status).toBe(201);
  });
});

describe('POST /auth/login', () => {
  test('returns a token for the user that expires in one hour', async () => {
    const user = await registeredUser();
    const now = new Date('2026-12-12T12:00:00Z').getTime();
    setSystemTime(now);

    const response = await login(
      ` ${user.email.toUpperCase()} `,
      user.password,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      token: string;
      expiresAt: string;
    };
    expect(body).toEqual({
      token: expect.any(String),
      expiresAt: new Date(now + 3_600_000).toISOString(),
    });
    expect(claimsOf(body.token)).toMatchObject({
      sub: user.id,
      exp: now / 1000 + 3600,
    });
  });

  test('keeps the token in a session cookie that scripts cannot read', async () => {
    const user = await registeredUser();

    const response = await login(user.email, user.password);

    const { token } = (await response.json()) as { token: string };
    expect(sessionCookieOf(response)).toEqual({
      value: token,
      attributes: attributesLasting(3600),
    });
  });

  test('answers the same for an unknown e-mail and a wrong password', async () => {
    const user = await registeredUser();

    const unknownEmail = await login(uniqueEmail(), user.password);
    const wrongPassword = await login(user.email, 'wrong password');

    for (const response of [unknownEmail, wrongPassword]) {
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'E-mail ou senha incorretos.',
        },
      });
    }
  });
});

describe('POST /auth/logout', () => {
  const erased = {
    value: '',
    attributes: attributesLasting(0),
  };

  test('erases the session cookie', async () => {
    const user = await registeredUser();
    const { value } = sessionCookieOf(await login(user.email, user.password));

    const response = await request('/auth/logout', {
      method: 'POST',
      headers: { cookie: `scyther_session=${value}` },
    });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(sessionCookieOf(response)).toEqual(erased);
  });

  test.each<[string, Record<string, string>]>([
    ['no session', {}],
    ['an invalid session', { cookie: 'scyther_session=forged' }],
    ['an invalid Bearer token', { authorization: 'Bearer forged' }],
  ])('answers the same with %s', async (_, headers) => {
    const response = await request('/auth/logout', { method: 'POST', headers });

    expect(response.status).toBe(204);
    expect(sessionCookieOf(response)).toEqual(erased);
  });
});

describe('GET /me', () => {
  async function signedIn() {
    const user = await registeredUser();
    const response = await login(user.email, user.password);
    const { token } = (await response.json()) as { token: string };
    return { ...user, token };
  }

  const me = (authorization?: string) =>
    request('/me', {
      headers: authorization ? { authorization } : {},
    });

  const expectUnauthorized = async (response: Response) => {
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: 'UNAUTHORIZED', message: expect.any(String) },
    });
  };

  test('returns the name and e-mail of the signed-in user', async () => {
    const user = await signedIn();

    const response = await me(`Bearer ${user.token}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id: user.id,
      name: 'Grace Hopper',
      email: user.email,
      createdAt: expect.any(String),
    });
  });

  test('accepts the session cookie instead of the header', async () => {
    const user = await signedIn();

    const response = await request('/me', {
      headers: { cookie: `scyther_session=${user.token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: user.id });
  });

  test('refuses an invalid Bearer token even with a valid cookie', async () => {
    const { token } = await signedIn();

    await expectUnauthorized(
      await request('/me', {
        headers: {
          authorization: 'Bearer forged',
          cookie: `scyther_session=${token}`,
        },
      }),
    );
  });

  test('refuses a request without a token', async () => {
    await expectUnauthorized(await me());
  });

  test('refuses a token sent with another scheme', async () => {
    const { token } = await signedIn();

    await expectUnauthorized(await me(`Basic ${token}`));
  });

  test('refuses a tampered token', async () => {
    const { token } = await signedIn();
    const [header, , signature] = token.split('.');
    const forgedClaims = Buffer.from(
      JSON.stringify({ sub: crypto.randomUUID(), exp: 9_999_999_999 }),
    ).toString('base64url');

    await expectUnauthorized(
      await me(`Bearer ${header}.${forgedClaims}.${signature}`),
    );
  });

  test('refuses an expired token', async () => {
    const { token } = await signedIn();

    setSystemTime(Date.now() + 3_600_000);

    await expectUnauthorized(await me(`Bearer ${token}`));
  });
});

test('a body that is not JSON answers 422 VALIDATION_ERROR', async () => {
  const response = await request('/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{ not json',
  });

  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Os dados enviados são inválidos.',
    },
  });
});
