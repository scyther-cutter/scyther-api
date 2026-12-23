import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';

export type TracedMessage = {
  type: string;
  headers: Record<string, unknown>;
};

export function traceMessage<T>(
  { type, headers }: TracedMessage,
  handle: () => Promise<T>,
): Promise<T> {
  const parent = propagation.extract(ROOT_CONTEXT, headers);
  const span = trace.getTracer('scyther-api').startSpan(
    `${type} process`,
    {
      kind: SpanKind.CONSUMER,
      attributes: { 'messaging.system': 'rabbitmq' },
    },
    parent,
  );

  return context.with(trace.setSpan(parent, span), async () => {
    try {
      return await handle();
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}
