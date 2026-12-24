import type { StatusPublisher } from '@/application/ports/status-publisher';
import type { Video } from '@/domain/video/entities/video';
import type { WorkerEvent } from '@/domain/video/messages/worker-event';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import {
  decideTransition,
  type DiscardReason,
  type ProcessingEvent,
} from '@/domain/video/state-machines/video-state-machine';

export type ApplyWorkerEventResult =
  | { outcome: 'applied'; video: Video }
  | { outcome: 'discarded'; reason: DiscardReason | 'VIDEO_NOT_FOUND' }
  | { outcome: 'duplicate' };

const triggers: Record<WorkerEvent['type'], ProcessingEvent['type']> = {
  'evt.video.processing-started': 'PROCESSING_STARTED',
  'evt.video.completed': 'PROCESSING_COMPLETED',
  'evt.video.failed': 'PROCESSING_FAILED',
};

export class ApplyWorkerEventUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly statusPublisher: StatusPublisher,
  ) {}

  async execute(event: WorkerEvent): Promise<ApplyWorkerEventResult> {
    let result: ApplyWorkerEventResult = { outcome: 'duplicate' };

    await this.videoRepository.applyMessageOnce(
      event.messageId,
      event.payload.videoId,
      (video) => {
        result = apply(event, video);
        return result.outcome === 'applied' ? result.video : undefined;
      },
    );

    return this.announce(result);
  }

  private async announce(result: ApplyWorkerEventResult) {
    if (result.outcome === 'applied') {
      await this.statusPublisher.publish(result.video);
    }
    return result;
  }
}

function apply(
  event: WorkerEvent,
  video: Video | undefined,
): ApplyWorkerEventResult {
  if (!video) return { outcome: 'discarded', reason: 'VIDEO_NOT_FOUND' };

  const decision = decideTransition(video, {
    type: triggers[event.type],
    occurredAt: event.occurredAt,
    execution: event.payload.execution,
  });
  if (decision.type === 'discard') {
    return { outcome: 'discarded', reason: decision.reason };
  }

  return {
    outcome: 'applied',
    video: { ...video, status: decision.to, ...changesFrom(event) },
  };
}

function changesFrom(event: WorkerEvent): Partial<Video> {
  switch (event.type) {
    case 'evt.video.processing-started':
      return { startedAt: event.occurredAt };
    case 'evt.video.completed': {
      const {
        frameCount,
        durationSeconds,
        zipKey,
        zipSizeBytes,
        thumbnailKey,
      } = event.payload;
      return {
        completedAt: event.occurredAt,
        frameCount,
        durationSeconds,
        zipKey,
        zipSizeBytes,
        thumbnailKey,
      };
    }
    case 'evt.video.failed': {
      const { errorCode, errorMessage } = event.payload;
      return { errorCode, errorMessage };
    }
  }
}
