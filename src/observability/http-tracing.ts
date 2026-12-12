import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { Elysia } from 'elysia';

const tracer = trace.getTracer('scyther-api');

export function traceRequests(handle: (request: Request) => Promise<Response>) {
  return (request: Request): Promise<Response> => {
    const parent = propagation.extract(
      ROOT_CONTEXT,
      Object.fromEntries(request.headers),
    );
    const span = tracer.startSpan(
      request.method,
      {
        kind: SpanKind.SERVER,
        attributes: {
          'http.request.method': request.method,
          'url.path': new URL(request.url).pathname,
        },
      },
      parent,
    );

    return context.with(trace.setSpan(parent, span), async () => {
      try {
        const response = await handle(request);
        span.setAttribute('http.response.status_code', response.status);
        if (response.status >= 500) {
          span.setStatus({ code: SpanStatusCode.ERROR });
        }
        return response;
      } finally {
        span.end();
      }
    });
  };
}

export function routeSpanName() {
  return new Elysia({ name: 'route-span-name' }).onBeforeHandle(
    { as: 'global' },
    ({ request, route }) => {
      const span = trace.getActiveSpan();
      span?.updateName(`${request.method} ${route}`);
      span?.setAttribute('http.route', route);
    },
  );
}
