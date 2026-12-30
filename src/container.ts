import { AmqpMessagePublisher } from '@/adapters/output/amqp/amqp-message-publisher';
import { SessionCookie } from '@/adapters/input/http/auth/session-cookie';
import { EventStreams } from '@/adapters/input/http/sse/event-streams';
import { VideoPresenter } from '@/adapters/input/http/video/presenters/video.presenter';
import { JoseTokenService } from '@/adapters/output/jwt/jose-token-service';
import { argon2PasswordHasher } from '@/adapters/output/password/argon2-password-hasher';
import { PostgresLockRunner } from '@/adapters/output/postgres/lock-runner';
import { PostgresOutbox } from '@/adapters/output/postgres/outbox';
import { PostgresUserRepository } from '@/adapters/output/postgres/user-repository';
import { PostgresVideoRepository } from '@/adapters/output/postgres/video-repository';
import { createS3Client } from '@/adapters/output/s3/s3-client';
import { S3ObjectStorage } from '@/adapters/output/s3/s3-object-storage';
import { RedisProgressStore } from '@/adapters/output/redis/redis-progress-store';
import { RedisRateLimiter } from '@/adapters/output/redis/redis-rate-limiter';
import { RedisStatusPublisher } from '@/adapters/output/redis/redis-status-publisher';
import { RedisSubscriber } from '@/adapters/output/redis/redis-subscriber';
import { RedisVideoUpdates } from '@/adapters/output/redis/redis-video-updates';
import { systemClock } from '@/adapters/output/clock/system-clock';
import { loadConfig } from '@/config';
import { sseConnections } from '@/observability/stream-metrics';
import { RedisClient, SQL } from 'bun';

export const config = loadConfig(process.env);

export const sql = new SQL(config.databaseUrl, { connectionTimeout: 3 });

export const checkDatabase = () => sql`SELECT 1`;

export const clock = systemClock;

export const passwordHasher = argon2PasswordHasher;

export const userRepository = new PostgresUserRepository(sql);

export const videoRepository = new PostgresVideoRepository(sql, clock);

export const outbox = new PostgresOutbox(sql);

export const lockRunner = new PostgresLockRunner(sql);

export const messagePublisher = new AmqpMessagePublisher({
  url: config.amqpUrl,
  timeoutMs: config.amqpPublishTimeoutMs,
});

export const redis = new RedisClient(config.redisUrl, {
  enableOfflineQueue: false,
  maxRetries: 1_000_000,
});

export const progressStore = new RedisProgressStore({ redis, timeoutMs: 1000 });

export const loginIpLimiter = new RedisRateLimiter({
  redis,
  timeoutMs: 500,
  name: 'login-ip',
  limit: config.loginLimitPerIp,
  windowSeconds: config.loginWindowSeconds,
});

export const loginEmailLimiter = new RedisRateLimiter({
  redis,
  timeoutMs: 500,
  name: 'login-email',
  limit: config.loginLimitPerEmail,
  windowSeconds: config.loginWindowSeconds,
});

export const redisSubscriber = new RedisSubscriber({
  connect: () => new RedisClient(config.redisUrl, { autoReconnect: false }),
  timeoutMs: 3000,
  reconnectDelayMs: 1000,
  pingIntervalMs: 15_000,
});

export const videoUpdates = new RedisVideoUpdates(redisSubscriber);

export const eventStreams = new EventStreams({
  heartbeatMs: 15_000,
  connections: sseConnections,
});

export const statusPublisher = new RedisStatusPublisher({
  redis,
  timeoutMs: 1000,
  summarize: VideoPresenter.toHttp,
});

export const objectStorage = new S3ObjectStorage({
  client: createS3Client(config.s3),
  presignClient: createS3Client({
    ...config.s3,
    endpoint: config.s3PublicEndpoint,
  }),
  bucket: config.s3Bucket,
});

export const tokenService = new JoseTokenService({
  secret: config.jwtSecret,
  ttlSeconds: config.jwtTtlSeconds,
  clock,
});

export const sessionCookie = new SessionCookie({
  secure: config.cookieSecure,
  maxAgeSeconds: config.jwtTtlSeconds,
});
