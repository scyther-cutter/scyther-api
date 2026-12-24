import { StreamVideoEventsController } from '@/adapters/input/http/video/stream-video-events.controller';
import { authenticated } from '@/api/middleware/auth';
import { FollowVideosUseCase } from '@/application/use-cases/video/follow-videos.use-case';
import {
  eventStreams,
  progressStore,
  tokenService,
  videoRepository,
  videoUpdates,
} from '@/container';
import Elysia from 'elysia';
import { streamVideoEventsSchema } from './stream-video-events.schema';

const controller = new StreamVideoEventsController(
  new FollowVideosUseCase(videoRepository, videoUpdates, progressStore),
  eventStreams,
);

export const streamVideoEventsRoute = () =>
  new Elysia()
    .use(authenticated(tokenService))
    .get(
      '/videos/events',
      ({ userId }) => controller.stream(userId),
      streamVideoEventsSchema,
    );
