import { join } from 'node:path';

const examples = join(import.meta.dir, '..', '..', 'contracts', 'examples');

export type WorkerEventName = 'processing-started' | 'completed' | 'failed';

export type WorkerEventMessage = {
  messageId: string;
  type: string;
  version: number;
  occurredAt: string;
  correlationId: string;
  attempt: number;
  payload: Record<string, unknown> & { videoId: string; userId: string };
};

export const exampleOf = (name: WorkerEventName): Promise<WorkerEventMessage> =>
  Bun.file(join(examples, `evt.video.${name}.json`)).json();

export async function eventFor(
  video: { id: string; userId: string },
  name: WorkerEventName,
  occurredAt = new Date(),
): Promise<WorkerEventMessage> {
  const example = await exampleOf(name);
  return {
    ...example,
    messageId: crypto.randomUUID(),
    occurredAt: occurredAt.toISOString(),
    correlationId: video.id,
    payload: { ...example.payload, videoId: video.id, userId: video.userId },
  };
}
