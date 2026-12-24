import type { LockRunner } from '@/application/ports/lock-runner';
import type { SQL } from 'bun';

export class PostgresLockRunner implements LockRunner {
  constructor(private readonly sql: SQL) {}

  runExclusive(name: string, work: () => Promise<void>): Promise<boolean> {
    return this.sql.begin(async (tx) => {
      const [row]: { acquired: boolean }[] = await tx`
        SELECT pg_try_advisory_xact_lock(hashtextextended(${name}, 0)) AS acquired
      `;
      if (!row?.acquired) return false;

      await work();
      return true;
    });
  }
}
