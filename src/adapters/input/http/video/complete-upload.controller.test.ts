import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { CompleteUploadUseCase } from '@/application/use-cases/video/complete-upload.use-case';
import {
  aVideo,
  FakeCounter,
  FakeObjectStorage,
  FakeStatusPublisher,
  fixedClock,
  InMemoryUserRepository,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { CompleteUploadController } from './complete-upload.controller';

test('CompleteUploadController answers 200 with the current state, without internal keys', async () => {
  const info = spyOn(logger, 'info').mockImplementation(() => {});
  const video = aVideo({ status: 'QUEUED' });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const controller = new CompleteUploadController(
    new CompleteUploadUseCase(
      videos,
      new InMemoryUserRepository(),
      new FakeObjectStorage(),
      new FakeStatusPublisher(),
      new FakeCounter(),
      fixedClock(),
    ),
  );

  try {
    const response = await controller.complete(video.userId, video.id, {
      parts: [{ partNumber: 1, etag: '"etag"' }],
    });

    expect(response.code).toBe(200);
    expect(response.response).toEqual({
      id: video.id,
      filename: 'holiday.mp4',
      contentType: 'video/mp4',
      sizeBytes: 1000,
      fps: 1,
      frameFormat: 'JPEG',
      status: 'QUEUED',
      createdAt: '2026-12-12T11:00:00.000Z',
    });
  } finally {
    info.mockRestore();
  }
});
