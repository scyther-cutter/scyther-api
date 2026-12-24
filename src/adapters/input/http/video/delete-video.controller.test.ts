import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { DeleteVideoUseCase } from '@/application/use-cases/video/delete-video.use-case';
import {
  aVideo,
  FakeObjectStorage,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { DeleteVideoController } from './delete-video.controller';

test('DeleteVideoController answers 204 without a body and logs the deletion', async () => {
  const info = spyOn(logger, 'info').mockImplementation(() => {});
  const video = aVideo({ status: 'COMPLETED' });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const controller = new DeleteVideoController(
    new DeleteVideoUseCase(videos, new FakeObjectStorage()),
  );

  try {
    const response = await controller.delete(video.userId, video.id);

    expect(response.code).toBe(204);
    expect(response.response).toBeUndefined();
    expect(info).toHaveBeenCalledWith({
      message: 'Video deleted',
      userId: video.userId,
      videoId: video.id,
    });
  } finally {
    info.mockRestore();
  }
});
