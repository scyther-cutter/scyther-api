import { describe, expect, test } from 'bun:test';
import { createApp } from './app';

const healthy = { checkDatabase: async () => {} };

const get = (app: ReturnType<typeof createApp>, path: string) =>
  app.handle(new Request(`http://localhost${path}`));

describe('GET /health', () => {
  test('answers without touching the database', async () => {
    const app = createApp({
      checkDatabase: () => Promise.reject(new Error('down')),
    });

    const response = await get(app, '/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});

describe('GET /ready', () => {
  test('is ready when the database answers', async () => {
    const response = await get(createApp(healthy), '/ready');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ready' });
  });

  test('returns 503 when the database is down', async () => {
    const app = createApp({
      checkDatabase: () => Promise.reject(new Error('down')),
    });

    const response = await get(app, '/ready');

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'not_ready' });
  });
});

describe('GET /metrics', () => {
  test('counts requests by route and status', async () => {
    const app = createApp({
      checkDatabase: () => Promise.reject(new Error('down')),
    });
    await get(app, '/health');
    await get(app, '/ready');
    await get(app, '/videos/0193f2a1/unknown');
    await Bun.sleep(10);

    const exposed = await (await get(app, '/metrics')).text();

    const total = (route: string, status: number) =>
      `scyther_api_http_requests_total{method="GET",route="${route}",status_code="${status}"} 1`;
    expect(exposed).toContain(total('/health', 200));
    expect(exposed).toContain(total('/ready', 503));
    expect(exposed).toContain(total('unmatched', 404));
  });
});

test('GET /docs/json describes the API', async () => {
  const response = await get(createApp(healthy), '/docs/json');

  expect(await response.json()).toMatchObject({
    info: { title: 'Scyther API' },
    paths: { '/health': {}, '/ready': {} },
  });
});
