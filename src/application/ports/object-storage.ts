export type UploadPart = { partNumber: number; url: string };

export type PresignPartsInput = {
  key: string;
  uploadId: string;
  partNumbers: number[];
  expiresInSeconds: number;
};

export type PresignDownloadInput = {
  key: string;
  expiresInSeconds: number;
  attachmentName?: string;
};

export type CompletedPart = { partNumber: number; etag: string };

export type CompleteMultipartUploadInput = {
  key: string;
  uploadId: string;
  parts: CompletedPart[];
};

export type CompletionResult =
  | 'completed'
  | 'upload-not-found'
  | 'invalid-parts';

export type StoredObject = { sizeBytes: number; lastModified: Date };

export interface ObjectStorage {
  startMultipartUpload(key: string, contentType: string): Promise<string>;
  presignParts(input: PresignPartsInput): Promise<UploadPart[]>;
  presignDownload(input: PresignDownloadInput): Promise<string>;
  completeMultipartUpload(
    input: CompleteMultipartUploadInput,
  ): Promise<CompletionResult>;
  abortMultipartUpload(key: string, uploadId: string): Promise<void>;
  findObject(key: string): Promise<StoredObject | undefined>;
  deleteObject(key: string): Promise<void>;
}
