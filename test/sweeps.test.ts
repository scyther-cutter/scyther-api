import {
  afterEach,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  test,
} from 'bun:test';
import { ListPartsCommand } from '@aws-sdk/client-s3';
import { startTracing } from '@/observability/tracing';
import { createTestApp } from './support/app';
import { contractErrors } from './support/contracts';
import { metricsReader } from './support/metrics';
import { startReplica } from './support/replica';
import { createS3Client, startStack } from './support/stack';
import { videoClient } from './support/video-client';
import { waitFor } from './support/wait-for';

const { app, request } = await createTestApp();
const stack = await startStack();
const { objectStorage, sql } = await import('@/container');
const { uploadedVideo, complete } = videoClient(request);
const exposedValue = metricsReader(request);

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

const advance = (ms: number) => setSystemTime(new Date(Date.now() + ms));

const s3AcceptsTheClock = () =>
  objectStorage.findObject('missing').then(
    () => true,
    () => false,
  );

const discardUploadsOfOtherTests = () =>
  sql`DELETE FROM videos WHERE status = 'PENDING_UPLOAD'`;

beforeEach(async () => {
  await discardUploadsOfOtherTests();
});

afterEach(async () => {
  setSystemTime();
  await waitFor(s3AcceptsTheClock);
});

const storedVideo = async (id: string) =>
  (await sql`SELECT * FROM videos WHERE id = ${id}`)[0];

describe('stale uploads', () => {
  test('abandons an upload never confirmed in 24 h and discards its parts', async () => {
    const { id, source } = await uploadedVideo();
    const { upload_id: UploadId } = await storedVideo(id);
    const listParts = () =>
      createS3Client(stack.s3).send(
        new ListPartsCommand({ ...source, UploadId }),
      );
    expect((await listParts()).Parts).toHaveLength(1);

    advance(24 * hourMs + minuteMs);
    expect(await app.jobs.abandonStaleUploads.runOnce()).toBe('executed');

    expect((await storedVideo(id)).status).toBe('ABANDONED');
    setSystemTime();
    await expect(listParts()).rejects.toMatchObject({ name: 'NoSuchUpload' });
  });

  test('keeps an upload started less than 24 h ago', async () => {
    const { id } = await uploadedVideo();

    advance(24 * hourMs - minuteMs);
    await app.jobs.abandonStaleUploads.runOnce();

    expect((await storedVideo(id)).status).toBe('PENDING_UPLOAD');
  });
});

async function queuedVideo() {
  const video = await uploadedVideo();
  expect((await complete(video)).status).toBe(200);
  return video;
}

describe('expired videos', () => {
  test.each(['COMPLETED', 'FAILED'])(
    'expires a %s video 7 days after its upload',
    async (status) => {
      const { id } = await queuedVideo();
      await sql`UPDATE videos SET status = ${status} WHERE id = ${id}`;

      advance(7 * dayMs - minuteMs);
      await app.jobs.expireVideos.runOnce();
      expect((await storedVideo(id)).status).toBe(status);

      advance(2 * minuteMs);
      await app.jobs.expireVideos.runOnce();
      expect((await storedVideo(id)).status).toBe('EXPIRED');
    },
  );

  test.each(['QUEUED', 'PROCESSING'])(
    'does not expire a %s video',
    async (status) => {
      const { id } = await queuedVideo();
      await sql`UPDATE videos SET status = ${status} WHERE id = ${id}`;

      advance(8 * dayMs);
      await app.jobs.expireVideos.runOnce();

      expect((await storedVideo(id)).status).toBe(status);
    },
  );
});

const requestsFor = async (videoId: string) =>
  (await sql`
    SELECT * FROM outbox
    WHERE payload->>'correlationId' = ${videoId}
    ORDER BY created_at
  `) as {
    message_id: string;
    payload: {
      messageId: string;
      occurredAt: string;
      payload: { execution: number };
    };
    headers: Record<string, string>;
    published_at: Date | null;
  }[];

const markPublished = (videoId: string) => sql`
  UPDATE outbox SET published_at = ${new Date()}
  WHERE payload->>'correlationId' = ${videoId} AND published_at IS NULL
`;

async function requestedVideo() {
  const video = await queuedVideo();
  await markPublished(video.id);
  return video;
}

