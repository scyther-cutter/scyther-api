import type { VideoStatus } from '@/domain/video/entities/video';
import type { Progress } from '@/domain/video/value-objects/progress';

export type VideoSummary = { id: string; status: VideoStatus };

export type UpdatesListener<T> = {
  subscribed(): void;
  received(update: T): void;
};

export type CancelSubscription = () => void;

export interface VideoUpdates {
  onStatus(
    userId: string,
    listener: UpdatesListener<VideoSummary>,
  ): CancelSubscription;
  onProgress(
    videoId: string,
    listener: UpdatesListener<Progress>,
  ): CancelSubscription;
}
