import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import type { SweepResult } from '@/application/use-cases/sweep-result';
import { SweepJob } from './sweep-job';

const nothing: SweepResult = { affected: 0, errors: [] };
const jobs: SweepJob[] = [];

afterEach(() => Promise.all(jobs.splice(0).map((job) => job.stop())));

function setup({
  sweep = async () => nothing,
  lockIsFree = true,
  intervalMs = 1,
}: {
  sweep?: () => Promise<SweepResult>;
  lockIsFree?: boolean;
  intervalMs?: number;
} = {}) {
  let executions = 0;
  const locks: string[] = [];
  const execute = () => {
    executions += 1;
    return sweep();
  };
  const runExclusive = async (name: string, work: () => Promise<void>) => {
    locks.push(name);
    if (lockIsFree) await work();
    return lockIsFree;
  };
  const job = new SweepJob(
    { execute },
    { runExclusive },
    { name: 'expire-videos', intervalMs },
  );
  jobs.push(job);
  return { executions: () => executions, job, locks };
}

describe('SweepJob', () => {
  test('sweeps under the lock with its own name', async () => {
    const { executions, job, locks } = setup();

    expect(await job.runOnce()).toBe('executed');

    expect(locks).toEqual(['expire-videos']);
    expect(executions()).toBe(1);
  });

  test('skips the round when another replica holds the lock', async () => {
    const { executions, job } = setup({ lockIsFree: false });

    expect(await job.runOnce()).toBe('skipped');

    expect(executions()).toBe(0);
  });

  test('waits for the interval before the first round', async () => {
    const { executions, job } = setup({ intervalMs: 60_000 });

    job.start();
    await Bun.sleep(10);

    expect(executions()).toBe(0);
  });

  test('keeps running after a round fails', async () => {
    const error = spyOn(logger, 'error').mockImplementation(() => {});
    try {
      const { executions, job } = setup({
        sweep: async () => {
          throw new Error('connection refused');
        },
      });

      job.start();
      await Bun.sleep(50);

      expect(executions()).toBeGreaterThan(1);
      expect(error).toHaveBeenCalledWith({
        message: 'Sweep failed',
        sweep: 'expire-videos',
        error: 'Error: connection refused',
      });
    } finally {
      error.mockRestore();
    }
  });

  test('logs what was swept and what was left behind', async () => {
    const info = spyOn(logger, 'info').mockImplementation(() => {});
    const warn = spyOn(logger, 'warn').mockImplementation(() => {});
    try {
      const { job } = setup({
        sweep: async () => ({ affected: 2, errors: [new Error('S3 is down')] }),
      });

      await job.runOnce();

      expect(info).toHaveBeenCalledWith({
        message: 'Sweep finished',
        sweep: 'expire-videos',
        affected: 2,
      });
      expect(warn).toHaveBeenCalledWith({
        message: 'Sweep left items for the next round',
        sweep: 'expire-videos',
        failed: 1,
        error: 'Error: S3 is down',
      });
    } finally {
      info.mockRestore();
      warn.mockRestore();
    }
  });

  test('waits for the round in progress when it stops', async () => {
    const started = Promise.withResolvers<void>();
    let finished = false;
    const { job } = setup({
      sweep: async () => {
        started.resolve();
        await Bun.sleep(20);
        finished = true;
        return nothing;
      },
    });

    job.start();
    await started.promise;
    await job.stop();

    expect(finished).toBe(true);
  });

  test('runs a single loop when it is started twice', async () => {
    const { executions, job } = setup({ intervalMs: 30 });

    job.start();
    job.start();
    await Bun.sleep(45);

    expect(executions()).toBe(1);
  });
});
