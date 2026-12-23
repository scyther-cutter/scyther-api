import type { Video, VideoStatus } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import { VideoCursor } from '@/domain/video/value-objects/video-cursor';

const defaultLimit = 20;

export type ListVideosInput = {
  userId: string;
  limit?: number;
  cursor?: string;
  status?: VideoStatus;
};

export type VideoPage = { items: Video[]; nextCursor: string | null };

export class ListVideosUseCase {
  constructor(private readonly videoRepository: VideoRepository) {}

  async execute(input: ListVideosInput): Promise<VideoPage> {
    const { userId, limit = defaultLimit, cursor, status } = input;
    const found = await this.videoRepository.listOwned({
      userId,
      status,
      after: cursor === undefined ? undefined : VideoCursor.decode(cursor),
      limit: limit + 1,
    });

    const items = found.slice(0, limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        last && found.length > limit ? VideoCursor.encode(last) : null,
    };
  }
}
