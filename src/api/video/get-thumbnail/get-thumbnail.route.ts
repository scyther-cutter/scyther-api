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
import { getThumbnailSchema } from './get-thumbnail.schema';

const controller = new VideoFileController(
  new GetVideoFileUrlUseCase(videoRepository, objectStorage, clock),
  'thumbnail',
);

export const getThumbnailRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .get(
      '/videos/:id/thumbnail',
      ({ userId, params, set }) =>
        controller.redirect(userId, params.id, set.headers),
      getThumbnailSchema,
    );
