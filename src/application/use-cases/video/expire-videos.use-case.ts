import type { Clock } from '@/application/ports/clock';
import type { StatusPublisher } from '@/application/ports/status-publisher';
import {
  sweepAll,
  type SweepResult,
} from '@/application/use-cases/sweep-result';
import type { Video } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import { decideTransition } from '@/domain/video/state-machines/video-state-machine';

export type ExpireVideosOptions = {
  batchSize: number;
};

export class ExpireVideosUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly statusPublisher: StatusPublisher,
    private readonly clock: Clock,
    private readonly options: ExpireVideosOptions,
  ) {}

  async execute(): Promise<SweepResult> {
    const now = this.clock.now();
    const videos = await this.videoRepository.listExpired(
      now,
      this.options.batchSize,
    );
    return sweepAll(videos, (video) => this.expire(video, now));
  }

  private async expire(video: Video, at: Date): Promise<boolean> {
    const decision = decideTransition(video, {
      type: 'EXPIRATION_REACHED',
      at,
    });
    if (decision.type === 'discard') return false;

    const expired: Video = { ...video, status: decision.to };
    const applied = await this.videoRepository.applyTransition({
      from: video.status,
      video: expired,
    });
    if (applied) await this.statusPublisher.publish(expired);
    return applied;
  }
}
