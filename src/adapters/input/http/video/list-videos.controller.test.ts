import { expect, test } from 'bun:test';
import { ListVideosUseCase } from '@/application/use-cases/video/list-videos.use-case';
import {
  aVideo,
  InMemoryVideoRepository,
} from '../../../../../test/support/fakes';
import { ListVideosController } from './list-videos.controller';

test('ListVideosController answers 200 with the videos of the status', async () => {
  const failed = aVideo({
    id: '0193f2a1-0000-7000-8000-0000000000a2',
    status: 'FAILED',
    errorCode: 'INVALID_MEDIA',
    errorMessage: 'O arquivo enviado não é um vídeo válido.',
  });
  const videos = new InMemoryVideoRepository();
  videos.videos.push(aVideo(), failed);
  const controller = new ListVideosController(new ListVideosUseCase(videos));

  const response = await controller.list(failed.userId, { status: 'FAILED' });

  expect(response.code).toBe(200);
  expect(response.response).toMatchObject({
    items: [
      {
        id: failed.id,
        error: {
          code: 'INVALID_MEDIA',
          message: 'O arquivo enviado não é um vídeo válido.',
        },
      },
    ],
    nextCursor: null,
  });
});
