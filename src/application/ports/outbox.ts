import type { OutgoingMessage } from './message-publisher';

export type PublishBatch = (
  messages: OutgoingMessage[],
) => Promise<OutgoingMessage[]>;

export interface Outbox {
  publishPending(limit: number, publish: PublishBatch): Promise<void>;
  deletePublished(before: Date): Promise<number>;
  countPending(): Promise<number>;
  oldestPendingSeconds(): Promise<number>;
}
