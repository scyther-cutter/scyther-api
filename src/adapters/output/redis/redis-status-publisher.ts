import type { StatusPublisher } from '@/application/ports/status-publisher';
import type { Video } from '@/domain/video/entities/video';
import { withDeadline } from '@/libs/async/with-deadline';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';
import { statusChannel } from './status-message';

export type RedisStatusPublisherOptions = {
  redis: RedisClient;
  timeoutMs: number;
  summarize: (video: Video) => unknown;
};

export class RedisStatusPublisher implements StatusPublisher {
  constructor(private readonly options: RedisStatusPublisherOptions) {}

  async publish(video: Video): Promise<void> {
    try {
      await withDeadline(
        this.options.timeoutMs,
        'Redis did not answer in time',
        (signal) => this.send(video, signal),
      );
    } catch (error) {
      logger.warn({
        message: 'Video status not published',
        videoId: video.id,
        status: video.status,
        error: String(error),
      });
    }
  }

  private async send(video: Video, signal: AbortSignal): Promise<void> {
    const { redis, summarize } = this.options;
    if (!redis.connected) await redis.connect();
    signal.throwIfAborted();
    await redis.publish(
      statusChannel(video.userId),
      JSON.stringify(summarize(video)),
    );
  }
}
