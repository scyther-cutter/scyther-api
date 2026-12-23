import { setTimeout as sleep } from 'node:timers/promises';
import type {
  ApplyWorkerEventResult,
  ApplyWorkerEventUseCase,
} from '@/application/use-cases/video/apply-worker-event.use-case';
import type { WorkerEvent } from '@/domain/video/messages/worker-event';
import { withDeadline } from '@/libs/async/with-deadline';
import { traceMessage } from '@/observability/message-tracing';
import {
  completedVideos,
  discardedEvents,
  failedVideos,
} from '@/observability/video-metrics';
import logger from '@lucas-pmelo/logger';
import type { ConsumeMessage, Options } from 'amqplib';
import type { Settlement } from './amqp-consumer';
import { decodeWorkerEvent, MalformedEventError } from './worker-event-decoder';

const attemptHeader = 'x-api-attempt';
const waitQueueSuffixes = ['.retry.5s', '.retry.30s'];

export interface QueueSender {
  sendToQueue(
    queue: string,
    content: Buffer,
    options: Options.Publish & { messageId: string },
  ): Promise<void>;
}

export type InboxHandlerOptions = {
  queue: string;
  timeoutMs: number;
  republishDelayMs: number;
};

export class InboxHandler {
  constructor(
    private readonly applyWorkerEvent: Pick<ApplyWorkerEventUseCase, 'execute'>,
    private readonly sender: QueueSender,
    private readonly options: InboxHandlerOptions,
  ) {}

  async handle(
    message: ConsumeMessage,
    signal: AbortSignal,
  ): Promise<Settlement> {
    let event: WorkerEvent;
    try {
      event = decodeWorkerEvent(message.content);
    } catch (error) {
      if (!(error instanceof MalformedEventError)) throw error;
      logger.error({
        message: 'Malformed worker event sent to the DLQ',
        messageId: message.properties.messageId,
        error: error.message,
      });
      return 'reject';
    }

    try {
      const result = await traceMessage(
        { type: event.type, headers: message.properties.headers ?? {} },
        () =>
          withDeadline(
            this.options.timeoutMs,
            'The event was not applied in time',
            () => this.applyWorkerEvent.execute(event),
          ),
      );
      report(event, result);
      return 'ack';
    } catch (error) {
      return this.retry(message, event, error, signal);
    }
  }

  private async retry(
    message: ConsumeMessage,
    event: WorkerEvent,
    error: unknown,
    signal: AbortSignal,
  ): Promise<Settlement> {
    const attempt = attemptOf(message);
    const entry = { ...describe(event), attempt, error: String(error) };
    const suffix = waitQueueSuffixes[attempt - 1];
    if (!suffix) {
      logger.error({ message: 'Worker event sent to the DLQ', ...entry });
      return 'reject';
    }

    const queue = `${this.options.queue}${suffix}`;
    while (!signal.aborted) {
      try {
        await this.sender.sendToQueue(queue, message.content, {
          ...message.properties,
          messageId: event.messageId,
          headers: {
            ...message.properties.headers,
            [attemptHeader]: attempt + 1,
          },
        });
        logger.warn({
          message: 'Worker event scheduled for retry',
          ...entry,
          queue,
        });
        return 'ack';
      } catch (sendError) {
        logger.warn({
          message: 'Worker event not scheduled for retry',
          ...describe(event),
          error: String(sendError),
        });
        await sleep(this.options.republishDelayMs, undefined, {
          signal,
        }).catch(() => {});
      }
    }
    return 'requeue';
  }
}

function attemptOf({ properties }: ConsumeMessage): number {
  const attempt = Number(properties.headers?.[attemptHeader]);
  return Number.isInteger(attempt) && attempt >= 1 ? attempt : 1;
}

const describe = (event: WorkerEvent) => ({
  type: event.type,
  messageId: event.messageId,
  videoId: event.payload.videoId,
});

function report(event: WorkerEvent, result: ApplyWorkerEventResult) {
  switch (result.outcome) {
    case 'applied': {
      const { status } = result.video;
      if (status === 'COMPLETED') completedVideos.inc();
      if (status === 'FAILED') failedVideos.inc();
      logger.info({
        message: 'Worker event applied',
        ...describe(event),
        status,
      });
      return;
    }
    case 'discarded':
      discardedEvents.inc({ reason: result.reason });
      logger.warn({
        message: 'Worker event discarded',
        ...describe(event),
        reason: result.reason,
      });
      return;
    case 'duplicate':
      logger.info({
        message: 'Duplicate worker event ignored',
        ...describe(event),
      });
  }
}
