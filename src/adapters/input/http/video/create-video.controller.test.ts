import { describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { CreateVideoUseCase } from '@/application/use-cases/video/create-video.use-case';
import {
  FakeObjectStorage,
  fixedClock,
  InMemoryVideoRepository,
} from '../../../../../test/support/fakes';
import { CreateVideoController } from './create-video.controller';

describe('CreateVideoController', () => {
  test('answers 201 with the video and the upload, logging no presigned URL', async () => {
    const info = spyOn(logger, 'info').mockImplementation(() => {});
    const controller = new CreateVideoController(
      new CreateVideoUseCase(
        new InMemoryVideoRepository(),
        new FakeObjectStorage(),
        fixedClock('2026-12-12T12:00:00Z'),
        { maxVideoBytes: 100, partSize: 100 },
      ),
    );

    try {
      const response = await controller.create('user-1', {
        filename: 'holiday.mp4',
        sizeBytes: 42,
        contentType: 'video/mp4',
      });

      expect(response.code).toBe(201);
      expect(response.response).toEqual({
        video: {
          id: expect.any(String),
          filename: 'holiday.mp4',
          contentType: 'video/mp4',
          sizeBytes: 42,
          fps: 1,
          frameFormat: 'JPEG',
          status: 'PENDING_UPLOAD',
          createdAt: '2026-12-12T12:00:00.000Z',
        },
        upload: {
          partSize: 100,
          parts: [{ partNumber: 1, url: expect.any(String) }],
        },
      });
      expect(JSON.stringify(info.mock.calls)).not.toContain('https://');
    } finally {
      info.mockRestore();
    }
  });
});
