import type { Progress } from '@/domain/video/value-objects/progress';

export interface ProgressStore {
  findLatest(videoId: string): Promise<Progress | undefined>;
}
