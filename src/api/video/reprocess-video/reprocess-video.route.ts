import { ReprocessVideoController } from '@/adapters/input/http/video/reprocess-video.controller';
import { authenticated } from '@/api/middleware/auth';
import { ReprocessVideoUseCase } from '@/application/use-cases/video/reprocess-video.use-case';
import {
  clock,
  statusPublisher,
  tokenService,
  userRepository,
  videoRepository,
} from '@/container';
import { queuedVideos } from '@/observability/video-metrics';
import Elysia from 'elysia';
import { reprocessVideoSchema } from './reprocess-video.schema';

const controller = new ReprocessVideoController(
  new ReprocessVideoUseCase(
    videoRepository,
    userRepository,
    statusPublisher,
    queuedVideos,
    clock,
  ),
);

export const reprocessVideoRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .post(
      '/videos/:id/reprocess',
      ({ userId, params, body }) =>
        controller.reprocess(userId, params.id, body ?? {}),
      reprocessVideoSchema,
    );
