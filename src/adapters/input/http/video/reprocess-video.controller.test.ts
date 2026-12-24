import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { ReprocessVideoUseCase } from '@/application/use-cases/video/reprocess-video.use-case';
import {
  aUser,
  aVideo,
  FakeCounter,
  FakeStatusPublisher,
  fixedClock,
  InMemoryUserRepository,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { ReprocessVideoController } from './reprocess-video.controller';

test('ReprocessVideoController answers 202 with the queued video, without internal keys', async () => {
  const info = spyOn(logger, 'info').mockImplementation(() => {});
  const video = aVideo({ status: 'COMPLETED', zipKey: 'frames.zip' });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const users = new InMemoryUserRepository();
  users.users.push(aUser());
  const controller = new ReprocessVideoController(
    new ReprocessVideoUseCase(
      videos,
      users,
      new FakeStatusPublisher(),
      new FakeCounter(),
      fixedClock(),
    ),
  );

  try {
    const response = await controller.reprocess(video.userId, video.id, {
      fps: 2,
    });

    expect(response.code).toBe(202);
    expect(response.response).toEqual({
      id: video.id,
      filename: 'holiday.mp4',
      contentType: 'video/mp4',
      sizeBytes: 1000,
      fps: 2,
      frameFormat: 'JPEG',
      status: 'QUEUED',
      createdAt: '2026-12-12T11:00:00.000Z',
    });
  } finally {
    info.mockRestore();
  }
});
