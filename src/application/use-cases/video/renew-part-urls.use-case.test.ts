import { describe, expect, test } from 'bun:test';
import type { Video, VideoStatus } from '@/domain/video/entities/video';
import {
  aVideo,
  FakeObjectStorage,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { RenewPartUrlsUseCase } from './renew-part-urls.use-case';

const setup = (overrides: Partial<Video> = {}) => {
  const video = aVideo({ sizeBytes: 25, ...overrides });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const useCase = new RenewPartUrlsUseCase(videos, new FakeObjectStorage(), 10);
  const renew = (partNumbers: number[], userId = video.userId) =>
    useCase.execute({ userId, videoId: video.id, partNumbers });
  return { renew };
};

describe('RenewPartUrlsUseCase', () => {
  test('signs only the requested parts, for 15 minutes in the same upload', async () => {
    const { renew } = setup();

    expect(await renew([3, 1])).toEqual({
      partSize: 10,
      parts: [
        {
          partNumber: 3,
          url: 'https://s3.test/uploads/user/video/source?uploadId=upload-1&partNumber=3&expires=900',
        },
        {
          partNumber: 1,
          url: 'https://s3.test/uploads/user/video/source?uploadId=upload-1&partNumber=1&expires=900',
        },
      ],
    });
  });

  test.each<VideoStatus>([
    'QUEUED',
    'PROCESSING',
    'COMPLETED',
    'FAILED',
    'EXPIRED',
    'ABANDONED',
  ])('refuses a video in %s with UPLOAD_EXPIRED', async (status) => {
    const { renew } = setup({ status });

    await expect(renew([1])).rejects.toMatchObject({ code: 'UPLOAD_EXPIRED' });
  });

  test('refuses a part beyond the last one', async () => {
    const { renew } = setup();

    await expect(renew([3, 4])).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  test('hides the video of another user', async () => {
    const { renew } = setup();

    await expect(renew([1], 'stranger')).rejects.toMatchObject({
      code: 'VIDEO_NOT_FOUND',
    });
  });
});
