import type { FrameFormat, Video } from '@/domain/video/entities/video';

export type ProcessVideoCommand = {
  messageId: string;
  type: 'cmd.video.process';
  version: 1;
  occurredAt: string;
  correlationId: string;
  attempt: 1;
  payload: {
    videoId: string;
    execution: number;
    userId: string;
    userEmail: string;
    sourceKey: string;
    fps: number;
    frameFormat: FrameFormat;
    originalFilename: string;
  };
};

export const processVideoCommand = (
  video: Video,
  userEmail: string,
  occurredAt: Date,
): ProcessVideoCommand => ({
  messageId: Bun.randomUUIDv7(),
  type: 'cmd.video.process',
  version: 1,
  occurredAt: occurredAt.toISOString(),
  correlationId: video.id,
  attempt: 1,
  payload: {
    videoId: video.id,
    execution: video.reprocessCount,
    userId: video.userId,
    userEmail,
    sourceKey: video.sourceKey,
    fps: video.fps,
    frameFormat: video.frameFormat,
    originalFilename: video.originalFilename,
  },
});
