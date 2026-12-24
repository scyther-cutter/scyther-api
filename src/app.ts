import { AmqpConsumer } from '@/adapters/input/messaging/amqp-consumer';
import { InboxHandler } from '@/adapters/input/messaging/inbox-handler';
import { SweepJob } from '@/adapters/input/jobs/sweep-job';
import { OutboxRelay } from '@/adapters/input/messaging/outbox-relay';
import { createServer } from '@/api/server';
import type { SweepResult } from '@/application/use-cases/sweep-result';
import { PruneMessagesUseCase } from '@/application/use-cases/outbox/prune-messages.use-case';
import { PublishOutboxUseCase } from '@/application/use-cases/outbox/publish-outbox.use-case';
import { AbandonStaleUploadsUseCase } from '@/application/use-cases/video/abandon-stale-uploads.use-case';
import { ApplyWorkerEventUseCase } from '@/application/use-cases/video/apply-worker-event.use-case';
import {
  clock,
  config,
  lockRunner,
  messagePublisher,
  objectStorage,
  outbox,
  statusPublisher,
  userRepository,
  videoRepository,
} from '@/container';
import { ExpireVideosUseCase } from '@/application/use-cases/video/expire-videos.use-case';
import { RequeueStuckVideosUseCase } from '@/application/use-cases/video/requeue-stuck-videos.use-case';
import { traceRequests } from '@/observability/http-tracing';

const outboxBatchSize = 100;
const inboxQueue = 'scyther-api.inbox';
const reconnectDelayMs = 1000;
const inboxTimeoutMs = 10_000;
const republishDelayMs = 1000;
const sweepBatchSize = 100;
const idleTimeoutSeconds = 60;

type SweepJobs = Record<
  | 'abandonStaleUploads'
  | 'expireVideos'
  | 'requeueStuckVideos'
  | 'pruneMessages',
  SweepJob
>;

export type App = {
  jobs: SweepJobs;
  handle(request: Request): Promise<Response>;
  listen(port: number): Bun.Server<undefined>;
  start(): void;
  stop(): Promise<void>;
};

function createSweepJobs(): SweepJobs {
  const job = (name: string, useCase: { execute(): Promise<SweepResult> }) =>
    new SweepJob(useCase, lockRunner, {
      name,
      intervalMs: config.sweepIntervalMs,
    });

  return {
    abandonStaleUploads: job(
      'abandon-stale-uploads',
      new AbandonStaleUploadsUseCase(
        videoRepository,
        objectStorage,
        statusPublisher,
        clock,
        {
          abandonAfterMs: config.abandonAfterMs,
          batchSize: sweepBatchSize,
        },
      ),
    ),
    expireVideos: job(
      'expire-videos',
      new ExpireVideosUseCase(videoRepository, statusPublisher, clock, {
        batchSize: sweepBatchSize,
      }),
    ),
    requeueStuckVideos: job(
      'requeue-stuck-videos',
      new RequeueStuckVideosUseCase(videoRepository, userRepository, clock, {
        stuckAfterMs: config.stuckAfterMs,
        batchSize: sweepBatchSize,
      }),
    ),
    pruneMessages: job(
      'prune-messages',
      new PruneMessagesUseCase(outbox, videoRepository, clock, {
        retentionMs: config.retentionMs,
      }),
    ),
  };
}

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

  const jobs = createSweepJobs();
  const loops = [relay, inbox, ...Object.values(jobs)];

  const handle = traceRequests((request) => server.handle(request));

  return {
    jobs,
    handle,
    listen: (port) =>
      Bun.serve({ port, idleTimeout: idleTimeoutSeconds, fetch: handle }),
    start() {
      for (const loop of loops) loop.start();
    },
    async stop() {
      await Promise.all(loops.map((loop) => loop.stop()));
    },
  };
}
