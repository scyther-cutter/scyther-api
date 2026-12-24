import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test';
import {
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import logger from '@lucas-pmelo/logger';
import amqp from 'amqplib';
import { createTestApp } from './support/app';
import { createS3Client, startStack } from './support/stack';
import { videoClient } from './support/video-client';
import { waitFor } from './support/wait-for';
import { eventFor } from './support/worker-events';

const { app, request } = await createTestApp();
const stack = await startStack();
const { objectStorage, sql } = await import('@/container');
const { post, signedIn, uploadedVideo, complete } = videoClient(request);
const s3 = createS3Client(stack.s3);
const bucket = stack.s3.bucket;

const connection = await amqp.connect(stack.amqpUrl);
const channel = await connection.createConfirmChannel();

afterEach(() => app.stop());
afterAll(() => connection.close());

type OwnedVideo = { id: string; userId: string; token: string };

async function pendingVideo() {
  const upload = await uploadedVideo();
  const { id: userId, token } = upload.user;
  return { id: upload.id, userId, token, upload };
}

async function videoIn(status: string) {
  const video = await pendingVideo();
  expect((await complete(video.upload)).status).toBe(200);
  await sql`UPDATE videos SET status = ${status} WHERE id = ${video.id}`;
  return video;
}

const storeOutputs = ({ id, userId }: OwnedVideo) =>
  Promise.all(
    ['frames.zip', 'thumb.jpg'].map((name) =>
      s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: `outputs/${userId}/${id}/0/${name}`,
          Body: name,
        }),
      ),
    ),
  );

async function storedFiles({ id, userId }: OwnedVideo) {
  const listed = await Promise.all(
    ['uploads', 'outputs'].map((folder) =>
      s3.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: `${folder}/${userId}/${id}/`,
        }),
      ),
    ),
  );
  return listed.flatMap(({ Contents = [] }) =>
    Contents.map(({ Key }) => Key!.split('/').at(-1)!),
  );
}

async function openUploads({ id, userId }: OwnedVideo) {
  const { Uploads = [] } = await s3.send(
    new ListMultipartUploadsCommand({
      Bucket: bucket,
      Prefix: `uploads/${userId}/${id}/`,
    }),
  );
  return Uploads.length;
}

const remove = (id: string, token?: string) =>
  request(`/videos/${id}`, {
    method: 'DELETE',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

const get = (path: string, { token }: OwnedVideo) =>
  request(path, { headers: { authorization: `Bearer ${token}` } });

async function listedIds(video: OwnedVideo) {
  const { items } = (await (await get('/videos', video)).json()) as {
    items: { id: string }[];
  };
  return items.map(({ id }) => id);
}

describe('DELETE /videos/:id', () => {
  test.each(['COMPLETED', 'FAILED', 'EXPIRED'])(
    'deletes a video in %s and its files',
    async (status) => {
      const video = await videoIn(status);
      await storeOutputs(video);
      expect(await storedFiles(video)).toEqual([
        'source',
        'frames.zip',
        'thumb.jpg',
      ]);

      const response = await remove(video.id, video.token);

      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
      expect(await storedFiles(video)).toEqual([]);
      expect(await listedIds(video)).toEqual([]);
      expect((await get(`/videos/${video.id}`, video)).status).toBe(404);
    },
  );

  test.each(['FAILED', 'ABANDONED'])(
    'ignores the files that a video in %s does not have',
    async (status) => {
      const video = await pendingVideo();
      await objectStorage.abortMultipartUpload(
        `uploads/${video.userId}/${video.id}/source`,
        await uploadIdOf(video.id),
      );
      await sql`UPDATE videos SET status = ${status} WHERE id = ${video.id}`;

      expect((await remove(video.id, video.token)).status).toBe(204);
      expect(await listedIds(video)).toEqual([]);
    },
  );

  test('aborts the upload of a video in PENDING_UPLOAD', async () => {
    const video = await pendingVideo();
    expect(await openUploads(video)).toBe(1);

    expect((await remove(video.id, video.token)).status).toBe(204);

    expect(await openUploads(video)).toBe(0);
    expect((await complete(video.upload)).status).toBe(404);
  });

  test.each(['QUEUED', 'PROCESSING'])(
    'answers 409 VIDEO_ACTIVE for a video in %s',
    async (status) => {
      const video = await videoIn(status);

      const response = await remove(video.id, video.token);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: { code: 'VIDEO_ACTIVE', message: expect.any(String) },
      });
      expect(await storedFiles(video)).toEqual(['source']);
      expect(await listedIds(video)).toEqual([video.id]);
    },
  );

  test('answers 404 for the video of another user', async () => {
    const video = await videoIn('COMPLETED');
    const stranger = await signedIn();

    const response = await remove(video.id, stranger.token);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: 'VIDEO_NOT_FOUND', message: expect.any(String) },
    });
    expect(await storedFiles(video)).toEqual(['source']);
    expect(await listedIds(video)).toEqual([video.id]);
  });

  test('keeps the video when S3 fails, so it can be deleted again', async () => {
    const video = await videoIn('COMPLETED');
    const deleteObject = spyOn(
      objectStorage,
      'deleteObject',
    ).mockRejectedValueOnce(new Error('S3 is down'));

    try {
      expect((await remove(video.id, video.token)).status).toBe(500);
    } finally {
      deleteObject.mockRestore();
    }

    expect(await listedIds(video)).toEqual([video.id]);
    expect((await remove(video.id, video.token)).status).toBe(204);
    expect(await storedFiles(video)).toEqual([]);
  });

  test('does not let a video be reprocessed while its files are deleted', async () => {
    const video = await videoIn('COMPLETED');
    const deleting = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const original = objectStorage.deleteObject.bind(objectStorage);
    const deleteObject = spyOn(
      objectStorage,
      'deleteObject',
    ).mockImplementation(async (key) => {
      deleting.resolve();
      await release.promise;
      return original(key);
    });

    try {
      const deletion = remove(video.id, video.token);
      await deleting.promise;
      const reprocessing = post(
        `/videos/${video.id}/reprocess`,
        {},
        video.token,
      );
      await Bun.sleep(100);
      release.resolve();

      expect((await deletion).status).toBe(204);
      expect((await reprocessing).status).toBe(404);
    } finally {
      release.resolve();
      deleteObject.mockRestore();
    }
  });

  test('acknowledges and logs a worker event that arrives after the deletion', async () => {
    const video = await videoIn('FAILED');
    expect((await remove(video.id, video.token)).status).toBe(204);
    const event = await eventFor(video, 'completed');
    const warn = spyOn(logger, 'warn');
    app.start();

    try {
      channel.publish(
        'scyther.events',
        event.type,
        Buffer.from(JSON.stringify(event)),
        { messageId: event.messageId, type: event.type },
      );
      await channel.waitForConfirms();
      await waitFor(async () =>
        warn.mock.calls.some(([entry]) =>
          Bun.deepMatch(
            { videoId: video.id, reason: 'VIDEO_NOT_FOUND' },
            entry as Record<string, unknown>,
          ),
        ),
      );
    } finally {
      warn.mockRestore();
    }

    await app.stop();
    const { messageCount } = await channel.checkQueue('scyther-api.inbox');
    expect(messageCount).toBe(0);
    expect(await listedIds(video)).toEqual([]);
  });

  test('requires a token', async () => {
    expect((await remove(crypto.randomUUID())).status).toBe(401);
  });
});

async function uploadIdOf(id: string): Promise<string> {
  const [row] = await sql`SELECT upload_id FROM videos WHERE id = ${id}`;
  return row.upload_id;
}
