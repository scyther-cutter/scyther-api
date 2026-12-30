import type {
  CompleteMultipartUploadInput,
  CompletionResult,
  ObjectStorage,
  PresignDownloadInput,
  PresignPartsInput,
  StoredObject,
  UploadPart,
} from '@/application/ports/object-storage';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  type S3Client,
  S3ServiceException,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { attachmentDisposition } from './attachment-disposition';

const invalidPartsErrors = new Set([
  'InvalidPart',
  'InvalidPartOrder',
  'EntityTooSmall',
]);

const deletionTimeoutMs = 10_000;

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
    return Promise.all(
      input.partNumbers.map(async (partNumber) => ({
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

  presignDownload(input: PresignDownloadInput): Promise<string> {
    const { key, expiresInSeconds, attachmentName } = input;
    return getSignedUrl(
      this.settings.presignClient,
      new GetObjectCommand({
        Bucket: this.settings.bucket,
        Key: key,
        ResponseContentDisposition:
          attachmentName === undefined
            ? undefined
            : attachmentDisposition(attachmentName),
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async completeMultipartUpload(
    input: CompleteMultipartUploadInput,
  ): Promise<CompletionResult> {
    const parts = input.parts.toSorted((a, b) => a.partNumber - b.partNumber);
    try {
      await this.settings.client.send(
        new CompleteMultipartUploadCommand({
          Bucket: this.settings.bucket,
          Key: input.key,
          UploadId: input.uploadId,
          MultipartUpload: {
            Parts: parts.map(({ partNumber, etag }) => ({
              PartNumber: partNumber,
              ETag: etag,
            })),
          },
        }),
      );
      return 'completed';
    } catch (error) {
      if (error instanceof S3ServiceException) {
        if (error.name === 'NoSuchUpload') return 'upload-not-found';
        if (invalidPartsErrors.has(error.name)) return 'invalid-parts';
      }
      throw error;
    }
  }

  async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    try {
      await this.settings.client.send(
        new AbortMultipartUploadCommand({
          Bucket: this.settings.bucket,
          Key: key,
          UploadId: uploadId,
        }),
        { abortSignal: AbortSignal.timeout(deletionTimeoutMs) },
      );
    } catch (error) {
      const alreadyGone =
        error instanceof S3ServiceException && error.name === 'NoSuchUpload';
      if (!alreadyGone) throw error;
    }
  }

  async findObject(key: string): Promise<StoredObject | undefined> {
    try {
      const { ContentLength, LastModified } = await this.settings.client.send(
        new HeadObjectCommand({ Bucket: this.settings.bucket, Key: key }),
      );
      if (ContentLength === undefined || !LastModified) {
        throw new Error('S3 described an object without size or date');
      }
      return { sizeBytes: ContentLength, lastModified: LastModified };
    } catch (error) {
      if (
        error instanceof S3ServiceException &&
        error.$metadata.httpStatusCode === 404
      ) {
        return undefined;
      }
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.settings.client.send(
      new DeleteObjectCommand({ Bucket: this.settings.bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(deletionTimeoutMs) },
    );
  }
}
