import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { startTracing } from '@/observability/tracing';
import { createTestApp, publicEndpoint } from './support/app';
import { contractErrors } from './support/contracts';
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
  return { id, token, email: credentials.email };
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

describe('POST /videos/:id/complete', () => {
  const s3 = createS3Client(stack.s3);
  const sevenDays = 7 * 24 * 60 * 60 * 1000;

  async function uploadedVideo({
    declaredBytes = 1000,
    sentBytes = 1000,
  } = {}) {
    const user = await signedIn();
    const response = await post(
      '/videos',
      { ...validVideo, sizeBytes: declaredBytes, fps: 0.5 },
      user.token,
    );
    const { video, upload } = (await response.json()) as CreatedVideo;
    const sent = await fetch(upload.parts[0]!.url, {
      method: 'PUT',
      body: new Uint8Array(sentBytes),
    });
    return {
      user,
      id: video.id,
      source: {
        Bucket: stack.s3.bucket,
        Key: `uploads/${user.id}/${video.id}/source`,
      },
      parts: [{ partNumber: 1, etag: sent.headers.get('etag')! }],
    };
  }

  const complete = (
    { id, parts, user }: Awaited<ReturnType<typeof uploadedVideo>>,
    token = user.token,
  ) => post(`/videos/${id}/complete`, { parts }, token);

  const storedVideo = async (id: string) =>
    (await sql`SELECT * FROM videos WHERE id = ${id}`)[0];

  const outboxOf = (id: string) =>
    sql`SELECT * FROM outbox WHERE payload->>'correlationId' = ${id}`;

  const sourceExists = (source: { Bucket: string; Key: string }) =>
    s3.send(new HeadObjectCommand(source)).then(
      () => true,
      () => false,
    );

  const expectError = async (
    response: Response,
    status: number,
    code: string,
  ) => {
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
      error: { code, message: expect.any(String) },
    });
  };

  test('queues the video until 7 days after the source was stored', async () => {
    const video = await uploadedVideo();
    const before = Date.now();

    const response = await complete(video);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: video.id,
      status: 'QUEUED',
      fps: 0.5,
      sizeBytes: 1000,
    });
    const { LastModified } = await s3.send(new HeadObjectCommand(video.source));
    const stored = await storedVideo(video.id);
    expect(stored.status).toBe('QUEUED');
    expect(stored.queued_at.getTime()).toBeGreaterThanOrEqual(before);
    expect(stored.expires_at.getTime()).toBe(
      LastModified!.getTime() + sevenDays,
    );
  });

  test('records a processing request that follows the contract and the trace', async () => {
    const video = await uploadedVideo();
    const tracing = startTracing('scyther-api-test');
    const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';

    await request(`/videos/${video.id}/complete`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${video.user.token}`,
        traceparent: `00-${traceId}-00f067aa0ba902b7-01`,
      },
      body: JSON.stringify({ parts: video.parts }),
    });
    await tracing.shutdown();

    const rows = await outboxOf(video.id);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      routing_key: 'cmd.video.process',
      published_at: null,
      headers: {
        traceparent: expect.stringMatching(
          new RegExp(`^00-${traceId}-[0-9a-f]{16}-01$`),
        ),
      },
    });
    expect(
      contractErrors('cmd.video.process.v1.schema.json', row.payload),
    ).toEqual([]);
    expect(row.payload).toEqual({
      messageId: row.message_id,
      type: 'cmd.video.process',
      version: 1,
      occurredAt: (await storedVideo(video.id)).queued_at.toISOString(),
      correlationId: video.id,
      attempt: 1,
      payload: {
        videoId: video.id,
        userId: video.user.id,
        userEmail: video.user.email,
        sourceKey: video.source.Key,
        fps: 0.5,
        frameFormat: 'JPEG',
        originalFilename: 'holiday.mp4',
      },
    });
  });

  test('repeats the answer without a second processing request', async () => {
    const video = await uploadedVideo();
    await complete(video);

    const repeated = await complete(video);

    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ status: 'QUEUED' });
    expect(await outboxOf(video.id)).toHaveLength(1);
  });

  test('records one processing request when confirmations arrive together', async () => {
    const video = await uploadedVideo();

    const responses = await Promise.all([
      complete(video),
      complete(video),
      complete(video),
    ]);

    expect(responses.map((response) => response.status)).toEqual([
      200, 200, 200,
    ]);
    expect(await outboxOf(video.id)).toHaveLength(1);
  });

  test('answers the current state of a video beyond QUEUED', async () => {
    const video = await uploadedVideo();
    await complete(video);
    await sql`UPDATE videos SET status = 'COMPLETED' WHERE id = ${video.id}`;

    const response = await complete(video);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'COMPLETED' });
    expect(await outboxOf(video.id)).toHaveLength(1);
  });

  test('recovers when S3 finished the upload but the video was not queued', async () => {
    const video = await uploadedVideo();
    await s3.send(
      new CompleteMultipartUploadCommand({
        ...video.source,
        UploadId: (await storedVideo(video.id)).upload_id,
        MultipartUpload: {
          Parts: [{ PartNumber: 1, ETag: video.parts[0]!.etag }],
        },
      }),
    );

    const response = await complete(video);

    expect(response.status).toBe(200);
    expect(await outboxOf(video.id)).toHaveLength(1);
  });

  test('fails the video and deletes the source when the size differs', async () => {
    const video = await uploadedVideo({ declaredBytes: 1000, sentBytes: 999 });

    await expectError(await complete(video), 422, 'SIZE_MISMATCH');

    expect(await storedVideo(video.id)).toMatchObject({
      status: 'FAILED',
      error_code: 'SIZE_MISMATCH',
      error_message: expect.any(String),
      queued_at: null,
      expires_at: null,
    });
    expect(await sourceExists(video.source)).toBe(false);
    expect(await outboxOf(video.id)).toHaveLength(0);
  });

  test('answers UPLOAD_EXPIRED when the multipart no longer exists', async () => {
    const video = await uploadedVideo();
    await s3.send(
      new AbortMultipartUploadCommand({
        ...video.source,
        UploadId: (await storedVideo(video.id)).upload_id,
      }),
    );

    await expectError(await complete(video), 409, 'UPLOAD_EXPIRED');

    expect((await storedVideo(video.id)).status).toBe('PENDING_UPLOAD');
    expect(await outboxOf(video.id)).toHaveLength(0);
  });

  test('refuses parts that were not uploaded and accepts the right ones later', async () => {
    const video = await uploadedVideo();
    const wrong = {
      ...video,
      parts: [{ partNumber: 1, etag: '"00000000000000000000000000000000"' }],
    };

    await expectError(await complete(wrong), 422, 'VALIDATION_ERROR');

    expect((await complete(video)).status).toBe(200);
  });

  test('hides the video of another user', async () => {
    const video = await uploadedVideo();
    const stranger = await signedIn();

    await expectError(
      await complete(video, stranger.token),
      404,
      'VIDEO_NOT_FOUND',
    );
    await expectError(
      await complete({ ...video, id: crypto.randomUUID() }),
      404,
      'VIDEO_NOT_FOUND',
    );
    expect((await storedVideo(video.id)).status).toBe('PENDING_UPLOAD');
  });

  test.each([
    ['no parts', { parts: [] }],
    ['part number 0', { parts: [{ partNumber: 0, etag: 'x' }] }],
    ['an id that is not a UUID', { id: 'not-a-uuid' }],
  ])('refuses %s', async (_, override) => {
    const video = await uploadedVideo();

    await expectError(
      await complete({ ...video, ...override }),
      422,
      'VALIDATION_ERROR',
    );
  });

  test('refuses a request without a token', async () => {
    const response = await post(`/videos/${crypto.randomUUID()}/complete`, {
      parts: [{ partNumber: 1, etag: 'x' }],
    });

    await expectError(response, 401, 'UNAUTHORIZED');
  });
});
