import { setTimeout as sleep } from 'node:timers/promises';
import type { PublishOutboxUseCase } from '@/application/use-cases/outbox/publish-outbox.use-case';
import logger from '@lucas-pmelo/logger';

export class OutboxRelay {
  private stopping = new AbortController();
  private running?: Promise<void>;

  constructor(
    private readonly publishOutbox: Pick<PublishOutboxUseCase, 'execute'>,
    private readonly intervalMs: number,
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

  private async run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const mayHaveMore = await this.publishBatch();
      if (!mayHaveMore) {
        await sleep(this.intervalMs, undefined, { signal }).catch(() => {});
      }
    }
  }

  private async publishBatch(): Promise<boolean> {
    try {
      const { published, errors } = await this.publishOutbox.execute();
      if (published > 0) {
        logger.info({ message: 'Outbox messages published', published });
      }
      if (errors.length > 0) {
        logger.warn({
          message: 'Outbox messages not published',
          failed: errors.length,
          error: String(errors[0]),
        });
      }
      return published > 0 && errors.length === 0;
    } catch (error) {
      logger.error({ message: 'Outbox relay failed', error: String(error) });
      return false;
    }
  }
}
