import type {
  CancelSubscription,
  UpdatesListener,
  VideoSummary,
  VideoUpdates,
} from '@/application/ports/video-updates';
import type { Progress } from '@/domain/video/value-objects/progress';
import logger from '@lucas-pmelo/logger';
import { parseProgress, progressChannel } from './progress-message';
import type { RedisSubscriber } from './redis-subscriber';
import { parseStatus, statusChannel } from './status-message';

export class RedisVideoUpdates implements VideoUpdates {
  constructor(private readonly subscriber: RedisSubscriber) {}

  onStatus(userId: string, listener: UpdatesListener<VideoSummary>) {
    return this.listen(statusChannel(userId), parseStatus, listener);
  }

  onProgress(videoId: string, listener: UpdatesListener<Progress>) {
    return this.listen(progressChannel(videoId), parseProgress, listener);
  }

  private listen<T>(
    channel: string,
    parse: (message: string) => T,
    listener: UpdatesListener<T>,
  ): CancelSubscription {
    return this.subscriber.listen(channel, {
      subscribed: () => listener.subscribed(),
      received: (message) => {
        let update: T;
        try {
          update = parse(message);
        } catch (error) {
          logger.warn({
            message: 'Video update ignored',
            channel,
            error: String(error),
          });
          return;
        }
        listener.received(update);
      },
    });
  }
}
