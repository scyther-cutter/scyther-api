import { describe, expect, spyOn, test } from 'bun:test';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import logger from '@lucas-pmelo/logger';
import { startTracing } from '@/observability/tracing';
import type { LogEntry } from '@/observability/log';
import { createTestApp } from './support/app';

const { request } = await createTestApp();

describe('GET /health', () => {
  test('answers that the process is up', async () => {
    const response = await request('/health');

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
});

test('GET /metrics counts requests by route and status', async () => {
  const fresh = await createTestApp();
  await fresh.request('/health');
  await fresh.request('/me');
  await fresh.request('/videos/0193f2a1/unknown');
  await Bun.sleep(10);

  const exposed = await (await fresh.request('/metrics')).text();

  const total = (route: string, status: number) =>
    `scyther_api_http_requests_total{method="GET",route="${route}",status_code="${status}"} 1`;
  expect(exposed).toContain(total('/health', 200));
  expect(exposed).toContain(total('/me', 401));
  expect(exposed).toContain(total('unmatched', 404));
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
  const info = spyOn(logger, 'info').mockImplementation(
    (entry: LogEntry) => void entries.push(entry),
  );

  try {
    await request('/health?token=secret-in-query', {
      headers: { authorization: 'Bearer secret-in-header' },
    });
    await Bun.sleep(10);

    expect(entries).toContainEqual(
      expect.objectContaining({ method: 'GET', path: '/health', status: 200 }),
    );
    expect(JSON.stringify(entries)).not.toContain('secret');
  } finally {
    info.mockRestore();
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

test('GET /docs/json documents the auth and video routes', async () => {
  const document = (await (await request('/docs/json')).json()) as {
    paths: Record<string, Record<string, unknown>>;
    components: unknown;
  };
  const jsonBodyWith = (...fields: string[]) => ({
    requestBody: {
      content: {
        'application/json': {
          schema: {
            properties: Object.fromEntries(fields.map((field) => [field, {}])),
          },
        },
      },
    },
  });

  const eitherCredential = [{ bearerAuth: [] }, { cookieAuth: [] }];

  expect(document.paths['/auth/register']?.post).toMatchObject({
    tags: ['Auth'],
    ...jsonBodyWith('name', 'email', 'password'),
    responses: { '201': {}, '409': {}, '422': {} },
  });
  expect(document.paths['/auth/login']?.post).toMatchObject({
    tags: ['Auth'],
    ...jsonBodyWith('email', 'password'),
    responses: { '200': {}, '401': {}, '422': {}, '429': {} },
  });
  expect(document.paths['/auth/logout']?.post).toMatchObject({
    tags: ['Auth'],
    responses: { '204': {} },
  });
  expect(document.paths['/me']?.get).toMatchObject({
    tags: ['Auth'],
    security: eitherCredential,
    responses: { '200': {}, '401': {} },
  });
  expect(document.paths['/videos']?.post).toMatchObject({
    tags: ['Videos'],
    security: eitherCredential,
    ...jsonBodyWith('filename', 'sizeBytes', 'contentType'),
    responses: { '201': {}, '401': {}, '413': {}, '422': {} },
  });
  expect(document.paths['/videos/{id}/complete']?.post).toMatchObject({
    tags: ['Videos'],
    security: eitherCredential,
    ...jsonBodyWith('parts'),
    responses: { '200': {}, '401': {}, '404': {}, '409': {}, '422': {} },
  });
  expect(document.components).toMatchObject({
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'scyther_session' },
    },
  });
});
