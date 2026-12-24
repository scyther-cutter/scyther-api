import type { Clock } from '@/application/ports/clock';
import type { Counter } from '@/application/ports/counter';
import type {
  CompletedPart,
  ObjectStorage,
  StoredObject,
} from '@/application/ports/object-storage';
import type { StatusPublisher } from '@/application/ports/status-publisher';
import { AppError, unauthorized, videoNotFound } from '@/domain/errors';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import {
  SIZE_MISMATCH,
  type Video,
  type VideoStatus,
} from '@/domain/video/entities/video';
import { processVideoCommand } from '@/domain/video/messages/process-video-command';
import type {
  VideoRepository,
  VideoTransition,
} from '@/domain/video/repositories/video-repository';
import {
  decideTransition,
  type VideoTrigger,
} from '@/domain/video/state-machines/video-state-machine';

const sourceLifetimeMs = 7 * 24 * 60 * 60 * 1000;

const sizeMismatchMessage =
  'O arquivo enviado não tem o tamanho informado. Envie o vídeo de novo.';

const uploadExpired = () =>
  new AppError(
    'UPLOAD_EXPIRED',
    'O prazo deste upload acabou. Envie o vídeo de novo.',
  );

function nextStatus(video: Video, trigger: VideoTrigger): VideoStatus {
  const decision = decideTransition(video, trigger);
  if (decision.type === 'discard') {
    throw new Error(`${trigger.type} discarded: ${decision.reason}`);
  }
  return decision.to;
}

export type CompleteUploadInput = {
  userId: string;
  videoId: string;
  parts: CompletedPart[];
};

export class CompleteUploadUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly userRepository: UserRepository,
    private readonly objectStorage: ObjectStorage,
    private readonly statusPublisher: StatusPublisher,
    private readonly queuedVideos: Counter,
    private readonly clock: Clock,
  ) {}

  async execute(input: CompleteUploadInput): Promise<Video> {
    const { userId, videoId, parts } = input;
    const video = await this.findVideo(videoId, userId);
    if (video.status !== 'PENDING_UPLOAD') return video;

    const source = await this.storeSource(video, parts);

    return source.sizeBytes === video.sizeBytes
      ? this.queue(video, source)
      : this.failBySize(video);
  }

  private async findVideo(videoId: string, userId: string) {
    const video = await this.videoRepository.findOwned(videoId, userId);
    if (!video) throw videoNotFound();
    if (video.status === 'ABANDONED') throw uploadExpired();
    return video;
  }

  private async storeSource(
    video: Video,
    parts: CompletedPart[],
  ): Promise<StoredObject> {
    const result = await this.objectStorage.completeMultipartUpload({
      key: video.sourceKey,
      uploadId: video.uploadId,
      parts,
    });
    if (result === 'invalid-parts') {
      throw new AppError(
        'VALIDATION_ERROR',
        'As partes informadas não conferem com as enviadas.',
      );
    }

    const source = await this.objectStorage.findObject(video.sourceKey);
    if (!source) throw uploadExpired();
    return source;
  }

  private async queue(video: Video, source: StoredObject): Promise<Video> {
    const user = await this.userRepository.findById(video.userId);
    if (!user) throw unauthorized();

    const queuedAt = this.clock.now();
    const queued: Video = {
      ...video,
      status: nextStatus(video, { type: 'UPLOAD_COMPLETED' }),
      queuedAt,
      expiresAt: new Date(source.lastModified.getTime() + sourceLifetimeMs),
    };
    const applied = await this.applyTransition({
      from: video.status,
      video: queued,
      command: processVideoCommand(queued, user.email, queuedAt),
    });

    if (!applied) return this.findVideo(video.id, video.userId);

    this.queuedVideos.inc();
    return queued;
  }

  private async applyTransition(transition: VideoTransition): Promise<boolean> {
    const applied = await this.videoRepository.applyTransition(transition);
    if (applied) await this.statusPublisher.publish(transition.video);
    return applied;
  }

  private async failBySize(video: Video): Promise<never> {
    await this.applyTransition({
      from: video.status,
      video: {
        ...video,
        status: nextStatus(video, { type: 'UPLOAD_SIZE_MISMATCHED' }),
        errorCode: SIZE_MISMATCH,
        errorMessage: sizeMismatchMessage,
      },
    });
    await this.objectStorage.deleteObject(video.sourceKey);

    throw new AppError('SIZE_MISMATCH', sizeMismatchMessage);
  }
}
