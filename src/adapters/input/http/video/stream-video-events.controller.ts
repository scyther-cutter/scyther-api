import type { EventStreams } from '@/adapters/input/http/sse/event-streams';
import type { FollowVideosUseCase } from '@/application/use-cases/video/follow-videos.use-case';
import logger from '@lucas-pmelo/logger';
import { VideoProgressPresenter } from './presenters/video-progress.presenter';
import { VideoPresenter } from './presenters/video.presenter';

export class StreamVideoEventsController {
  constructor(
    private readonly followVideosUseCase: FollowVideosUseCase,
    private readonly eventStreams: EventStreams,
  ) {}

  stream(userId: string): Response {
    return this.eventStreams.open((stream) =>
      this.followVideosUseCase.execute(userId, {
        ready: () => stream.send('ready', {}),
        statusChanged: (video) =>
          stream.send('status', VideoPresenter.toHttp(video)),
        progressed: (videoId, progress) =>
          stream.send('progress', {
            videoId,
            ...VideoProgressPresenter.toHttp(progress),
          }),
        failed: (error) => {
          logger.error({
            message: 'Video events interrupted',
            userId,
            error: String(error),
          });
          stream.close();
        },
      }),
    );
  }
}
