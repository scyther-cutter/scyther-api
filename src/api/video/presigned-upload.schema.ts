import { t } from 'elysia';

export const presignedUploadSchema = t.Object({
  partSize: t.Integer({ examples: [16_777_216] }),
  parts: t.Array(
    t.Object({
      partNumber: t.Integer({ examples: [1] }),
      url: t.String({
        examples: ['https://bucket.s3.amazonaws.com/uploads/...'],
      }),
    }),
  ),
});
