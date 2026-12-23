export type VideoStatus =
  | 'PENDING_UPLOAD'
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'EXPIRED'
  | 'ABANDONED';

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
  expiresAt?: Date;
  errorCode?: string;
  errorMessage?: string;
};
