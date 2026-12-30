import logger from '@lucas-pmelo/logger';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';
import { Elysia } from 'elysia';
import { sseConnections } from './stream-metrics';
import {
  completedVideos,
  discardedEvents,
  failedVideos,
  queuedVideos,
} from './video-metrics';

export type MetricsSources = {
  countPendingMessages(): Promise<number>;
  oldestPendingSeconds(): Promise<number>;
};

function outboxGauge(
  registry: Registry,
  name: string,
  help: string,
  read: () => Promise<number>,
) {
  return new Gauge({
    name,
    help,
    registers: [registry],
    async collect() {
      try {
        this.set(await read());
      } catch (error) {
        logger.warn({
          message: 'Outbox metric could not be read',
          metric: name,
          error: String(error),
        });
        this.set(Number.NaN);
      }
    },
  });
}

export function metrics({
  countPendingMessages,
  oldestPendingSeconds,
}: MetricsSources) {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  for (const metric of [
    queuedVideos,
    completedVideos,
    failedVideos,
    discardedEvents,
    sseConnections,
  ]) {
    registry.registerMetric(metric);
  }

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
  outboxGauge(
    registry,
    'scyther_api_outbox_pending_messages',
    'Outbox messages waiting to be published.',
    countPendingMessages,
  );
  outboxGauge(
    registry,
    'scyther_api_outbox_oldest_pending_seconds',
    'Age in seconds of the oldest outbox message waiting to be published.',
    oldestPendingSeconds,
  );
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
