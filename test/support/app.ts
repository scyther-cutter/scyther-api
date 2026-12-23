import { startStack } from './stack';
import { startTcpProxy } from './tcp-proxy';

let loaded: ReturnType<typeof load> | undefined;

async function load() {
  const stack = await startStack();
  const database = await proxied(await stack.createDatabase());
  process.env.DATABASE_URL = database.url;
  const redis = await proxied(stack.redisUrl);
  process.env.REDIS_URL = redis.url;
  process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
  process.env.S3_ENDPOINT = stack.s3.endpoint;
  process.env.S3_PUBLIC_ENDPOINT = publicEndpoint(stack.s3.endpoint);
  process.env.S3_BUCKET = stack.s3.bucket;
  process.env.S3_REGION = stack.s3.region;
  process.env.S3_ACCESS_KEY = stack.s3.accessKeyId;
  process.env.S3_SECRET_KEY = stack.s3.secretAccessKey;
  process.env.S3_FORCE_PATH_STYLE = 'true';
  const broker = await proxied(stack.amqpUrl);
  process.env.AMQP_URL = broker.url;
  process.env.AMQP_PUBLISH_TIMEOUT_MS = '1000';
  process.env.OUTBOX_POLL_INTERVAL_MS = '50';
  const { createApp } = await import('@/app');
  return {
    createApp,
    database: database.proxy,
    redis: redis.proxy,
    broker: broker.proxy,
  };
}

async function proxied(target: string) {
  const url = new URL(target);
  const proxy = await startTcpProxy({
    host: url.hostname,
    port: Number(url.port),
  });
  url.host = `127.0.0.1:${proxy.port}`;
  return { url: url.toString(), proxy };
}

export function publicEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  url.hostname = '127.0.0.1';
  return url.origin;
}

export async function createTestApp() {
  loaded ??= load();
  const { createApp, ...proxies } = await loaded;
  const app = createApp();

  return {
    app,
    ...proxies,
    request: (path: string, init?: RequestInit) =>
      app.handle(new Request(`http://localhost${path}`, init)),
  };
}
