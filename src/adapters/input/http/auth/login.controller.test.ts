import { describe, expect, test } from 'bun:test';
import { LoginUseCase } from '@/application/use-cases/auth/login.use-case';
import {
  aUser,
  cookieJar,
  FakePasswordHasher,
  FakeRateLimiter,
  FakeTokenService,
  InMemoryUserRepository,
} from '@test/support/fakes';
import { LoginAuthController } from './login.controller';
import { SessionCookie } from './session-cookie';

const controller = () => {
  const users = new InMemoryUserRepository();
  users.users.push(aUser());
  return new LoginAuthController(
    new LoginUseCase(users, new FakePasswordHasher(), new FakeTokenService(), {
      ip: new FakeRateLimiter(),
      email: new FakeRateLimiter(),
    }),
    new SessionCookie({ secure: true, maxAgeSeconds: 3600 }),
  );
};

describe('LoginAuthController', () => {
  test('answers 200 with the token, also in the session cookie, and its expiry as ISO text', async () => {
    const cookies = cookieJar();

    const response = await controller().login(
      '203.0.113.7',
      { email: 'grace@example.com', password: 'correct horse' },
      cookies,
    );

    expect(response.code).toBe(200);
    expect(response.response).toEqual({
      token: `token-for:${aUser().id}`,
      expiresAt: '2026-12-12T13:00:00.000Z',
    });
    expect(SessionCookie.read(cookies)).toBe(`token-for:${aUser().id}`);
  });

  test('lets INVALID_CREDENTIALS through, without a session cookie', async () => {
    const cookies = cookieJar();

    await expect(
      controller().login(
        '203.0.113.7',
        { email: 'grace@example.com', password: 'wrong' },
        cookies,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(SessionCookie.read(cookies)).toBeUndefined();
  });
});
