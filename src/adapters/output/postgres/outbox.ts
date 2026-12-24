import type { OutgoingMessage } from '@/application/ports/message-publisher';
import type { Outbox, PublishBatch } from '@/application/ports/outbox';
import type { SQL } from 'bun';

type OutboxRow = {
  routing_key: string;
  payload: OutgoingMessage['body'];
  headers: Record<string, string>;
};

const toMessage = (row: OutboxRow): OutgoingMessage => ({
  routingKey: row.routing_key,
  body: row.payload,
  headers: row.headers,
});

export class PostgresOutbox implements Outbox {
  constructor(private readonly sql: SQL) {}

  publishPending(limit: number, publish: PublishBatch): Promise<void> {
    return this.sql.begin(async (tx) => {
      const rows: OutboxRow[] = await tx`
        SELECT routing_key, payload, headers
        FROM outbox
        WHERE published_at IS NULL
        ORDER BY created_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `;
      if (rows.length === 0) return;

      const published = await publish(rows.map(toMessage));
      if (published.length === 0) return;

      const messageIds = published.map((message) => message.body.messageId);
      await tx`
        UPDATE outbox
        SET published_at = clock_timestamp()
        WHERE message_id IN ${tx(messageIds)}
      `;
    });
  }

  async deletePublished(before: Date): Promise<number> {
    const { count } = await this.sql`
      DELETE FROM outbox WHERE published_at < ${before}
    `;
    return count;
  }

  async countPending(): Promise<number> {
    const [row]: { pending: number }[] = await this.sql`
      SELECT count(*)::int AS pending FROM outbox WHERE published_at IS NULL
    `;
    return row?.pending ?? 0;
  }

  async oldestPendingSeconds(): Promise<number> {
    const [row]: { age: number | null }[] = await this.sql`
      SELECT extract(epoch FROM clock_timestamp() - min(created_at))::float8 AS age
      FROM outbox
      WHERE published_at IS NULL
    `;
    return row?.age ?? 0;
  }
}
