import type { VideoDetail } from '@/application/use-cases/video/get-video.use-case';
import { VideoPresenter } from './video.presenter';

export const VideoDetailPresenter = {
  toHttp: ({ video, progress }: VideoDetail) => ({
    ...VideoPresenter.toHttp(video),
    progress: progress && {
      percent: progress.percent,
      updatedAt: progress.updatedAt.toISOString(),
    },
  }),
};
