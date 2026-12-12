import { createServer } from '@/api/server';
import { sql } from '@/container';
import { traceRequests } from '@/observability/http-tracing';

export type App = {
  handle(request: Request): Promise<Response>;
  stop(): Promise<void>;
};

export function createApp(): App {
  const server = createServer();

  return {
    handle: traceRequests((request) => server.handle(request)),
    stop: () => sql.close(),
  };
}
