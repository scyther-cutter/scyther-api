import type { ProgressStore } from '@/application/ports/progress-store';
import type { Progress } from '@/domain/video/value-objects/progress';
import { withDeadline } from '@/libs/async/with-deadline';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';
import { z } from 'zod';

const progressMessage = z.object({
  version: z.literal(1),
  percent: z.number().int().min(0).max(100),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type RedisProgressStoreOptions = {
  redis: RedisClient;
  timeoutMs: number;
};

export class RedisProgressStore implements ProgressStore {
  constructor(private readonly options: RedisProgressStoreOptions) {}

  async findLatest(videoId: string): Promise<Progress | undefined> {
    try {
      const stored = await withDeadline(
        this.options.timeoutMs,
        'Redis did not answer in time',
        () => this.read(`video:${videoId}:progress`),
      );
      if (stored === null) return undefined;

      const { percent, updatedAt } = progressMessage.parse(JSON.parse(stored));
      return { percent, updatedAt: new Date(updatedAt) };
    } catch (error) {
      logger.warn({
        message: 'Video progress not available',
        videoId,
        error: String(error),
      });
      return undefined;
    }
  }

  private async read(key: string): Promise<string | null> {
    const { redis } = this.options;
    if (!redis.connected) await redis.connect();
    return redis.get(key);
  }
}
