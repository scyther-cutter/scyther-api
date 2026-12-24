import type { Video, VideoStatus } from '@/domain/video/entities/video';
import type { ProcessVideoCommand } from '@/domain/video/messages/process-video-command';
import type { VideoPosition } from '@/domain/video/value-objects/video-cursor';

export type ListOwnedVideos = {
  userId: string;
  status?: VideoStatus;
  after?: VideoPosition;
  limit: number;
};

export type VideoTransition = {
  from: VideoStatus;
  video: Video;
  command?: ProcessVideoCommand;
};

export type ChangeVideo = (video: Video | undefined) => Video | undefined;

export type BeforeDelete = (video: Video) => Promise<void>;

export interface VideoRepository {
  create(video: Video): Promise<void>;
  findOwned(id: string, userId: string): Promise<Video | undefined>;
  listOwned(query: ListOwnedVideos): Promise<Video[]>;
  listActive(userId: string): Promise<Video[]>;
  listStaleUploads(createdBefore: Date, limit: number): Promise<Video[]>;
  listExpired(at: Date, limit: number): Promise<Video[]>;
  listStuckInQueue(requestedBefore: Date, limit: number): Promise<Video[]>;
  requestAgain(
    videoId: string,
    requestedBefore: Date,
    command: ProcessVideoCommand,
  ): Promise<boolean>;
  applyTransition(transition: VideoTransition): Promise<boolean>;
  deleteOwned(
    id: string,
    userId: string,
    beforeDelete: BeforeDelete,
  ): Promise<boolean>;
  applyMessageOnce(
    messageId: string,
    videoId: string,
    change: ChangeVideo,
  ): Promise<void>;
  deleteProcessedEvents(before: Date): Promise<number>;
}
