import { describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { aUser, InMemoryUserRepository } from '../../../../test/support/fakes';
import { GetCurrentUserUseCase } from './get-current-user.use-case';

describe('GetCurrentUserUseCase', () => {
  test('returns the user of the token', async () => {
    const users = new InMemoryUserRepository();
    users.users.push(aUser());

    const user = await new GetCurrentUserUseCase(users).execute(aUser().id);

    expect(user).toEqual(aUser());
  });

  test('refuses a token whose user no longer exists', async () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {});
    try {
      await expect(
        new GetCurrentUserUseCase(new InMemoryUserRepository()).execute('gone'),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'gone' }),
      );
    } finally {
      warn.mockRestore();
    }
  });
});
