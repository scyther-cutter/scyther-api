import type { WorkerEvent } from '@/domain/video/messages/worker-event';
import { z } from 'zod';

const maxInteger = 2_147_483_647;

const envelope = {
  messageId: z.guid(),
  version: z.literal(1),
  correlationId: z.guid(),
  attempt: z.number().int().min(1),
  occurredAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value)),
};

const executionOfVideo = {
  videoId: z.guid(),
  execution: z.number().int().min(0).optional(),
};

const schema = z.discriminatedUnion('type', [
  z.object({
    ...envelope,
    type: z.literal('evt.video.processing-started'),
    payload: z.object(executionOfVideo),
  }),
  z.object({
    ...envelope,
    type: z.literal('evt.video.completed'),
    payload: z.object({
      ...executionOfVideo,
      frameCount: z.number().int().min(1).max(maxInteger),
      durationSeconds: z.number().positive(),
      zipKey: z.string().min(1),
      zipSizeBytes: z.number().int().positive(),
      thumbnailKey: z.string().min(1),
    }),
  }),
  z.object({
    ...envelope,
    type: z.literal('evt.video.failed'),
    payload: z.object({
      ...executionOfVideo,
      errorCode: z.string().min(1),
      errorMessage: z.string().min(1),
    }),
  }),
]);

export class MalformedEventError extends Error {}

export function decodeWorkerEvent(content: Uint8Array): WorkerEvent {
  const parsed = schema.safeParse(parseJson(content));
  if (!parsed.success) {
    throw new MalformedEventError(z.prettifyError(parsed.error));
  }
  return parsed.data;
}

function parseJson(content: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(content));
  } catch {
    throw new MalformedEventError('The body is not JSON');
  }
}
