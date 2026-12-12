import { describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { RegisterUseCase } from '@/application/use-cases/auth/register.use-case';
import {
  FakePasswordHasher,
  fixedClock,
  InMemoryUserRepository,
} from '../../../../../test/support/fakes';
import { RegisterAuthController } from './register.controller';

const controller = () =>
  new RegisterAuthController(
    new RegisterUseCase(
      new InMemoryUserRepository(),
      new FakePasswordHasher(),
      fixedClock('2026-12-12T12:00:00Z'),
    ),
  );

describe('RegisterAuthController', () => {
  test('answers 201 with the user, without the password hash', async () => {
    const info = spyOn(logger, 'info').mockImplementation(() => {});
    try {
      const response = await controller().register({
        body: {
          name: 'Ada',
          email: 'ada@example.com',
          password: 'correct horse',
        },
      });

      expect(response.code).toBe(201);
      expect(response.response).toEqual({
        id: expect.any(String),
        name: 'Ada',
        email: 'ada@example.com',
        createdAt: '2026-12-12T12:00:00.000Z',
      });
      expect(JSON.stringify(info.mock.calls)).not.toContain('hashed:');
    } finally {
      info.mockRestore();
    }
  });

  test.each([
    ['no body', {}],
    ['a missing field', { body: { name: 'Ada', email: 'a@b.io' } }],
    [
      'a field of the wrong type',
      { body: { name: 1, email: 'a@b.io', password: 'x' } },
    ],
  ])('refuses %s with VALIDATION_ERROR', async (_, request) => {
    await expect(controller().register(request)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});
