import { describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { GetCurrentUserUseCase } from '@/application/use-cases/auth/get-current-user.use-case';
import {
  aUser,
  InMemoryUserRepository,
} from '../../../../../test/support/fakes';
import { MeAuthController } from './me.controller';

describe('MeAuthController', () => {
  test('answers 200 with the user, without the password hash', async () => {
    const users = new InMemoryUserRepository();
    users.users.push(aUser());
    const info = spyOn(logger, 'info').mockImplementation(() => {});

    try {
      const response = await new MeAuthController(
        new GetCurrentUserUseCase(users),
      ).me(aUser().id);

      expect(response.code).toBe(200);
      expect(response.response).toEqual({
        id: aUser().id,
        name: 'Grace Hopper',
        email: 'grace@example.com',
        createdAt: '2026-12-01T10:00:00.000Z',
      });
      expect(JSON.stringify(info.mock.calls)).not.toContain('hashed:');
    } finally {
      info.mockRestore();
    }
  });
});
