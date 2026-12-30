import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { RenewPartUrlsUseCase } from '@/application/use-cases/video/renew-part-urls.use-case';
import {
  aVideo,
  FakeObjectStorage,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { RenewPartUrlsController } from './renew-part-urls.controller';

test('RenewPartUrlsController answers 200 with the new URLs, logging none of them', async () => {
  const info = spyOn(logger, 'info').mockImplementation(() => {});
  const video = aVideo({ sizeBytes: 100 });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(video);
  const controller = new RenewPartUrlsController(
    new RenewPartUrlsUseCase(videos, new FakeObjectStorage(), 100),
  );

  try {
    const response = await controller.renew(video.userId, video.id, {
      partNumbers: [1],
    });

    expect(response.code).toBe(200);
    expect(response.response).toEqual({
      partSize: 100,
      parts: [{ partNumber: 1, url: expect.stringContaining('https://') }],
    });
    expect(JSON.stringify(info.mock.calls)).not.toContain('https://');
  } finally {
    info.mockRestore();
  }
});
