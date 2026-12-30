import type { UploadPart } from '@/application/ports/object-storage';

export const partUrlTtlSeconds = 15 * 60;

export type PresignedUpload = { partSize: number; parts: UploadPart[] };

export const countParts = (sizeBytes: number, partSize: number) =>
  Math.ceil(sizeBytes / partSize);
