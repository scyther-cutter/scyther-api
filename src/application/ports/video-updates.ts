import type { Progress } from '@/domain/video/value-objects/progress';

export type UpdatesListener<T> = {
  subscribed(): void;
  received(update: T): void;
};

export type CancelSubscription = () => void;

export interface VideoUpdates {
  onStatusChange(
    userId: string,
    listener: UpdatesListener<string>,
  ): CancelSubscription;
  onProgress(
    videoId: string,
    listener: UpdatesListener<Progress>,
  ): CancelSubscription;
}
