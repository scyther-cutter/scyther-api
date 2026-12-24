import type { Video } from '@/domain/video/entities/video';

export type Progress = { percent: number; updatedAt: Date };

export const progressOfCurrentExecution = (
  { queuedAt }: Pick<Video, 'queuedAt'>,
  progress: Progress | undefined,
): Progress | undefined =>
  progress && queuedAt && progress.updatedAt < queuedAt ? undefined : progress;
