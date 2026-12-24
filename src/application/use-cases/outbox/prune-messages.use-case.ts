import type { Clock } from '@/application/ports/clock';
import type { Outbox } from '@/application/ports/outbox';
import type { SweepResult } from '@/application/use-cases/sweep-result';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';

export type PruneMessagesOptions = {
  retentionMs: number;
};

export class PruneMessagesUseCase {
  constructor(
    private readonly outbox: Outbox,
    private readonly videoRepository: VideoRepository,
    private readonly clock: Clock,
    private readonly options: PruneMessagesOptions,
  ) {}

  async execute(): Promise<SweepResult> {
    const before = new Date(
      this.clock.now().getTime() - this.options.retentionMs,
    );
    const requests = await this.outbox.deletePublished(before);
    const events = await this.videoRepository.deleteProcessedEvents(before);
    return { affected: requests + events, errors: [] };
  }
}
