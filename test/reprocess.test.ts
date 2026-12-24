import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import amqp from 'amqplib';
import { createTestApp } from './support/app';
import { contractErrors } from './support/contracts';
import { metricsReader } from './support/metrics';
import { startStack } from './support/stack';
import { videoClient } from './support/video-client';
import { waitFor } from './support/wait-for';
import { eventFor, type WorkerEventMessage } from './support/worker-events';

const { app, request } = await createTestApp();
const stack = await startStack();
const { sql } = await import('@/container');
const { post, signedIn, uploadedVideo, complete } = videoClient(request);

const exposedValue = metricsReader(request);
const queuedVideosTotal = () => exposedValue('scyther_api_videos_queued_total');

const connection = await amqp.connect(stack.amqpUrl);
const channel = await connection.createConfirmChannel();

afterEach(() => app.stop());
afterAll(() => connection.close());

const storedVideo = async (id: string) =>
  (await sql`SELECT * FROM videos WHERE id = ${id}`)[0];

const requestsFor = (id: string) =>
  sql`
    SELECT message_id, routing_key, payload, headers FROM outbox
    WHERE payload->>'correlationId' = ${id}
    ORDER BY created_at
  `;

const withStatus = (id: string, status: string) =>
  waitFor(async () => (await storedVideo(id)).status === status);

async function publish(event: WorkerEventMessage) {
  channel.publish(
    'scyther.events',
    event.type,
    Buffer.from(JSON.stringify(event)),
    { messageId: event.messageId, type: event.type },
  );
  await channel.waitForConfirms();
}

async function queuedVideo() {
  const video = await uploadedVideo();
  expect((await complete(video)).status).toBe(200);
  return { id: video.id, userId: video.user.id, token: video.user.token };
}

async function finishedVideo(name: 'completed' | 'failed') {
  const video = await queuedVideo();
  app.start();
  await publish(await eventFor(video, name));
  await withStatus(video.id, name === 'completed' ? 'COMPLETED' : 'FAILED');
  return video;
}

async function videoIn(
  status: string,
  { errorCode = null as string | null, expiresInMs = 60_000 } = {},
) {
  const video = await queuedVideo();
  await sql`
    UPDATE videos
    SET status = ${status}, error_code = ${errorCode},
        expires_at = ${new Date(Date.now() + expiresInMs)}
    WHERE id = ${video.id}
  `;
  return video;
}

const reprocess = (
  { id, token }: { id: string; token: string },
  body: unknown = {},
) => post(`/videos/${id}/reprocess`, body, token);

