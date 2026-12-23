import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';
import { RedisProgressStore } from './redis-progress-store';

const warn = spyOn(logger, 'warn').mockImplementation(() => {});
beforeEach(() => warn.mockClear());
afterAll(() => warn.mockRestore());

const storeReading = (get: () => Promise<string | null>) =>
  new RedisProgressStore({
    redis: { connected: true, get } as unknown as RedisClient,
    timeoutMs: 5,
  });

const message = {
  version: 1,
  videoId: 'video-1',
  percent: 68,
  updatedAt: '2026-12-01T14:04:02.000Z',
};

describe('RedisProgressStore', () => {
  test('reads the message of the worker', async () => {
    const store = storeReading(async () => JSON.stringify(message));

    expect(await store.findLatest('video-1')).toEqual({
      percent: 68,
      updatedAt: new Date('2026-12-01T14:04:02Z'),
    });
  });

  test('has no progress, and no warning, before the first report', async () => {
    const store = storeReading(async () => null);

    expect(await store.findLatest('video-1')).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  test.each([
    ['text that is not JSON', 'oops'],
    ['another version', JSON.stringify({ ...message, version: 2 })],
    ['a percent above 100', JSON.stringify({ ...message, percent: 101 })],
  ])('ignores %s', async (_, stored) => {
    const store = storeReading(async () => stored);

    expect(await store.findLatest('video-1')).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('gives up on a Redis that does not answer', async () => {
    const store = storeReading(() => new Promise(() => {}));

    expect(await store.findLatest('video-1')).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
