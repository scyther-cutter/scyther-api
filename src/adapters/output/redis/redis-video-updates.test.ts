import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import type { ChannelListener, RedisSubscriber } from './redis-subscriber';
import { RedisVideoUpdates } from './redis-video-updates';

test('ignores a message it cannot read and keeps listening', () => {
  const warn = spyOn(logger, 'warn').mockImplementation(() => {});
  let channel: ChannelListener | undefined;
  const updates = new RedisVideoUpdates({
    listen: (_: string, listener: ChannelListener) => {
      channel = listener;
      return () => {};
    },
  } as unknown as RedisSubscriber);
  const received: unknown[] = [];

  try {
    updates.onStatus('user-1', {
      subscribed: () => {},
      received: (video) => received.push(video),
    });
    channel!.received('oops');
    channel!.received(JSON.stringify({ id: 'video-1', status: 'UNKNOWN' }));
    const video = {
      id: '0193f2a1-0000-7000-8000-0000000000a1',
      status: 'QUEUED',
      filename: 'holiday.mp4',
    };
    channel!.received(JSON.stringify(video));

    expect(received).toEqual([video]);
    expect(warn).toHaveBeenCalledTimes(2);
  } finally {
    warn.mockRestore();
  }
});
