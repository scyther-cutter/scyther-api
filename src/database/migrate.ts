import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { SQL } from 'bun';

const MIGRATION_LOCK_ID = 7_238_411;

export const migrationsDir = join(import.meta.dir, '../../migrations');

export async function migrate(
  sql: SQL,
  directory = migrationsDir,
): Promise<string[]> {
  const files = (await readdir(directory))
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  return sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_ID})`;
    await tx`
      CREATE TABLE IF NOT EXISTS migrations (
        name       text        PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `;

    const rows: { name: string }[] = await tx`SELECT name FROM migrations`;
    const applied = new Set(rows.map((row) => row.name));
    const pending = files.filter((file) => !applied.has(file));

    for (const file of pending) {
      await tx.unsafe(await Bun.file(join(directory, file)).text());
      await tx`INSERT INTO migrations (name) VALUES (${file})`;
    }

    return pending;
  });
}
