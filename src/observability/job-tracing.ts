import { SpanStatusCode, trace } from '@opentelemetry/api';

export function traceJob<T>(name: string, work: () => Promise<T>): Promise<T> {
  return trace
    .getTracer('scyther-api')
    .startActiveSpan(`${name} run`, { root: true }, async (span) => {
      try {
        return await work();
      } catch (error) {
        span.recordException(error as Error);
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    });
}