describe('POST /videos/:id/reprocess', () => {
  test('queues a completed video again with the requested fps and format', async () => {
    const video = await finishedVideo('completed');
    const before = await storedVideo(video.id);

    const response = await reprocess(video, { fps: 2.5, frameFormat: 'PNG' });

    expect(response.status).toBe(202);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      id: video.id,
      status: 'QUEUED',
      fps: 2.5,
      frameFormat: 'PNG',
      expiresAt: before.expires_at.toISOString(),
    });
    expect(body).not.toHaveProperty('frameCount');

    const stored = await storedVideo(video.id);
    expect(stored).toMatchObject({
      status: 'QUEUED',
      fps: '2.5',
      frame_format: 'PNG',
      reprocess_count: 1,
      expires_at: before.expires_at,
      started_at: null,
      completed_at: null,
      frame_count: null,
      duration_seconds: null,
      zip_key: null,
      zip_size_bytes: null,
      thumbnail_key: null,
    });
    expect(stored.queued_at.getTime()).toBeGreaterThan(
      before.queued_at.getTime(),
    );

    const requests = await requestsFor(video.id);
    expect(requests).toHaveLength(2);
    const [first, second] = requests;
    expect(second.message_id).not.toBe(first.message_id);
    expect(second.payload).toMatchObject({
      messageId: second.message_id,
      occurredAt: stored.queued_at.toISOString(),
      payload: {
        videoId: video.id,
        execution: 1,
        sourceKey: before.source_key,
        fps: 2.5,
        frameFormat: 'PNG',
      },
    });
    expect(
      contractErrors('cmd.video.process.v1.schema.json', second.payload),
    ).toEqual([]);
  });

  test('queues a failed video again with its current fps and format, without a body', async () => {
    const video = await finishedVideo('failed');

    const response = await request(`/videos/${video.id}/reprocess`, {
      method: 'POST',
      headers: { authorization: `Bearer ${video.token}` },
    });

    expect(response.status).toBe(202);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      status: 'QUEUED',
      fps: 0.5,
      frameFormat: 'JPEG',
    });
    expect(body).not.toHaveProperty('error');
    expect(await storedVideo(video.id)).toMatchObject({
      error_code: null,
      error_message: null,
    });
    const [, latest] = await requestsFor(video.id);
    expect(latest.payload.payload).toMatchObject({
      fps: 0.5,
      frameFormat: 'JPEG',
    });
  });

  test('discards the result of a repeated request of the previous execution', async () => {
    const video = await finishedVideo('completed');
    expect((await reprocess(video)).status).toBe(202);
    const { queued_at: queuedAt } = await storedVideo(video.id);
    const late = await eventFor(
      video,
      'completed',
      new Date(queuedAt.getTime() + 60_000),
    );
    const warn = spyOn(logger, 'warn');

    try {
      await publish(late);
      await waitFor(async () =>
        warn.mock.calls.some(([entry]) =>
          Bun.deepMatch(
            { videoId: video.id, reason: 'STALE_EVENT' },
            entry as Record<string, unknown>,
          ),
        ),
      );
    } finally {
      warn.mockRestore();
    }

    expect(await storedVideo(video.id)).toMatchObject({
      status: 'QUEUED',
      zip_key: null,
    });
    await publish(await eventFor({ ...video, execution: 1 }, 'completed'));
    await withStatus(video.id, 'COMPLETED');
  });

  test('creates a single request when asked twice at the same time', async () => {
    const video = await videoIn('COMPLETED');
    const before = await queuedVideosTotal();

    const responses = await Promise.all([reprocess(video), reprocess(video)]);

    expect(responses.map(({ status }) => status).toSorted()).toEqual([
      202, 409,
    ]);
    expect(await requestsFor(video.id)).toHaveLength(2);
    expect((await storedVideo(video.id)).reprocess_count).toBe(1);
    expect(await queuedVideosTotal()).toBe(before + 1);
  });

  test.each([
    ['PENDING_UPLOAD', null],
    ['QUEUED', null],
    ['PROCESSING', null],
    ['ABANDONED', null],
    ['FAILED', 'SIZE_MISMATCH'],
  ])(
    'answers 409 NOT_REPROCESSABLE for a video in %s (error %p)',
    async (status, errorCode) => {
      const video = await videoIn(status, { errorCode });
      const before = await queuedVideosTotal();

      const response = await reprocess(video);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: { code: 'NOT_REPROCESSABLE', message: expect.any(String) },
      });
      expect((await storedVideo(video.id)).status).toBe(status);
      expect(await requestsFor(video.id)).toHaveLength(1);
      expect(await queuedVideosTotal()).toBe(before);
    },
  );

  test.each(['EXPIRED', 'COMPLETED', 'FAILED'])(
    'answers 410 EXPIRED for a video in %s past its expiration',
    async (status) => {
      const video = await videoIn(status, { expiresInMs: -1 });
      const before = await queuedVideosTotal();

      const response = await reprocess(video);

      expect(response.status).toBe(410);
      expect(await response.json()).toEqual({
        error: { code: 'EXPIRED', message: expect.any(String) },
      });
      expect(await requestsFor(video.id)).toHaveLength(1);
      expect(await queuedVideosTotal()).toBe(before);
    },
  );

  test('answers 404 for the video of another user', async () => {
    const video = await videoIn('COMPLETED');
    const stranger = await signedIn();

    const response = await reprocess({ id: video.id, token: stranger.token });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: 'VIDEO_NOT_FOUND', message: expect.any(String) },
    });
    expect((await storedVideo(video.id)).status).toBe('COMPLETED');
  });

  test.each([{ fps: 0 }, { fps: 5.1 }, { fps: '2' }, { frameFormat: 'GIF' }])(
    'refuses %j with 422',
    async (body) => {
      const video = await videoIn('COMPLETED');

      const response = await reprocess(video, body);

      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        error: { code: 'VALIDATION_ERROR' },
      });
    },
  );

  test('requires a token', async () => {
    const response = await post(`/videos/${crypto.randomUUID()}/reprocess`, {});

    expect(response.status).toBe(401);
  });
});
