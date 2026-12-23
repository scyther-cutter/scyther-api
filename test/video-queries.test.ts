import { describe, expect, test } from 'bun:test';
import { RedisClient } from 'bun';
import { createTestApp } from './support/app';
import { exampleOfProgress } from './support/progress';
import { startStack } from './support/stack';
import {
  type CreatedVideo,
  validVideo,
  videoClient,
} from './support/video-client';

const { redis, request } = await createTestApp();
const stack = await startStack();
const { sql } = await import('@/container');
const { post, signedIn } = videoClient(request);

const get = (path: string, token?: string) =>
  request(path, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

async function createdVideo(token: string, overrides = {}) {
  const response = await post(
    '/videos',
    { ...validVideo, ...overrides },
    token,
  );
  return ((await response.json()) as CreatedVideo).video;
}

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

describe('GET /videos/:id', () => {
  test('answers the video without progress before the worker reports any', async () => {
    const { token } = await signedIn();
    const video = await createdVideo(token);

    const response = await get(`/videos/${video.id}`, token);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual(video);
    expect(body).not.toHaveProperty('progress');
  });

  test('brings the last progress stored by the worker', async () => {
    const { token } = await signedIn();
    const video = await createdVideo(token);
    const worker = new RedisClient(stack.redisUrl);
    const progress = { ...(await exampleOfProgress()), videoId: video.id };
    await worker.set(`video:${video.id}:progress`, JSON.stringify(progress));
    worker.close();

    const response = await get(`/videos/${video.id}`, token);

    expect(await response.json()).toMatchObject({
      id: video.id,
      progress: { percent: 68, updatedAt: '2026-12-01T14:04:02.000Z' },
    });
  });

  test('still answers without the progress while Redis is down', async () => {
    const { token } = await signedIn();
    const video = await createdVideo(token);
    await redis.down();

    try {
      const response = await get(`/videos/${video.id}`, token);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(video);
    } finally {
      await redis.up();
    }
  });

  test('shows the result of a completed video', async () => {
    const { token } = await signedIn();
    const video = await createdVideo(token);
    await sql`
      UPDATE videos
      SET status = 'COMPLETED', frame_count = 312, duration_seconds = 312.4,
          zip_size_bytes = 50331648, zip_key = 'zip', thumbnail_key = 'thumb',
          expires_at = '2026-12-30T12:00:00Z'
      WHERE id = ${video.id}
    `;

    const response = await get(`/videos/${video.id}`, token);

    expect(await response.json()).toEqual({
      ...video,
      status: 'COMPLETED',
      frameCount: 312,
      durationSeconds: 312.4,
      zipSizeBytes: 50_331_648,
      expiresAt: '2026-12-30T12:00:00.000Z',
    });
  });

  test('shows why a video failed', async () => {
    const { token } = await signedIn();
    const video = await createdVideo(token);
    await sql`
      UPDATE videos
      SET status = 'FAILED', error_code = 'INVALID_MEDIA',
          error_message = 'O arquivo enviado não é um vídeo válido.'
      WHERE id = ${video.id}
    `;

    const response = await get(`/videos/${video.id}`, token);

    expect(await response.json()).toEqual({
      ...video,
      status: 'FAILED',
      error: {
        code: 'INVALID_MEDIA',
        message: 'O arquivo enviado não é um vídeo válido.',
      },
    });
  });
});

describe('GET /videos', () => {
  type Page = { items: { id: string }[]; nextCursor: string | null };

  const list = async (token: string, query = '') => {
    const response = await get(`/videos${query}`, token);
    expect(response.status).toBe(200);
    return (await response.json()) as Page;
  };

  const ids = (page: Page) => page.items.map((video) => video.id);

  test('lists only the videos of the user, from the newest to the oldest', async () => {
    const [user, stranger] = [await signedIn(), await signedIn()];
    const first = await createdVideo(user.token);
    await createdVideo(stranger.token);
    await Bun.sleep(2);
    const second = await createdVideo(user.token);

    expect(await list(user.token)).toEqual({
      items: [second, first],
      nextCursor: null,
    });
  });

  test('answers an empty page to a user without videos', async () => {
    const { token } = await signedIn();

    expect(await list(token)).toEqual({ items: [], nextCursor: null });
  });

  async function storedVideos(userId: string, createdAt: Date[]) {
    const videos = createdAt.map((instant) => ({
      id: Bun.randomUUIDv7() as string,
      instant,
    }));
    for (const { id, instant } of videos) {
      await sql`
        INSERT INTO videos (
          id, user_id, original_filename, content_type, size_bytes, fps,
          frame_format, source_key, created_at
        )
        VALUES (
          ${id}, ${userId}, 'aula1.mp4', 'video/mp4', 1000, 1, 'JPEG',
          'source', ${instant}
        )
      `;
    }
    return videos.map(({ id }) => id);
  }

  test('walks through the pages without repeating or skipping videos created at the same instant', async () => {
    const { id, token } = await signedIn();
    const same = new Date('2026-12-12T12:00:00.123Z');
    const newest = new Date('2026-12-12T12:00:01Z');
    const stored = await storedVideos(id, [same, same, same, same, newest]);

    const first = await list(token, '?limit=2');
    const second = await list(token, `?limit=2&cursor=${first.nextCursor}`);
    const third = await list(token, `?limit=2&cursor=${second.nextCursor}`);

    expect([first, second, third].map((page) => page.items.length)).toEqual([
      2, 2, 1,
    ]);
    expect([...ids(first), ...ids(second), ...ids(third)]).toEqual(
      stored.toReversed(),
    );
    expect(third.nextCursor).toBeNull();
  });

  test('has no next page when the last one is exactly full', async () => {
    const { id, token } = await signedIn();
    await storedVideos(id, [new Date(1), new Date(2)]);

    expect((await list(token, '?limit=2')).nextCursor).toBeNull();
  });

  test('keeps the position when a newer video arrives between pages', async () => {
    const { id, token } = await signedIn();
    const [oldest] = await storedVideos(id, [new Date(1000), new Date(2000)]);
    const first = await list(token, '?limit=1');
    await storedVideos(id, [new Date(3000)]);

    const second = await list(token, `?limit=1&cursor=${first.nextCursor}`);

    expect(ids(second)).toEqual([oldest!]);
  });

  test('brings 20 videos by default and up to 100', async () => {
    const { id, token } = await signedIn();
    await storedVideos(
      id,
      Array.from({ length: 21 }, (_, index) => new Date(index)),
    );

    expect((await list(token)).items).toHaveLength(20);
    expect((await list(token, '?limit=100')).items).toHaveLength(21);
  });

  test('filters by status, also across pages', async () => {
    const { id, token } = await signedIn();
    const [a, b, , d] = await storedVideos(
      id,
      [1, 2, 3, 4].map((instant) => new Date(instant)),
    );
    await sql`
      UPDATE videos SET status = 'FAILED' WHERE id IN (${a}, ${b}, ${d})
    `;

    const first = await list(token, '?status=FAILED&limit=2');
    const second = await list(
      token,
      `?status=FAILED&limit=2&cursor=${first.nextCursor}`,
    );

    expect([ids(first), ids(second)]).toEqual([[d!, b!], [a!]]);
  });

  test.each([
    ['limit 0', 'limit=0'],
    ['limit 101', 'limit=101'],
    ['a fractional limit', 'limit=1.5'],
    ['an unknown status', 'status=DONE'],
    ['a cursor that is not base64url', 'cursor=***'],
    ['a forged cursor', `cursor=${btoa('2026-12-12|not-a-uuid')}`],
    ['an empty cursor', 'cursor='],
  ])('refuses %s', async (_, query) => {
    const { token } = await signedIn();

    await expectError(
      await get(`/videos?${query}`, token),
      422,
      'VALIDATION_ERROR',
    );
  });
});

test.each(['', '/id', '/id/download', '/id/thumbnail'])(
  'GET /videos%s refuses a request without a token',
  async (path) => {
    await expectError(
      await get(`/videos${path.replace('id', crypto.randomUUID())}`),
      401,
      'UNAUTHORIZED',
    );
  },
);

test.each(['', '/download', '/thumbnail'])(
  'GET /videos/:id%s hides the video of another user',
  async (path) => {
    const video = await createdVideo((await signedIn()).token);
    const stranger = await signedIn();

    for (const id of [video.id, crypto.randomUUID()]) {
      await expectError(
        await get(`/videos/${id}${path}`, stranger.token),
        404,
        'VIDEO_NOT_FOUND',
      );
    }
  },
);
