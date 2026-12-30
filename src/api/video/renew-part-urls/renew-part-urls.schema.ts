import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';
import { presignedUploadSchema } from '../presigned-upload.schema';

export const renewPartUrlsSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'Renew part URLs',
    description:
      'Devolve URLs pré-assinadas novas, válidas por 15 minutos, só para as partes pedidas de um vídeo em PENDING_UPLOAD. O upload é o mesmo: as partes já enviadas continuam valendo, com o ETag que receberam.',
    security: sessionSecurity,
  },
  params: t.Object({ id: t.String({ format: 'uuid' }) }),
  body: t.Object({
    partNumbers: t.Array(
      t.Integer({ minimum: 1, maximum: 10_000, examples: [3] }),
      { minItems: 1, maxItems: 10_000, uniqueItems: true },
    ),
  }),
  response: {
    200: {
      ...presignedUploadSchema,
      description: 'URLs novas das partes pedidas',
    },
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    404: errorResponseSchema(
      'Vídeo inexistente ou de outra pessoa (VIDEO_NOT_FOUND)',
    ),
    409: errorResponseSchema(
      'O vídeo não está mais em PENDING_UPLOAD (UPLOAD_EXPIRED)',
    ),
    422: errorResponseSchema(
      'Lista vazia, número repetido ou além da última parte (VALIDATION_ERROR)',
    ),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
