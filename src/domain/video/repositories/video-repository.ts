import type { Video } from '@/domain/video/entities/video';

export interface VideoRepository {
  create(video: Video): Promise<void>;
}
