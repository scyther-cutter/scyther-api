import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import amqp, { type GetMessage } from 'amqplib';
import { processVideoCommand } from '@/domain/video/messages/process-video-command';
import { startTracing } from '@/observability/tracing';
import { createTestApp } from './support/app';
import { contractErrors } from './support/contracts';
import { aVideo } from './support/fakes';
import { startStack } from './support/stack';
import { videoClient } from './support/video-client';
import { waitFor } from './support/wait-for';

const { app, broker, request } = await createTestApp();
const { app: replica } = await createTestApp();
const stack = await startStack();
const { sql } = await import('@/container');
const { uploadedVideo, complete } = videoClient(request);

const tracing = startTracing('scyther-api-test');
const connection = await amqp.connect(stack.amqpUrl);
const channel = await connection.createChannel();
const { queue } = await channel.assertQueue('', { exclusive: true });
await channel.bindQueue(queue, 'scyther.events', 'cmd.video.process');

afterEach(() => Promise.all([app.stop(), replica.stop()]));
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

async function addToOutbox(routingKey = 'cmd.video.process') {
  const video = aVideo({ id: crypto.randomUUID() });
  const command = processVideoCommand(video, 'grace@example.com', new Date());
  await sql`
    INSERT INTO outbox (id, message_id, routing_key, payload)
    VALUES (
      ${Bun.randomUUIDv7()}, ${command.messageId}, ${routingKey},
      ${command}::jsonb
    )
  `;
  return video.id;
}

async function pendingMessages() {
  const exposed = await (await request('/metrics')).text();
  const [, value] =
    exposed.match(/^scyther_api_outbox_pending_messages (\S+)$/m) ?? [];
  return Number(value);
}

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
    const videoIds = await Promise.all(
      Array.from({ length: 300 }, () => addToOutbox()),
    );

    app.start();
    replica.start();
    await drained();

    const deliveries = await Promise.all(videoIds.map(receivedFor));
    expect(deliveries.every((messages) => messages.length === 1)).toBe(true);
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

      await broker.up();
      await firstFor(videoId);
      await drained();
      expect(await receivedFor(videoId)).toHaveLength(1);
    } finally {
      await broker.up().catch(() => {});
    }
  });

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
});
