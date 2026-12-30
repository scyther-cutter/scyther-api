import { afterAll, afterEach, expect, test } from 'bun:test';
import amqp from 'amqplib';
import { RedisClient } from 'bun';
import { createTestApp } from './support/app';
import { readEvents } from './support/event-stream';
import { exampleOfProgress } from './support/progress';
import { startStack } from './support/stack';
import { videoClient } from './support/video-client';
import { waitFor } from './support/wait-for';
import { eventFor, type WorkerEventMessage } from './support/worker-events';

const { app, redis, request } = await createTestApp();
const stack = await startStack();
const { sql } = await import('@/container');
const { complete, signedIn, uploadedVideo } = videoClient(request);

const worker = new RedisClient(stack.redisUrl);
const connection = await amqp.connect(stack.amqpUrl);
const channel = await connection.createConfirmChannel();
const opened: ReturnType<typeof readEvents>[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((stream) => stream.close()));
  await app.stop();
});
afterAll(async () => {
  worker.close();
  await connection.close();
});

const bearer = (token: string) => ({
  headers: { authorization: `Bearer ${token}` },
});

async function follow(token: string) {
  const response = await request('/videos/events', bearer(token));
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('text/event-stream');
  const stream = readEvents(response);
  opened.push(stream);
  return stream;
}

async function videoOf(userId: string, status: string) {
  const id = crypto.randomUUID() as string;
  await sql`
    INSERT INTO videos (
      id, user_id, original_filename, content_type, size_bytes, fps,
      frame_format, status, source_key, upload_id, queued_at
    )
    VALUES (
      ${id}, ${userId}, 'aula1.mp4', 'video/mp4', 1000, 1, 'JPEG', ${status},
      'source', 'upload', ${new Date('2026-12-01T14:03:12.481Z')}
    )
  `;
  return { id, userId };
}

const progressOf = async (videoId: string, percent: number) =>
  JSON.stringify({ ...(await exampleOfProgress()), videoId, percent });

const subscribersOf = async (name: string) => {
  const [, count] = (await worker.send('PUBSUB', ['NUMSUB', name])) as [
    string,
    number,
  ];
  return count;
};

const progressChannel = (videoId: string) => `video:${videoId}:progress`;

const subscribed = (name: string) =>
  waitFor(async () => (await subscribersOf(name)) > 0);

const released = (name: string) =>
  waitFor(async () => (await subscribersOf(name)) === 0);

async function publishEvent(event: WorkerEventMessage) {
  channel.publish(
    'scyther.events',
    event.type,
    Buffer.from(JSON.stringify(event)),
    { messageId: event.messageId, type: event.type },
  );
  await channel.waitForConfirms();
}

async function freePort() {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = server;
  await server.stop(true);
  return port;
}

async function anotherInstance() {
  const port = await freePort();
  const instance = Bun.spawn([process.execPath, 'src/main.ts'], {
    env: { ...process.env, PORT: String(port) },
    stdout: 'ignore',
    stderr: 'inherit',
  });
  return { instance, url: `http://127.0.0.1:${port}` };
}

async function openConnections() {
  const exposed = await (await request('/metrics')).text();
  return Number(/^scyther_api_sse_connections (\d+)$/m.exec(exposed)?.[1]);
}

test('refuses a connection without a token', async () => {
  const response = await request('/videos/events');

  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({
    error: { code: 'UNAUTHORIZED', message: expect.any(String) },
  });
});

test('opens with the session cookie alone, as EventSource does', async () => {
  const user = await signedIn();

  const response = await request('/videos/events', {
    headers: { cookie: `scyther_session=${user.token}` },
  });

  expect(response.status).toBe(200);
  const stream = readEvents(response);
  opened.push(stream);
  await stream.next({ event: 'ready' });
});

test('starts with the last progress of the active videos of the user', async () => {
  const [user, stranger] = [await signedIn(), await signedIn()];
  const queued = await videoOf(user.id, 'QUEUED');
  const processing = await videoOf(user.id, 'PROCESSING');
  const completed = await videoOf(user.id, 'COMPLETED');
  const foreign = await videoOf(stranger.id, 'PROCESSING');
  for (const { id } of [queued, processing, completed, foreign]) {
    await worker.set(progressChannel(id), await progressOf(id, 68));
  }

  const stream = await follow(user.token);

  for (const { id } of [queued, processing]) {
    await stream.next({
      event: 'progress',
      data: {
        videoId: id,
        percent: 68,
        updatedAt: '2026-12-01T14:04:02.000Z',
      },
    });
  }
  expect(stream.events.map(({ event }) => event)).toEqual([
    'ready',
    'progress',
    'progress',
  ]);
  expect(new Set(stream.events.map(({ id }) => id)).size).toBe(3);
});

test('receives the progress of its own videos only', async () => {
  const [user, stranger] = [await signedIn(), await signedIn()];
  const own = await videoOf(user.id, 'PROCESSING');
  const foreign = await videoOf(stranger.id, 'PROCESSING');
  const stream = await follow(user.token);
  const foreignStream = await follow(stranger.token);
  await subscribed(progressChannel(own.id));
  await subscribed(progressChannel(foreign.id));

  await worker.publish(
    progressChannel(foreign.id),
    await progressOf(foreign.id, 10),
  );
  await foreignStream.next({ event: 'progress', data: { percent: 10 } });
  await worker.publish(progressChannel(own.id), await progressOf(own.id, 20));

  await stream.next({ event: 'progress', data: { percent: 20 } });
  expect(stream.events.map(({ event }) => event)).toEqual([
    'ready',
    'progress',
  ]);
});

