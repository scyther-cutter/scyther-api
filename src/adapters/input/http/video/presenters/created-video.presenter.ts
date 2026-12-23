import type { CreatedVideo } from '@/application/use-cases/video/create-video.use-case';
import { VideoPresenter } from './video.presenter';

export const CreatedVideoPresenter = {
  toHttp: ({ video, upload }: CreatedVideo) => ({
    video: VideoPresenter.toHttp(video),
    upload: {
      partSize: upload.partSize,
      parts: upload.parts.map(({ partNumber, url }) => ({ partNumber, url })),
    },
  }),
};
