import { describe, expect, test } from 'bun:test';
import { loadConfig } from './config';

const databaseUrl = 'postgres://scyther:scyther@localhost:5432/scyther';
const jwtSecret = 'a-secret-with-at-least-32-characters';
const redisUrl = 'redis://localhost:6379';
const required = {
  DATABASE_URL: databaseUrl,
  AMQP_URL: 'amqp://localhost:5672',
  REDIS_URL: redisUrl,
  JWT_SECRET: jwtSecret,
  S3_BUCKET: 'scyther-videos',
};

describe('loadConfig', () => {
  test('fills in the defaults, with S3 on AWS and videos up to 2 GiB', () => {
    expect(loadConfig(required)).toEqual({
      databaseUrl,
      amqpUrl: 'amqp://localhost:5672',
      amqpPrefetch: 10,
      amqpPublishTimeoutMs: 5000,
      outboxPollIntervalMs: 1000,
      sweepIntervalMs: 60_000,
      abandonAfterMs: 86_400_000,
      stuckAfterMs: 1_800_000,
      retentionMs: 604_800_000,
      redisUrl,
      port: 3000,
      jwtSecret,
      jwtTtlSeconds: 3600,
      cookieSecure: true,
      loginLimitPerIp: 10,
      loginLimitPerEmail: 5,
      loginWindowSeconds: 900,
      s3: { region: 'us-east-1', forcePathStyle: false },
      s3Bucket: 'scyther-videos',
      maxVideoBytes: 2_147_483_648,
      uploadPartBytes: 16_777_216,
    });
  });

  test('reads the token lifetime from the environment', () => {
    expect(
      loadConfig({ ...required, JWT_TTL_SECONDS: '600' }).jwtTtlSeconds,
    ).toBe(600);
  });

  test('lets the session cookie travel over plain HTTP when asked', () => {
    expect(
      loadConfig({ ...required, COOKIE_SECURE: 'false' }).cookieSecure,
    ).toBe(false);
  });

  test('reads the sweep thresholds from the environment', () => {
    expect(
      loadConfig({
        ...required,
        SWEEP_INTERVAL_MS: '500',
        ABANDON_AFTER_HOURS: '1',
        STUCK_QUEUED_MINUTES: '0.5',
        RETENTION_DAYS: '2',
      }),
    ).toMatchObject({
      sweepIntervalMs: 500,
      abandonAfterMs: 3_600_000,
      stuckAfterMs: 30_000,
      retentionMs: 172_800_000,
    });
  });

  test('reads the login limits from the environment', () => {
    expect(
      loadConfig({
        ...required,
        LOGIN_LIMIT_PER_IP: '20',
        LOGIN_LIMIT_PER_EMAIL: '3',
        LOGIN_WINDOW_SECONDS: '60',
      }),
    ).toMatchObject({
      loginLimitPerIp: 20,
      loginLimitPerEmail: 3,
      loginWindowSeconds: 60,
    });
  });

  test('refuses a JWT secret shorter than 32 characters', () => {
    expect(() => loadConfig({ ...required, JWT_SECRET: 'short' })).toThrow(
      /JWT_SECRET/,
    );
  });

  test('reads the port from the environment', () => {
    expect(loadConfig({ ...required, PORT: '8080' }).port).toBe(8080);
  });

  test('reads the optional OTLP endpoint', () => {
    expect(
      loadConfig({
        ...required,
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://tempo:4318',
      }).otlpEndpoint,
    ).toBe('http://tempo:4318');
  });

  test('reads a local S3 with its own public endpoint', () => {
    expect(
      loadConfig({
        ...required,
        S3_ENDPOINT: 'http://s3:9000',
        S3_PUBLIC_ENDPOINT: 'http://localhost:9000',
        S3_ACCESS_KEY: 'scyther',
        S3_SECRET_KEY: 'scyther-secret',
        S3_FORCE_PATH_STYLE: 'true',
      }),
    ).toMatchObject({
      s3: {
        endpoint: 'http://s3:9000',
        forcePathStyle: true,
        credentials: {
          accessKeyId: 'scyther',
          secretAccessKey: 'scyther-secret',
        },
      },
      s3PublicEndpoint: 'http://localhost:9000',
    });
  });

  test('signs for the S3 endpoint when there is no public one', () => {
    expect(
      loadConfig({
        ...required,
        S3_ENDPOINT: 'http://localhost:9000',
        S3_PUBLIC_ENDPOINT: '',
      }).s3PublicEndpoint,
    ).toBe('http://localhost:9000');
  });

  test.each([
    ['S3_SECRET_KEY', { S3_ACCESS_KEY: 'scyther' }],
    ['S3_SECRET_KEY', { S3_SECRET_KEY: 'scyther-secret' }],
    ['UPLOAD_PART_BYTES', { UPLOAD_PART_BYTES: '1024' }],
    ['AMQP_URL', { AMQP_URL: 'http://localhost:5672' }],
    ['OUTBOX_POLL_INTERVAL_MS', { OUTBOX_POLL_INTERVAL_MS: '0' }],
    ['STUCK_QUEUED_MINUTES', { STUCK_QUEUED_MINUTES: '0' }],
    ['MAX_VIDEO_BYTES', { MAX_VIDEO_BYTES: '0' }],
    ['LOGIN_LIMIT_PER_IP', { LOGIN_LIMIT_PER_IP: '0' }],
    ['LOGIN_LIMIT_PER_EMAIL', { LOGIN_LIMIT_PER_EMAIL: '0' }],
    ['LOGIN_WINDOW_SECONDS', { LOGIN_WINDOW_SECONDS: '0' }],
    ['COOKIE_SECURE', { COOKIE_SECURE: 'maybe' }],
    ['S3_FORCE_PATH_STYLE', { S3_FORCE_PATH_STYLE: 'maybe' }],
  ])('refuses an invalid %s', (name, override) => {
    expect(() => loadConfig({ ...required, ...override })).toThrow(name);
  });

  test('names the missing variables', () => {
    expect(() => loadConfig({})).toThrow(
      /DATABASE_URL[\s\S]*AMQP_URL[\s\S]*JWT_SECRET[\s\S]*S3_BUCKET/,
    );
  });
});
