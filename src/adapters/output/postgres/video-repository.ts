import {
  activeStatuses,
  type FrameFormat,
  type Video,
  type VideoStatus,
} from '@/domain/video/entities/video';
import type {
  ChangeVideo,
  BeforeDelete,
  ListOwnedVideos,
  VideoRepository,
  VideoTransition,
} from '@/domain/video/repositories/video-repository';
import type { Clock } from '@/application/ports/clock';
import type { ProcessVideoCommand } from '@/domain/video/messages/process-video-command';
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
  reprocess_count: number;
  created_at: Date;
  queued_at: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  expires_at: Date | null;
  frame_count: number | null;
  duration_seconds: string | null;
  zip_key: string | null;
  zip_size_bytes: string | null;
  thumbnail_key: string | null;
  error_code: string | null;
  error_message: string | null;
};

const toNumber = (value: string | null) =>
  value === null ? undefined : Number(value);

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
  reprocessCount: row.reprocess_count,
  createdAt: row.created_at,
  queuedAt: row.queued_at ?? undefined,
  startedAt: row.started_at ?? undefined,
  completedAt: row.completed_at ?? undefined,
  expiresAt: row.expires_at ?? undefined,
  frameCount: row.frame_count ?? undefined,
  durationSeconds: toNumber(row.duration_seconds),
  zipKey: row.zip_key ?? undefined,
  zipSizeBytes: toNumber(row.zip_size_bytes),
  thumbnailKey: row.thumbnail_key ?? undefined,
  errorCode: row.error_code ?? undefined,
  errorMessage: row.error_message ?? undefined,
});

export class PostgresVideoRepository implements VideoRepository {
  constructor(
    private readonly sql: SQL,
    private readonly clock: Clock,
  ) {}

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

  async listOwned(query: ListOwnedVideos): Promise<Video[]> {
    const { userId, status, after, limit } = query;
    const rows: VideoRow[] = await this.sql`
      SELECT * FROM videos
      WHERE user_id = ${userId}
        ${status ? this.sql`AND status = ${status}` : this.sql``}
        ${after ? this.sql`AND (created_at, id) < (${after.createdAt}, ${after.id}::uuid)` : this.sql``}
      ORDER BY created_at DESC, id DESC
      LIMIT ${limit}
    `;
    return rows.map(toVideo);
  }

  async listActive(userId: string): Promise<Video[]> {
    const rows: VideoRow[] = await this.sql`
      SELECT * FROM videos
      WHERE user_id = ${userId} AND status IN ${this.sql(activeStatuses)}
    `;
    return rows.map(toVideo);
  }

  async listStaleUploads(createdBefore: Date, limit: number): Promise<Video[]> {
    const rows: VideoRow[] = await this.sql`
      SELECT * FROM videos
      WHERE status = 'PENDING_UPLOAD' AND created_at < ${createdBefore}
      ORDER BY created_at
      LIMIT ${limit}
    `;
    return rows.map(toVideo);
  }

  async listExpired(at: Date, limit: number): Promise<Video[]> {
    const rows: VideoRow[] = await this.sql`
      SELECT * FROM videos
      WHERE status IN ('COMPLETED', 'FAILED') AND expires_at <= ${at}
      ORDER BY expires_at
      LIMIT ${limit}
    `;
    return rows.map(toVideo);
  }

  async listStuckInQueue(
    requestedBefore: Date,
    limit: number,
  ): Promise<Video[]> {
    const rows: VideoRow[] = await this.sql`
      SELECT * FROM videos
      WHERE status = 'QUEUED' AND updated_at < ${requestedBefore}
        AND NOT EXISTS (
          SELECT 1 FROM outbox
          WHERE payload->>'correlationId' = videos.id::text
            AND (published_at IS NULL OR published_at >= ${requestedBefore})
        )
      ORDER BY updated_at
      LIMIT ${limit}
    `;
    return rows.map(toVideo);
  }

