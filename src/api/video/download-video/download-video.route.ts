import { VideoFileController } from '@/adapters/input/http/video/video-file.controller';
import { authenticated } from '@/api/middleware/auth';
import { GetVideoFileUrlUseCase } from '@/application/use-cases/video/get-video-file-url.use-case';
import {
  clock,
  objectStorage,
  tokenService,
  videoRepository,
} from '@/container';
import Elysia from 'elysia';
import { downloadVideoSchema } from './download-video.schema';

const controller = new VideoFileController(
  new GetVideoFileUrlUseCase(videoRepository, objectStorage, clock),
  'zip',
);

export const downloadVideoRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .get(
      '/videos/:id/download',
      ({ userId, params, set }) =>
        controller.redirect(userId, params.id, set.headers),
      downloadVideoSchema,
    );
