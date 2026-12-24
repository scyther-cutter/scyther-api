import type {
  RateLimiter,
  RateLimitResult,
} from '@/application/ports/rate-limiter';
import { withDeadline } from '@/libs/async/with-deadline';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';

const countInWindow = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return { count, redis.call('PTTL', KEYS[1]) }
`;

export type RedisRateLimiterOptions = {
  redis: RedisClient;
  timeoutMs: number;
  name: string;
  limit: number;
  windowSeconds: number;
};

export class RedisRateLimiter implements RateLimiter {
  constructor(private readonly options: RedisRateLimiterOptions) {}

  async hit(subject: string): Promise<RateLimitResult> {
    const { limit, windowSeconds } = this.options;
    const reply = await this.send('Rate limit not applied', 'EVAL', [
      countInWindow,
      '1',
      this.keyOf(subject),
      String(windowSeconds),
    ]);
    if (!reply) return { allowed: true };

    const [count, remainingMs] = reply as [number, number];
    if (count <= limit) return { allowed: true };
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  async reset(subject: string): Promise<void> {
    await this.send('Rate limit not cleared', 'DEL', [this.keyOf(subject)]);
  }

  private keyOf(subject: string): string {
    const digest = new Bun.CryptoHasher('sha256').update(subject).digest('hex');
    return `rate-limit:${this.options.name}:${digest}`;
  }

  private async send(
    failure: string,
    command: string,
    args: string[],
  ): Promise<unknown> {
    const { redis, timeoutMs, name } = this.options;
    try {
      return await withDeadline(
        timeoutMs,
        'Redis did not answer in time',
        async (signal) => {
          if (!redis.connected) await redis.connect();
          signal.throwIfAborted();
          return redis.send(command, args);
        },
      );
    } catch (error) {
      logger.warn({
        message: failure,
        limiter: name,
        error: String(error),
      });
      return undefined;
    }
  }
}
