import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';
import { RedisRateLimiter } from './redis-rate-limiter';

const warn = spyOn(logger, 'warn').mockImplementation(() => {});
beforeEach(() => warn.mockClear());
afterAll(() => warn.mockRestore());

const limiterReceiving = (send: RedisClient['send']) =>
  new RedisRateLimiter({
    redis: { connected: true, send } as unknown as RedisClient,
    timeoutMs: 5,
    name: 'login-email',
    limit: 5,
    windowSeconds: 900,
  });

describe('RedisRateLimiter', () => {
  test('allows the attempt that reaches the limit', async () => {
    const limiter = limiterReceiving(async () => [5, 1000]);

    expect(await limiter.hit('ada@example.com')).toEqual({ allowed: true });
  });

  test.each([
    [1200, 2],
    [0, 1],
  ])(
    'with %d ms left in the window, asks to wait %d s',
    async (remainingMs, retryAfterSeconds) => {
      const limiter = limiterReceiving(async () => [6, remainingMs]);

      expect(await limiter.hit('ada@example.com')).toEqual({
        allowed: false,
        retryAfterSeconds,
      });
    },
  );

  test('allows the attempt when Redis does not answer in time', async () => {
    const limiter = limiterReceiving(() => new Promise(() => {}));

    expect(await limiter.hit('ada@example.com')).toEqual({ allowed: true });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('warns about each failure, keeping the e-mail out of Redis and of the logs', async () => {
    const sent: string[] = [];
    const limiter = limiterReceiving(async (_, args) => {
      sent.push(...args);
      throw new Error('connection lost');
    });

    await limiter.hit('ada@example.com');
    await limiter.reset('ada@example.com');

    expect(warn.mock.calls.map(([entry]) => entry)).toMatchObject([
      { message: 'Rate limit not applied' },
      { message: 'Rate limit not cleared' },
    ]);
    expect(sent.join()).not.toContain('ada@example.com');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('ada@example.com');
  });
});
