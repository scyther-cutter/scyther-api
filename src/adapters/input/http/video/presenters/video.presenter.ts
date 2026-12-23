import type { Video } from '@/domain/video/entities/video';

export const VideoPresenter = {
  toHttp: (video: Video) => ({
    id: video.id,
    filename: video.originalFilename,
    contentType: video.contentType,
    sizeBytes: video.sizeBytes,
    fps: video.fps,
    frameFormat: video.frameFormat,
    status: video.status,
    createdAt: video.createdAt.toISOString(),
  }),
};
