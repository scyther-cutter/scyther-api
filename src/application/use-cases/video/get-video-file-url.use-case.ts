import type { Clock } from '@/application/ports/clock';
import type { ObjectStorage } from '@/application/ports/object-storage';
import { AppError, videoNotFound } from '@/domain/errors';
import type { Video } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';

const urlLifetimeSeconds = 5 * 60;

export type VideoFile = 'zip' | 'thumbnail';

export type GetVideoFileUrlInput = {
  userId: string;
  videoId: string;
  file: VideoFile;
};

export class GetVideoFileUrlUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly objectStorage: ObjectStorage,
    private readonly clock: Clock,
  ) {}

  async execute(input: GetVideoFileUrlInput): Promise<string> {
    const { userId, videoId, file } = input;
    const video = await this.videoRepository.findOwned(videoId, userId);
    if (!video) throw videoNotFound();
    if (this.hasExpired(video)) {
      throw new AppError('EXPIRED', 'Este vídeo expirou. Envie-o de novo.');
    }

    const key = file === 'zip' ? video.zipKey : video.thumbnailKey;
    if (video.status !== 'COMPLETED' || !key) {
      throw new AppError(
        'NOT_READY',
        'Só é possível baixar um vídeo concluído.',
      );
    }
    return this.objectStorage.presignDownload(key, urlLifetimeSeconds);
  }

  private hasExpired({ status, expiresAt }: Video): boolean {
    return (
      status === 'EXPIRED' ||
      (status === 'COMPLETED' &&
        expiresAt !== undefined &&
        this.clock.now() >= expiresAt)
    );
  }
}
