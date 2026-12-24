import type { Clock } from '@/application/ports/clock';
import type { ObjectStorage } from '@/application/ports/object-storage';
import type { StatusPublisher } from '@/application/ports/status-publisher';
import {
  sweepAll,
  type SweepResult,
} from '@/application/use-cases/sweep-result';
import type { Video } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import { decideTransition } from '@/domain/video/state-machines/video-state-machine';

export type AbandonStaleUploadsOptions = {
  abandonAfterMs: number;
  batchSize: number;
};

export class AbandonStaleUploadsUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly objectStorage: ObjectStorage,
    private readonly statusPublisher: StatusPublisher,
    private readonly clock: Clock,
    private readonly options: AbandonStaleUploadsOptions,
  ) {}

  async execute(): Promise<SweepResult> {
    const { abandonAfterMs, batchSize } = this.options;
    const createdBefore = new Date(this.clock.now().getTime() - abandonAfterMs);
    const videos = await this.videoRepository.listStaleUploads(
      createdBefore,
      batchSize,
    );
    return sweepAll(videos, (video) => this.abandon(video));
  }

  private async abandon(video: Video): Promise<boolean> {
    const decision = decideTransition(video, { type: 'UPLOAD_TIMED_OUT' });
    if (decision.type === 'discard') return false;

    await this.objectStorage.abortMultipartUpload(
      video.sourceKey,
      video.uploadId,
    );

    const abandoned: Video = { ...video, status: decision.to };
    const applied = await this.videoRepository.applyTransition({
      from: video.status,
      video: abandoned,
    });
    if (applied) await this.statusPublisher.publish(abandoned);
    return applied;
  }
}
