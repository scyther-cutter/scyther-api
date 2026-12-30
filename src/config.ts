import { z } from 'zod';

const MiB = 1024 ** 2;
const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

const optional = <T extends z.ZodType>(value: T) =>
  z.preprocess((raw) => (raw === '' ? undefined : raw), value.optional());

const schema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    AMQP_URL: z.url({ protocol: /^amqps?$/ }),
    AMQP_PREFETCH: z.coerce.number().int().min(1).max(65_535).default(10),
    AMQP_PUBLISH_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1000),
    SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
    ABANDON_AFTER_HOURS: z.coerce.number().positive().default(24),
    STUCK_QUEUED_MINUTES: z.coerce.number().positive().default(30),
    RETENTION_DAYS: z.coerce.number().positive().default(7),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    PORT: z.coerce.number().int().positive().default(3000),
    JWT_SECRET: z.string().min(32),
    JWT_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
    COOKIE_SECURE: z.stringbool().default(true),
    LOGIN_LIMIT_PER_IP: z.coerce.number().int().positive().default(10),
    LOGIN_LIMIT_PER_EMAIL: z.coerce.number().int().positive().default(5),
    LOGIN_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
    S3_BUCKET: z.string().min(1),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_ENDPOINT: optional(z.url({ protocol: /^https?$/ })),
    S3_PUBLIC_ENDPOINT: optional(z.url({ protocol: /^https?$/ })),
    S3_ACCESS_KEY: optional(z.string()),
    S3_SECRET_KEY: optional(z.string()),
    S3_FORCE_PATH_STYLE: z.stringbool().default(false),
    MAX_VIDEO_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(2048 * MiB),
    UPLOAD_PART_BYTES: z.coerce
      .number()
      .int()
      .min(5 * MiB)
      .default(16 * MiB),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  })
  .refine((env) => !env.S3_ACCESS_KEY === !env.S3_SECRET_KEY, {
    message: 'S3_ACCESS_KEY and S3_SECRET_KEY must be set together',
    path: ['S3_SECRET_KEY'],
  });

export type Config = {
  databaseUrl: string;
  amqpUrl: string;
  amqpPrefetch: number;
  amqpPublishTimeoutMs: number;
  outboxPollIntervalMs: number;
  sweepIntervalMs: number;
  abandonAfterMs: number;
  stuckAfterMs: number;
  retentionMs: number;
  redisUrl: string;
  port: number;
  jwtSecret: string;
  jwtTtlSeconds: number;
  cookieSecure: boolean;
  loginLimitPerIp: number;
  loginLimitPerEmail: number;
  loginWindowSeconds: number;
  s3: {
    endpoint?: string;
    region: string;
    forcePathStyle: boolean;
    credentials?: { accessKeyId: string; secretAccessKey: string };
  };
  s3PublicEndpoint?: string;
  s3Bucket: string;
  maxVideoBytes: number;
  uploadPartBytes: number;
  otlpEndpoint?: string;
};

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const { S3_ACCESS_KEY, S3_SECRET_KEY, ...values } = parsed.data;
  return {
    databaseUrl: values.DATABASE_URL,
    amqpUrl: values.AMQP_URL,
    amqpPrefetch: values.AMQP_PREFETCH,
    amqpPublishTimeoutMs: values.AMQP_PUBLISH_TIMEOUT_MS,
    outboxPollIntervalMs: values.OUTBOX_POLL_INTERVAL_MS,
    sweepIntervalMs: values.SWEEP_INTERVAL_MS,
    abandonAfterMs: values.ABANDON_AFTER_HOURS * hourMs,
    stuckAfterMs: values.STUCK_QUEUED_MINUTES * minuteMs,
    retentionMs: values.RETENTION_DAYS * dayMs,
    redisUrl: values.REDIS_URL,
    port: values.PORT,
    jwtSecret: values.JWT_SECRET,
    jwtTtlSeconds: values.JWT_TTL_SECONDS,
    cookieSecure: values.COOKIE_SECURE,
    loginLimitPerIp: values.LOGIN_LIMIT_PER_IP,
    loginLimitPerEmail: values.LOGIN_LIMIT_PER_EMAIL,
    loginWindowSeconds: values.LOGIN_WINDOW_SECONDS,
    s3: {
      endpoint: values.S3_ENDPOINT,
      region: values.S3_REGION,
      forcePathStyle: values.S3_FORCE_PATH_STYLE,
      credentials:
        S3_ACCESS_KEY && S3_SECRET_KEY
          ? { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY }
          : undefined,
    },
    s3PublicEndpoint: values.S3_PUBLIC_ENDPOINT ?? values.S3_ENDPOINT,
    s3Bucket: values.S3_BUCKET,
    maxVideoBytes: values.MAX_VIDEO_BYTES,
    uploadPartBytes: values.UPLOAD_PART_BYTES,
    otlpEndpoint: values.OTEL_EXPORTER_OTLP_ENDPOINT,
  };
}
