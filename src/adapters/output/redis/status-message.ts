import { z } from 'zod';

const statusMessage = z.object({ id: z.uuid() });

export const statusChannel = (userId: string) => `user:${userId}:videos`;

export const parseChangedVideoId = (message: string): string =>
  statusMessage.parse(JSON.parse(message)).id;
