import { expect, test } from 'bun:test';
import { readEvents } from '../../../../../test/support/event-stream';
import { EventStreams } from './event-streams';

function eventStreams() {
  let connections = 0;
  let stopped = 0;
  const streams = new EventStreams({
    heartbeatMs: 2,
    connections: { inc: () => connections++, dec: () => connections-- },
  });
  return {
    streams,
    open: () => readEvents(streams.open(() => () => stopped++)),
    connections: () => connections,
    stopped: () => stopped,
  };
}

test('stops the heartbeat and the producer once when the client leaves', async () => {
  const { streams, open, connections, stopped } = eventStreams();
  const stream = open();
  await Bun.sleep(10);
  expect(stream.comments).toContain('heartbeat');

  await stream.close();
  streams.close();

  expect([connections(), stopped()]).toEqual([0, 1]);
});

test('ends the open streams, and those that arrive later, once closed', async () => {
  const { streams, open, connections, stopped } = eventStreams();
  const before = open();

  streams.close();
  const after = open();
  await Promise.all([before.finished, after.finished]);

  expect([connections(), stopped()]).toEqual([0, 2]);
});
