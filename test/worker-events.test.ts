import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from 'bun:test';
import logger from '@lucas-pmelo/logger';
import amqp, { type GetMessage } from 'amqplib';
import { RedisClient } from 'bun';
import { startTracing } from '@/observability/tracing';
import { createTestApp } from './support/app';
import { startStack } from './support/stack';
import { waitFor } from './support/wait-for';
import {
  eventFor,
  exampleOf,
  type WorkerEventMessage,
} from './support/worker-events';

const { app, broker, database, redis, request } = await createTestApp();
const stack = await startStack();
const { sql } = await import('@/container');

const connection = await amqp.connect(stack.amqpUrl);
const channel = await connection.createConfirmChannel();

const info = spyOn(logger, 'info');
const warn = spyOn(logger, 'warn');
const error = spyOn(logger, 'error');

beforeEach(() => {
  for (const log of [info, warn, error]) log.mockClear();
});
afterEach(() => app.stop());
afterAll(async () => {
  for (const log of [info, warn, error]) log.mockRestore();
  await connection.close();
});

const logged = (log: typeof info, entry: Record<string, unknown>) =>
  waitFor(async () =>
    log.mock.calls.some(([actual]) =>
      Bun.deepMatch(entry, actual as Record<string, unknown>),
    ),
  );

const queuedAt = new Date('2026-12-01T14:03:12.481Z');

async function queuedVideo({
  id = crypto.randomUUID() as string,
  userId = crypto.randomUUID() as string,
} = {}) {
  await sql`DELETE FROM videos WHERE id = ${id}`;
  await sql`
    INSERT INTO users (id, name, email, password_hash)
    VALUES (${userId}, 'Grace Hopper', ${`${userId}@example.com`}, 'hash')
    ON CONFLICT DO NOTHING
  `;
  await sql`
    INSERT INTO videos (
      id, user_id, original_filename, content_type, size_bytes, fps,
      frame_format, status, source_key, upload_id, queued_at
    )
    VALUES (
      ${id}, ${userId}, 'aula1.mp4', 'video/mp4', 1000, 1, 'JPEG', 'QUEUED',
      ${`uploads/${userId}/${id}/source`}, 'upload', ${queuedAt}
    )
  `;
  return { id, userId };
}

const storedVideo = async (id: string) =>
  (await sql`SELECT * FROM videos WHERE id = ${id}`)[0];

const inbox = 'scyther-api.inbox';

async function takeFrom(queue: string, messageId: string) {
  const others: GetMessage[] = [];
  const found = await waitFor(async () => {
    const message = await channel.get(queue);
    if (!message) return false;
    if (message.properties.messageId === messageId) return message;
    others.push(message);
    return false;
  }, 10_000);
  channel.ack(found);
  for (const message of others) channel.nack(message);
  return found;
}

async function metric(name: string) {
  const exposed = await (await request('/metrics')).text();
  const line = exposed
    .split('\n')
    .find((candidate) => candidate.startsWith(`${name} `));
  return Number(line?.split(' ').at(-1) ?? 0);
}

const withStatus = (id: string, status: string) =>
  waitFor(async () => {
    const video = await storedVideo(id);
    return video.status === status && video;
  });

async function publish(
  event: WorkerEventMessage,
  headers: Record<string, unknown> = {},
) {
  channel.publish(
    'scyther.events',
    event.type,
    Buffer.from(JSON.stringify(event)),
    {
      contentType: 'application/json',
      persistent: true,
      messageId: event.messageId,
      type: event.type,
      correlationId: event.correlationId,
      headers,
    },
  );
  await channel.waitForConfirms();
}

