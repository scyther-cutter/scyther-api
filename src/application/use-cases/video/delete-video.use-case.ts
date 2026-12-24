import type { ObjectStorage } from '@/application/ports/object-storage';
import { AppError, videoNotFound } from '@/domain/errors';
import {
  isActive,
  outputKeysOf,
  type Video,
} from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';

const videoActive = () =>
  new AppError(
    'VIDEO_ACTIVE',
    'O vídeo está na fila ou em processamento. Espere terminar para excluir.',
  );

export type DeleteVideoInput = { userId: string; videoId: string };

export class DeleteVideoUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly objectStorage: ObjectStorage,
  ) {}

  async execute({ userId, videoId }: DeleteVideoInput): Promise<void> {
    const deleted = await this.videoRepository.deleteOwned(
      videoId,
      userId,
      async (video) => {
        if (isActive(video.status)) throw videoActive();
        await this.deleteFiles(video);
      },
    );
    if (!deleted) throw videoNotFound();
  }

  private async deleteFiles(video: Video): Promise<void> {
    if (video.status === 'PENDING_UPLOAD') {
      await this.objectStorage.abortMultipartUpload(
        video.sourceKey,
        video.uploadId,
      );
    }
    for (const key of [...outputKeysOf(video), video.sourceKey]) {
      await this.objectStorage.deleteObject(key);
    }
  }
}
