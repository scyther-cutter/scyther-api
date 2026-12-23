import type { ProgressStore } from '@/application/ports/progress-store';
import { videoNotFound } from '@/domain/errors';
import type { Video } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import type { Progress } from '@/domain/video/value-objects/progress';

export type GetVideoInput = { userId: string; videoId: string };

export type VideoDetail = { video: Video; progress?: Progress };

export class GetVideoUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly progressStore: ProgressStore,
  ) {}

  async execute({ userId, videoId }: GetVideoInput): Promise<VideoDetail> {
    const video = await this.videoRepository.findOwned(videoId, userId);
    if (!video) throw videoNotFound();

    return { video, progress: await this.progressStore.findLatest(videoId) };
  }
}
