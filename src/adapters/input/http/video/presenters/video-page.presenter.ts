import type { VideoPage } from '@/application/use-cases/video/list-videos.use-case';
import { VideoPresenter } from './video.presenter';

export const VideoPagePresenter = {
  toHttp: ({ items, nextCursor }: VideoPage) => ({
    items: items.map(VideoPresenter.toHttp),
    nextCursor,
  }),
};
