import { CompleteUploadController } from '@/adapters/input/http/video/complete-upload.controller';
import { authenticated } from '@/api/middleware/auth';
import { CompleteUploadUseCase } from '@/application/use-cases/video/complete-upload.use-case';
import {
  clock,
  objectStorage,
  statusPublisher,
  tokenService,
  userRepository,
  videoRepository,
} from '@/container';
import { queuedVideos } from '@/observability/video-metrics';
import Elysia from 'elysia';
import { completeUploadSchema } from './complete-upload.schema';

const controller = new CompleteUploadController(
  new CompleteUploadUseCase(
    videoRepository,
    userRepository,
    objectStorage,
    statusPublisher,
    queuedVideos,
    clock,
  ),
);

export const completeUploadRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .post(
      '/videos/:id/complete',
      ({ userId, params, body }) =>
        controller.complete(userId, params.id, body),
      completeUploadSchema,
    );
