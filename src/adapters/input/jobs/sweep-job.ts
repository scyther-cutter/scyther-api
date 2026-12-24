import { setTimeout as sleep } from 'node:timers/promises';
import type { LockRunner } from '@/application/ports/lock-runner';
import type { SweepResult } from '@/application/use-cases/sweep-result';
import { traceJob } from '@/observability/job-tracing';
import logger from '@lucas-pmelo/logger';

export type SweepOutcome = 'executed' | 'skipped';

export type SweepJobOptions = {
  name: string;
  intervalMs: number;
};

export class SweepJob {
  private stopping = new AbortController();
  private running?: Promise<void>;

  constructor(
    private readonly useCase: { execute(): Promise<SweepResult> },
    private readonly lockRunner: LockRunner,
    private readonly options: SweepJobOptions,
  ) {}

  async runOnce(): Promise<SweepOutcome> {
    const acquired = await this.lockRunner.runExclusive(this.options.name, () =>
      traceJob(this.options.name, () => this.sweep()),
    );
    return acquired ? 'executed' : 'skipped';
  }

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
    while (await this.waitForNextRound(signal)) {
      try {
        await this.runOnce();
      } catch (error) {
        logger.error({
          message: 'Sweep failed',
          sweep: this.options.name,
          error: String(error),
        });
      }
    }
  }

  private waitForNextRound(signal: AbortSignal): Promise<boolean> {
    return sleep(this.options.intervalMs, true, { signal }).catch(() => false);
  }

  private async sweep(): Promise<void> {
    const { affected, errors } = await this.useCase.execute();
    if (affected > 0) {
      logger.info({
        message: 'Sweep finished',
        sweep: this.options.name,
        affected,
      });
    }
    if (errors.length > 0) {
      logger.warn({
        message: 'Sweep left items for the next round',
        sweep: this.options.name,
        failed: errors.length,
        error: String(errors[0]),
      });
    }
  }
}
