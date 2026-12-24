import { describe, expect, test } from 'bun:test';
import type { Video } from '@/domain/video/entities/video';
import {
  aUser,
  aVideo,
  FakeCounter,
  FakeObjectStorage,
  FakeStatusPublisher,
  fixedClock,
  InMemoryUserRepository,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { CompleteUploadUseCase } from './complete-upload.use-case';

const setup = (overrides: Partial<Video> = {}, sizeBytes = 1000) => {
  const video = aVideo(overrides);
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const users = new InMemoryUserRepository();
  users.users.push(aUser());
  const storage = new FakeObjectStorage();
  storage.objects.set(video.sourceKey, {
    sizeBytes,
    lastModified: new Date('2026-12-12T11:59:00Z'),
  });
  const statuses = new FakeStatusPublisher();
  const queuedVideos = new FakeCounter();
  const useCase = new CompleteUploadUseCase(
    videos,
    users,
    storage,
    statuses,
    queuedVideos,
    fixedClock('2026-12-12T12:00:00Z'),
  );
  const execute = () =>
    useCase.execute({
      userId: video.userId,
      videoId: video.id,
      parts: [{ partNumber: 1, etag: '"etag"' }],
    });
  return {
    execute,
    queuedVideos,
    statuses,
    storage,
    useCase,
    video,
    videos,
  };
};

describe('CompleteUploadUseCase', () => {
  test('announces that the video was queued', async () => {
    const { execute, statuses } = setup();

    const queued = await execute();

    expect(statuses.published).toEqual([queued]);
  });

  test('counts the video once, however often it is confirmed', async () => {
    const { execute, queuedVideos } = setup();

    await execute();
    await execute();

    expect(queuedVideos.value).toBe(1);
  });

  test('announces that the video failed by its size', async () => {
    const { execute, statuses, videos } = setup({}, 999);

    await execute().catch(() => {});

    expect(statuses.published).toEqual(videos.videos);
    expect(statuses.published).toMatchObject([{ status: 'FAILED' }]);
  });

  test('announces nothing when the video was already queued', async () => {
    const { execute, statuses } = setup({ status: 'QUEUED' });

    await execute();

    expect(statuses.published).toEqual([]);
  });

  test('queues the video and requests its processing', async () => {
    const { execute, storage, video, videos } = setup();

    const queued = await execute();

    expect(queued).toEqual({
      ...video,
      status: 'QUEUED',
      queuedAt: new Date('2026-12-12T12:00:00Z'),
      expiresAt: new Date('2026-12-19T11:59:00Z'),
    });
    expect(storage.completions).toEqual([
      {
        key: video.sourceKey,
        uploadId: 'upload-1',
        parts: [{ partNumber: 1, etag: '"etag"' }],
      },
    ]);
    expect(videos.commands).toEqual([
      expect.objectContaining({
        correlationId: video.id,
        occurredAt: '2026-12-12T12:00:00.000Z',
      }),
    ]);
  });

  test.each([
    'QUEUED',
    'PROCESSING',
    'COMPLETED',
    'FAILED',
    'EXPIRED',
  ] as const)('returns a %s video as it is', async (status) => {
    const { execute, video, videos } = setup({ status });

    expect(await execute()).toEqual(video);
    expect(videos.commands).toEqual([]);
  });

  test('refuses an abandoned video with UPLOAD_EXPIRED', async () => {
    const { execute } = setup({ status: 'ABANDONED' });

    await expect(execute()).rejects.toMatchObject({ code: 'UPLOAD_EXPIRED' });
  });

  test('returns the stored state when another confirmation wins the race', async () => {
    const { execute, queuedVideos, storage, videos } = setup();
    const findObject = storage.findObject.bind(storage);
    storage.findObject = async (key) => {
      videos.videos[0] = aVideo({ status: 'PROCESSING' });
      return findObject(key);
    };

    expect(await execute()).toMatchObject({ status: 'PROCESSING' });
    expect(videos.commands).toEqual([]);
    expect(queuedVideos.value).toBe(0);
  });

  test('refuses with UPLOAD_EXPIRED when the video is abandoned meanwhile', async () => {
    const { execute, storage, videos } = setup();
    const findObject = storage.findObject.bind(storage);
    storage.findObject = async (key) => {
      videos.videos[0] = aVideo({ status: 'ABANDONED' });
      return findObject(key);
    };

    await expect(execute()).rejects.toMatchObject({ code: 'UPLOAD_EXPIRED' });
  });

  test('fails the video and deletes the source when the size differs', async () => {
    const { execute, queuedVideos, storage, video, videos } = setup({}, 999);

    await expect(execute()).rejects.toMatchObject({ code: 'SIZE_MISMATCH' });

    expect(videos.videos).toEqual([
      expect.objectContaining({ status: 'FAILED', errorCode: 'SIZE_MISMATCH' }),
    ]);
    expect(storage.objects.has(video.sourceKey)).toBe(false);
    expect(videos.commands).toEqual([]);
    expect(queuedVideos.value).toBe(0);
  });

  test('keeps the video pending when the upload no longer exists', async () => {
    const { execute, storage, video, videos } = setup();
    storage.completion = 'upload-not-found';
    storage.objects.clear();

    await expect(execute()).rejects.toMatchObject({ code: 'UPLOAD_EXPIRED' });
    expect(videos.videos).toEqual([video]);
  });

  test('refuses parts that S3 does not recognize', async () => {
    const { execute, storage, video, videos } = setup();
    storage.completion = 'invalid-parts';

    await expect(execute()).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(videos.videos).toEqual([video]);
  });

  test('hides the video of another user', async () => {
    const { useCase, video } = setup();

    await expect(
      useCase.execute({ userId: 'stranger', videoId: video.id, parts: [] }),
    ).rejects.toMatchObject({ code: 'VIDEO_NOT_FOUND' });
  });
});
