export const videoStatuses = [
  'PENDING_UPLOAD',
  'QUEUED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'EXPIRED',
  'ABANDONED',
] as const;

export type VideoStatus = (typeof videoStatuses)[number];

export const activeStatuses: readonly VideoStatus[] = ['QUEUED', 'PROCESSING'];

export const isActive = (status: VideoStatus) =>
  activeStatuses.includes(status);

export const SIZE_MISMATCH = 'SIZE_MISMATCH';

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
