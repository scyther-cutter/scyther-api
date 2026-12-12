import { Elysia } from 'elysia';
import type { Log } from './log';

export function accessLog(log: Log) {
  const startTimes = new WeakMap<Request, number>();

  return new Elysia({ name: 'access-log' })
    .onRequest(({ request }) => {
      startTimes.set(request, performance.now());
    })
    .onAfterResponse({ as: 'global' }, ({ request, set }) => {
      const startedAt = startTimes.get(request) ?? performance.now();
      log.info({
        message: 'HTTP request',
        method: request.method,
        path: new URL(request.url).pathname,
        status: Number(set.status ?? 200),
        durationMs: Math.round(performance.now() - startedAt),
      });
    });
}