describe('worker events', () => {
  test.each([
    [
      'processing-started',
      'PROCESSING',
      { started_at: new Date('2026-12-01T14:03:13.020Z') },
    ],
    [
      'completed',
      'COMPLETED',
      {
        completed_at: new Date('2026-12-01T14:04:40.337Z'),
        frame_count: 312,
        duration_seconds: '312.4',
        zip_key:
          'outputs/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d/3f6c1e2a-8b4d-4c1f-9a7e-2d5b6c8e9f01/0/frames.zip',
        zip_size_bytes: '50331648',
        thumbnail_key:
          'outputs/7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d/3f6c1e2a-8b4d-4c1f-9a7e-2d5b6c8e9f01/0/thumb.jpg',
      },
    ],
    [
      'failed',
      'FAILED',
      {
        error_code: 'INVALID_MEDIA',
        error_message: 'O arquivo enviado não é um vídeo válido.',
      },
    ],
  ] as const)(
    'the %s example of the contract takes the video to %s',
    async (name, status, expected) => {
      const event = await exampleOf(name);
      const { videoId, userId } = event.payload;
      await queuedVideo({ id: videoId, userId });
      app.start();

      await publish(event);

      expect(await withStatus(videoId, status)).toMatchObject(expected);
    },
  );

  test('applies an event delivered twice only once', async () => {
    const video = await queuedVideo();
    const event = await eventFor(video, 'completed');
    app.start();
    await publish(event);
    await withStatus(video.id, 'COMPLETED');
    await sql`UPDATE videos SET status = 'QUEUED' WHERE id = ${video.id}`;

    await publish(event);
    await logged(info, {
      message: 'Duplicate worker event ignored',
      messageId: event.messageId,
    });

    expect((await storedVideo(video.id)).status).toBe('QUEUED');
  });

  test('discards an event without the execution that occurred before the video was queued', async () => {
    const video = await queuedVideo();
    const name = 'scyther_api_events_discarded_total{reason="STALE_EVENT"}';
    const before = await metric(name);
    app.start();

    const event = await eventFor(
      video,
      'completed',
      new Date(queuedAt.getTime() - 1),
    );
    delete event.payload.execution;

    await publish(event);
    await logged(warn, {
      message: 'Worker event discarded',
      videoId: video.id,
      reason: 'STALE_EVENT',
    });

    expect((await storedVideo(video.id)).status).toBe('QUEUED');
    expect(await metric(name)).toBe(before + 1);
  });

  test('discards processing-started after COMPLETED', async () => {
    const video = await queuedVideo();
    const name =
      'scyther_api_events_discarded_total{reason="INVALID_TRANSITION"}';
    const before = await metric(name);
    app.start();
    await publish(await eventFor(video, 'completed'));
    await withStatus(video.id, 'COMPLETED');

    await publish(await eventFor(video, 'processing-started'));
    await logged(warn, {
      message: 'Worker event discarded',
      videoId: video.id,
      reason: 'INVALID_TRANSITION',
    });

    expect((await storedVideo(video.id)).status).toBe('COMPLETED');
    expect(await metric(name)).toBe(before + 1);
  });

  test('acknowledges and logs an event for a video that does not exist', async () => {
    const event = await eventFor(
      { id: crypto.randomUUID(), userId: crypto.randomUUID() },
      'completed',
    );
    app.start();

    await publish(event);
    await logged(warn, {
      message: 'Worker event discarded',
      videoId: event.payload.videoId,
      reason: 'VIDEO_NOT_FOUND',
    });

    await app.stop();
    expect((await channel.checkQueue(inbox)).messageCount).toBe(0);
  });

  test('counts completed and failed videos', async () => {
    const completed = await metric('scyther_api_videos_completed_total');
    const failed = await metric('scyther_api_videos_failed_total');
    const [first, second] = [await queuedVideo(), await queuedVideo()];
    app.start();

    await publish(await eventFor(first, 'completed'));
    await publish(await eventFor(second, 'failed'));

    await waitFor(
      async () =>
        (await metric('scyther_api_videos_completed_total')) ===
          completed + 1 &&
        (await metric('scyther_api_videos_failed_total')) === failed + 1,
    );
  });

  test('sends a malformed message straight to the DLQ', async () => {
    const event = await eventFor(await queuedVideo(), 'completed');
    const { zipKey: _, ...payload } = event.payload;
    app.start();

    await publish({ ...event, payload } as WorkerEventMessage);

    const dead = await takeFrom(`${inbox}.dlq`, event.messageId);
    expect(dead.properties.headers).not.toHaveProperty('x-api-attempt');
  });

  test('goes through the wait queues to the DLQ while Postgres is down', async () => {
    const event = await eventFor(await queuedVideo(), 'completed');
    app.start();
    await database.down();

    try {
      await publish(event);
      const second = await takeFrom(`${inbox}.retry.5s`, event.messageId);
      expect(second.properties.headers).toMatchObject({ 'x-api-attempt': 2 });
      expect(second.content.toString()).toBe(JSON.stringify(event));
      expect(second.properties).toMatchObject({
        contentType: 'application/json',
        deliveryMode: 2,
        type: event.type,
        correlationId: event.correlationId,
      });

      await publish(event, { 'x-api-attempt': 2 });
      const third = await takeFrom(`${inbox}.retry.30s`, event.messageId);
      expect(third.properties.headers).toMatchObject({ 'x-api-attempt': 3 });
      expect(third.content.toString()).toBe(JSON.stringify(event));

      await publish(event, { 'x-api-attempt': 3 });
      const dead = await takeFrom(`${inbox}.dlq`, event.messageId);
      expect(dead.properties.headers).toMatchObject({ 'x-api-attempt': 3 });
      expect(dead.content.toString()).toBe(JSON.stringify(event));
    } finally {
      await database.up();
    }
  }, 40_000);

  test('applies the event of the wait queue once Postgres is back', async () => {
    const video = await queuedVideo();
    app.start();
    await database.down();

    try {
      await publish(await eventFor(video, 'completed'));
      await logged(warn, {
        message: 'Worker event scheduled for retry',
        videoId: video.id,
        attempt: 1,
      });
    } finally {
      await database.up();
    }

    const statusOnceReconnected = () =>
      storedVideo(video.id).then(
        ({ status }) => status,
        () => undefined,
      );
    await waitFor(
      async () => (await statusOnceReconnected()) === 'COMPLETED',
      10_000,
    );
  }, 20_000);

  test('announces the new status on the channel of the user', async () => {
    const video = await queuedVideo();
    const subscriber = new RedisClient(stack.redisUrl);
    const received: string[] = [];
    await subscriber.subscribe(`user:${video.userId}:videos`, (message) => {
      received.push(message);
    });
    app.start();

    try {
      await publish(await eventFor(video, 'processing-started'));
      await waitFor(async () => received.length > 0);
      expect(JSON.parse(received[0]!)).toMatchObject({
        id: video.id,
        filename: 'aula1.mp4',
        status: 'PROCESSING',
      });
    } finally {
      subscriber.close();
    }
  });

  test('still applies events while Redis is down', async () => {
    const [first, second] = [await queuedVideo(), await queuedVideo()];
    app.start();
    await publish(await eventFor(first, 'completed'));
    await withStatus(first.id, 'COMPLETED');
    await redis.down();

    try {
      await publish(await eventFor(second, 'completed'));
      await logged(warn, {
        message: 'Video status not published',
        videoId: second.id,
      });
      expect((await storedVideo(second.id)).status).toBe('COMPLETED');
    } finally {
      await redis.up();
    }
    await app.stop();
    expect((await channel.checkQueue(inbox)).messageCount).toBe(0);
  });

  test('consumes again after losing the broker', async () => {
    const video = await queuedVideo();
    app.start();
    await logged(info, { message: 'Consuming' });
    await broker.down();
    await publish(await eventFor(video, 'completed'));
    await broker.up();

    await withStatus(video.id, 'COMPLETED');
  }, 10_000);

  test('continues the trace of the worker', async () => {
    const spans: { name: string; traceId: string; parentId?: string }[] = [];
    const tracing = startTracing('scyther-api-test', {
      exporter: {
        export(exported, done) {
          for (const span of exported) {
            spans.push({
              name: span.name,
              traceId: span.spanContext().traceId,
              parentId: span.parentSpanContext?.spanId,
            });
          }
          done({ code: 0 });
        },
        shutdown: async () => {},
      },
    });
    const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
    const video = await queuedVideo();
    app.start();

    try {
      await publish(await eventFor(video, 'completed'), {
        traceparent: `00-${traceId}-00f067aa0ba902b7-01`,
      });
      await waitFor(async () => spans.length > 0);
      expect(spans).toContainEqual({
        name: 'evt.video.completed process',
        traceId,
        parentId: '00f067aa0ba902b7',
      });
    } finally {
      await app.stop();
      await tracing.shutdown();
    }
  });
});
