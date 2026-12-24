import { describe, expect, test } from 'bun:test';
import { LoginUseCase } from '@/application/use-cases/auth/login.use-case';
import {
  aUser,
  FakePasswordHasher,
  FakeRateLimiter,
  FakeTokenService,
  InMemoryUserRepository,
} from '@test/support/fakes';
import { LoginAuthController } from './login.controller';

const controller = () => {
  const users = new InMemoryUserRepository();
  users.users.push(aUser());
  return new LoginAuthController(
    new LoginUseCase(users, new FakePasswordHasher(), new FakeTokenService(), {
      ip: new FakeRateLimiter(),
      email: new FakeRateLimiter(),
    }),
  );
};

describe('LoginAuthController', () => {
  test('answers 200 with the token and its expiry as ISO text', async () => {
    const response = await controller().login('203.0.113.7', {
      email: 'grace@example.com',
      password: 'correct horse',
    });

    expect(response.code).toBe(200);
    expect(response.response).toEqual({
      token: `token-for:${aUser().id}`,
      expiresAt: '2026-12-12T13:00:00.000Z',
    });
  });

  test('lets INVALID_CREDENTIALS through', async () => {
    await expect(
      controller().login('203.0.113.7', {
        email: 'grace@example.com',
        password: 'wrong',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });
});
