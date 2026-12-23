import { startStack } from './stack';
import { startTcpProxy } from './tcp-proxy';

let loaded: ReturnType<typeof load> | undefined;

async function load() {
  const stack = await startStack();
  process.env.DATABASE_URL = await stack.createDatabase();
  process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
  process.env.S3_ENDPOINT = stack.s3.endpoint;
  process.env.S3_PUBLIC_ENDPOINT = publicEndpoint(stack.s3.endpoint);
  process.env.S3_BUCKET = stack.s3.bucket;
  process.env.S3_REGION = stack.s3.region;
  process.env.S3_ACCESS_KEY = stack.s3.accessKeyId;
  process.env.S3_SECRET_KEY = stack.s3.secretAccessKey;
  process.env.S3_FORCE_PATH_STYLE = 'true';
  const amqpUrl = new URL(stack.amqpUrl);
  const broker = await startTcpProxy({
    host: amqpUrl.hostname,
    port: Number(amqpUrl.port),
  });
  amqpUrl.host = `127.0.0.1:${broker.port}`;
  process.env.AMQP_URL = amqpUrl.toString();
  process.env.AMQP_PUBLISH_TIMEOUT_MS = '1000';
  process.env.OUTBOX_POLL_INTERVAL_MS = '50';
  const { createApp } = await import('@/app');
  return { createApp, broker };
}

export function publicEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  url.hostname = '127.0.0.1';
  return url.origin;
}

export async function createTestApp() {
  loaded ??= load();
  const { createApp, broker } = await loaded;
  const app = createApp();

  return {
    app,
    broker,
    request: (path: string, init?: RequestInit) =>
      app.handle(new Request(`http://localhost${path}`, init)),
  };
}
