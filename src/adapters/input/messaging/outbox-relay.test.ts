import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import type { PublishOutboxResult } from '@/application/use-cases/outbox/publish-outbox.use-case';
import { OutboxRelay } from './outbox-relay';

const idle: PublishOutboxResult = { published: 0, errors: [] };
const relays: OutboxRelay[] = [];

afterEach(() => Promise.all(relays.splice(0).map((relay) => relay.stop())));

function setup(
  steps: (() => Promise<PublishOutboxResult>)[],
  intervalMs = 60_000,
) {
  let executions = 0;
  const execute = async () => (steps[executions++] ?? (async () => idle))();
  const relay = new OutboxRelay({ execute }, intervalMs);
  relays.push(relay);
  return { relay, executions: () => executions };
}

describe('OutboxRelay', () => {
  test('takes the next batch right away until the outbox is empty', async () => {
    const full = async () => ({ published: 100, errors: [] });
    const { relay, executions } = setup([full, full]);

    relay.start();
    await Bun.sleep(10);

    expect(executions()).toBe(3);
  });

  test('waits for the interval when a message was refused', async () => {
    const { relay, executions } = setup([
      async () => ({ published: 1, errors: [new Error('nacked')] }),
    ]);

    relay.start();
    await Bun.sleep(10);

    expect(executions()).toBe(1);
  });

  test('keeps running after the database fails', async () => {
    const error = spyOn(logger, 'error').mockImplementation(() => {});
    try {
      const { relay, executions } = setup(
        [
          async () => {
            throw new Error('connection refused');
          },
        ],
        1,
      );

      relay.start();
      await Bun.sleep(50);

      expect(executions()).toBeGreaterThan(1);
      expect(error).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Error: connection refused' }),
      );
    } finally {
      error.mockRestore();
    }
  });

  test('waits for the batch in progress when it stops', async () => {
    let finished = false;
    const { relay, executions } = setup([
      async () => {
        await Bun.sleep(20);
        finished = true;
        return { published: 1, errors: [] };
      },
    ]);

    relay.start();
    await relay.stop();

    expect(finished).toBe(true);
    expect(executions()).toBe(1);
  });

  test('runs a single loop when it is started twice', async () => {
    const { relay, executions } = setup([]);

    relay.start();
    relay.start();
    await Bun.sleep(10);

    expect(executions()).toBe(1);
  });
});
