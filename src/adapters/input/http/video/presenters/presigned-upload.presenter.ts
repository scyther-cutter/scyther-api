import type { PresignedUpload } from '@/application/use-cases/video/presigned-upload';

export const PresignedUploadPresenter = {
  toHttp: ({ partSize, parts }: PresignedUpload) => ({
    partSize,
    parts: parts.map(({ partNumber, url }) => ({ partNumber, url })),
  }),
};
