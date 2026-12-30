export type VideoStatus =
  | 'PENDING_UPLOAD'
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'EXPIRED'
  | 'ABANDONED';

export const activeStatuses: readonly VideoStatus[] = ['QUEUED', 'PROCESSING'];

export const isActive = (status: VideoStatus) =>
  activeStatuses.includes(status);

export const SIZE_MISMATCH = 'SIZE_MISMATCH';

export function outputKeysOf({
  id,
  userId,
  reprocessCount,
}: Pick<Video, 'id' | 'userId' | 'reprocessCount'>): string[] {
  const root = `outputs/${userId}/${id}`;
  const executions = Array.from(
    { length: reprocessCount + 1 },
    (_, execution) => `${root}/${execution}`,
  );
  return [root, ...executions].flatMap((folder) => [
    `${folder}/frames.zip`,
    `${folder}/thumb.jpg`,
  ]);
}

export function zipNameOf({
  originalFilename,
}: Pick<Video, 'originalFilename'>): string {
  return `${originalFilename.replace(/(?<=.)\.(?=\d*[a-z])[a-z0-9]+$/i, '')}.zip`;
}

export type FrameFormat = 'PNG' | 'JPEG';

export type Video = {
  id: string;
  userId: string;
  originalFilename: string;
  contentType: string;
  sizeBytes: number;
  fps: number;
  frameFormat: FrameFormat;
  status: VideoStatus;
  sourceKey: string;
  uploadId: string;
  reprocessCount: number;
  createdAt: Date;
  queuedAt?: Date;
  startedAt?: Date;
  completedAt?: Date;
  expiresAt?: Date;
  frameCount?: number;
  durationSeconds?: number;
  zipKey?: string;
  zipSizeBytes?: number;
  thumbnailKey?: string;
  errorCode?: string;
  errorMessage?: string;
};
