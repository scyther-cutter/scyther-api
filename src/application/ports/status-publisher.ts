import type { Video } from '@/domain/video/entities/video';

export interface StatusPublisher {
  publish(video: Video): Promise<void>;
}
