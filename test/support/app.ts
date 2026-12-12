import { createApp, type AppDependencies } from '@/app';
import { loadConfig, type Config } from '@/config';
import { TestClock } from './clock';
import { startStack } from './stack';

export async function createTestApp(
  overrides: Partial<Config> = {},
  dependencies: AppDependencies = {},
) {
  const stack = await startStack();
  const clock = new TestClock();
  const config = {
    ...loadConfig({
      DATABASE_URL: await stack.createDatabase(),
      JWT_SECRET: 'test-secret-with-at-least-32-characters',
    }),
    ...overrides,
  };
  const app = createApp(config, { clock, ...dependencies });

  return {
    app,
    clock,
    stack,
    request: (path: string, init?: RequestInit) =>
      app.handle(new Request(`http://localhost${path}`, init)),
  };
}
