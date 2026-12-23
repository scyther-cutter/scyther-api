import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import type { ConsumeMessage } from 'amqplib';
import { exampleOf } from '../../../../test/support/worker-events';
import { InboxHandler, type QueueSender } from './inbox-handler';

const content = Buffer.from(JSON.stringify(await exampleOf('completed')));

const aMessage = (headers: Record<string, unknown> = {}) =>
  ({ content, properties: { headers } }) as ConsumeMessage;

const refuseConnection = async () => {
  throw new Error('connection refused');
};

function setup(
  failures: number,
  execute: () => Promise<never> = refuseConnection,
) {
  const sent: { queue: string; attempt: unknown }[] = [];
  let calls = 0;
  const sender: QueueSender = {
    async sendToQueue(queue, _, options) {
      if (calls++ < failures) throw new Error('nacked');
      sent.push({ queue, attempt: options.headers['x-api-attempt'] });
    },
  };
  const handler = new InboxHandler({ execute }, sender, {
    queue: 'inbox',
    timeoutMs: 20,
    republishDelayMs: 1,
  });
  return { handler, sent };
}

describe('InboxHandler', () => {
  const logs = (['warn', 'error'] as const).map((level) =>
    spyOn(logger, level),
  );
  beforeAll(() => logs.forEach((log) => log.mockImplementation(() => {})));
  afterAll(() => logs.forEach((log) => log.mockRestore()));

  test('holds the message until the wait queue confirms it', async () => {
    const { handler, sent } = setup(3);

    const settlement = await handler.handle(
      aMessage(),
      new AbortController().signal,
    );

    expect(settlement).toBe('ack');
    expect(sent).toEqual([{ queue: 'inbox.retry.5s', attempt: 2 }]);
  });

  test('retries later when the database does not answer', async () => {
    const { handler, sent } = setup(0, () => new Promise(() => {}));

    const settlement = await handler.handle(
      aMessage(),
      new AbortController().signal,
    );

    expect(settlement).toBe('ack');
    expect(sent).toEqual([{ queue: 'inbox.retry.5s', attempt: 2 }]);
  });

  test('gives the message back when it stops before the confirm', async () => {
    const { handler, sent } = setup(Number.POSITIVE_INFINITY);
    const stopping = new AbortController();

    const settlement = handler.handle(aMessage(), stopping.signal);
    await Bun.sleep(10);
    stopping.abort();

    expect(await settlement).toBe('requeue');
    expect(sent).toEqual([]);
  });

  test.each([undefined, 'abc', 0, 1.5])(
    'takes the attempt header %p as the first attempt',
    async (attempt) => {
      const { handler, sent } = setup(0);

      await handler.handle(
        aMessage({ 'x-api-attempt': attempt }),
        new AbortController().signal,
      );

      expect(sent).toEqual([{ queue: 'inbox.retry.5s', attempt: 2 }]);
    },
  );
});
