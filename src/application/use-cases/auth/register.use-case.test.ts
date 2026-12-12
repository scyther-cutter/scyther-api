import { describe, expect, test } from 'bun:test';
import {
  FakePasswordHasher,
  fixedClock,
  InMemoryUserRepository,
} from '../../../../test/support/fakes';
import { RegisterUseCase } from './register.use-case';

const setup = () => {
  const users = new InMemoryUserRepository();
  const useCase = new RegisterUseCase(
    users,
    new FakePasswordHasher(),
    fixedClock('2026-12-12T12:00:00Z'),
  );
  return { users, useCase };
};

const input = {
  name: ' Ada Lovelace ',
  email: ' Ada@Example.COM ',
  password: 'correct horse',
};

describe('RegisterUseCase', () => {
  test('stores the user with normalized data and a hashed password', async () => {
    const { users, useCase } = setup();

    const user = await useCase.execute(input);

    expect(user).toEqual({
      id: expect.any(String),
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      passwordHash: 'hashed:correct horse',
      createdAt: new Date('2026-12-12T12:00:00Z'),
    });
    expect(users.users).toEqual([user]);
  });

  test('gives each user a new id', async () => {
    const { useCase } = setup();

    const first = await useCase.execute(input);
    const second = await useCase.execute({ ...input, email: 'b@example.com' });

    expect(first.id).not.toBe(second.id);
  });

  test('refuses invalid data before touching the repository', async () => {
    const { users, useCase } = setup();

    await expect(
      useCase.execute({ ...input, password: 'short' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(users.users).toEqual([]);
  });

  test('lets EMAIL_TAKEN from the repository through', async () => {
    const { useCase } = setup();
    await useCase.execute(input);

    await expect(useCase.execute(input)).rejects.toMatchObject({
      code: 'EMAIL_TAKEN',
    });
  });
});
