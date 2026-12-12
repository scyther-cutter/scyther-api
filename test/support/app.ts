import { startStack } from './stack';

let loaded: Promise<typeof import('@/app')> | undefined;

async function load() {
  const stack = await startStack();
  process.env.DATABASE_URL = await stack.createDatabase();
  process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
  return import('@/app');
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
