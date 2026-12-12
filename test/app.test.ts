import { afterAll, describe, expect, test } from 'bun:test';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { startTracing } from '@/observability/tracing';
import type { LogEntry } from '@/observability/log';
import { createTestApp } from './support/app';

const { app, request } = await createTestApp();
afterAll(() => app.stop());

const unreachableDatabase = 'postgres://scyther:scyther@127.0.0.1:1/scyther';
const offline = await createTestApp({ databaseUrl: unreachableDatabase });
afterAll(() => offline.app.stop());

describe('GET /health', () => {
  test('answers without touching the database', async () => {
    const response = await offline.request('/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});

describe('GET /ready', () => {
  test('is ready when the database answers', async () => {
    const response = await request('/ready');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ready' });
  });

  test('returns 503 when the database is down', async () => {
    const response = await offline.request('/ready');

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'not_ready' });
  });
});

test('GET /metrics counts requests by route and status', async () => {
  const fresh = await createTestApp({ databaseUrl: unreachableDatabase });
  try {
    await fresh.request('/health');
    await fresh.request('/ready');
    await fresh.request('/videos/0193f2a1/unknown');
    await Bun.sleep(10);

    const exposed = await (await fresh.request('/metrics')).text();

    const total = (route: string, status: number) =>
      `scyther_api_http_requests_total{method="GET",route="${route}",status_code="${status}"} 1`;
    expect(exposed).toContain(total('/health', 200));
    expect(exposed).toContain(total('/ready', 503));
    expect(exposed).toContain(total('unmatched', 404));
  } finally {
    await fresh.app.stop();
  }
});

test('GET /docs/json describes the API', async () => {
  const response = await request('/docs/json');

  expect(await response.json()).toMatchObject({
    info: { title: 'Scyther API' },
    paths: { '/health': {}, '/ready': {} },
  });
});

test('an unknown route answers in the standard error format', async () => {
  const response = await request('/nowhere');

  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({
    error: { code: 'NOT_FOUND', message: 'Recurso não encontrado.' },
  });
});

test('the access log keeps neither the query string nor the Authorization header', async () => {
  const entries: LogEntry[] = [];
  const capture = (entry: LogEntry) => void entries.push(entry);
  const logged = await createTestApp(
    {},
    { log: { info: capture, warn: capture, error: capture } },
  );

  try {
    await logged.request('/health?token=secret-in-query', {
      headers: { authorization: 'Bearer secret-in-header' },
    });
    await Bun.sleep(10);

    expect(entries).toContainEqual(
      expect.objectContaining({ method: 'GET', path: '/health', status: 200 }),
    );
    expect(JSON.stringify(entries)).not.toContain('secret');
  } finally {
    await logged.app.stop();
  }
});

test('an incoming traceparent becomes the parent of the route span', async () => {
  const exporter = new InMemorySpanExporter();
  const tracing = startTracing('scyther-api-test', { exporter });
  const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
  const parentSpanId = '00f067aa0ba902b7';

  await request('/health', {
    headers: { traceparent: `00-${traceId}-${parentSpanId}-01` },
  });
  const span = exporter
    .getFinishedSpans()
    .find((finished) => finished.name === 'GET /health');
  await tracing.shutdown();

  expect(span?.spanContext().traceId).toBe(traceId);
  expect(span?.parentSpanContext?.spanId).toBe(parentSpanId);
});
