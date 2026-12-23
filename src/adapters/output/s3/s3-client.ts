import { S3Client } from '@aws-sdk/client-s3';

export type S3ClientSettings = {
  endpoint?: string;
  region: string;
  forcePathStyle: boolean;
  credentials?: { accessKeyId: string; secretAccessKey: string };
};

export const createS3Client = (settings: S3ClientSettings) =>
  new S3Client({
    ...settings,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
