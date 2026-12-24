import { describe, expect, test } from 'bun:test';
import type { Video } from '@/domain/video/entities/video';
import {
  aUser,
  aVideo,
  FakeCounter,
  FakeStatusPublisher,
  fixedClock,
  InMemoryUserRepository,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { ReprocessVideoUseCase } from './reprocess-video.use-case';

const setup = (overrides: Partial<Video> = {}) => {
  const video = aVideo({
    status: 'COMPLETED',
    queuedAt: new Date('2026-12-12T11:00:00Z'),
    startedAt: new Date('2026-12-12T11:01:00Z'),
    completedAt: new Date('2026-12-12T11:02:00Z'),
    expiresAt: new Date('2026-12-19T11:00:00Z'),
    frameCount: 312,
    durationSeconds: 312.4,
    zipKey: 'frames.zip',
    zipSizeBytes: 1000,
    thumbnailKey: 'thumb.jpg',
    ...overrides,
  });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const users = new InMemoryUserRepository();
  users.users.push(aUser());
  const statuses = new FakeStatusPublisher();
  const queuedVideos = new FakeCounter();
  const useCase = new ReprocessVideoUseCase(
    videos,
    users,
    statuses,
    queuedVideos,
    fixedClock('2026-12-12T12:00:00Z'),
  );
  const execute = (options: Pick<Partial<Video>, 'fps' | 'frameFormat'> = {}) =>
    useCase.execute({ userId: video.userId, videoId: video.id, ...options });
  return { execute, queuedVideos, statuses, users, video, videos };
};

describe('ReprocessVideoUseCase', () => {
  test('queues the video without the previous result and announces it', async () => {
    const { execute, statuses, videos } = setup({ reprocessCount: 1 });

    const queued = await execute({ fps: 2.5, frameFormat: 'PNG' });

    expect(queued).toEqual(
      aVideo({
        status: 'QUEUED',
        fps: 2.5,
        frameFormat: 'PNG',
        reprocessCount: 2,
        queuedAt: new Date('2026-12-12T12:00:00Z'),
        expiresAt: new Date('2026-12-19T11:00:00Z'),
      }),
    );
    expect(videos.videos).toEqual([queued]);
    expect(videos.commands).toMatchObject([
      {
        occurredAt: '2026-12-12T12:00:00.000Z',
        payload: { execution: 2, fps: 2.5, frameFormat: 'PNG' },
      },
    ]);
    expect(statuses.published).toEqual([queued]);
  });

  test('counts the accepted request', async () => {
    const { execute, queuedVideos } = setup();

    await execute();

    expect(queuedVideos.value).toBe(1);
  });

  test('keeps the current fps and format when none is requested', async () => {
    const { execute } = setup({ fps: 0.5, frameFormat: 'PNG' });

    expect(await execute()).toMatchObject({ fps: 0.5, frameFormat: 'PNG' });
  });

  test.each([
    ['QUEUED', 'NOT_REPROCESSABLE'],
    ['EXPIRED', 'EXPIRED'],
  ] as const)(
    'refuses when the video becomes %s meanwhile',
    async (status, code) => {
      const { execute, queuedVideos, statuses, users, video, videos } = setup();
      const findById = users.findById.bind(users);
      users.findById = async (id) => {
        videos.videos[0] = { ...video, status };
        return findById(id);
      };

      await expect(execute()).rejects.toMatchObject({ code });
      expect(videos.commands).toEqual([]);
      expect(statuses.published).toEqual([]);
      expect(queuedVideos.value).toBe(0);
    },
  );
});
