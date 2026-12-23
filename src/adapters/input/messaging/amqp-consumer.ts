import { setTimeout as sleep } from 'node:timers/promises';
import logger from '@lucas-pmelo/logger';
import amqp, {
  type Channel,
  type ChannelModel,
  type ConsumeMessage,
} from 'amqplib';

export type Settlement = 'ack' | 'reject' | 'requeue';

export type HandleMessage = (
  message: ConsumeMessage,
  signal: AbortSignal,
) => Promise<Settlement>;

export type AmqpConsumerOptions = {
  url: string;
  queue: string;
  prefetch: number;
  timeoutMs: number;
  reconnectDelayMs: number;
};

const logAmqpError = (error: unknown) =>
  logger.warn({ message: 'RabbitMQ consumer failed', error: String(error) });

export class AmqpConsumer {
  private stopping = new AbortController();
  private running?: Promise<void>;

  constructor(
    private readonly options: AmqpConsumerOptions,
    private readonly handle: HandleMessage,
  ) {}

  start(): void {
    if (this.running) return;
    this.stopping = new AbortController();
    this.running = this.run(this.stopping.signal);
  }

  async stop(): Promise<void> {
    this.stopping.abort();
    await this.running;
    this.running = undefined;
  }

  private async run(stopping: AbortSignal): Promise<void> {
    while (!stopping.aborted) {
      await this.connectAndConsume(stopping).catch(logAmqpError);
      await sleep(this.options.reconnectDelayMs, undefined, {
        signal: stopping,
      }).catch(() => {});
    }
  }

  private async connectAndConsume(stopping: AbortSignal): Promise<void> {
    const connection = await amqp.connect(this.options.url, {
      timeout: this.options.timeoutMs,
    });
    try {
      await this.consume(connection, stopping);
    } finally {
      await this.withinTimeout(() => connection.close());
    }
  }

  private async consume(
    connection: ChannelModel,
    stopping: AbortSignal,
  ): Promise<void> {
    const lost = new AbortController();
    const ended = AbortSignal.any([stopping, lost.signal]);
    const inFlight = new Set<Promise<void>>();
    connection.on('error', logAmqpError);
    connection.on('close', () => lost.abort());

    const channel = await connection.createChannel();
    channel.on('error', logAmqpError);
    channel.on('close', () => lost.abort());
    await channel.prefetch(this.options.prefetch);
    const { consumerTag } = await channel.consume(
      this.options.queue,
      (message) => {
        if (!message) return lost.abort();
        const job = this.settle(channel, message, ended).finally(() =>
          inFlight.delete(job),
        );
        inFlight.add(job);
      },
    );
    logger.info({ message: 'Consuming', queue: this.options.queue });

    await aborted(ended);
    await this.withinTimeout(() => channel.cancel(consumerTag));
    await Promise.all(inFlight);
  }

  private async settle(
    channel: Channel,
    message: ConsumeMessage,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const settlement = await this.handle(message, signal);
      if (settlement === 'ack') channel.ack(message);
      else channel.nack(message, false, settlement === 'requeue');
    } catch (error) {
      logAmqpError(error);
    }
  }

  private async withinTimeout(action: () => Promise<unknown>): Promise<void> {
    const attempt = async () => action();
    await Promise.race([
      attempt().catch(() => {}),
      sleep(this.options.timeoutMs, undefined, { ref: false }),
    ]);
  }
}

function aborted(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) =>
    signal.addEventListener('abort', () => resolve(), { once: true }),
  );
}
