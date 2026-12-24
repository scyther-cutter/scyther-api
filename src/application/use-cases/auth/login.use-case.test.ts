import { describe, expect, test } from 'bun:test';
import {
  aUser,
  FakePasswordHasher,
  FakeRateLimiter,
  FakeTokenService,
  InMemoryUserRepository,
} from '@test/support/fakes';
import { LoginUseCase } from './login.use-case';

const setup = ({ perIp = Infinity, perEmail = Infinity } = {}) => {
  const users = new InMemoryUserRepository();
  const hasher = new FakePasswordHasher();
  users.users.push(aUser());
  const useCase = new LoginUseCase(users, hasher, new FakeTokenService(), {
    ip: new FakeRateLimiter(perIp),
    email: new FakeRateLimiter(perEmail),
  });
  return { hasher, useCase };
};

describe('LoginUseCase', () => {
  test('issues a token for the user, matching the e-mail loosely', async () => {
    const { useCase } = setup();

    const issued = await useCase.execute({
      email: ' GRACE@example.com ',
      password: 'correct horse',
    });

    expect(issued).toEqual({
      token: `token-for:${aUser().id}`,
      expiresAt: new Date('2026-12-12T13:00:00Z'),
    });
  });

  test('refuses a wrong password', async () => {
    const { useCase } = setup();

    await expect(
      useCase.execute({ email: 'grace@example.com', password: 'wrong' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  test('refuses an unknown e-mail after checking a decoy hash', async () => {
    const { hasher, useCase } = setup();

    await expect(
      useCase.execute({ email: 'nobody@example.com', password: 'whatever' }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'E-mail ou senha incorretos.',
    });
    expect(hasher.verified).toEqual([expect.stringMatching(/^hashed:/)]);
  });

  test('reuses the same decoy hash across attempts', async () => {
    const { hasher, useCase } = setup();
    const attempt = () =>
      useCase.execute({ email: 'nobody@example.com', password: 'x' });

    await attempt().catch(() => {});
    await attempt().catch(() => {});

    expect(hasher.verified[0]).toBe(hasher.verified[1]!);
  });

  test('refuses attempts over the limit of the e-mail without checking the password', async () => {
    const { hasher, useCase } = setup({ perEmail: 1 });
    const attempt = (email: string) =>
      useCase.execute({ email, password: 'wrong' });
    await attempt('grace@example.com').catch(() => {});

    await expect(attempt(' GRACE@example.com ')).rejects.toMatchObject({
      code: 'TOO_MANY_ATTEMPTS',
      retryAfterSeconds: 60,
    });
    expect(hasher.verified).toHaveLength(1);
  });

  test('a success clears the count of the e-mail but not of the IP', async () => {
    const { useCase } = setup({ perIp: 2, perEmail: 1 });
    const attempt = () =>
      useCase.execute({
        email: 'grace@example.com',
        password: 'correct horse',
        ip: '203.0.113.7',
      });

    await attempt();
    await attempt();

    await expect(attempt()).rejects.toMatchObject({
      code: 'TOO_MANY_ATTEMPTS',
    });
  });

  test('applies only the limit of the e-mail when the IP is unknown', async () => {
    const { useCase } = setup({ perIp: 0 });

    await expect(
      useCase.execute({
        email: 'grace@example.com',
        password: 'correct horse',
      }),
    ).resolves.toMatchObject({ token: expect.any(String) });
  });
});
