import type { CreatedVideo } from '@/application/use-cases/video/create-video.use-case';
import { PresignedUploadPresenter } from './presigned-upload.presenter';
import { VideoPresenter } from './video.presenter';

export const CreatedVideoPresenter = {
  toHttp: ({ video, upload }: CreatedVideo) => ({
    video: VideoPresenter.toHttp(video),
    upload: PresignedUploadPresenter.toHttp(upload),
  }),
};
