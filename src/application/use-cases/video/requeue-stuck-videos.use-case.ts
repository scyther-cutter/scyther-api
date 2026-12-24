import type { Clock } from '@/application/ports/clock';
import {
  sweepAll,
  type SweepResult,
} from '@/application/use-cases/sweep-result';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import type { Video } from '@/domain/video/entities/video';
import { processVideoCommand } from '@/domain/video/messages/process-video-command';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';

export type RequeueStuckVideosOptions = {
  stuckAfterMs: number;
  batchSize: number;
};

export class RequeueStuckVideosUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly userRepository: UserRepository,
    private readonly clock: Clock,
    private readonly options: RequeueStuckVideosOptions,
  ) {}

  async execute(): Promise<SweepResult> {
    const { stuckAfterMs, batchSize } = this.options;
    const now = this.clock.now();
    const videos = await this.videoRepository.listStuckInQueue(
      new Date(now.getTime() - stuckAfterMs),
      batchSize,
    );
    return sweepAll(videos, (video) => this.requeue(video, now));
  }

  private async requeue(video: Video, at: Date): Promise<boolean> {
    const user = await this.userRepository.findById(video.userId);
    if (!user) throw new Error(`Video ${video.id} has no owner`);

    return this.videoRepository.requestAgain(
      video.id,
      processVideoCommand(video, user.email, at),
    );
  }
}
