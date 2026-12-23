import { ListVideosController } from '@/adapters/input/http/video/list-videos.controller';
import { authenticated } from '@/api/middleware/auth';
import { ListVideosUseCase } from '@/application/use-cases/video/list-videos.use-case';
import { tokenService, videoRepository } from '@/container';
import Elysia from 'elysia';
import { listVideosSchema } from './list-videos.schema';

const controller = new ListVideosController(
  new ListVideosUseCase(videoRepository),
);

export const listVideosRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .get(
      '/videos',
      ({ userId, query }) => controller.list(userId, query),
      listVideosSchema,
    );
