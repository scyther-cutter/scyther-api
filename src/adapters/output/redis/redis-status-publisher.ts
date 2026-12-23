import type { StatusPublisher } from '@/application/ports/status-publisher';
import type { Video } from '@/domain/video/entities/video';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';

export type RedisStatusPublisherOptions = {
  redis: RedisClient;
  timeoutMs: number;
  summarize: (video: Video) => unknown;
};

export class RedisStatusPublisher implements StatusPublisher {
  constructor(private readonly options: RedisStatusPublisherOptions) {}

  async publish(video: Video): Promise<void> {
    const { promise: expired, reject } = Promise.withResolvers<never>();
    const timer = setTimeout(
      () => reject(new Error('Redis did not answer in time')),
      this.options.timeoutMs,
    );

    try {
      await Promise.race([this.send(video), expired]);
    } catch (error) {
      logger.warn({
        message: 'Video status not published',
        videoId: video.id,
        status: video.status,
        error: String(error),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async send(video: Video): Promise<void> {
    const { redis, summarize } = this.options;
    if (!redis.connected) await redis.connect();
    await redis.publish(
      `user:${video.userId}:videos`,
      JSON.stringify(summarize(video)),
    );
  }
}
