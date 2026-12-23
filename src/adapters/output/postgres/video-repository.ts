import type { Video } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import type { SQL } from 'bun';

export class PostgresVideoRepository implements VideoRepository {
  constructor(private readonly sql: SQL) {}

  async create(video: Video): Promise<void> {
    await this.sql`
      INSERT INTO videos (
        id, user_id, original_filename, content_type, size_bytes, fps,
        frame_format, status, source_key, upload_id, created_at, updated_at
      )
      VALUES (
        ${video.id}, ${video.userId}, ${video.originalFilename},
        ${video.contentType}, ${video.sizeBytes}, ${video.fps},
        ${video.frameFormat}, ${video.status}, ${video.sourceKey},
        ${video.uploadId}, ${video.createdAt}, ${video.createdAt}
      )
    `;
  }
}
