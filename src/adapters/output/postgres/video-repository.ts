import type {
  FrameFormat,
  Video,
  VideoStatus,
} from '@/domain/video/entities/video';
import type {
  VideoRepository,
  VideoTransition,
} from '@/domain/video/repositories/video-repository';
import { currentTraceHeaders } from '@/observability/trace-headers';
import type { SQL } from 'bun';

type VideoRow = {
  id: string;
  user_id: string;
  original_filename: string;
  content_type: string;
  size_bytes: string;
  fps: string;
  frame_format: FrameFormat;
  status: VideoStatus;
  source_key: string;
  upload_id: string;
  created_at: Date;
  queued_at: Date | null;
  expires_at: Date | null;
  error_code: string | null;
  error_message: string | null;
};

const toVideo = (row: VideoRow): Video => ({
  id: row.id,
  userId: row.user_id,
  originalFilename: row.original_filename,
  contentType: row.content_type,
  sizeBytes: Number(row.size_bytes),
  fps: Number(row.fps),
  frameFormat: row.frame_format,
  status: row.status,
  sourceKey: row.source_key,
  uploadId: row.upload_id,
  createdAt: row.created_at,
  queuedAt: row.queued_at ?? undefined,
  expiresAt: row.expires_at ?? undefined,
  errorCode: row.error_code ?? undefined,
  errorMessage: row.error_message ?? undefined,
});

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

  async findOwned(id: string, userId: string): Promise<Video | undefined> {
    const [row]: VideoRow[] = await this.sql`
      SELECT * FROM videos WHERE id = ${id} AND user_id = ${userId}
    `;
    return row && toVideo(row);
  }

  applyTransition({ from, video, command }: VideoTransition): Promise<boolean> {
    const headers = currentTraceHeaders();

    return this.sql.begin(async (tx) => {
      const updated: { id: string }[] = await tx`
        UPDATE videos
        SET status = ${video.status},
            queued_at = ${video.queuedAt ?? null},
            expires_at = ${video.expiresAt ?? null},
            error_code = ${video.errorCode ?? null},
            error_message = ${video.errorMessage ?? null},
            updated_at = now()
        WHERE id = ${video.id} AND status = ${from}
        RETURNING id
      `;
      if (updated.length === 0) return false;

      if (command) {
        await tx`
          INSERT INTO outbox (id, message_id, routing_key, payload, headers)
          VALUES (
            ${Bun.randomUUIDv7()}, ${command.messageId}, ${command.type},
            ${command}::jsonb, ${headers}::jsonb
          )
        `;
      }
      return true;
    });
  }
}
