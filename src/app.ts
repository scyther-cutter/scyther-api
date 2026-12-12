import logger from '@lucas-pmelo/logger';
import { SQL } from 'bun';
import { createServer } from '@/api/server';
import type { Clock } from '@/application/ports/clock';
import type { Config } from '@/config';
import { traceRequests } from '@/observability/http-tracing';
import type { Log } from '@/observability/log';

export type AppDependencies = {
  clock?: Clock;
  log?: Log;
};

export type App = {
  handle(request: Request): Promise<Response>;
  stop(): Promise<void>;
};

export function createApp(
  config: Config,
  dependencies: AppDependencies = {},
): App {
  const log = dependencies.log ?? logger;
  const sql = new SQL(config.databaseUrl, { connectionTimeout: 3 });
  const server = createServer({ checkDatabase: () => sql`SELECT 1`, log });

  return {
    handle: traceRequests((request) => server.handle(request)),
    stop: () => sql.close(),
  };
}
