import { GetVideoController } from '@/adapters/input/http/video/get-video.controller';
import { authenticated } from '@/api/middleware/auth';
import { GetVideoUseCase } from '@/application/use-cases/video/get-video.use-case';
import { progressStore, tokenService, videoRepository } from '@/container';
import Elysia from 'elysia';
import { getVideoSchema } from './get-video.schema';

const controller = new GetVideoController(
  new GetVideoUseCase(videoRepository, progressStore),
);

export const getVideoRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .get(
      '/videos/:id',
      ({ userId, params }) => controller.get(userId, params.id),
      getVideoSchema,
    );
