import type { Clock } from '@/application/ports/clock';
import type { Counter } from '@/application/ports/counter';
import type { StatusPublisher } from '@/application/ports/status-publisher';
import {
  AppError,
  unauthorized,
  videoExpired,
  videoNotFound,
} from '@/domain/errors';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import type { FrameFormat, Video } from '@/domain/video/entities/video';
import { processVideoCommand } from '@/domain/video/messages/process-video-command';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import { decideTransition } from '@/domain/video/state-machines/video-state-machine';

const notReprocessable = () =>
  new AppError(
    'NOT_REPROCESSABLE',
    'Só é possível reprocessar um vídeo concluído ou que falhou no processamento.',
  );

const noResult = {
  startedAt: undefined,
  completedAt: undefined,
  frameCount: undefined,
  durationSeconds: undefined,
  zipKey: undefined,
  zipSizeBytes: undefined,
  thumbnailKey: undefined,
  errorCode: undefined,
  errorMessage: undefined,
} satisfies Partial<Video>;

export type ReprocessVideoInput = {
  userId: string;
  videoId: string;
  fps?: number;
  frameFormat?: FrameFormat;
};

export class ReprocessVideoUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly userRepository: UserRepository,
    private readonly statusPublisher: StatusPublisher,
    private readonly queuedVideos: Counter,
    private readonly clock: Clock,
  ) {}

  async execute(input: ReprocessVideoInput): Promise<Video> {
    const video = await this.findVideo(input);
    const requestedAt = this.clock.now();
    const queued = queueAgain(video, input, requestedAt);

    const user = await this.userRepository.findById(video.userId);
    if (!user) throw unauthorized();

    const applied = await this.videoRepository.applyTransition({
      from: video.status,
      video: queued,
      command: processVideoCommand(queued, user.email, requestedAt),
    });
    if (!applied) throw refusalOf(await this.findVideo(input));

    await this.statusPublisher.publish(queued);
    this.queuedVideos.inc();
    return queued;
  }

  private async findVideo({ videoId, userId }: ReprocessVideoInput) {
    const video = await this.videoRepository.findOwned(videoId, userId);
    if (!video) throw videoNotFound();
    return video;
  }
}

function queueAgain(
  video: Video,
  { fps = video.fps, frameFormat = video.frameFormat }: ReprocessVideoInput,
  at: Date,
): Video {
  const decision = decideTransition(video, { type: 'REPROCESS_REQUESTED', at });
  if (decision.type === 'discard') {
    throw decision.reason === 'PAST_EXPIRATION'
      ? videoExpired()
      : refusalOf(video);
  }

  return {
    ...video,
    ...noResult,
    status: decision.to,
    fps,
    frameFormat,
    queuedAt: at,
    reprocessCount: video.reprocessCount + 1,
  };
}

const refusalOf = ({ status }: Video) =>
  status === 'EXPIRED' ? videoExpired() : notReprocessable();
