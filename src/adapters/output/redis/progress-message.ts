import type { Progress } from '@/domain/video/value-objects/progress';
import { z } from 'zod';

const progressMessage = z.object({
  version: z.literal(1),
  percent: z.number().int().min(0).max(100),
  updatedAt: z.iso.datetime({ offset: true }),
});

export const progressChannel = (videoId: string) => `video:${videoId}:progress`;

export function parseProgress(message: string): Progress {
  const { percent, updatedAt } = progressMessage.parse(JSON.parse(message));
  return { percent, updatedAt: new Date(updatedAt) };
}
