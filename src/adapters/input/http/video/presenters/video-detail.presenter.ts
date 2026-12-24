import type { VideoDetail } from '@/application/use-cases/video/get-video.use-case';
import { VideoProgressPresenter } from './video-progress.presenter';
import { VideoPresenter } from './video.presenter';

export const VideoDetailPresenter = {
  toHttp: ({ video, progress }: VideoDetail) => ({
    ...VideoPresenter.toHttp(video),
    progress: progress && VideoProgressPresenter.toHttp(progress),
  }),
};
