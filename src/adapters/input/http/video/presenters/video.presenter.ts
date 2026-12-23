import type {
  FrameFormat,
  Video,
  VideoStatus,
} from '@/domain/video/entities/video';

export type HttpVideo = {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  fps: number;
  frameFormat: FrameFormat;
  status: VideoStatus;
  createdAt: string;
  expiresAt?: string;
  frameCount?: number;
  durationSeconds?: number;
  zipSizeBytes?: number;
  error?: { code: string; message: string };
};

export const VideoPresenter = {
  toHttp: (video: Video): HttpVideo => ({
    id: video.id,
    filename: video.originalFilename,
    contentType: video.contentType,
    sizeBytes: video.sizeBytes,
    fps: video.fps,
    frameFormat: video.frameFormat,
    status: video.status,
    createdAt: video.createdAt.toISOString(),
    expiresAt: video.expiresAt?.toISOString(),
    frameCount: video.frameCount,
    durationSeconds: video.durationSeconds,
    zipSizeBytes: video.zipSizeBytes,
    error:
      video.errorCode && video.errorMessage
        ? { code: video.errorCode, message: video.errorMessage }
        : undefined,
  }),
};
