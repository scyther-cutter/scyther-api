import {
  collectDefaultMetrics,
  Counter,
  Histogram,
  Registry,
} from 'prom-client';
import { Elysia } from 'elysia';

export function metrics() {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });

  const labelNames = ['method', 'route', 'status_code'] as const;
  const requests = new Counter({
    name: 'scyther_api_http_requests_total',
    help: 'HTTP requests handled.',
    labelNames,
    registers: [registry],
  });
  const duration = new Histogram({
    name: 'scyther_api_http_request_duration_seconds',
    help: 'HTTP request duration in seconds.',
    labelNames,
    registers: [registry],
  });
  const startTimes = new WeakMap<Request, number>();

  return new Elysia({ name: 'metrics' })
    .onRequest(({ request }) => {
      startTimes.set(request, performance.now());
    })
    .onAfterResponse({ as: 'global' }, ({ request, route, set }) => {
      const labels = {
        method: request.method,
        route: route || 'unmatched',
        status_code: String(set.status ?? 200),
      };
      const startedAt = startTimes.get(request) ?? performance.now();
      requests.inc(labels);
      duration.observe(labels, (performance.now() - startedAt) / 1000);
    })
    .get(
      '/metrics',
      async () =>
        new Response(await registry.metrics(), {
          headers: { 'content-type': registry.contentType },
        }),
      { detail: { hide: true } },
    );
}
