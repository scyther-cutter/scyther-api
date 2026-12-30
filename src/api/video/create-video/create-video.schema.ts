import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';
import {
  fpsSchema,
  frameFormatSchema,
  videoResponseSchema,
} from '../video-response.schema';

export const createVideoSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'Create video',
    description:
      'Cria o vídeo em PENDING_UPLOAD e devolve as URLs pré-assinadas de todas as partes do upload, válidas por 15 minutos. Cada parte vai num PUT direto ao S3, com partSize bytes (a última pode ser menor). O nome do arquivo tem de 1 a 255 caracteres. Sem fps e frameFormat, valem 1 e JPEG.',
    security: sessionSecurity,
  },
  body: t.Object({
    filename: t.String({ examples: ['holiday.mp4'] }),
    sizeBytes: t.Integer({ minimum: 1, examples: [52_428_800] }),
    contentType: t.String({
      pattern: '^[Vv][Ii][Dd][Ee][Oo]/[\\x21-\\x7e][\\x20-\\x7e]*$',
      maxLength: 255,
      examples: ['video/mp4'],
    }),
    fps: t.Optional(fpsSchema),
    frameFormat: t.Optional(frameFormatSchema),
  }),
  response: {
    201: t.Object(
      {
        video: videoResponseSchema,
        upload: t.Object({
          partSize: t.Integer({ examples: [16_777_216] }),
          parts: t.Array(
            t.Object({
              partNumber: t.Integer({ examples: [1] }),
              url: t.String({
                examples: ['https://bucket.s3.amazonaws.com/uploads/...'],
              }),
            }),
          ),
        }),
      },
      { description: 'Vídeo criado, aguardando o upload' },
    ),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    413: errorResponseSchema('Arquivo acima do limite (TOO_LARGE)'),
    422: errorResponseSchema('Dados inválidos (VALIDATION_ERROR)'),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
