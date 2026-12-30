import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { createTestApp } from './support/app';
import { expectError } from './support/expect-error';
import {
  type CreatedVideo,
  MiB,
  validVideo,
  videoClient,
} from './support/video-client';

const { request } = await createTestApp();
const { sql } = await import('@/container');
afterEach(() => setSystemTime());

const { post, signedIn } = videoClient(request);

type Upload = CreatedVideo['upload'];

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60 * 1000);

const send = async (url: string, body: Uint8Array<ArrayBuffer>) => {
  const { status, headers } = await fetch(url, { method: 'PUT', body });
  return { status, etag: headers.get('etag') };
};

async function createdVideo(sizeBytes: number) {
  const user = await signedIn();
  const response = await post(
    '/videos',
    { ...validVideo, sizeBytes },
    user.token,
  );
  const { video, upload } = (await response.json()) as CreatedVideo;
  return { id: video.id, upload, user };
}

const renew = (
  { id, user }: Awaited<ReturnType<typeof createdVideo>>,
  partNumbers: unknown,
  token = user.token,
) => post(`/videos/${id}/parts`, { partNumbers }, token);

describe('POST /videos/:id/parts', () => {
  test('completes the upload with a part sent through a renewed URL', async () => {
    const file = new Uint8Array(17 * MiB).fill(7);
    const video = await createdVideo(file.length);
    const { partSize, parts } = video.upload;
    const first = await send(parts[0]!.url, file.slice(0, partSize));

    const response = await renew(video, [2]);

    expect(response.status).toBe(200);
    const renewed = (await response.json()) as Upload;
    expect(renewed).toEqual({
      partSize: 16_777_216,
      parts: [{ partNumber: 2, url: expect.any(String) }],
    });
    const second = await send(renewed.parts[0]!.url, file.slice(partSize));
    const completed = await post(
      `/videos/${video.id}/complete`,
      {
        parts: [
          { partNumber: 1, etag: first.etag },
          { partNumber: 2, etag: second.etag },
        ],
      },
      video.user.token,
    );
    expect(completed.status).toBe(200);
    expect(await completed.json()).toMatchObject({ status: 'QUEUED' });
  });

  test('replaces a URL that expired after 15 minutes', async () => {
    const video = await createdVideo(1000);
    const file = new Uint8Array(1000);
    const renewedUrl = async () => {
      const response = await renew(video, [1]);
      return ((await response.json()) as Upload).parts[0]!.url;
    };
    setSystemTime(minutesAgo(16));
    const expired = await renewedUrl();
    setSystemTime();
    expect(await send(expired, file)).toMatchObject({ status: 403 });

    expect(await send(await renewedUrl(), file)).toMatchObject({ status: 200 });
  });

  test('refuses a video that is no longer waiting for upload', async () => {
    const video = await createdVideo(1000);
    await sql`UPDATE videos SET status = 'ABANDONED' WHERE id = ${video.id}`;

    await expectError(await renew(video, [1]), 409, 'UPLOAD_EXPIRED');
  });

  test('hides the video of another user', async () => {
    const video = await createdVideo(1000);
    const stranger = await signedIn();

    await expectError(
      await renew(video, [1], stranger.token),
      404,
      'VIDEO_NOT_FOUND',
    );
    await expectError(
      await renew({ ...video, id: crypto.randomUUID() }, [1]),
      404,
      'VIDEO_NOT_FOUND',
    );
  });

  test.each([
    ['no parts', []],
    ['a repeated part', [1, 1]],
    ['part number 0', [0]],
    ['a part beyond the last one', [2]],
    ['a missing list', undefined],
  ])('refuses %s', async (_, partNumbers) => {
    const video = await createdVideo(1000);

    await expectError(await renew(video, partNumbers), 422, 'VALIDATION_ERROR');
  });

  test('refuses a request without a token', async () => {
    const response = await post(`/videos/${crypto.randomUUID()}/parts`, {
      partNumbers: [1],
    });

    await expectError(response, 401, 'UNAUTHORIZED');
  });
});
