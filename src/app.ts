import { AmqpConsumer } from '@/adapters/input/messaging/amqp-consumer';
import { InboxHandler } from '@/adapters/input/messaging/inbox-handler';
import { OutboxRelay } from '@/adapters/input/messaging/outbox-relay';
import { createServer } from '@/api/server';
import { PublishOutboxUseCase } from '@/application/use-cases/outbox/publish-outbox.use-case';
import { ApplyWorkerEventUseCase } from '@/application/use-cases/video/apply-worker-event.use-case';
import {
  config,
  eventStreams,
  messagePublisher,
  outbox,
  statusPublisher,
  videoRepository,
} from '@/container';
import { traceRequests } from '@/observability/http-tracing';

const outboxBatchSize = 100;
const inboxQueue = 'scyther-api.inbox';
const reconnectDelayMs = 1000;
const inboxTimeoutMs = 10_000;
const republishDelayMs = 1000;
const idleTimeoutSeconds = 60;

export type App = {
  handle(request: Request): Promise<Response>;
  listen(port: number): Bun.Server<undefined>;
  start(): void;
  stop(): Promise<void>;
};

export function createApp(): App {
  const server = createServer();
  const relay = new OutboxRelay(
    new PublishOutboxUseCase(outbox, messagePublisher, outboxBatchSize),
    config.outboxPollIntervalMs,
  );
  const inboxHandler = new InboxHandler(
    new ApplyWorkerEventUseCase(videoRepository, statusPublisher),
    messagePublisher,
    { queue: inboxQueue, timeoutMs: inboxTimeoutMs, republishDelayMs },
  );
  const inbox = new AmqpConsumer(
    {
      url: config.amqpUrl,
      queue: inboxQueue,
      prefetch: config.amqpPrefetch,
      timeoutMs: config.amqpPublishTimeoutMs,
      reconnectDelayMs,
    },
    (message, signal) => inboxHandler.handle(message, signal),
  );

  const handle = traceRequests((request) => server.handle(request));

  return {
    handle,
    listen: (port) =>
      Bun.serve({ port, idleTimeout: idleTimeoutSeconds, fetch: handle }),
    start() {
      relay.start();
      inbox.start();
    },
    async stop() {
      eventStreams.closeAll();
      await Promise.all([relay.stop(), inbox.stop()]);
    },
  };
}
