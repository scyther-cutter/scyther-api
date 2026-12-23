import type {
  ObjectStorage,
  PresignPartsInput,
  UploadPart,
} from '@/application/ports/object-storage';
import {
  CreateMultipartUploadCommand,
  type S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export type S3ObjectStorageSettings = {
  client: S3Client;
  presignClient: S3Client;
  bucket: string;
};

export class S3ObjectStorage implements ObjectStorage {
  constructor(private readonly settings: S3ObjectStorageSettings) {}

  async startMultipartUpload(
    key: string,
    contentType: string,
  ): Promise<string> {
    const { UploadId } = await this.settings.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.settings.bucket,
        Key: key,
        ContentType: contentType,
      }),
    );
    if (!UploadId) {
      throw new Error('S3 started a multipart upload without an UploadId');
    }
    return UploadId;
  }

  presignParts(input: PresignPartsInput): Promise<UploadPart[]> {
    const partNumbers = Array.from(
      { length: input.partCount },
      (_, index) => index + 1,
    );
    return Promise.all(
      partNumbers.map(async (partNumber) => ({
        partNumber,
        url: await getSignedUrl(
          this.settings.presignClient,
          new UploadPartCommand({
            Bucket: this.settings.bucket,
            Key: input.key,
            UploadId: input.uploadId,
            PartNumber: partNumber,
          }),
          { expiresIn: input.expiresInSeconds },
        ),
      })),
    );
  }
}
