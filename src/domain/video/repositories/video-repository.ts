import type { Video, VideoStatus } from '@/domain/video/entities/video';
import type { ProcessVideoCommand } from '@/domain/video/messages/process-video-command';

export type VideoTransition = {
  from: VideoStatus;
  video: Video;
  command?: ProcessVideoCommand;
};

export interface VideoRepository {
  create(video: Video): Promise<void>;
  findOwned(id: string, userId: string): Promise<Video | undefined>;
  applyTransition(transition: VideoTransition): Promise<boolean>;
}
