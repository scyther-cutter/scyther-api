import { describe, expect, test } from 'bun:test';
import type { Video } from '@/domain/video/entities/video';
import {
  aVideo,
  FakeObjectStorage,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { DeleteVideoUseCase } from './delete-video.use-case';

const files = [
  'uploads/user/video/source',
  'outputs/user/video/frames.zip',
  'outputs/user/video/thumb.jpg',
];

const setup = (overrides: Partial<Video> = {}) => {
  const video = aVideo({ id: 'video', userId: 'user', ...overrides });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const storage = new FakeObjectStorage();
  for (const key of [...files, 'uploads/user/another/source']) {
    storage.objects.set(key, { sizeBytes: 1, lastModified: new Date() });
  }
  const useCase = new DeleteVideoUseCase(videos, storage);
  const execute = (userId = video.userId) =>
    useCase.execute({ userId, videoId: video.id });
  return { execute, storage, video, videos };
};

describe('DeleteVideoUseCase', () => {
  test('deletes the files of every execution', async () => {
    const { execute, storage } = setup({
      status: 'COMPLETED',
      reprocessCount: 2,
    });
    for (const execution of [0, 1, 2]) {
      for (const name of ['frames.zip', 'thumb.jpg']) {
        storage.objects.set(`outputs/user/video/${execution}/${name}`, {
          sizeBytes: 1,
          lastModified: new Date(),
        });
      }
    }

    await execute();

    expect([...storage.objects.keys()]).toEqual([
      'uploads/user/another/source',
    ]);
  });

  test.each(['COMPLETED', 'FAILED', 'EXPIRED', 'ABANDONED'] as const)(
    'deletes a video in %s and only its files',
    async (status) => {
      const { execute, storage, videos } = setup({ status });

      await execute();

      expect(videos.videos).toEqual([]);
      expect([...storage.objects.keys()]).toEqual([
        'uploads/user/another/source',
      ]);
      expect(storage.aborted).toEqual([]);
    },
  );

  test('aborts the upload of a video in PENDING_UPLOAD', async () => {
    const { execute, storage, videos } = setup({ status: 'PENDING_UPLOAD' });

    await execute();

    expect(storage.aborted).toEqual([
      { key: 'uploads/user/video/source', uploadId: 'upload-1' },
    ]);
    expect(videos.videos).toEqual([]);
  });

  test('keeps the video when the upload cannot be aborted', async () => {
    const { execute, storage, video, videos } = setup();
    storage.abortFailures.set(video.uploadId, new Error('S3 is down'));

    await expect(execute()).rejects.toThrow('S3 is down');

    expect(videos.videos).toEqual([video]);
  });

  test.each(files.slice(1))(
    'keeps the video and its source when %s cannot be deleted',
    async (key) => {
      const { execute, storage, video, videos } = setup({
        status: 'COMPLETED',
      });
      storage.deleteFailures.set(key, new Error('S3 is down'));

      await expect(execute()).rejects.toThrow('S3 is down');

      expect(videos.videos).toEqual([video]);
      expect(storage.objects.has(video.sourceKey)).toBe(true);
    },
  );

  test.each(['QUEUED', 'PROCESSING'] as const)(
    'refuses a video in %s',
    async (status) => {
      const { execute, storage, video, videos } = setup({ status });

      await expect(execute()).rejects.toMatchObject({ code: 'VIDEO_ACTIVE' });

      expect(videos.videos).toEqual([video]);
      expect(storage.objects.size).toBe(4);
    },
  );

  test('does not find the video of another user', async () => {
    const { execute, storage, video, videos } = setup({ status: 'COMPLETED' });

    await expect(execute('stranger')).rejects.toMatchObject({
      code: 'VIDEO_NOT_FOUND',
    });

    expect(videos.videos).toEqual([video]);
    expect(storage.objects.size).toBe(4);
  });
});
