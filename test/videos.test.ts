import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import {
  CompleteMultipartUploadCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { createTestApp, publicEndpoint } from './support/app';
import { createS3Client, startStack } from './support/stack';

const { request } = await createTestApp();
const stack = await startStack();
const { sql } = await import('@/container');
afterEach(() => setSystemTime());

const MiB = 1024 * 1024;

type CreatedVideo = {
  video: { id: string; status: string };
  upload: { partSize: number; parts: { partNumber: number; url: string }[] };
};

const post = (path: string, body: unknown, token?: string) =>
  request(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });

let sequence = 0;

async function signedIn() {
  const credentials = {
    email: `uploader${++sequence}@example.com`,
    password: 'correct horse',
  };
  const registered = await post('/auth/register', {
    name: 'Grace Hopper',
    ...credentials,
  });
  const { id } = (await registered.json()) as { id: string };
  const login = await post('/auth/login', credentials);
  const { token } = (await login.json()) as { token: string };
  return { id, token };
}

const validVideo = {
  filename: 'holiday.mp4',
  sizeBytes: 5 * MiB,
  contentType: 'video/mp4',
};

describe('POST /videos', () => {
  test('creates a video waiting for upload, with 1 fps and JPEG by default', async () => {
    const { token } = await signedIn();

    const response = await post('/videos', validVideo, token);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      video: {
        id: expect.any(String),
        filename: 'holiday.mp4',
        contentType: 'video/mp4',
        sizeBytes: 5 * MiB,
        fps: 1,
        frameFormat: 'JPEG',
        status: 'PENDING_UPLOAD',
        createdAt: expect.any(String),
      },
      upload: {
        partSize: 16_777_216,
        parts: [{ partNumber: 1, url: expect.any(String) }],
      },
    });
  });

  test('receives the real parts through the presigned URLs', async () => {
    const user = await signedIn();
    const file = new Uint8Array(17 * MiB).fill(7);

    const response = await post(
      '/videos',
      { ...validVideo, sizeBytes: file.length, fps: 0.5, frameFormat: 'PNG' },
      user.token,
    );
    const { video, upload } = (await response.json()) as CreatedVideo;
    expect(upload.parts.map((part) => part.partNumber)).toEqual([1, 2]);

    const uploaded = await Promise.all(
      upload.parts.map(async ({ partNumber, url }) => {
        const start = (partNumber - 1) * upload.partSize;
        const sent = await fetch(url, {
          method: 'PUT',
          body: file.slice(start, start + upload.partSize),
        });
        expect(sent.status).toBe(200);
        return { PartNumber: partNumber, ETag: sent.headers.get('etag')! };
      }),
    );
    expect(uploaded.map((part) => part.ETag)).toEqual([
      expect.stringMatching(/\w{32}/),
      expect.stringMatching(/\w{32}/),
    ]);

    const [stored] = await sql`SELECT * FROM videos WHERE id = ${video.id}`;
    const source = {
      Bucket: stack.s3.bucket,
      Key: `uploads/${user.id}/${video.id}/source`,
    };
    expect(stored.source_key).toBe(source.Key);
    const s3 = createS3Client(stack.s3);
    await s3.send(
      new CompleteMultipartUploadCommand({
        ...source,
        UploadId: stored.upload_id,
        MultipartUpload: { Parts: uploaded },
      }),
    );
    expect(await s3.send(new HeadObjectCommand(source))).toMatchObject({
      ContentLength: file.length,
      ContentType: 'video/mp4',
    });
  });

  test('signs the URLs for the public endpoint, valid for 15 minutes', async () => {
    const { token } = await signedIn();

    const response = await post('/videos', validVideo, token);
    const { upload } = (await response.json()) as CreatedVideo;
    const url = new URL(upload.parts[0]!.url);

    expect(url.origin).toBe(publicEndpoint(stack.s3.endpoint));
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
  });

  test('never puts the file name in the object key', async () => {
    const { id, token } = await signedIn();
    const filename = '../../etc/passwd.mp4';

    const response = await post('/videos', { ...validVideo, filename }, token);
    const body = (await response.json()) as CreatedVideo;

    expect(body.video).toMatchObject({ filename });
    expect(new URL(body.upload.parts[0]!.url).pathname).toBe(
      `/${stack.s3.bucket}/uploads/${id}/${body.video.id}/source`,
    );
  });

  test('accepts the size limit and refuses one byte more with 413', async () => {
    const { token } = await signedIn();
    const limit = 2_147_483_648;

    const accepted = await post(
      '/videos',
      { ...validVideo, sizeBytes: limit },
      token,
    );
    const refused = await post(
      '/videos',
      { ...validVideo, sizeBytes: limit + 1 },
      token,
    );

    expect(accepted.status).toBe(201);
    const { upload } = (await accepted.json()) as CreatedVideo;
    expect(upload.parts).toHaveLength(128);
    expect(refused.status).toBe(413);
    expect(await refused.json()).toEqual({
      error: { code: 'TOO_LARGE', message: expect.any(String) },
    });
  });

  test.each([
    ['a content type that is not video', { contentType: 'image/png' }],
    ['a content type with line breaks', { contentType: 'video/mp4\r\nx: y' }],
    ['fps below 0.1', { fps: 0.09 }],
    ['fps above 5', { fps: 5.1 }],
    ['an unknown frame format', { frameFormat: 'GIF' }],
    ['an empty file name', { filename: '' }],
    ['a file name longer than 255 characters', { filename: 'x'.repeat(256) }],
    ['a file name with a NUL character', { filename: 'a\0.mp4' }],
    ['an empty file', { sizeBytes: 0 }],
    ['a fractional size', { sizeBytes: 1.5 }],
    ['a missing size', { sizeBytes: undefined }],
  ])('refuses %s', async (_, override) => {
    const { token } = await signedIn();

    const response = await post(
      '/videos',
      { ...validVideo, ...override },
      token,
    );

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: { code: 'VALIDATION_ERROR', message: expect.any(String) },
    });
  });

  test.each([
    ['fps 0.1', { fps: 0.1 }],
    ['fps 5', { fps: 5 }],
    ['a content type in upper case', { contentType: 'Video/MP4' }],
    ['a file name of 255 characters', { filename: '🎬'.repeat(255) }],
  ])('accepts %s', async (_, override) => {
    const { token } = await signedIn();

    const response = await post(
      '/videos',
      { ...validVideo, ...override },
      token,
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ video: override });
  });

  test('refuses a request without a token', async () => {
    const response = await post('/videos', validVideo);

    expect(response.status).toBe(401);
  });
});
