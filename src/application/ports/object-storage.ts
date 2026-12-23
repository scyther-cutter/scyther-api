export type UploadPart = { partNumber: number; url: string };

export type PresignPartsInput = {
  key: string;
  uploadId: string;
  partCount: number;
  expiresInSeconds: number;
};

export interface ObjectStorage {
  startMultipartUpload(key: string, contentType: string): Promise<string>;
  presignParts(input: PresignPartsInput): Promise<UploadPart[]>;
}