describe('videos stuck in the queue', () => {
  test('waits for a request that is still in the outbox, and 30 min after it leaves', async () => {
    const { id } = await queuedVideo();

    advance(3 * hourMs);
    await app.jobs.requeueStuckVideos.runOnce();
    expect(await requestsFor(id)).toHaveLength(1);

    await markPublished(id);
    advance(29 * minuteMs);
    await app.jobs.requeueStuckVideos.runOnce();
    expect(await requestsFor(id)).toHaveLength(1);

    advance(2 * minuteMs);
    await app.jobs.requeueStuckVideos.runOnce();
    expect(await requestsFor(id)).toHaveLength(2);
  });

  test('requests the processing again after 30 min without processing-started', async () => {
    const tracing = startTracing('scyther-api-test');
    try {
      const { id } = await requestedVideo();
      const before = await storedVideo(id);
      const queuedVideosTotal = await exposedValue(
        'scyther_api_videos_queued_total',
      );

      advance(31 * minuteMs);
      await app.jobs.requeueStuckVideos.runOnce();

      const requests = await requestsFor(id);
      expect(requests).toHaveLength(2);
      const [first, second] = requests;
      expect(second!.message_id).not.toBe(first!.message_id);
      expect(second!.payload.messageId).toBe(second!.message_id);
      expect(
        contractErrors('cmd.video.process.v1.schema.json', second!.payload),
      ).toEqual([]);
      expect(second!.headers.traceparent).toMatch(/^00-/);
      expect(second!.published_at).toBeNull();
      expect(await storedVideo(id)).toEqual({
        ...before,
        updated_at: expect.any(Date),
      });
      expect(await exposedValue('scyther_api_videos_queued_total')).toBe(
        queuedVideosTotal,
      );
    } finally {
      await tracing.shutdown();
    }
  });

  test('keeps the execution of a reprocessed video in the new request', async () => {
    const { id } = await requestedVideo();
    await sql`UPDATE videos SET reprocess_count = 2 WHERE id = ${id}`;

    advance(31 * minuteMs);
    await app.jobs.requeueStuckVideos.runOnce();

    const [, second] = await requestsFor(id);
    expect(second!.payload.payload.execution).toBe(2);
  });

  test('requests it once per 30 min, however often the sweep runs', async () => {
    const { id } = await requestedVideo();

    advance(31 * minuteMs);
    await app.jobs.requeueStuckVideos.runOnce();
    await markPublished(id);
    advance(29 * minuteMs);
    await app.jobs.requeueStuckVideos.runOnce();
    expect(await requestsFor(id)).toHaveLength(2);

    advance(2 * minuteMs);
    await app.jobs.requeueStuckVideos.runOnce();
    expect(await requestsFor(id)).toHaveLength(3);
  });

  test('leaves alone a video queued for less than 30 min', async () => {
    const { id } = await requestedVideo();

    advance(29 * minuteMs);
    await app.jobs.requeueStuckVideos.runOnce();

    expect(await requestsFor(id)).toHaveLength(1);
  });

  test('leaves alone a video that is already processing', async () => {
    const { id } = await requestedVideo();
    await sql`UPDATE videos SET status = 'PROCESSING' WHERE id = ${id}`;

    advance(31 * minuteMs);
    await app.jobs.requeueStuckVideos.runOnce();

    expect(await requestsFor(id)).toHaveLength(1);
  });
});

async function processedEvent() {
  const messageId = crypto.randomUUID();
  await sql`INSERT INTO processed_events (message_id) VALUES (${messageId})`;
  return messageId;
}

const isRecorded = async (messageId: string) =>
  (await sql`SELECT 1 FROM processed_events WHERE message_id = ${messageId}`)
    .length === 1;

describe('old messages', () => {
  test('deletes published requests and processed events after 7 days', async () => {
    const { id } = await queuedVideo();
    await sql`
      UPDATE outbox SET published_at = now()
      WHERE payload->>'correlationId' = ${id}
    `;
    const messageId = await processedEvent();

    advance(7 * dayMs - minuteMs);
    await app.jobs.pruneMessages.runOnce();
    expect(await requestsFor(id)).toHaveLength(1);
    expect(await isRecorded(messageId)).toBe(true);

    advance(2 * minuteMs);
    await app.jobs.pruneMessages.runOnce();
    expect(await requestsFor(id)).toHaveLength(0);
    expect(await isRecorded(messageId)).toBe(false);
  });

  test('never deletes a request that was not published', async () => {
    const { id } = await queuedVideo();

    advance(30 * dayMs);
    await app.jobs.pruneMessages.runOnce();

    expect(await requestsFor(id)).toHaveLength(1);
  });
});

describe('with two replicas', () => {
  const cases = [
    ['abandonStaleUploads', uploadedVideo, 'videos'],
    ['expireVideos', failedVideo, 'videos'],
    ['requeueStuckVideos', requestedVideo, 'videos'],
    ['pruneMessages', publishedRequest, 'outbox'],
  ] as const;

  async function failedVideo() {
    const video = await queuedVideo();
    await sql`UPDATE videos SET status = 'FAILED' WHERE id = ${video.id}`;
    return video;
  }

  async function publishedRequest() {
    const video = await queuedVideo();
    const [request] = await requestsFor(video.id);
    const [published] = await sql`
      UPDATE outbox SET published_at = now()
      WHERE message_id = ${request!.message_id}
      RETURNING id
    `;
    return published as { id: string };
  }

  async function holdRow(table: string, id: string) {
    const held = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const holding = sql.begin(async (tx) => {
      await tx`SELECT 1 FROM ${tx(table)} WHERE id = ${id} FOR UPDATE`;
      held.resolve();
      await released.promise;
    });
    await held.promise;
    return async () => {
      released.resolve();
      await holding;
    };
  }

  test.each(cases)(
    'only one runs %s at a time',
    async (name, arrange, table) => {
      const { app: replica } = await createTestApp();
      const { id } = await arrange();
      advance(8 * dayMs);
      const release = await holdRow(table, id);

      const rounds = [app, replica].map(({ jobs }) => jobs[name].runOnce());
      try {
        expect(await Promise.race(rounds)).toBe('skipped');
      } finally {
        await release();
      }

      expect((await Promise.all(rounds)).toSorted()).toEqual([
        'executed',
        'skipped',
      ]);
    },
  );
});

test('sweeps periodically while the application runs', async () => {
  const { id } = await queuedVideo();
  await sql`
    UPDATE videos SET status = 'FAILED', expires_at = now() WHERE id = ${id}
  `;
  const replica = await startReplica({ SWEEP_INTERVAL_MS: '50' });

  try {
    await waitFor(async () => (await storedVideo(id)).status === 'EXPIRED');
  } finally {
    replica.process.kill('SIGTERM');
  }

  expect(await replica.process.exited).toBe(0);
});
