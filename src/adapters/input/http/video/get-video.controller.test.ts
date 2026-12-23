import { expect, test } from 'bun:test';
import { GetVideoUseCase } from '@/application/use-cases/video/get-video.use-case';
import {
  aVideo,
  InMemoryProgressStore,
  InMemoryVideoRepository,
} from '../../../../../test/support/fakes';
import { GetVideoController } from './get-video.controller';

test('GetVideoController answers 200 with the progress, without internal keys', async () => {
  const video = aVideo({ status: 'COMPLETED', zipKey: 'frames.zip' });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const store = new InMemoryProgressStore();
  store.progress.set(video.id, {
    percent: 100,
    updatedAt: new Date('2026-12-12T11:05:00Z'),
  });
  const controller = new GetVideoController(new GetVideoUseCase(videos, store));

  const response = await controller.get(video.userId, video.id);

  expect(response.code).toBe(200);
  expect(response.response).toEqual({
    id: video.id,
    filename: 'holiday.mp4',
    contentType: 'video/mp4',
    sizeBytes: 1000,
    fps: 1,
    frameFormat: 'JPEG',
    status: 'COMPLETED',
    createdAt: '2026-12-12T11:00:00.000Z',
    progress: { percent: 100, updatedAt: '2026-12-12T11:05:00.000Z' },
  });
});
