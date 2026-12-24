import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import amqp, { type GetMessage } from 'amqplib';
import type { SQL } from 'bun';
import { processVideoCommand } from '@/domain/video/messages/process-video-command';
import { startTracing } from '@/observability/tracing';
import { createTestApp } from './support/app';
import { contractErrors } from './support/contracts';
import { aVideo } from './support/fakes';
import { startReplica } from './support/replica';
import { startStack } from './support/stack';
import { videoClient } from './support/video-client';
import { waitFor } from './support/wait-for';

const { app, broker, database, request } = await createTestApp();
const stack = await startStack();
const { sql } = await import('@/container');
const { uploadedVideo, complete } = videoClient(request);

const tracing = startTracing('scyther-api-test');
const connection = await amqp.connect(stack.amqpUrl);
const channel = await connection.createChannel();
const { queue } = await channel.assertQueue('', { exclusive: true });
await channel.bindQueue(queue, 'scyther.events', 'cmd.video.process');

afterEach(() => app.stop());
afterAll(async () => {
  await connection.close();
  await tracing.shutdown();
});

const videoIdOf = (message: GetMessage) =>
  JSON.parse(message.content.toString()).correlationId as string;

const received: GetMessage[] = [];

async function receivedFor(videoId: string) {
  let message = await channel.get(queue, { noAck: true });
  while (message) {
    received.push(message);
    message = await channel.get(queue, { noAck: true });
  }
  return received.filter((candidate) => videoIdOf(candidate) === videoId);
}

const firstFor = (videoId: string) =>
  waitFor(async () => (await receivedFor(videoId))[0] ?? false);

async function addToOutbox(routingKey = 'cmd.video.process', db: SQL = sql) {
  const video = aVideo({ id: crypto.randomUUID() });
  const command = processVideoCommand(video, 'grace@example.com', new Date());
  await db`
    INSERT INTO outbox (id, message_id, routing_key, payload)
    VALUES (
      ${Bun.randomUUIDv7()}, ${command.messageId}, ${routingKey},
      ${command}::jsonb
    )
  `;
  return video.id;
}

async function exposedValue(metric: string) {
  const exposed = await (await request('/metrics')).text();
  const [, value] = exposed.match(new RegExp(`^${metric} (\\S+)$`, 'm')) ?? [];
  if (value === undefined) throw new Error(`${metric} is not exposed`);
  return Number(value);
}

const pendingMessages = () =>
  exposedValue('scyther_api_outbox_pending_messages');
const oldestPendingSeconds = () =>
  exposedValue('scyther_api_outbox_oldest_pending_seconds');

const drained = () => waitFor(async () => (await pendingMessages()) === 0);

describe('outbox relay', () => {
  test('publishes the processing request of a completed upload', async () => {
    const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
    const video = await uploadedVideo();
    app.start();

    await complete(video, video.user.token, {
      traceparent: `00-${traceId}-00f067aa0ba902b7-01`,
    });
    const message = await firstFor(video.id);

    const body = JSON.parse(message.content.toString());
    expect(contractErrors('cmd.video.process.v1.schema.json', body)).toEqual(
      [],
    );
    expect(body.payload.videoId).toBe(video.id);
    expect(message.fields.routingKey).toBe('cmd.video.process');
    expect(message.properties).toMatchObject({
      contentType: 'application/json',
      deliveryMode: 2,
      messageId: body.messageId,
      type: 'cmd.video.process',
      correlationId: video.id,
      headers: {
        traceparent: expect.stringMatching(
          new RegExp(`^00-${traceId}-[0-9a-f]{16}-01$`),
        ),
      },
    });
  });

  test('publishes each request once with two replicas running', async () => {
    const replica = await startReplica();
    const info = spyOn(logger, 'info');

    try {
      app.start();
      const videoIds = await sql.begin((tx) =>
        Promise.all(
          Array.from({ length: 1000 }, () =>
            addToOutbox('cmd.video.process', tx),
          ),
        ),
      );
      await drained();

      const deliveries = await Promise.all(videoIds.map(receivedFor));
      expect(deliveries.every((messages) => messages.length === 1)).toBe(true);
      expect(info).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Outbox messages published' }),
      );
    } finally {
      info.mockRestore();
      replica.process.kill('SIGTERM');
    }

    expect(await replica.process.exited).toBe(0);
    expect(await replica.output).toContain('Outbox messages published');
  });

  test('keeps the request while the broker is down and publishes it later', async () => {
    app.start();
    await firstFor(await addToOutbox());
    await broker.down();

    try {
      const videoId = await addToOutbox();
      await Bun.sleep(200);
      expect(await pendingMessages()).toBe(1);
      expect(await receivedFor(videoId)).toHaveLength(0);

      const age = await oldestPendingSeconds();
      expect(age).toBeGreaterThanOrEqual(0.2);
      await Bun.sleep(300);
      expect(await oldestPendingSeconds()).toBeGreaterThan(age + 0.2);

      await broker.up();
      await firstFor(videoId);
      await drained();
      expect(await receivedFor(videoId)).toHaveLength(1);
      expect(await oldestPendingSeconds()).toBe(0);
    } finally {
      await broker.up().catch(() => {});
    }
  });

  test('exposes the age of the oldest pending request, not of the newest', async () => {
    const oldest = await addToOutbox();
    await sql`
      UPDATE outbox SET created_at = now() - interval '1 hour'
      WHERE payload->>'correlationId' = ${oldest}
    `;
    const newest = await addToOutbox();

    const age = await oldestPendingSeconds();
    expect(age).toBeGreaterThanOrEqual(3600);
    expect(age).toBeLessThan(3660);

    app.start();
    await firstFor(oldest);
    await firstFor(newest);
    await drained();
    expect(await oldestPendingSeconds()).toBe(0);
  });

  test('reconnects when the broker stops answering', async () => {
    app.start();
    await firstFor(await addToOutbox());
    broker.freezeOpenConnections();

    try {
      await firstFor(await addToOutbox());
      await drained();
    } finally {
      await broker.dropConnections();
    }
  });

  test('does not pile up copies while the broker refuses publishers', async () => {
    app.start();
    await firstFor(await addToOutbox());
    await stack.rabbitmqctl('set_vm_memory_high_watermark', '0');

    try {
      const videoId = await addToOutbox();
      await Bun.sleep(5000);
      expect(await pendingMessages()).toBe(1);

      await stack.rabbitmqctl('set_vm_memory_high_watermark', '0.6');
      await firstFor(videoId);
      await drained();
      await Bun.sleep(500);
      expect((await receivedFor(videoId)).length).toBeLessThanOrEqual(2);
    } finally {
      await stack.rabbitmqctl('set_vm_memory_high_watermark', '0.6');
    }
  }, 20_000);

  test('keeps a message that no queue receives and publishes the others', async () => {
    await addToOutbox('cmd.video.unknown');
    const videoId = await addToOutbox();

    try {
      app.start();
      await firstFor(videoId);

      await waitFor(async () => (await pendingMessages()) === 1);
    } finally {
      await app.stop();
      await sql`DELETE FROM outbox WHERE routing_key = 'cmd.video.unknown'`;
    }
  });

  test('exposes NaN and the other metrics while Postgres is down', async () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {});
    await database.down();

    try {
      expect(await pendingMessages()).toBeNaN();
      expect(await oldestPendingSeconds()).toBeNaN();
      expect(
        await exposedValue('process_cpu_user_seconds_total'),
      ).toBeGreaterThan(0);
    } finally {
      await database.up();
      warn.mockRestore();
    }

    await waitFor(async () => (await oldestPendingSeconds()) === 0);
  });
});
