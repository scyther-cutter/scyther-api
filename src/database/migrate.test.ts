import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { SQL } from 'bun';
import { migrate } from './migrate';

let container: StartedPostgreSqlContainer;
let sql: SQL;

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  sql = new SQL(container.getConnectionUri());
}, 60_000);

afterAll(async () => {
  await sql?.close();
  await container?.stop();
});

beforeEach(async () => {
  await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
});

async function tableNames(): Promise<string[]> {
  const rows: { tablename: string }[] = await sql`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
  `;
  return rows.map((row) => row.tablename);
}

describe('migrate', () => {
  test('creates every table', async () => {
    await migrate(sql);

    expect(await tableNames()).toEqual([
      'migrations',
      'outbox',
      'processed_events',
      'users',
      'videos',
    ]);
  });

  test('applies each migration only once', async () => {
    expect(await migrate(sql)).toHaveLength(5);
    expect(await migrate(sql)).toEqual([]);
  });

  test('applies each migration once when replicas start together', async () => {
    const results = await Promise.all([
      migrate(sql),
      migrate(sql),
      migrate(sql),
    ]);

    expect(results.flat()).toHaveLength(5);
  });

  test('rolls everything back when a migration fails', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'migrations-'));
    await Bun.write(join(directory, '001_ok.sql'), 'CREATE TABLE ok (id int);');
    await Bun.write(join(directory, '002_broken.sql'), 'CREATE TABEL broken;');

    try {
      const error = await migrate(sql, directory).catch((e) => e);

      expect(String(error)).toContain('syntax error');
      expect(await tableNames()).toEqual([]);
    } finally {
      await rm(directory, { recursive: true });
    }
  });
});

describe('videos table', () => {
  const userId = Bun.randomUUIDv7();

  beforeEach(async () => {
    await migrate(sql);
    await sql`
      INSERT INTO users (id, name, email, password_hash)
      VALUES (${userId}, 'Ana', 'ana@example.com', 'hash')
    `;
  });

  async function insertVideo(overrides: Record<string, unknown> = {}) {
    const video = {
      id: Bun.randomUUIDv7(),
      user_id: userId,
      original_filename: 'video.mp4',
      content_type: 'video/mp4',
      size_bytes: 1024,
      fps: 1,
      frame_format: 'PNG',
      source_key: 'uploads/source',
      ...overrides,
    };
    const [row] = await sql`INSERT INTO videos ${sql(video)} RETURNING status`;
    return row.status;
  }

  test('counts reprocessings from zero', async () => {
    await insertVideo({ upload_id: 'upload-1' });

    expect(await sql`SELECT upload_id, reprocess_count FROM videos`).toEqual([
      { upload_id: 'upload-1', reprocess_count: 0 },
    ]);
  });

  test('starts as PENDING_UPLOAD', async () => {
    expect(await insertVideo()).toBe('PENDING_UPLOAD');
  });

  test.each([
    ['fps', 6],
    ['frame_format', 'GIF'],
    ['status', 'UNKNOWN'],
    ['size_bytes', 0],
  ])('rejects %s = %p', async (column, value) => {
    const error = await insertVideo({ [column]: value }).catch((e) => e);

    expect(String(error)).toContain(`videos_${column}_check`);
  });
});
