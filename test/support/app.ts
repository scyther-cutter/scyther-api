import { startStack } from './stack';

let loaded: Promise<typeof import('@/app')> | undefined;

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
  return import('@/app');
}

export function publicEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  url.hostname = '127.0.0.1';
  return url.origin;
}

export async function createTestApp() {
  loaded ??= load();
  const { createApp } = await loaded;
  const app = createApp();

  return {
    app,
    request: (path: string, init?: RequestInit) =>
      app.handle(new Request(`http://localhost${path}`, init)),
  };
}
