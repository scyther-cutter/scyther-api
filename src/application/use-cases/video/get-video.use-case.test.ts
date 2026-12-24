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

  test('leaves out the progress of the execution before a reprocessing', async () => {
    const { video, store, useCase } = setup();
    video.queuedAt = new Date('2026-12-12T12:00:00Z');
    store.progress.set(video.id, {
      percent: 100,
      updatedAt: new Date('2026-12-12T11:59:59Z'),
    });

    expect(
      await useCase.execute({ userId: video.userId, videoId: video.id }),
    ).toEqual({ video, progress: undefined });
  });

  test('hides the video of another user', async () => {
    const { video, useCase } = setup();

    await expect(
      useCase.execute({ userId: 'stranger', videoId: video.id }),
    ).rejects.toMatchObject({ code: 'VIDEO_NOT_FOUND' });
  });
});
