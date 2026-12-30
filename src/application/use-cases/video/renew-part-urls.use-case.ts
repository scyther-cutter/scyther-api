import type { ObjectStorage } from '@/application/ports/object-storage';
import { AppError, uploadExpired, videoNotFound } from '@/domain/errors';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import {
  countParts,
  partUrlTtlSeconds,
  type PresignedUpload,
} from './presigned-upload';

export type RenewPartUrlsInput = {
  userId: string;
  videoId: string;
  partNumbers: number[];
};

export class RenewPartUrlsUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly objectStorage: ObjectStorage,
    private readonly partSize: number,
  ) {}

  async execute(input: RenewPartUrlsInput): Promise<PresignedUpload> {
    const { userId, videoId, partNumbers } = input;
    const video = await this.videoRepository.findOwned(videoId, userId);
    if (!video) throw videoNotFound();
    if (video.status !== 'PENDING_UPLOAD') throw uploadExpired();

    const lastPart = countParts(video.sizeBytes, this.partSize);
    if (partNumbers.some((partNumber) => partNumber > lastPart)) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Este upload só tem partes de 1 a ${lastPart}.`,
      );
    }

    const parts = await this.objectStorage.presignParts({
      key: video.sourceKey,
      uploadId: video.uploadId,
      partNumbers,
      expiresInSeconds: partUrlTtlSeconds,
    });
    return { partSize: this.partSize, parts };
  }
}