  requestAgain(
    videoId: string,
    requestedBefore: Date,
    command: ProcessVideoCommand,
  ): Promise<boolean> {
    const headers = currentTraceHeaders();

    return this.sql.begin(async (tx) => {
      const updated: { id: string }[] = await tx`
        UPDATE videos
        SET updated_at = ${this.clock.now()}
        WHERE id = ${videoId} AND status = 'QUEUED'
          AND updated_at < ${requestedBefore}
        RETURNING id
      `;
      if (updated.length === 0) return false;

      await addToOutbox(tx, command, headers);
      return true;
    });
  }

  applyTransition({ from, video, command }: VideoTransition): Promise<boolean> {
    const headers = currentTraceHeaders();

    return this.sql.begin(async (tx) => {
      if (!(await update(tx, from, video, this.clock.now()))) return false;

      if (command) await addToOutbox(tx, command, headers);
      return true;
    });
  }

  deleteOwned(
    id: string,
    userId: string,
    beforeDelete: BeforeDelete,
  ): Promise<boolean> {
    return this.sql.begin(async (tx) => {
      const [row]: VideoRow[] = await tx`
        SELECT * FROM videos
        WHERE id = ${id} AND user_id = ${userId}
        FOR UPDATE
      `;
      if (!row) return false;

      await beforeDelete(toVideo(row));
      await tx`DELETE FROM videos WHERE id = ${id}`;
      return true;
    });
  }

  async deleteProcessedEvents(before: Date): Promise<number> {
    const { count } = await this.sql`
      DELETE FROM processed_events WHERE processed_at < ${before}
    `;
    return count;
  }

  applyMessageOnce(
    messageId: string,
    videoId: string,
    change: ChangeVideo,
  ): Promise<void> {
    return this.sql.begin(async (tx) => {
      const recorded: { message_id: string }[] = await tx`
        INSERT INTO processed_events (message_id)
        VALUES (${messageId})
        ON CONFLICT DO NOTHING
        RETURNING message_id
      `;
      if (recorded.length === 0) return;

      const [row]: VideoRow[] = await tx`
        SELECT * FROM videos WHERE id = ${videoId} FOR UPDATE
      `;
      const changed = change(row && toVideo(row));
      if (row && changed) {
        await update(tx, row.status, changed, this.clock.now());
      }
    });
  }
}

async function addToOutbox(
  tx: SQL,
  command: ProcessVideoCommand,
  headers: Record<string, string>,
): Promise<void> {
  await tx`
    INSERT INTO outbox (id, message_id, routing_key, payload, headers)
    VALUES (
      ${Bun.randomUUIDv7()}, ${command.messageId}, ${command.type},
      ${command}::jsonb, ${headers}::jsonb
    )
  `;
}

async function update(
  tx: SQL,
  from: VideoStatus,
  video: Video,
  updatedAt: Date,
): Promise<boolean> {
  const updated: { id: string }[] = await tx`
    UPDATE videos
    SET status = ${video.status},
        fps = ${video.fps},
        frame_format = ${video.frameFormat},
        reprocess_count = ${video.reprocessCount},
        queued_at = ${video.queuedAt ?? null},
        started_at = ${video.startedAt ?? null},
        completed_at = ${video.completedAt ?? null},
        expires_at = ${video.expiresAt ?? null},
        frame_count = ${video.frameCount ?? null},
        duration_seconds = ${video.durationSeconds ?? null},
        zip_key = ${video.zipKey ?? null},
        zip_size_bytes = ${video.zipSizeBytes ?? null},
        thumbnail_key = ${video.thumbnailKey ?? null},
        error_code = ${video.errorCode ?? null},
        error_message = ${video.errorMessage ?? null},
        updated_at = ${updatedAt}
    WHERE id = ${video.id} AND status = ${from}
    RETURNING id
  `;
  return updated.length > 0;
}
