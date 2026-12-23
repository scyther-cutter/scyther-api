import { OutboxRelay } from '@/adapters/input/messaging/outbox-relay';
import { createServer } from '@/api/server';
import { PublishOutboxUseCase } from '@/application/use-cases/outbox/publish-outbox.use-case';
import { config, messagePublisher, outbox } from '@/container';
import { traceRequests } from '@/observability/http-tracing';

const outboxBatchSize = 100;

export type App = {
  handle(request: Request): Promise<Response>;
  start(): void;
  stop(): Promise<void>;
};

export function createApp(): App {
  const server = createServer();
  const relay = new OutboxRelay(
    new PublishOutboxUseCase(outbox, messagePublisher, outboxBatchSize),
    config.outboxPollIntervalMs,
  );

  return {
    handle: traceRequests((request) => server.handle(request)),
    start: () => relay.start(),
    stop: () => relay.stop(),
  };
}
