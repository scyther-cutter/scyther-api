import type { VideoSummary } from '@/application/ports/video-updates';
import { videoStatuses } from '@/domain/video/entities/video';
import { z } from 'zod';

const statusMessage = z.looseObject({
  id: z.uuid(),
  status: z.enum(videoStatuses),
});

export const statusChannel = (userId: string) => `user:${userId}:videos`;

export const parseStatus = (message: string): VideoSummary =>
  statusMessage.parse(JSON.parse(message));
