import { expect, spyOn, test } from 'bun:test';
import { EventStreams } from '@/adapters/input/http/sse/event-streams';
import { FollowVideosUseCase } from '@/application/use-cases/video/follow-videos.use-case';
import logger from '@lucas-pmelo/logger';
import { readEvents } from '../../../../../test/support/event-stream';
import {
  aUser,
  FakeVideoUpdates,
  InMemoryProgressStore,
  InMemoryVideoRepository,
} from '../../../../../test/support/fakes';
import { StreamVideoEventsController } from './stream-video-events.controller';

test('StreamVideoEventsController ends the stream, so the client reconnects, when it cannot follow the videos', async () => {
  const error = spyOn(logger, 'error').mockImplementation(() => {});
  const videos = new InMemoryVideoRepository();
  videos.listActive = () => Promise.reject(new Error('connection refused'));
  const updates = new FakeVideoUpdates();
  let connections = 0;
  const controller = new StreamVideoEventsController(
    new FollowVideosUseCase(videos, updates, new InMemoryProgressStore()),
    new EventStreams({
      heartbeatMs: 1000,
      connections: { inc: () => connections++, dec: () => connections-- },
    }),
  );

  try {
    const stream = readEvents(controller.stream(aUser().id));
    expect(connections).toBe(1);
    updates.statuses.get(aUser().id)!.subscribed();
    await stream.finished;

    expect(stream.comments).toEqual(['connected']);
    expect(connections).toBe(0);
    expect(updates.statuses.size).toBe(0);
    expect(error).toHaveBeenCalledTimes(1);
  } finally {
    error.mockRestore();
  }
});
