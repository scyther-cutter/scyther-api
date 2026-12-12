import { createServer } from '@/api/server';
import { traceRequests } from '@/observability/http-tracing';

export type App = {
  handle(request: Request): Promise<Response>;
};

export function createApp(): App {
  const server = createServer();

  return {
    handle: traceRequests((request) => server.handle(request)),
  };
}
