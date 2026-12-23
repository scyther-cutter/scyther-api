import { describe, expect, test } from 'bun:test';
import {
  aVideo,
  InMemoryProgressStore,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { GetVideoUseCase } from './get-video.use-case';

function setup() {
  const video = aVideo({ status: 'PROCESSING' });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const store = new InMemoryProgressStore();
  return { video, store, useCase: new GetVideoUseCase(videos, store) };
}

describe('GetVideoUseCase', () => {
  test('joins the video with its last progress', async () => {
    const { video, store, useCase } = setup();
    const progress = { percent: 68, updatedAt: new Date() };
    store.progress.set(video.id, progress);

    expect(
      await useCase.execute({ userId: video.userId, videoId: video.id }),
    ).toEqual({ video, progress });
  });

  test('hides the video of another user', async () => {
    const { video, useCase } = setup();

    await expect(
      useCase.execute({ userId: 'stranger', videoId: video.id }),
    ).rejects.toMatchObject({ code: 'VIDEO_NOT_FOUND' });
  });
});
