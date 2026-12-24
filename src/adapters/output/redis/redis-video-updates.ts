import type {
  CancelSubscription,
  UpdatesListener,
  VideoUpdates,
} from '@/application/ports/video-updates';
import type { Progress } from '@/domain/video/value-objects/progress';
import logger from '@lucas-pmelo/logger';
import { parseProgress, progressChannel } from './progress-message';
import type { RedisSubscriber } from './redis-subscriber';
import { parseChangedVideoId, statusChannel } from './status-message';

export class RedisVideoUpdates implements VideoUpdates {
  constructor(private readonly subscriber: RedisSubscriber) {}

  onStatusChange(userId: string, listener: UpdatesListener<string>) {
    return this.listen(statusChannel(userId), parseChangedVideoId, listener);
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
