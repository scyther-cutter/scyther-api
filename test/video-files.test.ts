import { afterEach, describe, expect, test } from 'bun:test';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import amqp from 'amqplib';
import { createTestApp, publicEndpoint } from './support/app';
import { createS3Client, startStack } from './support/stack';
import { videoClient } from './support/video-client';
import { waitFor } from './support/wait-for';
import { eventFor } from './support/worker-events';

const { app, request } = await createTestApp();
const stack = await startStack();
const { sql } = await import('@/container');
const { signedIn, uploadedVideo, complete } = videoClient(request);
const s3 = createS3Client(stack.s3);

afterEach(async () => {
  await app.stop();
});

const get = (path: string, token: string) =>
  request(path, { headers: { authorization: `Bearer ${token}` } });

const keysOf = (userId: string, id: string) => ({
  zip: `outputs/${userId}/${id}/0/frames.zip`,
  thumbnail: `outputs/${userId}/${id}/0/thumb.jpg`,
});

async function storedVideo(
  status: string,
  expiresAt = new Date(Date.now() + 60_000),
  filename = 'aula1.mp4',
) {
  const { id: userId, token } = await signedIn();
  const id = Bun.randomUUIDv7();
  const keys = keysOf(userId, id);
  await sql`
    INSERT INTO videos (
      id, user_id, original_filename, content_type, size_bytes, fps,
      frame_format, status, source_key, zip_key, thumbnail_key, expires_at
    )
    VALUES (
      ${id}, ${userId}, ${filename}, 'video/mp4', 1000, 1, 'JPEG', ${status},
      'source', ${keys.zip}, ${keys.thumbnail}, ${expiresAt}
    )
  `;
  return { id, token, keys };
}

const store = (key: string, body: string) =>
  s3.send(
    new PutObjectCommand({ Bucket: stack.s3.bucket, Key: key, Body: body }),
  );

async function publishCompleted(
  video: { id: string; userId: string },
  keys: { zip: string; thumbnail: string },
) {
  const event = await eventFor(video, 'completed');
  event.payload.zipKey = keys.zip;
  event.payload.thumbnailKey = keys.thumbnail;
  const connection = await amqp.connect(stack.amqpUrl);
  const channel = await connection.createConfirmChannel();
  channel.publish(
    'scyther.events',
    event.type,
    Buffer.from(JSON.stringify(event)),
    { messageId: event.messageId, type: event.type },
  );
  await channel.waitForConfirms();
  await connection.close();
}

test('goes from sign up to the download of the frames', async () => {
  const video = await uploadedVideo();
  const { token, id: userId } = video.user;
  await complete(video);
  const keys = keysOf(userId, video.id);
  await store(keys.zip, 'zip with frames');
  await store(keys.thumbnail, 'thumbnail');
  app.start();

  await publishCompleted({ id: video.id, userId }, keys);
  await waitFor(async () => {
    const detail = await get(`/videos/${video.id}`, token);
    return ((await detail.json()) as { status: string }).status === 'COMPLETED';
  });

  for (const [path, content] of [
    ['download', 'zip with frames'],
    ['thumbnail', 'thumbnail'],
  ]) {
    const response = await get(`/videos/${video.id}/${path}`, token);
    expect(response.status).toBe(302);
    const file = await fetch(response.headers.get('location')!);
    expect(await file.text()).toBe(content!);
  }
}, 15_000);

test.each([
  ['aula 1.mp4', `filename="aula 1.zip"; filename*=UTF-8''aula%201.zip`],
  [
    'Lição "final"',
    `filename="Li__o _final_.zip"; filename*=UTF-8''Li%C3%A7%C3%A3o%20%22final%22.zip`,
  ],
])('names the zip of %p after the video', async (filename, names) => {
  const { id, token, keys } = await storedVideo(
    'COMPLETED',
    undefined,
    filename,
  );
  await store(keys.zip, 'zip with frames');

  const response = await get(`/videos/${id}/download`, token);

  const file = await fetch(response.headers.get('location')!);
  expect(file.status).toBe(200);
  expect(file.headers.get('content-disposition')).toBe(`attachment; ${names}`);
});

test('leaves the thumbnail without a download name', async () => {
  const { id, token, keys } = await storedVideo('COMPLETED');
  await store(keys.thumbnail, 'thumbnail');

  const response = await get(`/videos/${id}/thumbnail`, token);

  const file = await fetch(response.headers.get('location')!);
  expect(file.status).toBe(200);
  expect(file.headers.get('content-disposition')).toBeNull();
});

describe.each(['download', 'thumbnail'] as const)(
  'GET /videos/:id/%s',
  (path) => {
    test('redirects to the public endpoint, valid for 5 minutes', async () => {
      const { id, token, keys } = await storedVideo('COMPLETED');

      const response = await get(`/videos/${id}/${path}`, token);

      expect(response.status).toBe(302);
      expect(await response.text()).toBe('');
      const url = new URL(response.headers.get('location')!);
      expect(url.origin).toBe(publicEndpoint(stack.s3.endpoint));
      expect(url.pathname).toBe(
        `/${stack.s3.bucket}/${path === 'download' ? keys.zip : keys.thumbnail}`,
      );
      expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    });

    test('is counted as a redirect in the metrics', async () => {
      const { id, token } = await storedVideo('COMPLETED');

      await get(`/videos/${id}/${path}`, token);

      await waitFor(async () =>
        (await (await request('/metrics')).text()).includes(
          `route="/videos/:id/${path}",status_code="302"`,
        ),
      );
    });

    test.each([
      'PENDING_UPLOAD',
      'QUEUED',
      'PROCESSING',
      'FAILED',
      'ABANDONED',
    ])('answers 409 NOT_READY for a video in %s', async (status) => {
      const { id, token } = await storedVideo(status);

      const response = await get(`/videos/${id}/${path}`, token);

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: { code: 'NOT_READY', message: expect.any(String) },
      });
    });

    test.each([
      ['in EXPIRED', 'EXPIRED'],
      ['completed whose expiration has passed', 'COMPLETED'],
    ])('answers 410 EXPIRED for a video %s', async (_, status) => {
      const { id, token } = await storedVideo(status, new Date(Date.now() - 1));

      const response = await get(`/videos/${id}/${path}`, token);

      expect(response.status).toBe(410);
      expect(await response.json()).toEqual({
        error: { code: 'EXPIRED', message: expect.any(String) },
      });
    });
  },
);
