import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { waitFor } from '../../../../test/support/wait-for';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';
import { RedisSubscriber } from './redis-subscriber';

const warn = spyOn(logger, 'warn').mockImplementation(() => {});
beforeEach(() => warn.mockClear());
afterAll(() => warn.mockRestore());

class FakeConnection {
  readonly channels = new Set<string>();
  onclose?: () => void;
  deliver: (message: string, channel: string) => void = () => {};
  answer: () => Promise<void> = () => Bun.sleep(1);
  busy = false;

  async subscribe(channels: string[], listener: FakeConnection['deliver']) {
    await this.exclusively();
    this.deliver = listener;
    for (const channel of channels) this.channels.add(channel);
  }

  async unsubscribe(channels: string[]) {
    if (this.channels.size === 0) throw new Error('not in subscriber mode');
    await this.exclusively();
    for (const channel of channels) this.channels.delete(channel);
  }

  async send() {
    await this.exclusively();
  }

  close() {}

  private async exclusively() {
    if (this.busy) throw new Error('another command is in progress');
    this.busy = true;
    await this.answer();
    this.busy = false;
  }
}

function subscriber(prepare: (connection: FakeConnection) => void = () => {}) {
  const connections: FakeConnection[] = [];
  const redis = new RedisSubscriber({
    connect: () => {
      const connection = new FakeConnection();
      connections.push(connection);
      prepare(connection);
      return connection as unknown as RedisClient;
    },
    timeoutMs: 20,
    reconnectDelayMs: 1,
    pingIntervalMs: 5,
  });
  return { redis, connections };
}

function listener() {
  const messages: string[] = [];
  let subscriptions = 0;
  return {
    messages,
    subscriptions: () => subscriptions,
    subscribed: () => {
      subscriptions++;
    },
    received: (message: string) => {
      messages.push(message);
    },
  };
}

test('shares one subscription between the listeners of a channel', async () => {
  const { redis, connections } = subscriber();
  const [first, second] = [listener(), listener()];
  const cancelFirst = redis.listen('a', first);
  await waitFor(async () => first.subscriptions() === 1);
  const cancelSecond = redis.listen('a', second);
  await waitFor(async () => second.subscriptions() === 1);

  cancelFirst();
  await Bun.sleep(5);
  connections[0]!.deliver('hello', 'a');
  expect([first.messages, second.messages]).toEqual([[], ['hello']]);

  cancelSecond();
  await waitFor(async () => connections[0]!.channels.size === 0);
  expect(connections).toHaveLength(1);
  expect(first.subscriptions()).toBe(1);
});

test('ends subscribed after a quick cancel and listen', async () => {
  const { redis, connections } = subscriber();
  const last = listener();
  redis.listen('a', listener())();
  redis.listen('a', listener())();
  redis.listen('a', last);

  await waitFor(async () => last.subscriptions() === 1);
  await Bun.sleep(5);

  expect([...connections[0]!.channels]).toEqual(['a']);
  expect(warn).not.toHaveBeenCalled();
});

test('subscribes again after losing the connection', async () => {
  const { redis, connections } = subscriber();
  const kept = listener();
  redis.listen('a', kept);
  await waitFor(async () => kept.subscriptions() === 1);

  connections[0]!.onclose!();
  await waitFor(async () => kept.subscriptions() === 2);

  connections[1]!.deliver('hello', 'a');
  expect(kept.messages).toEqual(['hello']);
});

test('replaces a connection that does not answer', async () => {
  const { redis, connections } = subscriber((connection) => {
    if (connections.length === 1)
      connection.answer = () => new Promise(() => {});
  });
  const waiting = listener();
  redis.listen('a', waiting);

  await waitFor(async () => waiting.subscriptions() === 1);

  expect(connections).toHaveLength(2);
  expect(warn).toHaveBeenCalledTimes(1);
});

test('replaces an idle connection that went silent', async () => {
  const { redis, connections } = subscriber();
  const kept = listener();
  redis.listen('a', kept);
  await waitFor(async () => kept.subscriptions() === 1);

  connections[0]!.answer = () => new Promise(() => {});
  await waitFor(async () => kept.subscriptions() === 2);

  expect(connections).toHaveLength(2);
  redis.close();
});

test('stops trying to connect once closed', async () => {
  const { redis, connections } = subscriber((connection) => {
    connection.answer = () => Promise.reject(new Error('refused'));
  });
  redis.listen('a', listener());
  await waitFor(async () => connections.length > 1);

  redis.close();
  await Bun.sleep(5);
  const attempts = connections.length;
  await Bun.sleep(10);

  expect(connections).toHaveLength(attempts);
});
