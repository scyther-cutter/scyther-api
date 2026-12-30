import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';
import { videoResponseSchema } from '../video-response.schema';

export const completeUploadSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'Complete upload',
    description:
      'Confirma o upload com o ETag de cada parte e coloca o vídeo na fila. Pode ser repetida: com o vídeo já em QUEUED ou além, devolve o estado atual sem gerar outro pedido de processamento.',
    security: sessionSecurity,
  },
  params: t.Object({ id: t.String({ format: 'uuid' }) }),
  body: t.Object({
    parts: t.Array(
      t.Object({
        partNumber: t.Integer({ minimum: 1, maximum: 10_000, examples: [1] }),
        etag: t.String({
          minLength: 1,
          maxLength: 255,
          examples: ['"2c7ab85a893283e98c931e9511add182"'],
        }),
      }),
      { minItems: 1, maxItems: 10_000 },
    ),
  }),
  response: {
    200: { ...videoResponseSchema, description: 'Estado atual do vídeo' },
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    404: errorResponseSchema(
      'Vídeo inexistente ou de outra pessoa (VIDEO_NOT_FOUND)',
    ),
    409: errorResponseSchema('O upload não existe mais (UPLOAD_EXPIRED)'),
    422: errorResponseSchema(
      'Dados inválidos (VALIDATION_ERROR) ou tamanho diferente do declarado (SIZE_MISMATCH)',
    ),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
