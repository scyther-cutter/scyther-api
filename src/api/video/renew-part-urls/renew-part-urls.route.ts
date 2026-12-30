import { RenewPartUrlsController } from '@/adapters/input/http/video/renew-part-urls.controller';
import { authenticated } from '@/api/middleware/auth';
import { RenewPartUrlsUseCase } from '@/application/use-cases/video/renew-part-urls.use-case';
import {
  config,
  objectStorage,
  tokenService,
  videoRepository,
} from '@/container';
import Elysia from 'elysia';
import { renewPartUrlsSchema } from './renew-part-urls.schema';

const controller = new RenewPartUrlsController(
  new RenewPartUrlsUseCase(
    videoRepository,
    objectStorage,
    config.uploadPartBytes,
  ),
);

export const renewPartUrlsRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .post(
      '/videos/:id/parts',
      ({ userId, params, body }) => controller.renew(userId, params.id, body),
      renewPartUrlsSchema,
    );
