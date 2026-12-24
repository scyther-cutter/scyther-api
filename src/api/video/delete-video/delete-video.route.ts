import { DeleteVideoController } from '@/adapters/input/http/video/delete-video.controller';
import { authenticated } from '@/api/middleware/auth';
import { DeleteVideoUseCase } from '@/application/use-cases/video/delete-video.use-case';
import { objectStorage, tokenService, videoRepository } from '@/container';
import Elysia from 'elysia';
import { deleteVideoSchema } from './delete-video.schema';

const controller = new DeleteVideoController(
  new DeleteVideoUseCase(videoRepository, objectStorage),
);

export const deleteVideoRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .delete(
      '/videos/:id',
      ({ userId, params }) => controller.delete(userId, params.id),
      deleteVideoSchema,
    );
