import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';
import { aVideo } from '../../../../test/support/fakes';
import { RedisStatusPublisher } from './redis-status-publisher';

test('never sends a status late, after giving up on the connection', async () => {
  const warn = spyOn(logger, 'warn').mockImplementation(() => {});
  const connection = Promise.withResolvers<void>();
  const sent: string[] = [];
  const redis = {
    connected: false,
    connect: () => connection.promise,
    publish: async (channel: string) => sent.push(channel),
  } as unknown as RedisClient;
  const publisher = new RedisStatusPublisher({
    redis,
    timeoutMs: 5,
    summarize: (video) => video,
  });

  try {
    await publisher.publish(aVideo());
    connection.resolve();
    await Bun.sleep(5);

    expect(sent).toEqual([]);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Video status not published' }),
    );
  } finally {
    warn.mockRestore();
  }
});
