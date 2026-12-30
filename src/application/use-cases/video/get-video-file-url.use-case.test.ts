import { describe, expect, test } from 'bun:test';
import type { Video } from '@/domain/video/entities/video';
import {
  aVideo,
  FakeObjectStorage,
  fixedClock,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { GetVideoFileUrlUseCase } from './get-video-file-url.use-case';

const completed: Partial<Video> = {
  status: 'COMPLETED',
  zipKey: 'frames.zip',
  thumbnailKey: 'thumb.jpg',
  expiresAt: new Date('2026-12-19T12:00:00Z'),
};

function urlOf(file: 'zip' | 'thumbnail', video: Video, now: string) {
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  return new GetVideoFileUrlUseCase(
    videos,
    new FakeObjectStorage(),
    fixedClock(now),
  ).execute({ userId: video.userId, videoId: video.id, file });
}

describe('GetVideoFileUrlUseCase', () => {
  test.each([
    ['zip', 'https://s3.test/frames.zip?expires=300&name=holiday.zip'],
    ['thumbnail', 'https://s3.test/thumb.jpg?expires=300'],
  ] as const)('signs the %s until the last instant', async (file, url) => {
    const video = aVideo(completed);

    expect(await urlOf(file, video, '2026-12-19T11:59:59.999Z')).toBe(url);
  });

  test('refuses from the instant of the expiration', async () => {
    await expect(
      urlOf('zip', aVideo(completed), '2026-12-19T12:00:00Z'),
    ).rejects.toMatchObject({ code: 'EXPIRED' });
  });

  test('refuses a failed video as not ready even past its expiration', async () => {
    const failed = aVideo({ ...completed, status: 'FAILED' });

    await expect(
      urlOf('zip', failed, '2026-12-20T12:00:00Z'),
    ).rejects.toMatchObject({ code: 'NOT_READY' });
  });
});
