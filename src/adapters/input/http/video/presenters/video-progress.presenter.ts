import type { Progress } from '@/domain/video/value-objects/progress';

export const VideoProgressPresenter = {
  toHttp: ({ percent, updatedAt }: Progress) => ({
    percent,
    updatedAt: updatedAt.toISOString(),
  }),
};