test('follows the progress while the video is active', async () => {
  const video = await uploadedVideo();
  const stream = await follow(video.user.token);
  await subscribed(`user:${video.user.id}:videos`);
  expect(await subscribersOf(progressChannel(video.id))).toBe(0);

  await complete(video);
  await stream.next({
    event: 'status',
    data: { id: video.id, status: 'QUEUED', filename: 'holiday.mp4' },
  });
  await subscribed(progressChannel(video.id));
  await worker.publish(
    progressChannel(video.id),
    await progressOf(video.id, 42),
  );
  await stream.next({
    event: 'progress',
    data: { videoId: video.id, percent: 42 },
  });

  app.start();
  await publishEvent(
    await eventFor({ id: video.id, userId: video.user.id }, 'completed'),
  );
  await stream.next({
    event: 'status',
    data: { id: video.id, status: 'COMPLETED' },
  });
  await released(progressChannel(video.id));
});

test('receives the status consumed by another instance', async () => {
  const user = await signedIn();
  const video = await videoOf(user.id, 'QUEUED');
  const stream = await follow(user.token);
  await subscribed(progressChannel(video.id));
  const { instance: other } = await anotherInstance();

  try {
    await publishEvent(await eventFor(video, 'processing-started'));

    await stream.next(
      { event: 'status', data: { id: video.id, status: 'PROCESSING' } },
      10_000,
    );
  } finally {
    other.kill();
    await other.exited;
  }
}, 20_000);

test('releases the subscriptions and the metric on disconnect', async () => {
  const user = await signedIn();
  const video = await videoOf(user.id, 'PROCESSING');
  const before = await openConnections();
  const [first, second] = [await follow(user.token), await follow(user.token)];
  await subscribed(progressChannel(video.id));
  expect(await openConnections()).toBe(before + 2);

  await first.close();
  await worker.publish(
    progressChannel(video.id),
    await progressOf(video.id, 30),
  );
  await second.next({ event: 'progress', data: { percent: 30 } });
  expect(await openConnections()).toBe(before + 1);

  await second.close();
  await released(progressChannel(video.id));
  await released(`user:${user.id}:videos`);
  expect(await openConnections()).toBe(before);
});

test('catches up after Redis comes back', async () => {
  const user = await signedIn();
  const video = await videoOf(user.id, 'PROCESSING');
  const stream = await follow(user.token);
  await subscribed(progressChannel(video.id));
  await redis.down();

  try {
    await worker.set(progressChannel(video.id), await progressOf(video.id, 55));
  } finally {
    await redis.up();
  }

  await stream.next({ event: 'progress', data: { percent: 55 } }, 10_000);
  await worker.publish(
    progressChannel(video.id),
    await progressOf(video.id, 60),
  );
  await stream.next({ event: 'progress', data: { percent: 60 } });
}, 20_000);

test('sends the current status when an older one is announced late', async () => {
  const user = await signedIn();
  const video = await videoOf(user.id, 'COMPLETED');
  const stream = await follow(user.token);
  await stream.next({ event: 'ready' });

  await worker.publish(
    `user:${user.id}:videos`,
    JSON.stringify({ id: video.id, status: 'QUEUED' }),
  );

  await stream.next({
    event: 'status',
    data: { id: video.id, status: 'COMPLETED' },
  });
  expect(await subscribersOf(progressChannel(video.id))).toBe(0);
});

test('keeps an idle connection open over the network', async () => {
  const user = await signedIn();
  const server = app.listen(0);

  try {
    const response = await fetch(
      new URL('/videos/events', server.url),
      bearer(user.token),
    );
    const stream = readEvents(response);

    await waitFor(async () => stream.comments.includes('heartbeat'), 17_000);
    expect(stream.ended()).toBe(false);
  } finally {
    await server.stop(true);
  }
}, 25_000);

test('ends the open connections when the instance shuts down', async () => {
  const user = await signedIn();
  const { instance, url } = await anotherInstance();

  try {
    const response = await waitFor(
      () =>
        fetch(`${url}/videos/events`, bearer(user.token)).catch(
          () => false as const,
        ),
      10_000,
    );
    const stream = readEvents(response);
    await stream.next({ event: 'ready' });

    instance.kill('SIGTERM');

    await stream.finished;
    expect(await instance.exited).toBe(0);
  } finally {
    instance.kill('SIGKILL');
  }
}, 20_000);

test('releases a connection dropped by the client', async () => {
  const user = await signedIn();
  const before = await openConnections();
  const server = app.listen(0);

  try {
    const client = new AbortController();
    await fetch(new URL('/videos/events', server.url), {
      ...bearer(user.token),
      signal: client.signal,
    });
    await subscribed(`user:${user.id}:videos`);
    client.abort();

    await released(`user:${user.id}:videos`);
    expect(await openConnections()).toBe(before);
  } finally {
    await server.stop(true);
  }
});
