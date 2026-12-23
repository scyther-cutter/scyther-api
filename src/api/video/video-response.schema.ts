import { t } from 'elysia';

export const frameFormatSchema = t.Union([t.Literal('PNG'), t.Literal('JPEG')]);

export const videoResponseSchema = t.Object({
  id: t.String({ examples: ['0193f2a1-7c3e-7b52-9d1a-5e4f3c2b1a00'] }),
  filename: t.String({ examples: ['holiday.mp4'] }),
  contentType: t.String({ examples: ['video/mp4'] }),
  sizeBytes: t.Integer({ examples: [52_428_800] }),
  fps: t.Number({ examples: [1] }),
  frameFormat: frameFormatSchema,
  status: t.Union([
    t.Literal('PENDING_UPLOAD'),
    t.Literal('QUEUED'),
    t.Literal('PROCESSING'),
    t.Literal('COMPLETED'),
    t.Literal('FAILED'),
    t.Literal('EXPIRED'),
    t.Literal('ABANDONED'),
  ]),
  createdAt: t.String({ examples: ['2026-12-12T12:00:00.000Z'] }),
});
