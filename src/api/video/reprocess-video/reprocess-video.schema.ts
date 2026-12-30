import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';
import {
  fpsSchema,
  frameFormatSchema,
  videoResponseSchema,
} from '../video-response.schema';

export const reprocessVideoSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'Reprocess video',
    description:
      'Coloca de novo na fila um vídeo em FAILED ou COMPLETED que ainda não expirou. O resultado anterior é descartado, e expiresAt não muda. Sem fps e frameFormat, valem os atuais do vídeo; o corpo pode ser omitido.',
    security: sessionSecurity,
  },
  params: t.Object({ id: t.String({ format: 'uuid' }) }),
  body: t.Optional(
    t.Object({
      fps: t.Optional(fpsSchema),
      frameFormat: t.Optional(frameFormatSchema),
    }),
  ),
  response: {
    202: { ...videoResponseSchema, description: 'Vídeo de volta em QUEUED' },
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    404: errorResponseSchema(
      'Vídeo inexistente ou de outra pessoa (VIDEO_NOT_FOUND)',
    ),
    409: errorResponseSchema(
      'O vídeo não está em COMPLETED nem em FAILED, ou falhou por SIZE_MISMATCH (NOT_REPROCESSABLE)',
    ),
    410: errorResponseSchema('O vídeo expirou (EXPIRED)'),
    422: errorResponseSchema('Dados inválidos (VALIDATION_ERROR)'),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
