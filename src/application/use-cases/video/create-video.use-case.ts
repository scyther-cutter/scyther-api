import type { Clock } from '@/application/ports/clock';
import type {
  ObjectStorage,
  UploadPart,
} from '@/application/ports/object-storage';
import { AppError } from '@/domain/errors';
import type { FrameFormat, Video } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import { Filename } from '@/domain/video/value-objects/filename';

const partUrlTtlSeconds = 15 * 60;

export type CreateVideoInput = {
  userId: string;
  filename: string;
  sizeBytes: number;
  contentType: string;
  fps?: number;
  frameFormat?: FrameFormat;
};

export type UploadLimits = { maxVideoBytes: number; partSize: number };

export type CreatedVideo = {
  video: Video;
  upload: { partSize: number; parts: UploadPart[] };
};

export class CreateVideoUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly objectStorage: ObjectStorage,
    private readonly clock: Clock,
    private readonly limits: UploadLimits,
  ) {}

  async execute(input: CreateVideoInput): Promise<CreatedVideo> {
    const { maxVideoBytes, partSize } = this.limits;
    const filename = Filename.from(input.filename);
    if (input.sizeBytes > maxVideoBytes) {
      throw new AppError(
        'TOO_LARGE',
        'O vídeo ultrapassa o tamanho máximo permitido.',
      );
    }

    const id = Bun.randomUUIDv7();
    const sourceKey = `uploads/${input.userId}/${id}/source`;
    const uploadId = await this.objectStorage.startMultipartUpload(
      sourceKey,
      input.contentType,
    );
    const parts = await this.objectStorage.presignParts({
      key: sourceKey,
      uploadId,
      partCount: Math.ceil(input.sizeBytes / partSize),
      expiresInSeconds: partUrlTtlSeconds,
    });

    const video: Video = {
      id,
      userId: input.userId,
      originalFilename: filename.value,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      fps: input.fps ?? 1,
      frameFormat: input.frameFormat ?? 'JPEG',
      status: 'PENDING_UPLOAD',
      sourceKey,
      uploadId,
      reprocessCount: 0,
      createdAt: this.clock.now(),
    };
    await this.videoRepository.create(video);

    return { video, upload: { partSize, parts } };
  }
}
