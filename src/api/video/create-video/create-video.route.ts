import { CreateVideoController } from '@/adapters/input/http/video/create-video.controller';
import { authenticated } from '@/api/middleware/auth';
import { CreateVideoUseCase } from '@/application/use-cases/video/create-video.use-case';
import {
  clock,
  config,
  objectStorage,
  tokenService,
  videoRepository,
} from '@/container';
import Elysia from 'elysia';
import { createVideoSchema } from './create-video.schema';

const controller = new CreateVideoController(
  new CreateVideoUseCase(videoRepository, objectStorage, clock, {
    maxVideoBytes: config.maxVideoBytes,
    partSize: config.uploadPartBytes,
  }),
);

export const createVideoRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .post(
      '/videos',
      ({ userId, body }) => controller.create(userId, body),
      createVideoSchema,
    );
